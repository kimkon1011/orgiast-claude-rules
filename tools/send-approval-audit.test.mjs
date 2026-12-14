import '../tests/fixtures/send-approval/offline-http.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { auditSends, main } from './send-approval-audit.mjs';
import { approvals, sends, records, chats, config, at, granted, bodyB } from '../tests/fixtures/send-approval/incident.mjs';

const audit = extra => auditSends({ chats, messages: sends, approvalMessages: approvals, records, now: at('15:05:00'), config,
  isInternal: () => false, ...extra });
test('事故41: Aの編集済みカードは承認、B/CのBeeperだけ未承認2件', () => {
  const result = audit();
  assert.equal(result.find(r => r.chatID === 'A').approval, 'approved-edited');
  assert.equal(result.find(r => r.chatID === 'A').delivered, 'yes');
  assert.deepEqual(result.filter(r => r.code === 'UNAPPROVED_SEND').map(r => r.chatID).sort(), ['B', 'C']);
  const c = records.find(r => r.chatID === 'C' && r.path === 'messenger-card');
  const withCard = audit({ messages: [...sends, { id: 'card-send-C', chatID: 'C', timestamp: c.sentAt, type: 'TEXT', isSender: true, text: 'カードで送信した本文' }] });
  assert.equal(withCard.find(r => r.messageID === 'card-send-C').code, 'APPROVED');
  assert.equal(withCard.filter(r => r.code === 'UNAPPROVED_SEND').length, 2);
});
test('手送信を誤検知しない、前後15分のふわ送信報告があれば検出', () => {
  const messages = [{ id: 'manual', chatID: 'B', timestamp: at('14:51:22.000'), type: 'TEXT', isSender: true, text: bodyB }];
  assert.equal(audit({ messages, approvalMessages: [] })[0].code, 'MANUAL_OR_UNKNOWN');
  assert.equal(audit({ messages })[0].code, 'UNAPPROVED_SEND');
  assert.equal(audit({ messages: messages.map(m => ({ ...m, isSender: false })) }).length, 0);
  assert.equal(audit({ isInternal: () => true }).length, 0);
});
test('台帳と全文承認を照合、2つの送信に1承認を流用しない', () => {
  const messages = [sends.find(m => m.chatID === 'B')];
  assert.equal(audit({ messages, consumed: [{ approvalId: 'abc', chatID: 'B', at: at('14:51:22') }] })[0].code, 'APPROVED');
  assert.equal(audit({ messages, consumed: [{ approvalId: 'abc', chatID: 'B', at: at('14:40:00') }] })[0].code, 'UNAPPROVED_SEND');
  const result = audit({ messages: [...messages, { ...messages[0], id: 'again', timestamp: at('14:52:00.001') }], approvalMessages: granted() });
  assert.equal(result[0].code, 'APPROVED'); assert.equal(result[1].code, 'UNAPPROVED_SEND');
});
test('CLI: モック読取・ページング・JSONL出力・exit 3', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-audit-')); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const cardFile = path.join(home, 'cards.jsonl'), out = path.join(home, 'audit.jsonl');
  fs.writeFileSync(cardFile, records.map(r => JSON.stringify(r)).join('\n'));
  const calls = [];
  const code = await main(['--since-minutes', '30', '--records', cardFile, '--json', '--out', out], {
    now: Date.parse(at('15:05:00')), config, consumedPath: path.join(home, 'consumed.jsonl'), isInternal: () => false,
    listChats: async args => { calls.push(args); return args.cursor ? { items: chats.slice(1) } : { items: chats.slice(0, 1), hasMore: true, oldestCursor: 'next' }; },
    listMessages: async id => ({ items: config.approvalChatIDs.includes(id) ? approvals : sends.filter(m => m.chatID === id) }),
  });
  assert.equal(code, 3); assert.equal(calls.length, 2);
  assert.equal(fs.readFileSync(out, 'utf8').trim().split('\n').length, 3);
});
test('CLI: 取得できない監査を問題なしとは報告しない', async () => {
  await assert.rejects(main([], { listChats: async () => { throw new Error('読取失敗'); } }), /読取失敗/);
});
