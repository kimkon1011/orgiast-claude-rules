import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { encodeProjectDir, lastHeartbeatMs, staleGuard } from './order-run-stale.mjs';

function fixture(t, age = 120) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'order-stale-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  t.mock.method(os, 'homedir', () => home);
  const caseDir = path.join(home, 'gb-reports', 'order-000-x');
  const projectsDir = path.join(home, 'projects');
  const project = path.join(projectsDir, encodeProjectDir(caseDir));
  const now = Math.floor(Date.now() / 1000) * 1000;
  function touch(dir, name, minutes = 0) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, name === 'PID.txt' ? '123\n' : '');
    const date = new Date(now - minutes * 60000);
    fs.utimesSync(file, date, date);
  }
  touch(caseDir, 'PID.txt', age);
  touch(caseDir, 'LAUNCH.lock', age);
  const logs = [];
  const run = () => staleGuard({ caseDir, projectsDir, id: 'x', pc: '000', now, minutes: 90, log: line => logs.push(line) });
  const marker = path.join(caseDir, 'STALE-RELEASED.json');
  const lines = () => fs.readFileSync(path.join(home, 'gb-reports', 'stale-release-000.log'), 'utf8').trim().split('\n');
  return { run, touch, caseDir, projectsDir, project, logs, marker, lines, now };
}

test('stale launch releases once and records PID and timestamps', t => {
  const f = fixture(t);
  f.touch(f.caseDir, 'prompt.txt');
  f.touch(f.caseDir, 'LAUNCH-BREAKAWAY.txt');
  assert.equal(f.run().released, true);
  const record = JSON.parse(fs.readFileSync(f.marker, 'utf8'));
  assert.equal(record.pid, '123');
  assert.equal(record.launchedAt, new Date(f.now - 7200000).toISOString());
  assert.equal(record.lastHeartbeatAt, record.launchedAt);
  assert.match(f.logs[0], /^stale-release: /);
  const again = f.run();
  assert.equal(again.released, true);
  assert.equal(again.reason, 'already-released');
  assert.equal(f.lines().length, 1);
  assert.equal(f.logs.length, 1);
  const later = new Date(Date.now() + 10000);
  fs.utimesSync(path.join(f.caseDir, 'PID.txt'), later, later);
  assert.equal(f.run().released, false);
});

test('recent project jsonl keeps the run active', t => {
  assert.equal(encodeProjectDir(String.raw`C:\Users\uers\gb-reports\order-000-x`), 'C--Users-uers-gb-reports-order-000-x');
  const f = fixture(t);
  f.touch(f.project, 'session.jsonl');
  assert.equal(f.run().released, false);
  assert.equal(fs.existsSync(f.marker), false);
});

test('heartbeat scan includes one subdirectory and ignores deeper files', t => {
  const f = fixture(t);
  f.touch(f.project, 'session/child/deep.jsonl');
  f.touch(f.project, 'session/other.txt');
  f.touch(f.caseDir, 'a/b/deep.txt');
  assert.equal(lastHeartbeatMs(f), 0);
  f.touch(f.caseDir, 'a/progress.txt', 5);
  assert.equal(lastHeartbeatMs(f), f.now - 300000);
  f.touch(f.project, 'session/chat.jsonl');
  assert.equal(lastHeartbeatMs(f), f.now);
});

for (const name of ['DONE.txt', 'EXIT.txt']) {
  test(name + ' takes precedence', t => {
    const f = fixture(t);
    f.touch(f.caseDir, name);
    const result = f.run();
    assert.equal(result.released, false);
    assert.equal(result.reason, 'finished');
  });
}

test('ten-minute launch stays active', t => {
  assert.equal(fixture(t, 10).run().released, false);
});

test('release threshold includes exactly 90 minutes', t => {
  assert.equal(fixture(t, 90).run().released, true);
});
