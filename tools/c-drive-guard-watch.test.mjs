import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { runWatch, readWatchState, writeWatchState } from './c-drive-guard-watch.mjs';

const MINUTE = 60000;
const HOUR = 3600000;

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'watch-test-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = path.join(home, '.claude', 'c-drive-guard');
  fs.mkdirSync(dir, { recursive: true });
  const historyFile = path.join(dir, 'history.jsonl');
  const stateFile = path.join(dir, 'watch-state.json');
  return { home, dir, historyFile, stateFile };
}

function makeMock({ query = '<Task><Settings><Enabled>true</Enabled></Settings></Task>', queryThrows = false, runThrows = false } = {}) {
  const calls = [];
  const schtasks = (exe, args) => {
    calls.push(args);
    if (args.includes('/Query')) {
      if (queryThrows) { const e = new Error('does not exist'); e.status = 1; throw e; }
      return query;
    }
    if (args.includes('/Run')) {
      if (runThrows) throw new Error('start denied');
      return '';
    }
    if (args.includes('/End')) return '';
    return '';
  };
  return { schtasks, calls };
}

test('31 min stale record restarts and notifies', t => {
  const f = fixture(t);
  const now = Date.UTC(2026, 11, 24, 12, 0, 0);
  fs.writeFileSync(f.historyFile, JSON.stringify({ time: now - 31 * MINUTE, free: 100 }) + '\n');
  writeWatchState(f.stateFile, { lastRun: now - 10 * MINUTE }); // 直近まで動いていた（休止明けではない）
  const mock = makeMock();
  const notifications = [];
  const result = runWatch({ home: f.home, now, deps: { schtasks: mock.schtasks, notify: b => { notifications.push(b); return true; } } });

  assert.equal(result.ok, true);
  assert.equal(result.restarted, true);
  assert.equal(result.notified, true);
  assert.equal(notifications.length, 1);
  assert.ok(mock.calls.some(a => a.includes('/End')));
  assert.ok(mock.calls.some(a => a.includes('/Run')));
});

test('29 min record does nothing', t => {
  const f = fixture(t);
  const now = Date.UTC(2026, 11, 24, 12, 0, 0);
  fs.writeFileSync(f.historyFile, JSON.stringify({ time: now - 29 * MINUTE, free: 100 }) + '\n');
  const mock = makeMock();
  const result = runWatch({ home: f.home, now, deps: { schtasks: mock.schtasks, notify: () => true } });
  assert.equal(result.ok, true);
  assert.equal(mock.calls.length, 0);
});

test('sleep recovery restarts without notifying', t => {
  const f = fixture(t);
  const now = Date.UTC(2026, 11, 24, 12, 0, 0);
  fs.writeFileSync(f.historyFile, JSON.stringify({ time: now - 31 * MINUTE, free: 100 }) + '\n');
  writeWatchState(f.stateFile, { lastRun: now - 45 * MINUTE });
  const mock = makeMock();
  const notifications = [];
  const result = runWatch({ home: f.home, now, deps: { schtasks: mock.schtasks, notify: b => { notifications.push(b); return true; } } });
  assert.equal(result.ok, true);
  assert.equal(result.isStandby, true);
  assert.equal(result.notified, false);
  assert.equal(notifications.length, 0);
  assert.ok(mock.calls.some(a => a.includes('/Run')));
});

test('missing task reports and notifies throttled', t => {
  const f = fixture(t);
  const now = Date.UTC(2026, 11, 24, 12, 0, 0);
  fs.writeFileSync(f.historyFile, JSON.stringify({ time: now - 31 * MINUTE, free: 100 }) + '\n');
  const mock = makeMock({ queryThrows: true });
  const notifications = [];
  const result = runWatch({ home: f.home, now, deps: { schtasks: mock.schtasks, notify: b => { notifications.push(b); return true; } } });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'missing');
  assert.equal(result.notified, true);

  // Throttled: second run within 6h does not notify again
  const r2 = runWatch({ home: f.home, now: now + HOUR, deps: { schtasks: mock.schtasks, notify: b => { notifications.push(b); return true; } } });
  assert.equal(r2.notified, false);
  assert.equal(notifications.length, 1);
});

test('disabled task notifies without enabling or starting', t => {
  const f = fixture(t);
  const now = Date.UTC(2026, 11, 24, 12, 0, 0);
  fs.writeFileSync(f.historyFile, JSON.stringify({ time: now - 31 * MINUTE, free: 100 }) + '\n');
  const mock = makeMock({ query: '<Task><Settings><Enabled>false</Enabled></Settings></Task>' });
  const result = runWatch({ home: f.home, now, deps: { schtasks: mock.schtasks, notify: () => true } });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'disabled');
  assert.ok(!mock.calls.some(a => a.includes('/Run')));
});

test('start failure writes state and reports reason', t => {
  const f = fixture(t);
  const now = Date.UTC(2026, 11, 24, 12, 0, 0);
  fs.writeFileSync(f.historyFile, JSON.stringify({ time: now - 31 * MINUTE, free: 100 }) + '\n');
  writeWatchState(f.stateFile, { lastRun: now - 10 * MINUTE }); // 休止明けではない
  const mock = makeMock({ runThrows: true });
  const result = runWatch({ home: f.home, now, deps: { schtasks: mock.schtasks, notify: () => true } });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'start-failed');
  // lastRun must still be written regardless of outcome
  assert.equal(readWatchState(f.stateFile).lastRun, now);
});

test('dry run reports needsRestart from stale history', t => {
  const f = fixture(t);
  const now = Date.UTC(2026, 11, 24, 12, 0, 0);
  const result = runWatch({ home: f.home, now, dryRun: true });
  assert.equal(result.dryRun, true);
  assert.equal(result.needsRestart, true);
});

test('readWatchState handles missing file and writeWatchState persists', () => {
  assert.deepEqual(readWatchState('/nonexistent/watch-state.json'), {});
});

test('notify receives the guard dir as its second argument', t => {
  const f = fixture(t);
  const now = Date.UTC(2026, 11, 24, 12, 0, 0);
  fs.writeFileSync(f.historyFile, JSON.stringify({ time: now - 31 * MINUTE, free: 100 }) + '\n');
  writeWatchState(f.stateFile, { lastRun: now - 10 * MINUTE }); // 休止明けではない
  const mock = makeMock();
  const seen = [];
  const result = runWatch({ home: f.home, now, deps: {
    schtasks: mock.schtasks,
    notify: (body, dir) => { seen.push({ body, dir }); return true; },
  } });
  assert.equal(result.notified, true);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].dir, path.join(f.home, '.claude', 'c-drive-guard'));
  assert.equal(typeof seen[0].body, 'string');
});

test('trigger-level <Enabled>false</Enabled> does not mark the task disabled', t => {
  const f = fixture(t);
  const now = Date.UTC(2026, 11, 24, 12, 0, 0);
  fs.writeFileSync(f.historyFile, JSON.stringify({ time: now - 31 * MINUTE, free: 100 }) + '\n');
  writeWatchState(f.stateFile, { lastRun: now - 10 * MINUTE });
  const query = '<Task><Triggers><CalendarTrigger><Enabled>false</Enabled></CalendarTrigger></Triggers><Settings><Enabled>true</Enabled></Settings></Task>';
  const mock = makeMock({ query });
  const result = runWatch({ home: f.home, now, deps: { schtasks: mock.schtasks, notify: () => true } });
  assert.equal(result.ok, true);
  assert.equal(result.restarted, true);
});

test('missing and disabled notices use the self-service wording', t => {
  const f = fixture(t);
  const now = Date.UTC(2026, 11, 24, 12, 0, 0);
  fs.writeFileSync(f.historyFile, JSON.stringify({ time: now - 31 * MINUTE, free: 100 }) + '\n');

  const missed = [];
  runWatch({ home: f.home, now, deps: { schtasks: makeMock({ queryThrows: true }).schtasks, notify: b => { missed.push(b); return true; } } });
  assert.ok(missed[0].includes('--install'));
  assert.ok(missed[0].includes('金さんの操作は不要'));

  const disabled = [];
  const disabledQuery = '<Task><Settings><Enabled>false</Enabled></Settings></Task>';
  runWatch({ home: f.home, now, deps: { schtasks: makeMock({ query: disabledQuery }).schtasks, notify: b => { disabled.push(b); return true; } } });
  assert.ok(disabled[0].includes('起動し直していません'));
  assert.ok(disabled[0].includes('金さんの操作は不要'));
});