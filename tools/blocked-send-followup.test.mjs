import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { judgeAndTrack } from './mail-send-approval-gate.mjs';
import { queueBlockedSend, drainBlockedSends } from './lib/blocked-send-followup.mjs';

const input = { tool_name: 'mcp__claude_ai_Gmail__send_message', tool_input: { to: 'fixture@example.invalid', subject: 'fixture', body: 'fixture only' } };
const refusal = { decision: 'block', reason: 'fixture refusal' };
test('拒否時のみ記録し判定はそのまま、記録障害でも拒否', async () => {
  let calls = 0;
  const record = () => calls++;
  assert.deepEqual(await judgeAndTrack(input, { evaluate: async () => refusal, record }), refusal);
  assert.deepEqual(await judgeAndTrack(input, { evaluate: async () => ({ decision: 'pass' }), record }), { decision: 'pass' });
  assert.equal(calls, 1);
  assert.equal((await judgeAndTrack(input, { evaluate: async () => refusal, record: () => { throw Error(); } })).decision, 'block');
});
test('実フック入口が拒否を記録、再試行で期限を保持、正本確認までは保持', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blocked-send-fixture-'));
  const home = path.join(root, 'approval-block-queue');
  const out = spawnSync(process.execPath, ['tools/mail-send-approval-gate.mjs'], { input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, FOLLOWUP_LEDGER_HOME: root, ORGIAST_HOME: root } });
  assert.match(out.stdout, /block|deny/i);
  const files = fs.readdirSync(home);
  assert.equal(files.length, 1);
  const row = JSON.parse(fs.readFileSync(path.join(home, files[0]), 'utf8'));
  assert.equal(row.ownerAi, 'ふわ'); assert.equal(row.status, '止まった');
  assert.ok(Date.parse(row.dueAt) > Date.parse(row.nextCheckAt));
  queueBlockedSend(input, [input.tool_input], { home, now: new Date('2099-01-01') });
  assert.equal(fs.readFileSync(path.join(home, files[0]), 'utf8'), JSON.stringify(row));
  const items = [];
  const persist = async r => items.push(r);
  await drainBlockedSends({ home, items, persist, confirmed: async () => false });
  assert.equal(items.length, 1); assert.equal(fs.readdirSync(home).length, 1);
  items[0].dueAt = '2026-12-03T00:00:00Z';
  await drainBlockedSends({ home, items, persist, confirmed: async () => true });
  assert.equal(items.length, 1); assert.equal(items[0].dueAt, '2026-12-03T00:00:00Z');
  assert.ok(fs.readdirSync(home)[0].endsWith('.synced'));
});
test('既存台帳チェック入口が追跡行を取り込み、催促せず保持する', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blocked-ledger-fixture-'));
  const home = path.join(root, 'approval-block-queue');
  queueBlockedSend(input, [input.tool_input], { home });
  const args = ['tools/followup-ledger.mjs', 'check', '--store', 'local', '--no-scan', '--no-nudge', '--all-pcs', '--alert-file', path.join(root, 'ALERT.md')];
  const env = { ...process.env, FOLLOWUP_LEDGER_HOME: root, ORGIAST_HOME: root, FOLLOWUP_ADAPTER: 'mock', FOLLOWUP_NO_SCAN: '1' };
  for (let i = 0; i < 2; i++) {
    const out = spawnSync(process.execPath, args, { encoding: 'utf8', env });
    assert.equal(out.status, 0, out.stderr);
    const ledger = JSON.parse(fs.readFileSync(path.join(root, 'ledger.json'), 'utf8'));
    assert.equal(ledger.items.length, 1);
    assert.equal(ledger.items[0].status, '止まった');
    assert.equal(ledger.items[0].ownerAi, 'ふわ');
    assert.equal(ledger.items[0].lastSentId, '');
  }
});
