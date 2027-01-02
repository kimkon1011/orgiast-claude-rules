import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { reopenLost, watchReopen } from './reopen-lost-sessions.mjs';

function fixture(t, { window = true, alive = false } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'reopen-pace-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const base = path.join(home, '.claude');
  const now = Date.now();
  const since = new Date(now - 600000).toISOString();
  fs.mkdirSync(path.join(base, 'projects', 'test'), { recursive: true });
  fs.writeFileSync(path.join(base, '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'mock' } }));
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ oauthAccount: { organizationUuid: 'mock' } }));
  fs.writeFileSync(path.join(base, 'projects', 'test', 'one.jsonl'), [
    { type: 'bridge-session', bridgeSessionId: 'cse_one' },
    { type: 'user', cwd: home, message: { content: 'resume this work' } },
  ].map(JSON.stringify).join('\n'));
  const calls = { agents: 0, launches: [] };
  const hold = (until = now + 3600000) => fs.writeFileSync(path.join(base, 'claude-pace-hold.json'), JSON.stringify({ hold: true, until: new Date(until).toISOString() }));
  const options = {
    base, since, until: new Date(now).toISOString(), now: () => now,
    claudeCli: 'claude.exe', codeCli: 'code.cmd', checkCpu: false, checkIdle: false,
    env: { COMPUTERNAME: 'TEST-PC', USERPROFILE: home, APPDATA: path.join(home, 'appdata') },
    cpusImpl: () => [{ times: { user: 0, nice: 0, sys: 0, idle: 100, irq: 0 } }],
    checkConcurrency: () => ({ ok: true, count: 0, limit: 100 }),
    fetchImpl: async url => ({ ok: true, json: async () => ({ data: url.includes('/events?')
      ? [{ event_type: 'system', payload: { reason: 'host_exit' }, created_at: since }]
      : [{ id: 'cse_one', status: 'active', connection_status: 'disconnected', last_event_at: since }] }) }),
    spawn: (_cmd, args) => {
      if (args[0] === 'agents') {
        calls.agents++;
        return { status: 0, stdout: JSON.stringify(alive ? [{ kind: 'interactive', sessionId: 'one' }] : []) };
      }
      const script = args.at(-1);
      if (script.startsWith('& ')) calls.launches.push(script);
      return { status: 0, stdout: script.includes('Get-Process Code') && script.includes('.Count') ? (window ? '1' : '0') : '' };
    },
    windowReady: () => true, wait: async () => {},
  };
  return { base, now, hold, calls, options };
}

for (const window of [true, false]) {
  test(`hold preserves inventory and skips ${window ? 'URI' : 'window'} launch without failure`, async t => {
    const f = fixture(t, { window });
    f.hold();
    const result = await reopenLost(f.options);
    assert.ok(f.calls.agents >= 2);
    assert.equal(result.aliveSource, 'agents');
    assert.equal(result.agentsError, null);
    assert.equal(result.skipped.pace, 1);
    assert.deepEqual(f.calls.launches, []);
    assert.deepEqual(result.reopened, []);
    assert.equal(result.error, undefined);
    assert.equal(result.failed, undefined);
    const record = JSON.parse(fs.readFileSync(path.join(f.base, 'pace-gate-skips.jsonl'), 'utf8'));
    assert.equal(record.detail, 'one');
  });
}

test('hold does not hide a live session from agents inventory', async t => {
  const f = fixture(t, { alive: true });
  f.hold();
  const result = await reopenLost(f.options);
  assert.equal(result.aliveSource, 'agents');
  assert.equal(result.skipped.alive, 1);
  assert.equal(result.candidates.length, 0);
  assert.deepEqual(f.calls.launches, []);
});

test('hold appearing while the window opens prevents URI dispatch', async t => {
  const f = fixture(t, { window: false });
  const result = await reopenLost({ ...f.options, windowReady: () => { f.hold(); return true; } });
  assert.equal(f.calls.launches.length, 1);
  assert.ok(!f.calls.launches[0].includes('--open-url'));
  assert.equal(result.skipped.pace, 1);
  assert.equal(result.reopened.length, 0);
  assert.equal(result.failed, undefined);
});

test('hold appearing during verification prevents extension retry, not inventory', async t => {
  const f = fixture(t);
  const result = await reopenLost({ ...f.options, wait: async ms => { if (ms === 90000) f.hold(); } });
  assert.equal(result.reopened.length, 1);
  assert.equal(result.skipped.pace, 1);
  assert.deepEqual(result.retriedViaExtension, []);
  assert.equal(result.extensionRetryFailed, undefined);
  assert.equal(result.agentsError, null);
  assert.ok(f.calls.agents >= 4);
  assert.equal(f.calls.launches.length, 1);
});

test('expired hold in the injected home permits launch and extension retry', async t => {
  const f = fixture(t);
  f.hold(f.now - 1);
  const result = await reopenLost(f.options);
  assert.equal(result.reopened.length, 1);
  assert.deepEqual(result.retriedViaExtension, ['one']);
  assert.equal(result.skipped.pace, undefined);
  assert.equal(f.calls.launches.length, 2);
});

test('000 は固定窓に向けて初回と拡張再試行の URI を各1回送る', async t => {
  const f = fixture(t);
  const { env } = f.options;
  env.COMPUTERNAME = '000KIMPC';
  const workspace = path.join(env.USERPROFILE, 'Downloads', 'CLAUDE.md配布', 'orgiast.code-workspace');
  fs.mkdirSync(path.dirname(workspace), { recursive: true });
  fs.writeFileSync(workspace, '{}');
  fs.writeFileSync(path.join(f.base, 'pinned-sessions.json'), JSON.stringify({ version: 1,
    sessions: [{ sessionId: 'one', cwd: env.USERPROFILE, title: '固定' }] }));
  const result = await reopenLost(f.options);
  assert.deepEqual(result.retriedViaExtension, ['one']);
  assert.equal(f.calls.launches.filter(script => script.includes('--open-url')).length, 2);
  assert.ok(f.calls.launches[0].includes(workspace));
  assert.ok(f.calls.launches.at(-2).includes(workspace));
});

test('dry run under hold queries inventory without writing skip records', async t => {
  const f = fixture(t);
  f.hold();
  const result = await reopenLost({ ...f.options, dryRun: true });
  assert.equal(result.candidates.length, 1);
  assert.equal(result.aliveSource, 'agents');
  assert.deepEqual(f.calls.launches, []);
  assert.equal(fs.existsSync(path.join(f.base, 'pace-gate-skips.jsonl')), false);
});

test('watch preserves its watermark while a launch is deferred by pace hold', async t => {
  const f = fixture(t);
  f.hold();
  const stateFile = path.join(f.base, 'reopen-lost-sessions-state.json');
  const before = JSON.stringify({ watermark: f.options.since });
  fs.writeFileSync(stateFile, before);
  const result = await watchReopen(f.options);
  assert.equal(result.skipped.pace, 1);
  assert.equal(result.error, undefined);
  assert.equal(fs.readFileSync(stateFile, 'utf8'), before);
});
