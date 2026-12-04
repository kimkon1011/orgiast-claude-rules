import test from 'node:test';
import assert from 'node:assert/strict';
import { collectBeeper, runWatch, maskSummary, addToLedger } from './customer-reply-watch.mjs';

const now = new Date('2026-12-04T12:00:00Z');
const old = '2026-12-03T00:00:00Z';
const recent = '2026-12-04T00:00:00Z';
const config = { internalNames: ['社員A'], automatic: ['bot', 'noreply'], recruitment: ['応募', '面接', '履歴書', 'saiyo@'], noise: ['認証コード'], nexus: ['ネクサス', 'nxa'], nexusIncidents: ['トラブル', '障害', '不具合', 'クレーム', '遅延'] };
const apiFor = (chats, messages) => ({ getAccounts: async () => [{ id: 'a1', network: 'Messenger' }], listChats: async () => chats, listMessages: async id => messages[id] || [] });
const scan = (chats, messages) => collectBeeper({ api: apiFor(chats, messages), since: new Date('2026-11-20'), minHours: 24, now, config });

test('最後が自分なら出ず、相手の24時間以上だけ出る', async () => {
  const chats = [{ id: 'mine', title: '顧客', timestamp: old }, { id: 'other', title: '顧客2', timestamp: old }, { id: 'recent', title: '顧客3', timestamp: recent }];
  const result = await scan(chats, { mine: [{ type: 'TEXT', isSender: true, timestamp: old, text: '返信' }], other: [{ type: 'TEXT', isSender: false, timestamp: old, text: '確認願います' }], recent: [{ type: 'TEXT', isSender: false, timestamp: recent, text: 'こんにちは' }] });
  assert.deepEqual(result.map(v => v.conversationId), ['other']);
});

test('ミュート・低優先度・メンションなしグループ・Discordも拾う', async () => {
  const chats = [{ id: 'd', title: 'グループ', timestamp: old, muted: true, priority: 'low', isGroup: true, mentioned: false, network: 'Discord' }];
  const result = await scan(chats, { d: [{ type: 'TEXT', isSender: false, timestamp: old, text: '返答待ち', senderName: '社外' }] });
  assert.equal(result.length, 1); assert.equal(result[0].channel, 'Discord');
});

test('東邦・採用・社内・bot・認証コードを除外し、ネクサスは障害時だけ残す', async () => {
  const names = ['東邦鋼業', '応募受付', '通常', '通知bot', 'SMS', 'ネクサス通常', 'ネクサス障害'];
  const chats = names.map((title, i) => ({ id: String(i), title, timestamp: old }));
  const bodies = ['返事', '面接です', '返事', '通知', '認証コード 123456', '進捗です', '障害が発生しました'];
  const senders = ['外部', '外部', '社員A', '外部', '外部', '外部', '外部'];
  const messages = Object.fromEntries(chats.map((c, i) => [c.id, [{ type: 'TEXT', isSender: false, timestamp: old, text: bodies[i], senderName: senders[i] }]]));
  const result = await scan(chats, messages);
  assert.deepEqual(result.map(v => v.title), ['ネクサス障害']);
});

test('催促表現または連投をchaseにし、一覧先頭に並べる', async () => {
  const beeper = apiFor([{ id: 'normal', title: '通常', timestamp: old }, { id: 'chase', title: '催促', timestamp: old }], { normal: [{ type: 'TEXT', isSender: false, timestamp: old, text: 'お願いします' }], chase: [{ type: 'TEXT', isSender: false, timestamp: old, text: 'いかがでしょうか' }] });
  const result = await runWatch({ now, config }, { beeper, gmailSearch: async () => ({ messages: [] }) });
  assert.equal(result.items[0].title, '催促'); assert.equal(result.items[0].urgency, 'chase');
});

test('URLと6桁以上の数字をマスクする', () => assert.equal(maskSummary('URL https://example.com/x 番号1234567'), 'URL [URL] 番号[数字]'));

test('--ledger相当の指定なしでは子プロセスを呼ばず、指定時だけ呼べる', async () => {
  let calls = 0;
  await runWatch({ now, config }, { beeper: apiFor([], {}), gmailSearch: async () => ({ messages: [] }), spawnLedger: async () => { calls++; } });
  assert.equal(calls, 0);
  await addToLedger({ generatedAt: now.toISOString(), items: [{ id: 'crw-x', counterpart: '相手', channel: 'LINE', summary: '返答待ち', dueAt: old, overdue: true }] }, { spawnLedger: async () => { calls++; return { ok: true }; } });
  assert.equal(calls, 1);
});

test('Gmail依存を注入でき、外部差出人を拾う', async () => {
  const result = await runWatch({ now, config, mailUsers: ['x@orgiast.jp'] }, { beeper: apiFor([], {}), gmailSearch: async () => ({ messages: [{ id: 'm', threadId: 't', internalDate: String(new Date(old).getTime()), from: '顧客 <x@example.com>', subject: '確認', snippet: 'お待ちしております', labels: [] }] }) });
  assert.equal(result.items.length, 1); assert.equal(result.items[0].source, 'gmail');
});
