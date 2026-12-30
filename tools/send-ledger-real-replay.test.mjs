import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { realReplay, snapshotSearch, evaluateExpectations } from './send-ledger-real-replay.mjs';
import { loadConfig } from './send-ledger.mjs';
import { parseExtractionResponse } from './lib/send-ledger-extraction.mjs';

test('snapshot search hides future messages and drafts from sent readback', () => {
  const snapshot = [
    { mailbox: 'sender@example.test', id: 'draft', internalDate: 1000, labels: ['DRAFT'], to: 'target@example.test' },
    { mailbox: 'sender@example.test', id: 'future', internalDate: 3000, labels: ['SENT'], to: 'target@example.test' },
    { mailbox: 'sender@example.test', id: 'sent', internalDate: 1500, labels: ['SENT'], to: 'target@example.test' },
  ];
  const args = { user: 'sender@example.test', query: 'in:sent to:target@example.test after:0' };
  assert.deepEqual(snapshotSearch(snapshot, args, new Date(2000)).messages.map(m => m.id), ['sent']);
  assert.equal(snapshotSearch(snapshot, { ...args, query: '(in:drafts OR in:sent OR from:orgiast.jp) after:0' }, new Date(2000)).messages.length, 2);
});

test('anonymous real replay exercises the real Beeper gate, forced failure, snapshot evidence and cached extraction', async t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'send-real-replay-test-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const config = loadConfig(), sender = config.mailboxes[0], at = time => `2026-12-15T${time}:00Z`;
  const body = '架空商事 ご担当者様\n' + Array.from({ length: 5 }, (_, n) => `今回のご案内事項${n}につきまして、確定済みの内容をお知らせいたします。`).join('\n');
  const write = (name, value) => { const file = path.join(temp, name); fs.writeFileSync(file, JSON.stringify(value)); return file; };
  const options = {
    beeper: write('beeper.json', [{ chat: 'demo', id: 'shown', at: at('00:00'), sender: 'ふわ', text: `---\n${body}\n---` },
      { chat: 'demo', id: 'approval', at: at('00:01'), me: true, text: '送って' }]),
    targets: write('targets.json', []),
    gmail: write('gmail.json', [{ mailbox: sender, id: 'actual', internalDate: Date.parse(at('01:10')), labels: ['SENT'], to: 'target@example.test', body: body + '\n署名', subject: 'Re: 案内' }]),
    from: at('00:00'), to: at('02:00'), 'step-minutes': 15, 'llm-cache': path.join(temp, 'cache.json'), out: path.join(temp, 'output'),
    expect: write('expect.json', [{ key: 'demo:approval', name: '架空送信', expect: { registered: true, finalStatus: 'sent_verified', sentMessageId: 'actual', firstPostWithinMinutes: 30, noPostAfter: at('01:10'), noFalseNotice: true, postsMax: 3 } }]),
  };
  write('replay-scenario.json', { syntheticDrafts: [{ sourceMessageID: 'shown', message: { id: 'draft-message', draftId: 'draft', mailbox: sender, to: 'target@example.test', subject: '案内', at: at('00:03') } }],
    executions: [{ key: 'demo:approval', at: at('00:05'), code: 'GATE_BLOCKED', reason: '匿名の履歴再現' }] });
  let extracts = 0;
  const deps = { emit: () => {}, extract: async batch => { extracts++; return batch.map(() => ({ isExternalSend: true, recipientName: '架空商事', channel: 'mail', bodyVerbatim: body, shownMessageID: 'shown', kind: 'full' })); } };
  const result = await realReplay(options, deps);
  assert(result.expectations.every(e => e.pass), JSON.stringify(result.expectations));
  assert.equal(result.falseNotices, 0); assert.equal(result.staleInbox, 0); assert.equal(extracts, 1);
  assert(result.effects.some(e => e.type === 'post' && e.gate === 'beeperSend/sendLedgerGate exact-body passed'));
  assert(!result.effects.some(e => e.type === 'order'));
  for (const file of ['real-replay-log.txt', 'real-replay-result.json', 'real-replay-result.md']) assert(fs.existsSync(path.join(options.out, file)));
  const cached = await realReplay(options, { emit: () => {}, extract: async () => { throw Error('cache was not used'); } });
  assert.equal(cached.llmCalls, 0); assert(cached.expectations.every(e => e.pass));
});

test('expect checks report unknown fields and measured late notices as failures', () => {
  const entry = { id: 'entry', key: 'demo:approval', status: 'blocked', approval: { approvalAt: '2026-12-15T00:00:00Z' }, history: [], falseNotices: 1 };
  const result = evaluateExpectations([{ key: entry.key, expect: { noFalseNotice: true, unknownCheck: true } }], [entry], []);
  assert.equal(result[0].pass, false); assert(result[0].checks.every(c => !c.pass));
});

test('multiple model recipients for one instruction are retained without granting full approval', () => {
  const rows = ['架空A', '架空B'].map(recipientName => ({ isExternalSend: true, recipientName, channel: 'mail', kind: 'full', bodyVerbatim: '文面' }));
  const parsed = parseExtractionResponse(JSON.stringify(rows), [{ shownMessageID: 'source' }]);
  assert.equal(parsed.length, 1); assert.equal(parsed[0].kind, 'instruction_only'); assert.equal(parsed[0].bodyVerbatim, '');
  assert.throws(() => parseExtractionResponse('[{"isExternalSend":true}]', [{}, {}]), /形式不正/);
});

test('replay searches all target chats at their visible times and counts unverifiable post/inbox notices', async t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'send-real-replay-test-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const write = (name, value) => { const file = path.join(temp, name); fs.writeFileSync(file, JSON.stringify(value)); return file; };
  const at = time => `2026-12-15T${time}:00+09:00`;
  const body = '架空のお客様へ確定した日程についてご案内します。\nこの条件に合わせて搬入と搬出の手配を進めてください。';
  const mailBody = '架空のお客様へ別の案件についてお知らせします。\n資料の確認について関係者と相談を進めていただけますか。';
  const rows = ['chat-approval', 'mail-approval'].flatMap((chat, i) => [
    { chat, id: 'show', at: at('08:00'), sender: 'ふわ', text: `【送信文面】宛先: ${i ? 'target@example.test / 経路: mail' : 'LINEグループ / 経路: line'}\n${i ? mailBody : body}\n【ここまで】` },
    { chat, id: 'yes', at: at('08:01'), me: true, text: '送って' },
  ]);
  const result = await realReplay({
    beeper: write('beeper.json', rows), targets: write('targets.json', [{ id: 'actual', chatID: 'opaque-target', chat: '架空相談窓口', at: at('08:20'), text: body, isSender: true }]),
    gmail: write('gmail.json', []), from: at('08:00'), to: at('10:00'), 'step-minutes': 15,
    'llm-cache': path.join(temp, 'cache.json'), out: path.join(temp, 'out'),
  }, { emit: () => {}, extract: async () => { throw Error('unexpected LLM call'); } });
  const chat = result.entries.find(e => e.key === 'chat-approval:yes'), mail = result.entries.find(e => e.key === 'mail-approval:yes');
  assert.equal(chat.status, 'sent_verified'); assert.equal(chat.targetChatID, 'opaque-target');
  assert.equal(chat.sent.verifiedAt, new Date(at('08:30')).toISOString());
  assert.equal(chat.unverifiableNotices, 0); assert.equal(mail.unverifiableNotices, 2);
  assert.equal(result.falseNotices, 0); assert.equal(result.staleInbox, 0); assert.equal(result.unverifiableNotices, 2); assert.equal(result.kimPosts, 1);
  assert.equal(result.kimPostsByEntry.find(e => e.id === chat.id).posts.length, 0);
  assert.equal(result.kimPostsByEntry.find(e => e.id === mail.id).posts[0].stage, 'unsent60');
});
