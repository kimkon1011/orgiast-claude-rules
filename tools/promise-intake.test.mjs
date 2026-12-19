import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { extractDeadline, prePushTime, registerPromise } from './lib/promise-intake.mjs';

test('共用受付は宣言者・受信時刻を保持し、表の区切りや改行を1行に収める', async () => {
  let text = '';
  const io = { read: async () => text, write: async value => { text = value; } };
  const result = await registerPromise({ from: '13時までに準備を | 追記\n説明', executor: 'ふわ', declarer: '見張り',
    doneWhen: '準備完了', chat: 'fixture-chat', now: new Date('2026-12-18T12:00:00+09:00'),
    receivedAt: new Date('2026-12-18T11:37:00+09:00') }, io);
  assert.equal(result.deadline.getTime(), Date.parse('2026-12-18T13:00:00+09:00'));
  assert.equal(result.prePush.getTime(), Date.parse('2026-12-18T12:30:00+09:00'));
  assert.equal(text.trim().split('\n').length, 1);
  assert.equal(text.trim().split('|').slice(1, -1).length, 10);
  assert.match(text, /見張り/);
});

test('共用受付は書き込み後の読み戻しが違えば成功を返さない', async () => {
  await assert.rejects(registerPromise({ from: '13時までに準備を', executor: 'ふわ', doneWhen: '準備完了',
    now: new Date('2026-12-18T11:37:00+09:00') }, { read: async () => '', write: async () => {} }), /読み戻し/);
});

// --- extractDeadline の試験 ---

test('「13時までに」→ 当日13:00', () => {
  const now = new Date('2026-12-18T11:37:00+09:00');
  const result = extractDeadline('13時までに振込できる準備を', { now });
  assert.ok(result.deadline !== null);
  assert.equal(result.deadline.getFullYear(), 2026);
  assert.equal(result.deadline.getMonth(), 11); // 12月 = 11
  assert.equal(result.deadline.getDate(), 18);
  assert.equal(result.deadline.getHours(), 13);
  assert.equal(result.deadline.getMinutes(), 0);
  assert.equal(result.raw, '13時までに');
});

test('「13:00」→ 当日13:00', () => {
  const now = new Date('2026-12-18T11:37:00+09:00');
  const result = extractDeadline('13:00までに振込できる準備を', { now });
  assert.ok(result.deadline !== null);
  assert.equal(result.deadline.getHours(), 13);
  assert.equal(result.deadline.getMinutes(), 0);
});

test('「13時半」→ 当日13:30', () => {
  const now = new Date('2026-12-18T11:37:00+09:00');
  const result = extractDeadline('13時半までに', { now });
  assert.ok(result.deadline !== null);
  assert.equal(result.deadline.getHours(), 13);
  assert.equal(result.deadline.getMinutes(), 30);
});

test('「今日中」→ 当日18:00', () => {
  const now = new Date('2026-12-18T11:37:00+09:00');
  const result = extractDeadline('今日中に', { now });
  assert.ok(result.deadline !== null);
  assert.equal(result.deadline.getHours(), 18);
  assert.equal(result.deadline.getMinutes(), 0);
  assert.equal(result.deadline.getDate(), 18);
});

test('「明日中」→ 翌日18:00', () => {
  const now = new Date('2026-12-18T11:37:00+09:00');
  const result = extractDeadline('明日中に', { now });
  assert.ok(result.deadline !== null);
  assert.equal(result.deadline.getHours(), 18);
  assert.equal(result.deadline.getMinutes(), 0);
  assert.equal(result.deadline.getDate(), 19);
});

test('「12月31日」→ 当年12月31日12:00', () => {
  const now = new Date('2026-12-18T11:37:00+09:00');
  const result = extractDeadline('12月31日', { now });
  assert.ok(result.deadline !== null);
  assert.equal(result.deadline.getFullYear(), 2026);
  assert.equal(result.deadline.getMonth(), 11); // 12月
  assert.equal(result.deadline.getDate(), 31);
  assert.equal(result.deadline.getHours(), 12);
  assert.equal(result.deadline.getMinutes(), 0);
});

test('「12/31 15:00」→ 当年12月31日15:00', () => {
  const now = new Date('2026-12-18T11:37:00+09:00');
  const result = extractDeadline('12/31 15:00', { now });
  assert.ok(result.deadline !== null);
  assert.equal(result.deadline.getMonth(), 11);
  assert.equal(result.deadline.getDate(), 31);
  assert.equal(result.deadline.getHours(), 15);
  assert.equal(result.deadline.getMinutes(), 0);
});

test('「25日まで」→ 当月25日12:00', () => {
  const now = new Date('2026-12-18T11:37:00+09:00');
  const result = extractDeadline('25日まで', { now });
  assert.ok(result.deadline !== null);
  assert.equal(result.deadline.getDate(), 25);
  assert.equal(result.deadline.getMonth(), 11); // 12月
  assert.equal(result.deadline.getHours(), 12);
});

test('期限が無い文 → null', () => {
  const now = new Date('2026-12-18T11:37:00+09:00');
  const result = extractDeadline('確認しておきます', { now });
  assert.equal(result.deadline, null);
  assert.equal(result.raw, null);
});

// --- prePushTime の試験 ---

test('11:37に受けた13:00期限 → 期限前確認は12:30', () => {
  const now = new Date('2026-12-18T11:37:00+09:00');
  const deadline = new Date('2026-12-18T13:00:00+09:00');
  const prePush = prePushTime(deadline, now);
  // diff = 83分, 20% = 16.6分, max(30, 16.6) = 30分
  // 13:00 - 0:30 = 12:30
  assert.equal(prePush.getHours(), 12);
  assert.equal(prePush.getMinutes(), 30);
});

test('期限までの差が大きいときは20%が使われる', () => {
  // 5時間前の受付、期限は5時間後
  const now = new Date('2026-12-18T08:00:00+09:00');
  const deadline = new Date('2026-12-18T13:00:00+09:00');
  const prePush = prePushTime(deadline, now);
  // diff = 300分, 20% = 60分, max(30, 60) = 60分
  // 13:00 - 1:00 = 12:00
  assert.equal(prePush.getHours(), 12);
  assert.equal(prePush.getMinutes(), 0);
});

// --- CLI 全体の試験 ---
// 台帳への追記・読み戻し・同じ分の連番

test('台帳に10列の行を追記し読み戻しで一致する', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'promise-intake-test-'));
  const ledgerFile = path.join(dir, 'promise-ledger.md');
  const header = [
    '| 約束ID | 宣言日時 | 宣言者 | 実行者 | 期限 | 実行者詳細 | 備考 |',
    '|---|---|---|---|---|---|---|',
    '| P-20261218-1000-01 | 2026-12-18 10:00 | ふわ | 015 | 2026-12-18 18:00 | 振込準備 | |',
  ].join('\n');
  fs.writeFileSync(ledgerFile, header, 'utf8');

  // Import the main function
  const { main } = await import('./promise-intake.mjs');

  const exitCode = await main([
    '--from', '13時までに振込できる準備を',
    '--executor', 'ふわ',
    '--done-when', '振込実行',
    '--chat', 'test-chat-001',
    '--now', '2026-12-18T11:37:00+09:00',
    '--ledger-file', ledgerFile,
  ]);
  assert.equal(exitCode, 0);

  // Verify the file was written and read back correctly
  const updated = fs.readFileSync(ledgerFile, 'utf8');
  const lines = updated.split('\n').filter(l => l.trim().startsWith('|') && !l.trim().startsWith('|---') && !l.trim().startsWith('| 約束ID'));
  assert.ok(lines.length >= 2, '行が増えていること');

  // Find the new row (should be the last row)
  const newLine = lines[lines.length - 1];
  const cells = newLine.split('|').slice(1, -1).map(c => c.trim());
  assert.equal(cells.length, 10, '10列になっていること');

  // P-20261218-1137-01 になるはず（同じ分の既存行が無いので01）
  assert.match(cells[0], /^P-20261218-1137-01$/);
  assert.equal(cells[1], '2026-12-18 11:37');
  assert.equal(cells[2], 'ふわ');
  assert.equal(cells[3], '');
  assert.equal(cells[4], '2026-12-18 13:00');
  assert.equal(cells[5], 'ふわ');
  assert.equal(cells[6], '13時までに振込できる準備を');
  assert.equal(cells[7], '振込実行');
  assert.equal(cells[8], '2026-12-18 12:30');
  assert.equal(cells[9], 'test-chat-001');

  // 読み戻しで一致
  assert.ok(updated.includes('P-20261218-1137-01'));

  fs.rmSync(dir, { recursive: true, force: true });
});

test('同じ分に2件なら -01・-02 になる', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'promise-intake-test-'));
  const ledgerFile = path.join(dir, 'promise-ledger.md');
  const header = [
    '| 約束ID | 宣言日時 | 宣言者 | 実行者 | 期限 | 実行者詳細 | 備考 |',
    '|---|---|---|---|---|---|---|',
  ].join('\n');
  fs.writeFileSync(ledgerFile, header, 'utf8');

  const { main } = await import('./promise-intake.mjs');

  // First intake
  const ec1 = await main([
    '--from', '13時までに振込できる準備を',
    '--executor', 'ふわ',
    '--done-when', '振込実行',
    '--now', '2026-12-18T11:37:00+09:00',
    '--ledger-file', ledgerFile,
  ]);
  assert.equal(ec1, 0);

  // Second intake (same minute)
  const ec2 = await main([
    '--from', '14時までに報告',
    '--executor', '015',
    '--done-when', '報告完了',
    '--now', '2026-12-18T11:37:00+09:00',
    '--ledger-file', ledgerFile,
  ]);
  assert.equal(ec2, 0);

  const updated = fs.readFileSync(ledgerFile, 'utf8');
  assert.ok(updated.includes('P-20261218-1137-01'));
  assert.ok(updated.includes('P-20261218-1137-02'));

  fs.rmSync(dir, { recursive: true, force: true });
});

test('期限が無い文は exit 2', async () => {
  const { main } = await import('./promise-intake.mjs');
  const ec = await main([
    '--from', '確認しておきます',
    '--executor', 'ふわ',
    '--done-when', '確認完了',
    '--now', '2026-12-18T11:37:00+09:00',
  ]);
  assert.equal(ec, 2);
});
