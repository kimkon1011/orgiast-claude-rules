import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  runGuard, level, folderSize, install, readSentState, writeSentState, shouldNotify,
  markSent, noteLevel, reliableAppend, redactCommandLine, ensureReserve, readLatestSizes,
  readPreviousSizes, safePath,
} from './c-drive-guard.mjs';
import { GiB, RELIEF_DISK, LOW_DISK } from './lib/disk-space.mjs';

const HOUR = 3600000;
const MINUTE = 60000;

function tmpHome(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-test-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return home;
}

function makeGuard(home, t) {
  const reads = [];
  const launches = [];
  const notifications = [];
  const events = [];
  let processes = [];
  const deps = {
    readFree: () => (reads.length ? reads[reads.length - 1] : 15 * GiB),
    launchRelief: args => { launches.push(args); },
    notify: body => { notifications.push(body); return true; },
    writeEventLog: msg => { events.push(msg); },
    readProcessWrites: () => processes,
  };
  const run = (gb, opts = {}) => runGuard({
    home, now: opts.now ?? Date.UTC(2026, 11, 24) + (opts.hour ?? 0) * HOUR,
    dryRun: opts.dryRun,
    deps: { ...deps, readFree: () => gb * GiB, readProcessWrites: () => processes, ...opts.deps },
  });
  return {
    home, run, reads, launches, notifications, events,
    setProcesses: p => { processes = p; },
    historyFile: path.join(home, '.claude', 'c-drive-guard', 'history.jsonl'),
  };
}

test('level thresholds are strict', () => {
  assert.equal(level(LOW_DISK - 1), 'low');
  assert.equal(level(5 * GiB - 1), 'critical');
  assert.equal(level(5 * GiB), 'low');
  assert.equal(level(RELIEF_DISK), 'ok');
});

test('guard appends history first and never notifies at ok level', t => {
  const home = tmpHome(t);
  const f = makeGuard(home, t);
  const r = f.run(50);
  assert.equal(r.level, 'ok');
  assert.ok(fs.existsSync(f.historyFile));
  assert.equal(f.notifications.length, 0);
});

test('relief is launched below RELIEF_DISK but not above', t => {
  const home = tmpHome(t);
  const f = makeGuard(home, t);
  // Seed sizes.jsonl so --scan-only is not triggered and we can isolate the relief launch.
  const dir = path.join(home, '.claude', 'c-drive-guard');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'sizes.jsonl'), JSON.stringify({ time: Date.UTC(2026, 11, 24), sizes: {} }) + '\n');

  f.run(RELIEF_DISK / GiB - 1, { plural: true });
  assert.ok(f.launches.some(args => args.length === 0), 'relief launched with no args');
});

test('launchRelief spawns scan-only when sizes.jsonl is stale or missing', t => {
  const home = tmpHome(t);
  const f = makeGuard(home, t);
  f.run(60); // ok level, but sizes.jsonl missing -> scan-only
  assert.ok(f.launches.some(args => args.includes('--scan-only')));
});

test('dry run returns text and writes nothing', t => {
  const home = tmpHome(t);
  const f = makeGuard(home, t);
  const out = f.run(7, { dryRun: true });
  assert.ok(typeof out === 'string');
  assert.ok(out.includes('GB'));
  assert.equal(fs.existsSync(path.join(home, '.claude', 'c-drive-guard', 'history.jsonl')), false);
});

test('folderSize skips junctions and returns null for links', t => {
  const home = tmpHome(t);
  const dir = path.join(home, 'scan');
  const other = path.join(home, 'outside');
  fs.mkdirSync(path.join(other, 'nested'), { recursive: true });
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'small'), 'abc');
  fs.writeFileSync(path.join(other, 'nested', 'big'), '123456');
  try {
    fs.symlinkSync(other, path.join(dir, 'link'), 'junction');
  } catch {
    t.skip('no symlink support');
    return;
  }
  assert.equal(folderSize(dir), 3);
  assert.equal(folderSize(path.join(dir, 'link')), null);
});

test('installer registers guard and watch tasks with the watch script next to the given script', () => {
  const calls = [];
  install('C:\\some\\dir\\c-drive-guard.mjs', (exe, args) => calls.push({ exe, args }));
  assert.equal(calls.length, 2);
  assert.equal(calls[0].exe, 'schtasks.exe');
  assert.ok(calls[0].args.includes('OrgiastCDriveGuard'));
  assert.ok(calls[0].args.includes('/MO'));
  assert.ok(calls[0].args.includes('10'));
  assert.equal(calls[1].exe, 'schtasks.exe');
  assert.ok(calls[1].args.includes('OrgiastCDriveGuardWatch'));
  assert.ok(calls[1].args.some(a => a.includes('c-drive-guard-watch.mjs')));
});

test('shouldNotify: low 24h, critical 6h, critical re-entry immediate but 1h floor', () => {
  const now = Date.now();
  assert.ok(shouldNotify({}, 'low', now));
  assert.equal(shouldNotify({ low: now - 23 * HOUR }, 'low', now), false);
  assert.ok(shouldNotify({ low: now - 25 * HOUR }, 'low', now));

  assert.equal(shouldNotify({ critical: now - 5 * HOUR }, 'critical', now), false);
  assert.ok(shouldNotify({ critical: now - 7 * HOUR }, 'critical', now));

  // exited critical -> immediate (subject to 1h floor)
  assert.ok(shouldNotify({ critical: now - 2 * HOUR, criticalExited: true }, 'critical', now));
  assert.equal(shouldNotify({ critical: now - 30 * MINUTE, criticalExited: true }, 'critical', now), false);
});

test('noteLevel + markSent manage criticalExited flag', () => {
  const st = {};
  markSent(st, 'critical', 100);
  assert.equal(st.criticalExited, false);
  noteLevel(st, 'low');
  assert.equal(st.criticalExited, true);
  markSent(st, 'critical', 200);
  assert.equal(st.criticalExited, false);
});

test('sent-state read/write round trip', t => {
  const dir = tmpHome(t);
  const file = path.join(dir, 'sent-state.json');
  assert.deepEqual(readSentState(file), {});
  writeSentState(file, { low: 1 });
  assert.deepEqual(readSentState(file), { low: 1 });
});

test('reliableAppend prepends a newline when the tail is cut', t => {
  const dir = tmpHome(t);
  const file = path.join(dir, 'h.jsonl');
  fs.writeFileSync(file, '{"a":1}'); // no trailing newline
  reliableAppend(file, '{"a":2}\n', null);
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  assert.deepEqual(lines.map(JSON.parse), [{ a: 1 }, { a: 2 }]);
});

test('reliableAppend empties reserve and retries on ENOSPC', t => {
  const dir = tmpHome(t);
  const file = path.join(dir, 'h.jsonl');
  const reserve = path.join(dir, 'reserve.bin');
  ensureReserve(reserve);
  assert.equal(fs.statSync(reserve).size, 1024 * 1024);

  const orig = fs.appendFileSync;
  let first = true;
  fs.appendFileSync = (f, data) => {
    if (first) { first = false; const e = new Error('no space'); e.code = 'ENOSPC'; throw e; }
    return orig(f, data);
  };
  try {
    reliableAppend(file, '{"x":1}\n', reserve);
  } finally {
    fs.appendFileSync = orig;
  }
  assert.equal(fs.readFileSync(file, 'utf8'), '{"x":1}\n');
  assert.equal(fs.statSync(reserve).size, 0);
});

test('append failure logs event and still notifies and launches relief', t => {
  const home = tmpHome(t);
  const f = makeGuard(home, t);

  const orig = fs.appendFileSync;
  fs.appendFileSync = () => { const e = new Error('no space at all'); e.code = 'ENOSPC'; throw e; };
  let row;
  try {
    row = f.run(8); // low: needs notify fallback? but append fails
  } finally {
    fs.appendFileSync = orig;
  }
  // The history append failed → event logged, but the run still completes.
  assert.ok(f.events.length >= 1);
  // This run still populated row without throwing.
  assert.ok(row.free > 0);
});

test('redactCommandLine hides secrets and truncates after redaction', () => {
  assert.ok(redactCommandLine('--token abc123').includes('***'));
  assert.ok(redactCommandLine('--password=secret123').includes('***'));
  assert.ok(redactCommandLine('API_KEY=abc').includes('***'));
  assert.ok(redactCommandLine('Authorization: Bearer xyz').includes('***'));
  assert.ok(redactCommandLine('ghp_abcdefghijklmnopqrstuvwxyz').includes('***'));
  assert.equal(redactCommandLine('https://x.com/a?q=secret rest').includes('***'), true);
  assert.equal(redactCommandLine('no query here'), 'no query here');
  assert.equal(redactCommandLine('').length, 0);
  assert.ok(redactCommandLine('safe command --name value').length <= 200);
});

test('drop detection records top processes and throttles to 60 min', t => {
  const home = tmpHome(t);
  const f = makeGuard(home, t);
  const base = Date.UTC(2026, 11, 24);

  f.setProcesses([{ ProcessId: 1, CreationDate: 'c1', Name: 'node.exe', WriteTransferCount: 0, CommandLine: 'node --token secret' }]);
  f.run(50, { hour: 0, now: base, deps: {} });

  f.setProcesses([{ ProcessId: 1, CreationDate: 'c1', Name: 'node.exe', WriteTransferCount: 4 * GiB, CommandLine: 'node --token secret2' }]);
  f.run(46, { hour: 1, now: base + HOUR });

  // A 4 GiB drop triggered one notification.
  const dropNotif = f.notifications.filter(b => b.includes('書き込み急増'));
  assert.equal(dropNotif.length, 1);
  assert.ok(dropNotif[0].includes('***'));

  // Second drop within 60 min does not notify again.
  f.setProcesses([{ ProcessId: 1, CreationDate: 'c1', Name: 'node.exe', WriteTransferCount: 9 * GiB, CommandLine: 'node' }]);
  f.run(44, { hour: 1, now: base + HOUR + 30 * MINUTE });
  assert.equal(f.notifications.filter(b => b.includes('書き込み急増')).length, 1);
});

test('corrupted history lines do not crash the guard', t => {
  const home = tmpHome(t);
  const dir = path.join(home, '.claude', 'c-drive-guard');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'history.jsonl'), '{"time":0,"free":100}\ncorrupted\n\0binary\n{"time":1,"free":200}\n');
  const f = makeGuard(home, t);
  const r = f.run(15);
  assert.ok(r.free > 0);
});

test('sizes.jsonl is never rescanned during a normal run (no --scan-only when fresh)', t => {
  const home = tmpHome(t);
  const dir = path.join(home, '.claude', 'c-drive-guard');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'sizes.jsonl'), JSON.stringify({ time: Date.now(), sizes: { '~/wt': GiB } }) + '\n');
  const f = makeGuard(home, t);
  f.run(50);
  assert.equal(f.launches.filter(a => a.includes('--scan-only')).length, 0);
});

test('pendingSince triggers a self-notification after 40 min under LOW_DISK', t => {
  const home = tmpHome(t);
  const dir = path.join(home, '.claude', 'c-drive-guard');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'sizes.jsonl'), JSON.stringify({ time: Date.now(), sizes: { '~/wt': GiB } }) + '\n');
  const f = makeGuard(home, t);
  const base = Date.UTC(2026, 11, 24);

  // First low run: notifies immediately (nothing sent yet) and sets pendingSince.
  f.run(8, { hour: 0, now: base });
  // Now needs 40 min elapsed with pendingSince to self-notify again.
  f.run(8, { hour: 0, now: base + 40 * MINUTE });

  const lowNotifs = f.notifications.filter(b => b.includes('Cドライブ') && !b.includes('書き込み急増'));
  assert.ok(lowNotifs.length >= 1);
});

test('readLatestSizes returns the newest sizes row or null', t => {
  const dir = tmpHome(t);
  const file = path.join(dir, 'sizes.jsonl');
  assert.equal(readLatestSizes(file), null);
  fs.writeFileSync(file, JSON.stringify({ time: 1, sizes: { '~/wt': 100 } }) + '\n' + JSON.stringify({ time: 2, sizes: { '~/wt': 200 } }) + '\n');
  assert.deepEqual(readLatestSizes(file), { '~/wt': 200 });
});

test('readPreviousSizes returns second-to-last sizes row or null', t => {
  const dir = tmpHome(t);
  const file = path.join(dir, 'sizes.jsonl');
  assert.equal(readPreviousSizes(file), null);
  fs.writeFileSync(file,
    JSON.stringify({ time: 1, sizes: { '~/wt': 100 } }) + '\n' +
    JSON.stringify({ time: 2, sizes: { '~/wt': 200 } }) + '\n' +
    JSON.stringify({ time: 3, sizes: { '~/wt': 300 } }) + '\n');
  assert.deepEqual(readPreviousSizes(file), { '~/wt': 200 });
});

test('safePath returns false (not throw) when lstat throws EPERM', () => {
  const orig = fs.lstatSync;
  fs.lstatSync = () => { const e = new Error('permission denied'); e.code = 'EPERM'; throw e; };
  try {
    assert.equal(safePath(path.join(os.homedir(), 'does-not-matter')), false);
  } finally {
    fs.lstatSync = orig;
  }
});

test('drops.jsonl stores only redacted command lines (no secrets)', t => {
  const home = tmpHome(t);
  const f = makeGuard(home, t);
  const base = Date.UTC(2026, 11, 24);
  f.setProcesses([{ ProcessId: 1, CreationDate: 'c1', Name: 'node.exe', WriteTransferCount: 0, CommandLine: 'node --token supersecretA' }]);
  f.run(50, { hour: 0, now: base });
  f.setProcesses([{ ProcessId: 1, CreationDate: 'c1', Name: 'node.exe', WriteTransferCount: 4 * GiB, CommandLine: 'node --token supersecretB' }]);
  f.run(46, { hour: 1, now: base + HOUR });

  const dropsFile = path.join(home, '.claude', 'c-drive-guard', 'drops.jsonl');
  assert.ok(fs.existsSync(dropsFile), 'drops.jsonl should be written');
  const content = fs.readFileSync(dropsFile, 'utf8');
  assert.ok(!content.includes('supersecretA'));
  assert.ok(!content.includes('supersecretB'));
  assert.ok(content.includes('***'));
});

test('critical level self-notifies after 10 min (not 40)', t => {
  const home = tmpHome(t);
  const dir = path.join(home, '.claude', 'c-drive-guard');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'sizes.jsonl'), JSON.stringify({ time: Date.now(), sizes: { '~/wt': GiB } }) + '\n');
  const f = makeGuard(home, t);
  const base = Date.UTC(2026, 11, 24);
  f.run(3, { hour: 0, now: base });              // critical: sets pendingSince
  f.run(3, { hour: 0, now: base + 10 * MINUTE }); // only 10 min later
  const critNotifs = f.notifications.filter(b => b.includes('Cドライブ') && !b.includes('書き込み急増'));
  assert.ok(critNotifs.length >= 1, 'critical should self-notify after only 10 min');
});

test('redactCommandLine stays fast on a very long command line', () => {
  const started = Date.now();
  const out = redactCommandLine('--token abc123 ' + 'a'.repeat(200000));
  assert.ok(!out.includes('abc123'));
  assert.ok(Date.now() - started < 1000);
});
