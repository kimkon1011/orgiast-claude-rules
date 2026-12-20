import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findGbReportsDesktopDir, parseUsageMd, valueAgeMinutes, isUsageNewer, ensureUsageBeatInstalled } from './lib/usage-beat-core.mjs';
import { heartbeatLine, publishFleetHeartbeatRows } from './lib/stalled-session-hourly.mjs';

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-beat-core-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('usage md parser supports v1, old three lines, delegated timestamps and failed rounds', t => {
  const dir = fixture(t), file = path.join(dir, 'usage.md');
  fs.writeFileSync(file, `- 取得時刻: 2026-12-18 22:40:11 JST\n- 取得結果: 失敗（HTTP 429）\n- 値の取得時刻: 2026-12-18 22:34:08 JST（018 の心拍から 000 が代行記録）\n- 5時間枠: 77%（リセット 2026-12-18 23:59:59 JST）\n- 週間全体: 69%（リセット 2026-12-25 10:00:00 JST）\n- 次に取得できる時刻: 2026-12-18 22:50:11 JST\n- 週間使用率: 69%\n- リセット日時: 2026-12-25 10:00:00 JST\n`);
  const parsed = parseUsageMd(file);
  assert.deepEqual({ week: parsed.weekPct, five: parsed.fiveHourPct, result: parsed.result }, { week: 69, five: 77, result: 'failed' });
  assert.equal(parsed.valueTakenAt, '2026-12-18 22:34:08 JST');
  assert.equal(parsed.weekResetAt, '2026-12-25 10:00:00 JST');
  assert.equal(parsed.fiveHourResetAt, '2026-12-18 23:59:59 JST');
  assert.equal(valueAgeMinutes(parsed.valueTakenAt, Date.UTC(2026, 11, 18, 13, 44, 8)), 10);
  fs.writeFileSync(file, '週間使用率: 12%\nリセット日時: 2026-12-20T00:00:00.000Z\n取得時刻: 2026-12-19T00:00:00.000Z\n');
  assert.equal(parseUsageMd(file).weekPct, 12);
});

test('hourly heartbeat adds normalized usage without changing existing fields', () => {
  const beat = JSON.parse(heartbeatLine({ now: 0, label: '011', account: 'seat@example.com', seatGuard: 'allowed', usage: {
    available: true, takenAt: '2026-12-19T00:00:00.000Z', fiveHour: { utilization: 12, resetsAt: 'five' }, sevenDay: { utilization: 9, resetsAt: 'week' },
  } }));
  assert.deepEqual(beat.usage, { fiveHour: 12, fiveHourResetsAt: 'five', sevenDay: 9, sevenDayResetsAt: 'week', takenAt: '2026-12-19T00:00:00.000Z', result: 'ok', reason: '' });
  assert.equal(beat.seatGuard, 'allowed');
  const failed = JSON.parse(heartbeatLine({ now: 0, label: '011', account: '', usage: { available: false, reason: 'HTTP 429 secret=abc' } }));
  assert.equal(failed.usage.result, 'failed');
  assert.match(failed.usage.reason, /HTTP 429/);
});

test('Drive desktop env path wins and usage freshness compares value timestamps', t => {
  const dir = fixture(t), previous = process.env.GBREPORTS_DESKTOP_DIR;
  process.env.GBREPORTS_DESKTOP_DIR = dir;
  t.after(() => previous == null ? delete process.env.GBREPORTS_DESKTOP_DIR : process.env.GBREPORTS_DESKTOP_DIR = previous);
  assert.equal(findGbReportsDesktopDir(), path.resolve(dir));
  assert.equal(isUsageNewer({ valueTakenAt: '2026-12-19 01:00:00 JST' }, { valueTakenAt: '2026-12-19 00:59:59 JST' }), true);
});

test('publishFleetHeartbeatRows accepts injected exec and keeps requested row count', t => {
  const home = fixture(t), dir = path.join(home, '.claude', 'fleet-heartbeat-repo');
  fs.mkdirSync(path.join(dir, '.git', 'refs', 'heads'), { recursive: true });
  const calls = [];
  const result = publishFleetHeartbeatRows({ home, repo: home, relative: 'usage-beats/011.jsonl', rows: ['{"v":1,"at":"a"}', '{"v":1,"at":"b"}'], keep: 1,
    exec: (_cmd, args) => {
      calls.push(args);
      if (args.includes('branch')) return 'fleet-heartbeat';
      if (args.includes('diff') && args.includes('--quiet')) throw Object.assign(new Error('changed'), { status: 1 });
      return '';
    },
  });
  assert.equal(result.pushed, true);
  assert.equal(fs.readFileSync(path.join(dir, 'usage-beats', '011.jsonl'), 'utf8').trim(), '{"v":1,"at":"b"}');
  assert.ok(calls.some(args => args.includes('push')));
});

test('24 hour self-install is idempotent and failed registration does not write state', t => {
  const home = fixture(t), calls = [], now = Date.UTC(2026, 11, 19);
  assert.equal(ensureUsageBeatInstalled({ home, platform: 'win32', now, run: (...args) => calls.push(args) }).status, 'ok');
  assert.equal(ensureUsageBeatInstalled({ home, platform: 'win32', now: now + 1_000, run: () => assert.fail() }).status, 'skip');
  assert.equal(calls.length, 1);
  const other = fixture(t);
  assert.equal(ensureUsageBeatInstalled({ home: other, platform: 'win32', now, run: () => { throw new Error('denied'); } }).status, 'error');
  assert.equal(fs.existsSync(path.join(other, '.claude', 'usage-beat-self-install.json')), false);
});
