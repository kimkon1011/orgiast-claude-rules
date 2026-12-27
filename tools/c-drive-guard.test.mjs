import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { folderSize, install, level, runGuard } from './c-drive-guard.mjs';
import { GiB } from './lib/disk-space.mjs';

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-test-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const messages = [], scans = [];
  const file = path.join(home, '.claude/c-drive-guard/history.jsonl');
  const run = (hour, gb, overrides = {}) => runGuard({
    home, now: Date.UTC(2026, 11, 24) + hour * 3600000, readFree: () => gb * GiB,
    scan: () => { scans.push(hour); return { '~/wt': (1 + hour) * GiB }; },
    notify: body => messages.push(body), ...overrides,
  });
  return { home, file, run, messages, scans };
}

test('strict thresholds, daily scan, 24-hour change and folder delta', t => {
  const { run, messages, scans } = fixture(t);
  assert.equal(level(15 * GiB - 1), 'low');
  assert.equal(level(5 * GiB - 1), 'critical');
  assert.equal(run(0, 15).level, 'ok');
  run(1, 16);
  run(24, 16);
  assert.deepEqual(scans, [0, 24]);
  assert.equal(run(25, 5).level, 'low');
  assert.match(messages[0], /空き 5.00 GB（24時間前比 -11.00 GB）/);
  assert.match(messages[0], /~\/wt　26.00 GB（\+1.00 GB）/);
  run(48, 10);
  run(49, 10);
  assert.deepEqual(scans, [0, 24, 25, 49]);
  assert.equal(messages.length, 2);
});

test('urgent escalation, per-level cooldowns and retries after failed escalation', t => {
  const { run, messages, scans, file } = fixture(t);
  run(0, 8);
  run(1, 4);
  run(6, 3);
  run(7, 3);
  run(8, 9);
  assert.deepEqual(scans, [0, 1, 7]);
  assert.throws(() => run(9, 4, { notify: () => false }), /registration failed/);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8').trim().split('\n').at(-1)).sent, undefined);
  run(10, 4);
  assert.equal(messages.length, 4);
  assert.deepEqual(scans, [0, 1, 7, 9, 10]);
});

test('dry run has no side effects and a thrown inbox error does not suppress retry', t => {
  const { run, file, messages } = fixture(t);
  assert.match(run(0, 7, { dryRun: true }), /空き 7.00 GB/);
  assert.equal(fs.existsSync(file), false);
  assert.equal(messages.length, 0);
  assert.throws(() => run(1, 7, { notify: () => { throw new Error('timeout'); } }), /timeout/);
  assert.equal(run(2, 7).sent, true);
  assert.equal(messages.length, 1);
});

test('skip nested junctions, link roots and linked ancestors', t => {
  const { home } = fixture(t);
  const dir = path.join(home, 'scan'), other = path.join(home, 'outside');
  fs.mkdirSync(dir);
  fs.mkdirSync(path.join(other, 'nested'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'small'), 'abc');
  fs.writeFileSync(path.join(other, 'nested/big'), '123456');
  const link = path.join(dir, 'link');
  fs.symlinkSync(other, link, 'junction');
  assert.equal(folderSize(dir), 3);
  assert.equal(folderSize(link), null);
  assert.equal(folderSize(path.join(link, 'nested')), null);
});

test('installer passes a single hidden hourly task action with quoted script path', () => {
  const script = path.resolve('test path/guard.mjs');
  install(script, (exe, args) => {
    assert.equal(exe, 'schtasks.exe');
    for (const value of ['OrgiastCDriveGuard', 'HOURLY', 'LIMITED']) assert.ok(args.includes(value));
    const action = args[args.indexOf('/TR') + 1];
    assert.match(action, /^wscript\.exe \/\/nologo ".*run-hidden\.vbs"/);
    assert.ok(action.endsWith('"' + script + '"'));
  });
});
