import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { decideProbe, recordProbeResult, probeDailyCap, probeShareMin } from './health-probe-budget.mjs';
const now = Date.parse('2026-12-14T14:59:00Z');
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-budget-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { file: path.join(dir, 'budget.json'), now, env: {}, provider: 'groq' };
}
test('defaults and invalid overrides remain bounded', () => {
  assert.equal(probeDailyCap({}), 100);
  assert.equal(probeShareMin({}), 120);
  assert.equal(probeDailyCap({ ORGIAST_HEALTH_PROBE_DAILY_CAP: 'oops' }), 100);
});
test('101st reservation is refused at the default cap of 100', t => {
  const o = fixture(t);
  for (let i = 0; i < 100; i++) assert.deepEqual(decideProbe(o), { action: 'probe' });
  assert.deepEqual(decideProbe(o), { action: 'refuse', cap: 100, used: 100 });
  assert.equal(JSON.parse(fs.readFileSync(o.file)).refused, 1);
});
test('JST day rollover resets counters and retains last results', t => {
  const o = fixture(t);
  decideProbe(o);
  recordProbeResult({ ...o, ok: true, text: 'PONG' });
  decideProbe(o);
  decideProbe({ ...o, env: { ORGIAST_HEALTH_PROBE_CYCLE: '1', ORGIAST_HEALTH_PROBE_DAILY_CAP: '1' } });
  const next = { ...o, now: now + 60000 };
  assert.equal(decideProbe(next).action, 'share');
  const state = JSON.parse(fs.readFileSync(o.file));
  assert.equal(state.day, '20261215');
  assert.deepEqual([state.count, state.shared, state.refused], [0, 1, 0]);
  assert.equal(state.last.groq.at, now);
});
test('cycle bypasses sharing but obeys daily cap', t => {
  const o = fixture(t);
  recordProbeResult({ ...o, ok: true, text: 'PONG' });
  const cycle = { ...o, env: { ORGIAST_HEALTH_PROBE_CYCLE: '1', ORGIAST_HEALTH_PROBE_DAILY_CAP: '1' } };
  assert.equal(decideProbe(cycle).action, 'probe');
  assert.equal(decideProbe(cycle).action, 'refuse');
  assert.equal(decideProbe({ ...o, env: { ORGIAST_HEALTH_PROBE_DAILY_CAP: '1' } }).action, 'share');
});
test('sharing failures does not slide last.at; expiry triggers a real reservation', t => {
  const o = fixture(t);
  recordProbeResult({ ...o, ok: false, text: 'x'.repeat(201), error: 'e'.repeat(201) });
  for (let i = 1; i <= 3; i++) {
    const d = decideProbe({ ...o, now: now + i * 60000 });
    assert.equal(d.last.at, now);
    assert.equal(d.last.ok, false);
    assert.equal(d.last.text.length, 200);
    assert.equal(d.last.error.length, 200);
  }
  assert.equal(decideProbe({ ...o, now: now + 120 * 60000 }).action, 'probe');
});
test('cap zero disables the daily ceiling', t => {
  const o = { ...fixture(t), env: { ORGIAST_HEALTH_PROBE_DAILY_CAP: '0' } };
  for (let i = 0; i < 101; i++) assert.equal(decideProbe(o).action, 'probe');
  assert.equal(JSON.parse(fs.readFileSync(o.file)).count, 101);
});
test('parallel processes cannot overbook the shared daily cap', async t => {
  const o = fixture(t), script = path.join(path.dirname(o.file), 'reserve.mjs');
  fs.writeFileSync(script, `import { decideProbe } from ${JSON.stringify(new URL('./health-probe-budget.mjs', import.meta.url).href)};\nfor (let i=0;i<10;i++) decideProbe(${JSON.stringify({ ...o, env: { ORGIAST_HEALTH_PROBE_DAILY_CAP: '15' } })});`);
  await Promise.all(Array.from({ length: 4 }, () => promisify(execFile)(process.execPath, [script])));
  const state = JSON.parse(fs.readFileSync(o.file));
  assert.deepEqual([state.count, state.refused], [15, 25]);
});
for (const [method, code] of [['mkdirSync', 'EPERM'], ['statSync', 'EACCES'], ['mkdirSync', 'EBUSY']]) {
  test(`transient ${code} during lock ${method} does not bypass the cap`, t => {
    const o = { ...fixture(t), env: { ORGIAST_HEALTH_PROBE_DAILY_CAP: '1' } };
    assert.deepEqual(decideProbe(o), { action: 'probe' });
    const lock = `${o.file}.lock`, original = fs[method];
    if (method === 'statSync') fs.mkdirSync(lock);
    let injected = false;
    t.mock.method(fs, method, (file, ...args) => {
      if (file === lock && !injected) {
        injected = true;
        if (method === 'statSync') fs.rmdirSync(lock); // concurrent owner released it
        throw Object.assign(new Error(code), { code });
      }
      return original(file, ...args);
    });
    assert.deepEqual(decideProbe(o), { action: 'refuse', cap: 1, used: 1 });
    assert.ok(injected);
    assert.equal(JSON.parse(fs.readFileSync(o.file)).refused, 1);
  });
}
test('transient EPERM during renameSync still records the reservation', t => {
  const o = fixture(t);
  const rename = t.mock.method(fs, 'renameSync', () => {
    throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
  }, { times: 1 });
  assert.deepEqual(decideProbe(o), { action: 'probe' });
  assert.equal(rename.mock.callCount(), 1);
  assert.equal(JSON.parse(fs.readFileSync(o.file)).count, 1);
});
test('transient EBUSY during lock release preserves the decision and removes the lock', t => {
  const o = fixture(t);
  const remove = t.mock.method(fs, 'rmSync', () => {
    throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
  }, { times: 1 });
  assert.deepEqual(decideProbe(o), { action: 'probe' });
  assert.equal(remove.mock.callCount(), 1);
  assert.equal(fs.existsSync(`${o.file}.lock`), false);
});
test('stale lock older than 30 seconds is removed and reservation succeeds', t => {
  const o = fixture(t), lock = `${o.file}.lock`;
  fs.mkdirSync(lock, { recursive: true });
  const old = new Date(Date.now() - 40000);
  fs.utimesSync(lock, old, old);
  assert.deepEqual(decideProbe(o), { action: 'probe' });
  assert.equal(fs.existsSync(lock), false);
});
test('fresh lock failure is fail-open and returns a real probe decision', t => {
  const o = fixture(t), lock = `${o.file}.lock`;
  fs.mkdirSync(lock, { recursive: true });
  assert.deepEqual(decideProbe({ ...o, lockTimeoutMs: 20 }), { action: 'probe', lockError: true });
  assert.equal(fs.existsSync(o.file), false);
});
