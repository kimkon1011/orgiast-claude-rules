import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  normalizeAccountRows,
  determineResetWindows,
  assessPc,
  assessAccount,
  recordResetResult,
  hasResultRecorded,
  main,
  parseArgs,
} from './claude-pace-reset-guard.mjs';
// === 共通ヘルパー ===

function row(overrides = {}) {
  return {
    ts: '2026-12-18T12:00:00.000Z',
    host: '000',
    account: 'kim@orgiast.jp',
    sevenDayPct: 50,
    sevenDayResetsAt: '2026-12-19T00:00:00.000Z',
    status: 'onpace',
    launch: false,
    reasons: [],
    ...overrides,
  };
}

// === normalizeAccountRows ===

test('normalizeAccountRows は host を PC 番号に正規化してグループ化する', () => {
  const rows = [
    { ts: '2026-12-18T10:00:00Z', host: '000KimPC', account: 'kim@orgiast.jp' },
    { ts: '2026-12-18T11:00:00Z', host: '011NEXT', account: 'cr@orgiast.jp' },
    { ts: '2026-12-18T12:00:00Z', host: '000', account: 'kim@orgiast.jp' },
  ];
  const byPc = normalizeAccountRows(rows);
  assert.ok(byPc['000'] != null);
  assert.ok(byPc['011'] != null);
  assert.equal(byPc['000'].length, 2);
  assert.equal(byPc['011'].length, 1);
  // ts 昇順
  assert.equal(byPc['000'][0].ts, '2026-12-18T10:00:00Z');
  assert.equal(byPc['000'][1].ts, '2026-12-18T12:00:00Z');
});

test('normalizeAccountRows は host が空の行をスキップする', () => {
  const byPc = normalizeAccountRows([
    { ts: '2026-12-18T10:00:00Z', host: '', account: 'x' },
  ]);
  assert.deepEqual(Object.keys(byPc), []);
});

// === determineResetWindows ===

test('determineResetWindows は未来のリセット時刻を返す', () => {
  const nowMs = Date.parse('2026-12-18T12:00:00.000Z');
  const info = determineResetWindows([
    row({ sevenDayResetsAt: '2026-12-19T00:00:00.000Z' }),
    row({ sevenDayResetsAt: '2026-12-18T00:00:00.000Z' }),
  ], nowMs);
  assert.ok(info != null);
  assert.equal(info.resetAt, '2026-12-19T00:00:00.000Z');
  assert.equal(info.estimated, false);
});

test('determineResetWindows は全て過去なら投影する', () => {
  const nowMs = Date.parse('2026-12-25T12:00:00.000Z');
  const info = determineResetWindows([
    row({ sevenDayResetsAt: '2026-12-19T00:00:00.000Z' }),
  ], nowMs);
  assert.ok(info != null);
  assert.ok(info.resetAtMs > nowMs);
  assert.equal(info.estimated, true);
  // 7日単位で未来に
  assert.equal(info.resetAtMs, Date.parse('2026-12-26T00:00:00.000Z'));
});

test('determineResetWindows は行が無ければ null', () => {
  assert.equal(determineResetWindows([], Date.now()), null);
});

test('determineResetWindows は sevenDayResetsAt が無い行を無視する', () => {
  const info = determineResetWindows([
    row({ sevenDayResetsAt: null }),
    row({ sevenDayResetsAt: undefined }),
  ], Date.now());
  assert.equal(info, null);
});

// === assessPc ===

test('assessPc 窓外なら空配列', () => {
  const alarms = assessPc([row()], Date.parse('2026-12-18T12:00:00.000Z'), {
    windowStart: Date.parse('2026-12-20T00:00:00.000Z'),
    windowEnd: Date.parse('2026-12-22T00:00:00.000Z'),
  });
  assert.deepEqual(alarms, []);
});

test('assessPc STALE: 最新行が2時間より古い', () => {
  const nowMs = Date.parse('2026-12-18T15:00:00.000Z');
  const alarms = assessPc([
    row({ ts: '2026-12-18T12:00:00.000Z', host: '000' }),
  ], nowMs, { staleHours: 2 });
  assert.ok(alarms.some(a => a.type === 'STALE'));
  assert.equal(alarms.find(a => a.type === 'STALE').pc, '000');
});

test('assessPc STALE: 行が無い', () => {
  const alarms = assessPc([], Date.now(), { staleHours: 2 });
  assert.ok(alarms.some(a => a.type === 'STALE'));
  assert.equal(alarms.find(a => a.type === 'STALE').detail, 'データなし');
});

test('assessPc UNMEASURABLE: 直近3行連続 unmeasurable', () => {
  const nowMs = Date.parse('2026-12-18T12:00:00.000Z');
  const alarms = assessPc([
    row({ ts: '2026-12-18T11:00:00Z', status: 'unmeasurable', host: '011' }),
    row({ ts: '2026-12-18T10:00:00Z', status: 'unmeasurable', host: '011' }),
    row({ ts: '2026-12-18T09:00:00Z', status: 'unmeasurable', host: '011' }),
  ], nowMs, { staleHours: 2 });
  assert.ok(alarms.some(a => a.type === 'UNMEASURABLE'));
});

test('assessPc NOT_LAUNCHING: 直近2行連続 behind で launch=false', () => {
  const nowMs = Date.parse('2026-12-18T12:00:00.000Z');
  const alarms = assessPc([
    row({ ts: '2026-12-18T11:00:00Z', status: 'behind', launch: false, reasons: ['not-leader'], host: '000' }),
    row({ ts: '2026-12-18T10:00:00Z', status: 'behind', launch: false, reasons: ['not-leader'], host: '000' }),
  ], nowMs, { staleHours: 2 });
  assert.ok(alarms.some(a => a.type === 'NOT_LAUNCHING'));
  const alarm = alarms.find(a => a.type === 'NOT_LAUNCHING');
  assert.ok(alarm.detail.includes('not-leader'));
});

test('assessPc NOT_LAUNCHING: final-push + launch=false でも検出', () => {
  const nowMs = Date.parse('2026-12-18T12:00:00.000Z');
  const alarms = assessPc([
    row({ ts: '2026-12-18T11:00:00Z', status: 'final-push', launch: false, host: '000' }),
    row({ ts: '2026-12-18T10:00:00Z', status: 'final-push', launch: false, host: '000' }),
  ], nowMs, { staleHours: 2 });
  assert.ok(alarms.some(a => a.type === 'NOT_LAUNCHING'));
});

test('assessPc NO_PROGRESS: final-push 中で3時間で1pt未満', () => {
  const nowMs = Date.parse('2026-12-18T15:00:00.000Z');
  const alarms = assessPc([
    row({ ts: '2026-12-18T14:50:00Z', status: 'final-push', sevenDayPct: 46.1, host: '000' }),
    row({ ts: '2026-12-18T11:00:00Z', status: 'final-push', sevenDayPct: 46.0, host: '000' }),
  ], nowMs, { staleHours: 2 });
  assert.ok(alarms.some(a => a.type === 'NO_PROGRESS'));
});

test('assessPc NO_PROGRESS: 3時間で1pt以上増えたら警告なし', () => {
  const nowMs = Date.parse('2026-12-18T15:00:00.000Z');
  const alarms = assessPc([
    row({ ts: '2026-12-18T14:50:00Z', status: 'final-push', sevenDayPct: 48, host: '000' }),
    row({ ts: '2026-12-18T11:00:00Z', status: 'final-push', sevenDayPct: 45, host: '000' }),
  ], nowMs, { staleHours: 2 });
  assert.ok(!alarms.some(a => a.type === 'NO_PROGRESS'));
});

test('assessPc 正常稼働中は警告なし', () => {
  const nowMs = Date.parse('2026-12-18T12:00:00.000Z');
  const alarms = assessPc([
    row({ ts: '2026-12-18T11:50:00Z', status: 'onpace', launch: false, host: '000' }),
    row({ ts: '2026-12-18T11:00:00Z', status: 'onpace', launch: false, host: '000' }),
  ], nowMs, { staleHours: 2 });
  assert.equal(alarms.length, 0);
});

// === assessAccount ===

test('assessAccount 窓外なら空配列', () => {
  const alarms = assessAccount([], Date.parse('2026-12-18T12:00:00.000Z'),
    Date.parse('2026-12-20T00:00:00.000Z'), Date.parse('2026-12-22T00:00:00.000Z'));
  assert.deepEqual(alarms, []);
});

test('assessAccount ALLOCATION_MISSING: 窓内で全PCが無活動', () => {
  const nowMs = Date.parse('2026-12-18T12:00:00.000Z');
  const windowStart = Date.parse('2026-12-17T00:00:00.000Z');
  const windowEnd = Date.parse('2026-12-19T00:00:00.000Z');
  const pcResults = [
    {
      pc: '000',
      latestRow: row({ ts: '2026-12-18T11:00:00Z', status: 'behind', launch: false, host: '000' }),
      inWindow: true,
    },
    {
      pc: '011',
      latestRow: row({ ts: '2026-12-18T10:00:00Z', status: 'unmeasurable', launch: false, host: '011', account: 'cr@orgiast.jp' }),
      inWindow: true,
    },
  ];
  const alarms = assessAccount(pcResults, nowMs, windowStart, windowEnd);
  assert.ok(alarms.some(a => a.type === 'ALLOCATION_MISSING'));
});

test('assessAccount 1台でも活動中なら警告なし', () => {
  const nowMs = Date.parse('2026-12-18T12:00:00.000Z');
  const windowStart = Date.parse('2026-12-17T00:00:00.000Z');
  const windowEnd = Date.parse('2026-12-19T00:00:00.000Z');
  const pcResults = [
    {
      pc: '000',
      latestRow: row({ ts: '2026-12-18T11:50:00Z', status: 'onpace', launch: false, host: '000' }),
      inWindow: true,
    },
  ];
  const alarms = assessAccount(pcResults, nowMs, windowStart, windowEnd);
  assert.equal(alarms.length, 0);
});

// === recordResetResult / hasResultRecorded ===

test('recordResetResult と hasResultRecorded', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pace-reset-result-'));
  try {
    assert.equal(hasResultRecorded(home, 'kim@orgiast.jp', '000', '2026-12-19T00:00:00.000Z'), false);
    recordResetResult(home, 'kim@orgiast.jp', '000', '2026-12-19T00:00:00.000Z', 46, 2);
    assert.equal(hasResultRecorded(home, 'kim@orgiast.jp', '000', '2026-12-19T00:00:00.000Z'), true);
    assert.equal(hasResultRecorded(home, 'kim@orgiast.jp', '011', '2026-12-19T00:00:00.000Z'), false);
    // 同じ組は重複記録しない
    assert.equal(hasResultRecorded(home, 'kim@orgiast.jp', '000', '2026-12-19T00:00:00.000Z'), true);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

// === main() 統合テスト ===

test('main() 正常: 全PC活動中なら異常なし', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pace-reset-main-ok-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const nowMs = Date.parse('2026-12-18T12:00:00.000Z');
  const config = {
    accounts: { 'kim@orgiast.jp': { pcs: ['000'] } },
    resetGuard: { windowHours: 30, staleHours: 2 },
  };
  const rows = [
    row({ ts: '2026-12-18T11:50:00Z', host: '000KimPC', account: 'kim@orgiast.jp', sevenDayResetsAt: '2026-12-19T00:00:00.000Z', status: 'onpace', launch: false }),
    row({ ts: '2026-12-18T11:00:00Z', host: '000KimPC', account: 'kim@orgiast.jp', sevenDayResetsAt: '2026-12-19T00:00:00.000Z', status: 'onpace', launch: false }),
  ];
  const report = await main(['--dry-run'], {
    home, nowMs, config, rows, skipKimInbox: true, mergeLocal: false, print: () => {},
  });
  assert.equal(report.exitCode, 0);
  assert.equal(report.alarms.length, 0);
});

test('main() NOT_LAUNCHING: 12/16 の 000 状況（behind/final-push + not-leader 連続）', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pace-reset-notlaunch-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  // 000KimPC が behind/final-push で launch=false が連続
  const nowMs = Date.parse('2026-12-16T12:00:00.000Z');
  const resetsAt = '2026-12-16T18:00:00.000Z'; // 6時間後 = final-push window
  const config = {
    accounts: { 'kim@orgiast.jp': { pcs: ['000'] } },
    resetGuard: { windowHours: 30, staleHours: 2 },
  };
  const rows = [
    row({ ts: '2026-12-16T11:50:00Z', host: '000KimPC', account: 'kim@orgiast.jp', sevenDayResetsAt: resetsAt, status: 'final-push', launch: false, reasons: ['not-leader'] }),
    row({ ts: '2026-12-16T11:00:00Z', host: '000KimPC', account: 'kim@orgiast.jp', sevenDayResetsAt: resetsAt, status: 'behind', launch: false, reasons: ['not-leader'] }),
    row({ ts: '2026-12-16T10:00:00Z', host: '000KimPC', account: 'kim@orgiast.jp', sevenDayResetsAt: resetsAt, status: 'behind', launch: false, reasons: ['not-leader'] }),
  ];
  const report = await main(['--dry-run'], {
    home, nowMs, config, rows, skipKimInbox: true, mergeLocal: false, print: () => {},
  });
  assert.ok(report.alarms.some(a => a.type === 'NOT_LAUNCHING'), 'NOT_LAUNCHING が出るべき');
  assert.ok(report.alarms.some(a => a.type === 'ALLOCATION_MISSING'), 'ALLOCATION_MISSING も出るべき');
});

test('main() STALE: 018 のように11/27の行しかない', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pace-reset-stale-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const nowMs = Date.parse('2026-12-18T12:00:00.000Z');
  const config = {
    accounts: { 'cr@orgiast.jp': { pcs: ['018'] } },
    resetGuard: { windowHours: 30, staleHours: 2 },
  };
  const rows = [
    row({ ts: '2026-11-27T06:00:00Z', host: '018', account: 'cr@orgiast.jp', sevenDayResetsAt: '2026-11-27T18:00:00.000Z', status: 'stopped', launch: false }),
  ];
  const report = await main(['--dry-run'], {
    home, nowMs, config, rows, skipKimInbox: true, mergeLocal: false, print: () => {},
  });
  assert.equal(report.accounts[0].resetEstimated, true);
  assert.ok(report.alarms.some(a => a.type === 'STALE'), 'STALE が出るべき');
});

test('main() UNMEASURABLE: 011 の 429 連続', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pace-reset-unmeas-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const nowMs = Date.parse('2026-12-18T12:00:00.000Z');
  const resetsAt = '2026-12-19T00:00:00.000Z';
  const config = {
    accounts: { 'cr@orgiast.jp': { pcs: ['011'] } },
    resetGuard: { windowHours: 30, staleHours: 2 },
  };
  const rows = [
    row({ ts: '2026-12-18T11:50:00Z', host: '011NEXT', account: 'cr@orgiast.jp', sevenDayResetsAt: resetsAt, status: 'unmeasurable', launch: false, reasons: ['HTTP 429'] }),
    row({ ts: '2026-12-18T11:00:00Z', host: '011NEXT', account: 'cr@orgiast.jp', sevenDayResetsAt: resetsAt, status: 'unmeasurable', launch: false, reasons: ['HTTP 429'] }),
    row({ ts: '2026-12-18T10:00:00Z', host: '011NEXT', account: 'cr@orgiast.jp', sevenDayResetsAt: resetsAt, status: 'unmeasurable', launch: false, reasons: ['HTTP 429'] }),
  ];
  const report = await main(['--dry-run'], {
    home, nowMs, config, rows, skipKimInbox: true, mergeLocal: false, print: () => {},
  });
  assert.ok(report.alarms.some(a => a.type === 'UNMEASURABLE'), 'UNMEASURABLE が出るべき');
});

test('main() --account で特定アカウントだけ評価', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pace-reset-account-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const nowMs = Date.parse('2026-12-18T12:00:00.000Z');
  const resetsAt = '2026-12-19T00:00:00.000Z';
  const config = {
    accounts: {
      'kim@orgiast.jp': { pcs: ['000'] },
      'cr@orgiast.jp': { pcs: ['011'] },
    },
    resetGuard: { windowHours: 30, staleHours: 2 },
  };
  const rows = [
    row({ ts: '2026-12-18T11:00:00Z', host: '000KimPC', account: 'kim@orgiast.jp', sevenDayResetsAt: resetsAt, status: 'behind', launch: false, reasons: ['not-leader'] }),
    row({ ts: '2026-12-18T11:50:00Z', host: '011NEXT', account: 'cr@orgiast.jp', sevenDayResetsAt: resetsAt, status: 'onpace', launch: false }),
  ];
  const report = await main(['--dry-run', '--account', 'cr@orgiast.jp'], {
    home, nowMs, config, rows, skipKimInbox: true, mergeLocal: false, print: () => {},
  });
  // cr@orgiast.jp は正常なので警告なし
  assert.equal(report.alarms.length, 0);
  assert.equal(report.accounts.length, 1);
  assert.equal(report.accounts[0].account, 'cr@orgiast.jp');
});

test('main() リセット後の results 記録', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pace-reset-after-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  // リセット直後 (0〜3時間) に走る
  const nowMs = Date.parse('2026-12-19T01:00:00.000Z'); // リセット1時間後
  const resetsAt = '2026-12-19T00:00:00.000Z';
  const config = {
    accounts: { 'kim@orgiast.jp': { pcs: ['000'] } },
    resetGuard: { windowHours: 30, staleHours: 2 },
  };
  const rows = [
    row({ ts: '2026-12-18T23:00:00Z', host: '000KimPC', account: 'kim@orgiast.jp', sevenDayResetsAt: resetsAt, sevenDayPct: 46, status: 'stopped', launch: false }),
  ];
  await main(['--dry-run'], {
    home, nowMs, config, rows, skipKimInbox: true, mergeLocal: false, print: () => {},
  });
  // dry-run なので results は記録されない
  const resultFile = path.join(home, '.claude/pace-reset-guard/results.jsonl');
  assert.equal(fs.existsSync(resultFile), false);
});

test('main() リセット後の results 記録（実記録）', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pace-reset-after-real-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const nowMs = Date.parse('2026-12-19T01:00:00.000Z');
  const resetsAt = '2026-12-19T00:00:00.000Z';
  const config = {
    accounts: { 'kim@orgiast.jp': { pcs: ['000'] } },
    resetGuard: { windowHours: 30, staleHours: 2 },
  };
  const rows = [
    row({ ts: '2026-12-18T23:00:00Z', host: '000KimPC', account: 'kim@orgiast.jp', sevenDayResetsAt: resetsAt, sevenDayPct: 46, status: 'stopped', launch: false }),
  ];
  // dry-run なし (ただし skipKimInbox=true)
  await main([], {
    home, nowMs, config, rows, skipKimInbox: true, mergeLocal: false, print: () => {},
  });
  const resultFile = path.join(home, '.claude/pace-reset-guard/results.jsonl');
  assert.ok(fs.existsSync(resultFile));
  const content = fs.readFileSync(resultFile, 'utf8');
  assert.ok(content.includes('"pc":"000"'));
  assert.ok(content.includes('"finalPct":46'));
  assert.ok(content.includes('"resetAt":"2026-12-19T00:00:00.000Z"'));
});

test('main() GUARD_FETCH_FAILED', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pace-reset-fetchfail-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  // getToken が throw するように
  const report = await main(['--dry-run'], {
    home, nowMs: Date.now(), skipKimInbox: true, mergeLocal: false, print: () => {},
    getDriveToken: async () => { throw new Error('mock fetch failure'); },
  });
  assert.equal(report.exitCode, 2);
  assert.ok(report.alarms.some(a => a.type === 'GUARD_FETCH_FAILED'));
});

test('parseArgs の基本動作', () => {
  const opts = parseArgs(['--dry-run', '--json', '--now', '2026-12-18T12:00:00Z', '--account', 'kim@orgiast.jp', '--summary-file', '/tmp/test.md']);
  assert.equal(opts.dryRun, true);
  assert.equal(opts.json, true);
  assert.equal(opts.now, '2026-12-18T12:00:00Z');
  assert.equal(opts.account, 'kim@orgiast.jp');
  assert.equal(opts.summaryFile, '/tmp/test.md');
});

function fakeGuard(t, files) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pace-fake-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const inbox = [];
  return {
    home, host: '000KimPC', inbox, print() {},
    config: { accounts: { 'kim@orgiast.jp': { pcs: ['000'] } } },
    getDriveToken: async () => 'fake',
    driveFiles: {
      findByTitle: async () => [{ id: 'folder' }],
      listFiles: async () => Object.keys(files).map(name => ({ id: name, name })),
      downloadFileContent: async (_, id) => Buffer.from(files[id].map(r => JSON.stringify(r)).join('\n')),
    },
    addItemImpl: async (_, item) => { inbox.push(item); },
  };
}

test('新旧台帳とローカルを併合し、同一時刻の複製・再生時刻より未来の行を除外', async t => {
  const stopped = row({ host: undefined, status: 'behind', reasons: ['not-leader'] });
  const io = fakeGuard(t, {
    'pace-000KimPC.jsonl': [stopped],
    'pace-000.jsonl': [stopped, row({ ts: '2026-12-18T13:00Z' })],
    'other.jsonl': null,
  });
  fs.mkdirSync(path.join(io.home, '.claude'));
  fs.writeFileSync(path.join(io.home, '.claude/claude-pace-ledger.jsonl'),
    JSON.stringify(row({ host: undefined, ts: '2026-12-18T11:00Z', status: 'behind', launch: true })));
  const report = await main(['--now', stopped.ts], io);
  assert.deepEqual(report.alarms, []);
  assert.equal(report.accounts[0].pcResults[0].latestRow.ts, stopped.ts);
  assert.deepEqual(io.inbox, []);
});

test('同じリセットの通知は2回実行しても各1件。次週の測定後も直前値と警告数を1回記録', async t => {
  const stalled = row({ status: 'final-push', sevenDayPct: 46, reasons: ['not-leader'] });
  const io = fakeGuard(t, {
    'pace-000KimPC.jsonl': [{ ...stalled, ts: '2026-12-18T11:00Z' }],
    'pace-000.jsonl': [stalled, row({ ts: '2026-12-19T00:10Z', sevenDayPct: 1, sevenDayResetsAt: '2026-12-26T00:00Z' })],
  });
  const file = path.join(io.home, 'summary-000.md');
  const args = ['--now', stalled.ts, '--summary-file', file];
  await main([...args, '--dry-run'], io);
  assert.deepEqual(fs.readdirSync(io.home), []);
  assert.equal(io.inbox.length, 0);
  await main(args, io);
  assert.deepEqual(fs.readFileSync(file, 'utf8').trim().split('\n'), io.inbox.map(item => item.text));
  await main(args, io);
  assert.equal(io.inbox.length, 2);
  assert.equal(io.inbox[0].kind, 'info');
  assert.equal(io.inbox[0].source, 'claude-pace-reset-guard');
  assert.equal(io.inbox[0].dedupeKey, 'pace-reset-guard:kim@orgiast.jp:2026-12-19T00:00:00.000Z:NOT_LAUNCHING:000');
  assert.match(io.inbox[0].text, /not-leader.*46%/);
  for (const hour of ['01', '03']) await main(['--now', `2026-12-19T${hour}:00Z`], io);
  const record = JSON.parse(fs.readFileSync(path.join(io.home, '.claude/pace-reset-guard/results.jsonl'), 'utf8'));
  assert.deepEqual(record, { account: stalled.account, pc: '000', resetAt: stalled.sevenDayResetsAt, finalPct: 46, alarmsRaised: 2 });
});

test('Drive の一部が読めない場合も通知し JSON と終了コードに失敗を反映', async t => {
  const io = fakeGuard(t, { 'pace-000.jsonl': [row()], 'pace-011NEXT.jsonl': null });
  let output;
  io.print = text => { output = JSON.parse(text); };
  await main(['--json', '--now', row().ts], io);
  assert.equal(output.exitCode, 2);
  assert.equal(output.alarms[0].type, 'GUARD_FETCH_FAILED');
  assert.equal(io.inbox.length, 1);
  assert.match(io.inbox[0].text, /GUARD_FETCH_FAILED/);
});

test('行なしのPCを特定し、監視窓外では通知しない', async t => {
  const io = fakeGuard(t, { 'pace-000.jsonl': [row()] });
  io.config.accounts[row().account].pcs.push('018');
  io.config.resetGuard = { windowHours: 6 };
  const outside = await main(['--now', row().ts], io);
  assert.deepEqual(outside.alarms, []);
  const inside = await main(['--now', '2026-12-18T18:00Z'], io);
  assert.ok(inside.alarms.some(a => a.type === 'STALE' && a.pc === '018'));
});

test('429 の行にリセット時刻がなくても直近の有効な測定で監視し理由を伝える', async t => {
  const io = fakeGuard(t, {
    'pace-000.jsonl': [
      row({ ts: '2026-12-18T08:00Z' }),
      ...[10, 11, 12].map(hour => row({
        ts: `2026-12-18T${hour}:00Z`, sevenDayResetsAt: null, sevenDayPct: null,
        status: 'unmeasurable', reasons: ['HTTP 429'],
      })),
    ],
  });
  await main(['--now', row().ts], io);
  assert.ok(io.inbox.some(item => /UNMEASURABLE.*HTTP 429/.test(item.text)));
});

test('旧台帳の unknown 行を 999genba から 999 に割り当て、3週間後のリセットを推定する', async t => {
  const io = fakeGuard(t, {
    'pace-999genba.jsonl': [row({
      account: 'unknown', ts: '2026-11-27T06:00Z', sevenDayResetsAt: '2026-11-27T18:00Z',
    })],
    'pace-018.jsonl': [row({ account: 'unknown' })],
  });
  io.config.accounts[row().account].pcs = ['999'];
  const report = await main(['--now', row().ts], io);
  assert.equal(report.exitCode, 0);
  assert.equal(report.accounts[0].resetEstimated, true);
  assert.equal(report.accounts[0].resetAt, '2026-12-18T18:00:00.000Z');
  assert.ok(report.alarms.some(a => a.type === 'STALE' && a.pc === '999'));
});

test('台帳が空なら監視窓に関係なく各PCに STALE を出し、翌日も重複通知しない', async t => {
  const io = fakeGuard(t, {});
  const pcs = ['000', '018'];
  io.config.accounts[row().account].pcs = pcs;
  io.config.resetGuard = { windowHours: 0 };
  const report = await main(['--now', row().ts], io);
  assert.equal(report.exitCode, 0);
  assert.equal(report.accounts[0].inWindow, false);
  assert.deepEqual(report.alarms.map(a => [a.pc, a.type, a.detail]),
    pcs.map(pc => [pc, 'STALE', '記録なし・リセット時刻不明']));
  await main(['--now', '2026-12-19T12:00Z'], io);
  assert.deepEqual(io.inbox.map(item => item.dedupeKey),
    pcs.map(pc => `pace-reset-guard:${row().account}:unknown:STALE:${pc}`));
});

test('設定にないアカウントの指定は Drive 取得失敗と区別する', async t => {
  const report = await main(['--dry-run', '--account', 'missing'], fakeGuard(t, {}));
  assert.equal(report.exitCode, 2);
  assert.equal(report.alarms[0].type, 'GUARD_ERROR');
});

function finalPushRows(host, account, sevenDayPct) {
  return ['2026-12-17T21:45Z', '2026-12-17T23:45Z', '2026-12-18T00:45Z'].map(ts =>
    row({ ts, host, account, sevenDayPct, status: 'final-push', launch: false, reasons: ['not-leader'] }));
}

test('12/18 00:45Z final-push・not-leader の011は96%で着地、別枠の000は46%で警告', async () => {
  const config = { accounts: { 'cr@orgiast.jp': { pcs: ['011'] }, 'kim@orgiast.jp': { pcs: ['000'] } } };
  const rows = [...finalPushRows('011', 'cr@orgiast.jp', 96), ...finalPushRows('000', 'kim@orgiast.jp', 46)];
  const report = await main(['--dry-run', '--now', '2026-12-18T00:45Z'], {
    config, rows, mergeLocal: false, print() {},
  });
  assert.equal(report.exitCode, 0);
  assert.deepEqual(report.alarms.map(a => [a.account, a.pc, a.type]), [
    ['kim@orgiast.jp', '000', 'NOT_LAUNCHING'],
    ['kim@orgiast.jp', '000', 'NO_PROGRESS'],
    ['kim@orgiast.jp', null, 'ALLOCATION_MISSING'],
  ]);
});

test('共有枠では1台が閾値に達すると未着地PCの個別警告だけが残る', async () => {
  const account = 'cr@orgiast.jp';
  const rows = [...finalPushRows('011', account, 86), ...finalPushRows('018', account, 46)];
  for (const settings of [{ targetLanding: 88 }, { targetLanding: 90, resetGuard: { landedPct: 86 } }]) {
    const report = await main(['--dry-run', '--now', '2026-12-18T00:45Z'], {
      config: { accounts: { [account]: { pcs: ['011', '018'] } }, ...settings },
      rows, mergeLocal: false, print() {},
    });
    assert.deepEqual(report.alarms.map(a => [a.pc, a.type]), [
      ['018', 'NOT_LAUNCHING'], ['018', 'NO_PROGRESS'],
    ]);
  }
});

test('既定の88%で着地しても STALE と UNMEASURABLE は検出する', () => {
  const rows = finalPushRows('011', 'cr@orgiast.jp', 88);
  const now = Date.parse('2026-12-18T03:45Z');
  assert.deepEqual(assessPc(rows, now).map(a => a.type), ['STALE']);
  const failed = rows.map(r => ({ ...r, status: 'unmeasurable' }));
  assert.deepEqual(assessPc(failed, now).map(a => a.type), ['STALE', 'UNMEASURABLE']);
});
