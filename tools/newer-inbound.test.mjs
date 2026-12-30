import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { newerInbound } from './lib/newer-inbound.mjs';
import { beeperSend } from './beeper-send.mjs';
import { assertContextApproved, validCheckedAt, writeContextMarker } from './lib/send-context.mjs';
import { checkSendConsistency } from './lib/send-consistency.mjs';
import { getItem, issueReceipt } from './reply-queue.mjs';

const since = '2030-01-01T00:00:00Z';
const at = '2030-01-01T00:01:00Z';
const group = { isGroup: true, addresseeIds: ['a'] };
const split = (messages, options) => newerInbound({ messages, since, ...options });
const empty = { blocking: [], others: [] };
test('A1 自分の投稿は数えない', () => {
  assert.deepEqual(split([{ isSender: true }, { side: 'self' }, { isSelf: true }, { direction: 'outbound' }].map(m => ({ ...m, at }))), empty);
});
test('A2 境界・不正日時・基準なし', () => {
  assert.deepEqual(split([{ at: since }, { at: 'invalid' }, { at: '2029-12-31' }]), empty);
  for (const value of [undefined, 'invalid']) assert.deepEqual(split([{ at }], { since: value }), empty);
});
test('A3 AI はすべて警告', () => {
  assert.deepEqual(split([{ at }], { aiChat: true }), { blocking: [], others: [{ at }] });
});
test('A4 除外対象とボットは警告', () => {
  const rows = [{ at, bot: true }, { at, authorId: 'b' }];
  assert.deepEqual(split(rows, { ignoreSenderIds: ['b'] }), { blocking: [], others: rows });
});
test('A5 個別チャットは全員対象、古い順に複製', () => {
  const rows = [{ ts: '2030-01-02' }, { timestamp: at }];
  const result = split(rows, { addresseeIds: ['a'] });
  assert.deepEqual(result.blocking, [rows[1], rows[0]]);
  assert.notEqual(result.blocking[0], rows[1]);
});
test('A6 グループでは宛先と送信者不明だけ停止', () => {
  const rows = [{ at, senderID: 'a' }, { at, senderId: 'b' }, { at }];
  assert.deepEqual(split(rows, group), { blocking: [rows[0], rows[2]], others: [rows[1]] });
});
test('A8 ID は数値と文字列の違いを吸収する', () => {
  const rows = [{ at, senderID: 7 }, { at, senderID: '8' }];
  assert.deepEqual(split(rows, { isGroup: true, addresseeIds: ['7'] }), { blocking: [rows[0]], others: [rows[1]] });
});
test('A7 宛先不明なら全員対象', () => {
  assert.equal(split([{ at, authorId: 'b' }], { isGroup: true }).blocking.length, 1);
});

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'newer-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = path.join(home, '.claude', 'reply-queue');
  fs.mkdirSync(dir, { recursive: true });
  const time = delta => new Date(Date.now() + delta).toISOString();
  const item = { id: 'q', state: 'approved', history: [], thread: 'room', message: 'original',
    receivedAt: time(-7200000), draft: { basedOnMessageId: 'source#part' },
    receipt: { id: 'r', expiresAt: time(60000) } };
  fs.writeFileSync(path.join(dir, 'queue.json'), JSON.stringify({ items: { q: item } }));
  const context = { home, channel: 'beeper', target: 'room', text: '確認しました。' };
  const { marker } = writeContextMarker({ ...context, now: new Date(time(-60000)) });
  return { home, time, context, marker };
}

for (const [title, type, senderID, stop, flag] of [
  ['別の参加者', 'group', 'b', false],
  ['宛先本人', 'group', 'a', true],
  ['確認済みの投稿', 'single', 'a', false, 'old'],
  ['確認後の投稿', 'single', 'a', true],
  ['AI', 'single', 'a', false, 'ai'],
  ['自分の投稿', 'single', 'a', false, 'self'],
  ['種別の取得失敗', null, 'b', true],
  ['元の投稿が見つからない', 'group', 'b', true, 'missing'],
  ['ボット', 'single', 'b', false, 'bot'],
]) test('B ' + title, async t => {
  const { home, time, context, marker } = fixture(t);
  const bodyFile = path.join(home, 'body');
  fs.writeFileSync(bodyFile, context.text);
  const source = { id: 'source', senderID: 'a', timestamp: time(-7200000) };
  const post = { id: 'next', senderID, senderName: '表示名', text: '非表示の本文',
    timestamp: time(flag === 'old' ? -3600000 : -10000), isSender: flag === 'self', bot: flag === 'bot' };
  let sent = false;
  const result = beeperSend({ home, chatID: 'room', bodyFile, queueID: 'q', receiptID: 'r',
    skipHandbackGuard: true, env: { PREMISE_GATE: 'off', HUMAN_ASK_GATE: 'off' } }, {
    readChat: async () => { if (!type) throw Error('unknown'); return { type }; },
    isAiChat: () => flag === 'ai',
    readMessages: async (_, { limit }) => {
      if (sent) return { items: [{ isSender: true, id: 'sent', text: context.text }] };
      if (limit !== 60 && limit !== 100) assert.equal(limit, 50);
      return { items: flag === 'missing' ? [post] : [source, post] };
    },
    preSendCheck: async () => ({ ok: true, findings: [] }),
    consistencyCheck: async (input, deps) => {
      assert.equal(input.draftReadAt, marker.checkedAt);
      assert.equal(input.aiChat, flag === 'ai');
      assert.deepEqual(input.addresseeIds, ['a']);
      const history = await deps.fetchHistory('beeper', 'room');
      assert.equal(checkSendConsistency({ ...input, threadMessages: history.messages }).ok, true);
    },
    send: async () => { sent = true; return { pendingMessageID: 'pending' }; },
    cleanup: async () => {}, sleep: async () => {},
  });
  if (stop) {
    await assert.rejects(result, e => e.exitCode === 4 && /^context_changed/.test(e.message)
      && e.message.includes(post.timestamp) && e.message.includes(post.senderName) && !e.message.includes(post.text));
  } else {
    const receipt = await result;
    assert.equal(receipt.ok, true);
    if (['old', 'self'].includes(flag)) assert.equal(receipt.newerNotBlocking, undefined);
    else assert.deepEqual(receipt.newerNotBlocking, { count: 1, messages: [{ at: post.timestamp, sender: post.senderName }] });
  }
  assert.equal(sent, !stop);
});

test('B 一致しない印、期限切れ、未来の印は基準に使わない', t => {
  const { context, marker } = fixture(t);
  for (const patch of [{ target: 'other' }, { channel: 'other' }, { text: '別文' },
    { now: Date.parse(marker.checkedAt) - 1 }, { now: Date.parse(marker.checkedAt) + 1800001 }]) {
    assert.equal(validCheckedAt({ ...context, ...patch }), undefined);
  }
});
test('C 自分の投稿だけなら有効', async t => {
  const { context, marker } = fixture(t);
  await assertContextApproved({ ...context, getNewer: async checked => {
    assert.equal(checked, marker.checkedAt);
    return newerInbound({ since: checked, messages: [{ at: new Date().toISOString(), isSender: true }] });
  } });
});
test('C 宛先本人は無効', async t => {
  await assert.rejects(assertContextApproved({ ...fixture(t).context, getNewer: async () => split([{ at }]) }), /チェック後に宛先の新着があります/);
});
test('C 引数なしは最新の一致が必要', async t => {
  const { context } = fixture(t);
  await assertContextApproved({ ...context, getLatest: async () => null });
  await assert.rejects(assertContextApproved({ ...context, getLatest: async () => ({ id: 'changed' }) }), /新着/);
});
for (const [title, scope, body, code, ok] of [
  ['別の参加者は警告', group, '確認', 'INBOUND_NEWER_OTHER', true],
  ['別の参加者でも矛盾は停止', group, '金額は12万円です', 'INBOUND_CONFLICT', false],
  ['引数なしは全員で停止', {}, '確認', 'INBOUND_NEWER', false],
]) test('D ' + title, () => {
  const result = checkSendConsistency({ channel: 'beeper', draftReadAt: since, text: '金額は15万円です',
    threadMessages: [{ at, senderID: 'b', text: body }], ...scope });
  assert.equal(result.ok, ok);
  assert.ok(result.findings.some(f => f.code === code));
});
for (const [title, scope, authorId, ok] of [
  ['別の参加者は履歴のみ', group, 'b', true],
  ['宛先本人は差し戻し', group, 'a', false],
  ['引数なしは差し戻し', {}, 'b', false],
]) test('E ' + title, t => {
  const { home } = fixture(t);
  const result = issueReceipt(home, 'q', { ...scope, fetchLatest: () => [{ id: 'next', authorId }] });
  assert.equal(result.ok, ok);
  const item = getItem(home, 'q');
  if (ok) {
    assert.ok(result.receipt.id);
    assert.equal(item.history.at(-1).note, 'newer_not_blocking: 1件');
  } else {
    assert.equal(result.reason, 'context_changed');
    assert.equal(item.state, 'queued');
  }
});

test('E 返信元と自分とボットを除き、警告と差し戻しを両方記録する', t => {
  const { home } = fixture(t);
  const result = issueReceipt(home, 'q', { ...group, fetchLatest: () => [
    { id: 'source', authorId: 'a' }, { id: 'own', isSender: true },
    { id: 'bot', bot: true }, { id: 'other', authorId: 'b' }, { id: 'unknown' },
  ] });
  assert.deepEqual(result.newMessages, [{ id: 'unknown' }]);
  const item = getItem(home, 'q');
  assert.equal(item.state, 'queued');
  assert.equal(item.history.filter(row => row.note === 'newer_not_blocking: 1件').length, 1);
});

test('D AI・ボット・除外した送信者でも本文との矛盾は停止', () => {
  for (const scope of [{ aiChat: true }, { isGroup: false }, { ignoreSenderIds: ['b'] }]) {
    const result = checkSendConsistency({ channel: 'beeper', draftReadAt: since, text: '金額は15万円です',
      threadMessages: [{ at, senderId: 'b', bot: scope.isGroup === false, text: '金額は12万円です' }], ...scope });
    assert.equal(result.ok, false);
    assert.deepEqual(result.findings.map(f => f.code), ['INBOUND_NEWER_OTHER', 'INBOUND_CONFLICT']);
    assert.equal(result.findings[0].severity, 'warning');
  }
});
