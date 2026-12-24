import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import vm from 'node:vm';
import { CHECK_LIMIT, claimCheck, checkChild } from './followup-check.mjs';

function scenario(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'followup-check-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const rows = [{ pid: 12, start: '9', check: true }, { pid: 13, start: '10', parent: 12 },
    { pid: 14, start: '11', parent: 13 }, { pid: 15, start: '12', check: true }];
  const stopped = [];
  const snapshot = () => rows.filter(r => !stopped.includes(r.pid));
  const claim = (pid, time) => claimCheck(home, { snapshot, pid, now: () => time,
    exists: id => snapshot().some(r => r.pid === id), kill: id => stopped.push(id) });
  return { claim, stopped, rows };
}

test('running check skips, expired verified check and its children stop before takeover', async t => {
  const { claim, stopped } = scenario(t);
  const release = await claim(12, 0);
  assert.equal(await claim(15, CHECK_LIMIT - 1), null);
  assert.deepEqual(stopped, []);
  const next = await claim(15, CHECK_LIMIT);
  assert.deepEqual(stopped, [12, 13, 14]);
  release();
  assert.equal(await claim(15, CHECK_LIMIT + 1), null);
  next();
});

test('PID reuse never terminates a different process', async t => {
  const { claim, rows, stopped } = scenario(t);
  await claim(12, 0);
  rows[0].start = '100';
  const next = await claim(15, CHECK_LIMIT);
  assert.deepEqual(stopped, []);
  next();
});

test('a dead owner does not delay the next run', async t => {
  const { claim, stopped } = scenario(t);
  await claim(12, 0);
  stopped.push(12);
  const next = await claim(15, 1);
  assert.deepEqual(stopped, [12]);
  next();
});

test('abort stops a fake child and grandchild, excluding a reused PID', async () => {
  const controller = new AbortController();
  const killed = [];
  const rows = [{ pid: 21, parent: process.pid, start: '1' }, { pid: 22, parent: 21, start: '2' },
    { pid: 23, parent: 21, start: '2' }];
  const run = checkChild(controller.signal, {
    execute: (_file, _args, _opts, done) => ({ pid: 21, kill() {
      killed.push(21);
      rows[2] = { ...rows[2], start: '3' };
      done(new Error('killed'));
    } }),
    snapshot: () => rows.slice(), kill: id => killed.push(id),
  });
  const pending = run('fake', [], { timeout: 60000 });
  controller.abort();
  await assert.rejects(pending, /abort/i);
  assert.deepEqual(killed, [21, 22]);
});

test('Windows process inventory recognizes quoted tasks without emitting arguments', () => {
  const output = [];
  const lines = ['"C:\\Program Files\\node.exe" "C:\\a b\\followup-ledger.mjs" "check"',
    'node.exe tools/followup-ledger.mjs run --json', 'node.exe a.mjs followup-ledger.mjs check',
    'node.exe tools/followup-ledger.mjs add'];
  vm.runInNewContext(fs.readFileSync(new URL('./followup-processes.js', import.meta.url), 'utf8'), {
    WScript: { Echo: line => output.push(line) },
    GetObject: () => ({ ExecQuery: () => lines }),
    Enumerator: function (rows) {
      let index = 0;
      this.atEnd = () => index === rows.length;
      this.moveNext = () => index++;
      this.item = () => ({ ProcessId: 100 + index, ParentProcessId: 1, Name: 'node.exe', CreationDate: 'start', CommandLine: rows[index] });
    },
  });
  assert.deepEqual(output, ['100 1 start 1', '101 1 start 1', '102 1 start 0', '103 1 start 0']);
});
