import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { reconnect, pendingPath } from './lib/rc-sessions.mjs';

const now = Date.parse('2027-01-02T00:00:00Z');
const A = 'aaaaaaaa-0000-4000-8000-000000000001', B = 'bbbbbbbb-0000-4000-8000-000000000002';

function fixture(t, rows) {
  const home = fs.mkdtempSync(path.join(tmpdir(), 'rc-test-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const launches = [];
  const file = pendingPath(home);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const pending = [];
  for (const id of rows) {
    pending.push({ id, rcId: 'cse_' + id.slice(0, 8), cwd: home, title: '試験', disconnectedSince: new Date(now - 60000).toISOString(), createdAt: new Date(now - 60000).toISOString() });
    fs.mkdirSync(path.join(home, '.claude', 'jobs', id.slice(0, 8)), { recursive: true });
  }
  fs.writeFileSync(file, JSON.stringify(pending));
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  const job = (id, state) => {
    const stateStr = typeof state === 'string' ? state : JSON.stringify(state);
    fs.writeFileSync(path.join(home, '.claude', 'jobs', id.slice(0, 8), 'state.json'), stateStr);
  };
  const run = async (at = now) => {
    const start = async (_, args) => { launches.push(args); return { once() {}, exitCode: 0, signalCode: null, killed: false, kill() {} }; };
    const files = async () => launches.map(args => ({ sessionId: args[2], startedAt: at, bridgeSessionId: 'cse_' + args[2].slice(0, 8), cwd: home }));
    const api = async () => rows.map(id => ({ id: 'cse_' + id.slice(0, 8), status: 'idle', title: '試験', connection_status: launches.some(a => a[2] === id) ? 'connected' : 'disconnected' }));
    return reconnect({ home, now: at, end: Date.now() + 60000, env: {}, start, api, files, processes: async () => new Set(), sleep: async () => {} });
  };
  return { home, launches, read, job, run };
}

const saved = (id, at) => ({ sessionId: id, respawnFlags: ['--remote-control', '--model', 'opus'], lastTerminalAt: new Date(at).toISOString() });

test('再接続の引数: 記録とフラグがある会話', async (t) => {
  const f = fixture(t, [A]);
  f.job(A, saved(A, now - 60000));
  await f.run();
  assert.deepEqual(f.launches, [['--bg', '--resume', A]]);
  const data = f.read();
  assert.equal(data[0].result, 'fixed');
  assert.equal(data[0].resumedAs, A);
});

test('再接続の引数: 4通りの異常系ループ', async (t) => {
  for (const desc of ['記録なし', 'フラグが空', 'JSONが壊れている', 'sessionIdが別']) {
    const f = fixture(t, [A]);
    if (desc === '記録なし') { /* no state.json */ }
    else if (desc === 'フラグが空') f.job(A, JSON.stringify({ sessionId: A, respawnFlags: [] }));
    else if (desc === 'JSONが壊れている') f.job(A, '{');
    else if (desc === 'sessionIdが別') f.job(A, JSON.stringify({ sessionId: B, respawnFlags: ['--remote-control'] }));
    await f.run();
    assert.deepEqual(f.launches, [['--bg', '--resume', A, '--remote-control']]);
    assert.equal(f.read()[0].result, 'fixed');
  }
});

test('再接続の引数: Aが直近・Bを先に再開', async (t) => {
  const f = fixture(t, [A, B]);
  f.job(A, saved(A, now - 5000));
  const before = f.read();
  const r1 = await f.run();
  assert.deepEqual(f.launches, [['--bg', '--resume', B, '--remote-control']]);
  assert.equal(r1.running, 1);
  assert.deepEqual(f.read()[0], before[0]);
  assert.equal(f.read()[1].result, 'fixed');
  await f.run(now + 20000);
  assert.deepEqual(f.launches[1], ['--bg', '--resume', A]);
  assert.equal(f.read()[0].result, 'fixed');
});

test('再接続の引数: lastTerminalAtが不明でも再開', async (t) => {
  const f = fixture(t, [A]);
  f.job(A, JSON.stringify({ ...saved(A, now), lastTerminalAt: '不明' }));
  await f.run();
  assert.deepEqual(f.launches, [['--bg', '--resume', A]]);
  assert.equal(f.read()[0].result, 'fixed');
});
