import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { saveSnapshot, restoreSnapshot, ensurePinned } from './reload-snapshot.mjs';
import { pidIsSessionProcess } from './lib/process-hygiene.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'reload-snap-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const base = path.join(root, '.claude');
  const sessionsDir = path.join(base, 'sessions');
  const projectsDir = path.join(base, 'projects', 'proj');
  fs.mkdirSync(sessionsDir, { recursive: true });
  fs.mkdirSync(projectsDir, { recursive: true });
  return { root, base, sessionsDir, projectsDir };
}

// Helper: write a session PID file (simulates live session)
function writePidFile(sessionsDir, pid, sessionId, opts = {}) {
  const data = {
    pid,
    sessionId,
    kind: 'interactive',
    startedAt: new Date().toISOString(),
    ...opts,
  };
  fs.writeFileSync(path.join(sessionsDir, `${pid}.json`), JSON.stringify(data));
}

// Helper: write a transcript with a bridge-session row and user content
function writeTranscript(projectsDir, id, cwd, opts = {}) {
  const rows = [
    { type: 'bridge-session', bridgeSessionId: `cse_${id}` },
    { type: 'user', cwd: cwd || 'C:\\work', message: { content: opts.content || 'hello' } },
  ];
  if (opts.extraRows) rows.push(...opts.extraRows);
  fs.writeFileSync(path.join(projectsDir, `${id}.jsonl`), rows.map(JSON.stringify).join('\n') + '\n');
}

// --- save tests ---

test('save: extracts live, unclosed, non-empty sessions', t => {
  const { base, sessionsDir, projectsDir } = fixture(t);
  const pid = process.pid; // our own process is alive
  writePidFile(sessionsDir, pid, 'cse_live-session');
  writeTranscript(projectsDir, 'cse_live-session', 'C:\\work');

  const snapFile = path.join(base, 'snap.json');
  const result = saveSnapshot(snapFile, { base });
  assert.equal(result.count, 1);
  const snap = JSON.parse(fs.readFileSync(snapFile, 'utf8'));
  assert.equal(snap.version, 1);
  assert.equal(snap.sessions.length, 1);
  assert.equal(snap.sessions[0].sessionId, 'cse_live-session');
  assert.equal(snap.sessions[0].cwd, 'C:\\work');
});

test('save: preserves Japanese and full-width characters in cwd', t => {
  const { base, sessionsDir, projectsDir } = fixture(t);
  writePidFile(sessionsDir, process.pid, 'cse-japanese-cwd');
  const cwd = 'C:\\Users\\uers\\Downloads\\CLAUDE.md配布\\全角フォルダー';
  writeTranscript(projectsDir, 'cse-japanese-cwd', cwd);

  const snapFile = path.join(base, 'snap.json');
  saveSnapshot(snapFile, { base });
  const snap = JSON.parse(fs.readFileSync(snapFile, 'utf8'));
  assert.equal(snap.sessions[0].cwd, cwd);
});

test('save: excludes closed sessions', t => {
  const { base, sessionsDir, projectsDir } = fixture(t);
  const pid = process.pid;
  writePidFile(sessionsDir, pid, 'cse_closed-session');
  writeTranscript(projectsDir, 'cse_closed-session', 'C:\\work');
  fs.writeFileSync(path.join(base, 'closed-sessions.json'), JSON.stringify({ ids: ['cse_closed-session'] }));

  const snapFile = path.join(base, 'snap.json');
  const result = saveSnapshot(snapFile, { base });
  assert.equal(result.count, 0);
});

test('save: excludes sessions without conversation', t => {
  const { base, sessionsDir, projectsDir } = fixture(t);
  const pid = process.pid;
  writePidFile(sessionsDir, pid, 'cse_empty-session');
  // Write transcript with only bridge-session, no user content
  fs.writeFileSync(path.join(projectsDir, 'cse_empty-session.jsonl'),
    JSON.stringify({ type: 'bridge-session', bridgeSessionId: 'cse_empty-session' }) + '\n');

  const snapFile = path.join(base, 'snap.json');
  const result = saveSnapshot(snapFile, { base });
  assert.equal(result.count, 0);
});

test('save: excludes sessions without cwd', t => {
  const { base, sessionsDir, projectsDir } = fixture(t);
  const pid = process.pid;
  writePidFile(sessionsDir, pid, 'cse_no-cwd');
  // Transcript with bridge-session but no cwd row
  fs.writeFileSync(path.join(projectsDir, 'cse_no-cwd.jsonl'),
    JSON.stringify({ type: 'bridge-session', bridgeSessionId: 'cse_no-cwd' }) + '\n');

  const snapFile = path.join(base, 'snap.json');
  const result = saveSnapshot(snapFile, { base });
  assert.equal(result.count, 0);
});

test('save: dry-run does not write file', t => {
  const { base, sessionsDir, projectsDir } = fixture(t);
  const pid = process.pid;
  writePidFile(sessionsDir, pid, 'cse_dry-session');
  writeTranscript(projectsDir, 'cse_dry-session', 'C:\\work');

  const snapFile = path.join(base, 'snap-dry.json');
  const result = saveSnapshot(snapFile, { base, dryRun: true });
  assert.equal(result.count, 1);
  assert.equal(fs.existsSync(snapFile), false);
  // dry-run output includes session list
  assert.ok(Array.isArray(result.sessions));
  assert.equal(result.sessions[0].sessionId, 'cse_dry-session');
});

test('save: falls back to agentsFromRegistry when PID-based liveness returns empty', t => {
  const { base, sessionsDir, projectsDir } = fixture(t);
  // Write a PID file for a non-existent PID (will be excluded by PID check)
  writePidFile(sessionsDir, 999999, 'cse_dead-session');
  writeTranscript(projectsDir, 'cse_dead-session', 'C:\\work');

  const snapFile = path.join(base, 'snap.json');
  const result = saveSnapshot(snapFile, { base });
  assert.equal(result.count, 0);
});

test('save: handles missing sessions dir gracefully', t => {
  const { base } = fixture(t);
  // Remove sessions dir
  fs.rmSync(path.join(base, 'sessions'), { recursive: true, force: true });
  const snapFile = path.join(base, 'snap.json');
  const result = saveSnapshot(snapFile, { base });
  assert.equal(result.count, 0);
});

// --- restore tests ---

test('restore: empty snapshot needs no VS Code CLI', async t => {
  const { base } = fixture(t);
  const snapFile = path.join(base, 'snap.json');
  fs.writeFileSync(snapFile, JSON.stringify({ version: 1, sessions: [] }));
  assert.deepEqual(await restoreSnapshot(snapFile, { base }), { connected: [], failed: [] });
});

test('接続済みの通常セッションは起動も待機もしない', async t => {
  const { base } = fixture(t);
  const snapFile = path.join(base, 'snap.json');
  const snapshot = {
    version: 1,
    at: new Date().toISOString(),
    sessions: [{ sessionId: 'cse_test', cwd: 'C:\\work' }],
  };
  fs.writeFileSync(snapFile, JSON.stringify(snapshot, null, 2));

  // Write a bridge session file to simulate successful connection
  const sessionsDir = path.join(base, 'sessions');
  fs.mkdirSync(sessionsDir, { recursive: true });
  const bridgePid = 12345;
  fs.writeFileSync(path.join(sessionsDir, `${bridgePid}.json`), JSON.stringify({
    pid: bridgePid,
    sessionId: 'cse_test',
    bridgeSessionId: 'cse_bridge-test',
  }));

  let spawnCalls = [];
  const mockSpawn = (cmd, args, opts) => {
    spawnCalls.push({ cmd, args });
    return { status: 0, stdout: '', error: null };
  };
  let waitCalls = 0;
  const mockWait = async (ms) => { waitCalls++; };

  const result = await restoreSnapshot(snapFile, {
    base,
    pidAlive: pid => pid === bridgePid,
    codeCli: 'C:\\code.cmd',
    spawn: mockSpawn,
    wait: mockWait,
    now: () => Date.now(),
  });

  assert.equal(result.connected.length, 1);
  assert.equal(result.connected[0].id, 'cse_test');
  assert.equal(result.failed.length, 0);
  assert.deepEqual(spawnCalls, []);
  assert.equal(waitCalls, 0);
});

test('restore: 90s timeout then retry, then failure', async t => {
  const { base } = fixture(t);
  const snapFile = path.join(base, 'snap.json');
  const snapshot = {
    version: 1,
    at: new Date().toISOString(),
    sessions: [{ sessionId: 'cse_timeout', cwd: 'C:\\work' }],
  };
  fs.writeFileSync(snapFile, JSON.stringify(snapshot, null, 2));

  // No bridge session file will appear
  let clock = 0;
  const mockSpawn = (cmd, args, opts) => ({ status: 0, stdout: '', error: null });
  const mockWait = async (ms) => { clock += ms; };
  const mockNow = () => clock;

  const origExitCode = process.exitCode;
  process.exitCode = undefined;
  try {
    const result = await restoreSnapshot(snapFile, {
      base,
      codeCli: 'C:\\code.cmd',
      spawn: mockSpawn,
      wait: mockWait,
      now: mockNow,
    });

    assert.equal(result.connected.length, 0);
    assert.equal(result.failed.length, 1);
    assert.equal(result.failed[0].id, 'cse_timeout');
    assert.equal(clock, 184_000);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(base, 'closed-sessions.json'))).ids, ['cse_timeout']);
    assert.ok(result.failed[0].error.includes('bridge session not found'));
  } finally {
    process.exitCode = origExitCode;
  }
});

function pinnedFixture(t) {
  const f = fixture(t);
  const row = { sessionId: 'pin', title: '固定タイトル', cwd: 'C:\\固定' };
  const snapshot = path.join(f.base, 'snap.json'), ledger = path.join(f.base, 'closed-sessions.json');
  fs.writeFileSync(snapshot, '{"version":1,"sessions":[]}');
  fs.writeFileSync(ledger, '{"ids":["pin","other"]}');
  fs.writeFileSync(path.join(f.base, 'pinned-sessions.json'), JSON.stringify({ version: 1, sessions: [row, row] }));
  const calls = [];
  let clock = 0;
  const options = { base: f.base, now: () => clock, wait: async ms => { clock += ms; }, pidAlive: pid => pid === 55,
    pidIsSessionProcess: () => true,
    spawn: (cmd, args, opts) => {
      assert.equal(cmd, 'explorer.exe');
      assert.deepEqual(args, ['vscode://anthropic.claude-code/open?session=pin']);
      assert.equal(opts.windowsHide, true);
      calls.push(clock);
      return { status: 1 };
    } };
  return { ...f, snapshot, ledger, calls, options, row, ids: () => JSON.parse(fs.readFileSync(ledger)).ids };
}

test('save は停止中・closed・重複の固定を末尾に1件だけ入れ、設定の cwd を使う', t => {
  const f = pinnedFixture(t);
  writePidFile(f.sessionsDir, process.pid, 'normal');
  writeTranscript(f.projectsDir, 'normal', 'work');
  saveSnapshot(f.snapshot, f.options);
  const pinned = { sessionId: 'pin', cwd: f.row.cwd, pinned: true };
  assert.deepEqual(JSON.parse(fs.readFileSync(f.snapshot)).sessions, [{ sessionId: 'normal', cwd: 'work' }, pinned]);
  fs.writeFileSync(f.ledger, '{"ids":[]}');
  writePidFile(f.sessionsDir, process.pid, 'pin');
  fs.mkdirSync(path.join(f.projectsDir, 'pin.jsonl'));
  assert.deepEqual(saveSnapshot(f.snapshot, { ...f.options, dryRun: true }).sessions, [pinned]);
});

test('固定の記録と付属フォルダを戻し、プロセス出現後4分かかっても再送せず前面化する', async t => {
  const f = pinnedFixture(t);
  const archive = path.join(f.base, 'projects-archive', 'proj');
  fs.mkdirSync(path.join(archive, 'pin'), { recursive: true });
  writeTranscript(archive, 'pin', 'work');
  writePidFile(f.sessionsDir, 44, 'pin', { bridgeSessionId: 'dead' });
  const wait = async ms => {
    await f.options.wait(ms);
    if (f.options.now() === 93_000) writePidFile(f.sessionsDir, 55, 'pin');
    if (f.options.now() === 333_000) writePidFile(f.sessionsDir, 55, 'pin', { bridgeSessionId: 'bridge' });
  };
  const result = await restoreSnapshot(f.snapshot, { ...f.options, wait });
  assert.deepEqual(result, { connected: [{ id: 'pin', pid: 55, bridgeSessionId: 'bridge', pinned: true, seconds: 343 }], failed: [] });
  assert.deepEqual(f.calls, [90_000, 333_000]);
  assert.deepEqual(f.ids(), ['other']);
  assert.ok(fs.existsSync(path.join(f.projectsDir, 'pin')));
  assert.ok(fs.existsSync(path.join(f.projectsDir, 'pin.jsonl')));
});

test('ensure は接続済みなら即成功、restore は重複せず前面化して同じ PID を確認', async t => {
  const f = pinnedFixture(t);
  fs.writeFileSync(f.ledger, '\uFEFF{"ids":["pin","other"]}');
  writeTranscript(f.projectsDir, 'pin', 'work');
  writePidFile(f.sessionsDir, 55, 'pin', { bridgeSessionId: 'bridge' });
  fs.writeFileSync(f.snapshot, JSON.stringify({ version: 1, sessions: [f.row, f.row] }));
  assert.equal((await ensurePinned(f.options)).connected[0].seconds, 0);
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.ids(), ['other']);
  const result = await restoreSnapshot(f.snapshot, f.options);
  assert.equal(result.connected.length, 1);
  assert.equal(result.connected[0].seconds, 10);
  assert.deepEqual(f.calls, [0]);
});

test('固定を先に前面化し、通常が接続済みなら再前面化しない', async t => {
  const f = pinnedFixture(t);
  writeTranscript(f.projectsDir, 'pin', 'work');
  writePidFile(f.sessionsDir, 56, 'normal', { bridgeSessionId: 'normal-bridge' });
  fs.writeFileSync(f.snapshot, JSON.stringify({ version: 1, sessions: [f.row, { id: 'normal', cwd: 'work' }] }));
  const wait = async ms => {
    await f.options.wait(ms);
    if (f.options.now() === 33_000) writePidFile(f.sessionsDir, 55, 'pin', { bridgeSessionId: 'bridge' });
  };
  const pidAlive = pid => pid === 55 || pid === 56;
  const result = await restoreSnapshot(f.snapshot, { ...f.options, codeCli: 'code.cmd', pidAlive, wait });
  assert.deepEqual(result.connected.map(row => [row.id, row.pinned]), [['pin', true], ['normal', false]]);
  assert.deepEqual(f.calls, [33_000]);
});

test('一度出現したPIDが消えたら前回送信から150秒で開き直す', async t => {
  const f = pinnedFixture(t);
  writeTranscript(f.projectsDir, 'pin', 'work');
  writePidFile(f.sessionsDir, 55, 'pin', { startedAt: 100_000 });
  const pidAlive = () => f.options.now() === 93_000 || f.calls.length >= 2;
  const spawn = (...args) => {
    f.options.spawn(...args);
    if (f.calls.length === 2) writePidFile(f.sessionsDir, 55, 'pin', { startedAt: 240_000, bridgeSessionId: 'new' });
  };
  const result = await ensurePinned({ ...f.options, bootTime: 0, pidAlive, spawn });
  assert.equal(result.connected[0].bridgeSessionId, 'new');
  assert.deepEqual(f.calls, [90_000, 240_000, 243_000]);
});

test('起動前の記録を除き、PIDと開始時刻の組ごとに一致・不一致とも一度だけ照合する', async t => {
  const f = pinnedFixture(t);
  writeTranscript(f.projectsDir, 'pin', 'work');
  const checks = [];
  const write = startedAt => writePidFile(f.sessionsDir, 55, 'pin', { startedAt, bridgeSessionId: String(startedAt) });
  write(39_999);
  const wait = async ms => {
    await f.options.wait(ms);
    if (f.options.now() === 6000) write(40_000);
    if (f.options.now() === 15000) write(105_000);
  };
  const result = await ensurePinned({ ...f.options, bootTime: 100_000, wait,
    pidIsSessionProcess(pid, at) { checks.push([pid, at]); return at !== 40_000; } });
  assert.equal(result.connected[0].bridgeSessionId, '105000');
  assert.deepEqual(checks, [[55, 40_000], [55, 105_000]]);
});

test('closed 台帳を解除できなくても警告を残して固定を復元する', async t => {
  const f = pinnedFixture(t);
  writeTranscript(f.projectsDir, 'pin', 'work');
  // 台帳は読めるが、更新用の一時ファイルは作れない状態にする。
  for (let attempt = 1; attempt <= 5; attempt++) fs.mkdirSync(`${f.ledger}.tmp-${process.pid}-${attempt}`);
  writePidFile(f.sessionsDir, 55, 'pin', { bridgeSessionId: 'ok' });
  const result = await restoreSnapshot(f.snapshot, f.options);
  assert.deepEqual(result.failed, []);
  assert.equal(result.connected[0].bridgeSessionId, 'ok');
  assert.match(result.connected[0].warning, /台帳/);
  assert.deepEqual(f.ids(), ['pin', 'other']);
  assert.deepEqual(f.calls, [0]);
});

test('explorer の一時失敗後も150秒で再送する', async t => {
  const f = pinnedFixture(t);
  writeTranscript(f.projectsDir, 'pin', 'work');
  const spawn = (...args) => {
    f.options.spawn(...args);
    if (f.calls.length === 1) return { error: Error('一時失敗') };
    writePidFile(f.sessionsDir, 55, 'pin', { bridgeSessionId: 'bridge' });
    return { status: 1 };
  };
  const result = await ensurePinned({ ...f.options, spawn });
  assert.equal(result.connected.length, 1);
  assert.deepEqual(f.calls, [90_000, 240_000, 243_000]);
});

for (const stage of ['記録なし', 'プロセスなし', 'bridge なし', '前面化後に消えた']) {
  test('固定失敗を closed に加えずアラートに残す ' + stage, async t => {
    const f = pinnedFixture(t);
    fs.writeFileSync(f.ledger, '{"ids":["other"]}');
    if (stage !== '記録なし') writeTranscript(f.projectsDir, 'pin', 'work');
    if (stage === 'bridge なし') writePidFile(f.sessionsDir, 55, 'pin');
    if (stage === '前面化後に消えた') {
      writePidFile(f.sessionsDir, 55, 'pin', { bridgeSessionId: 'bridge' });
      writePidFile(f.sessionsDir, 66, 'pin', { bridgeSessionId: 'new' });
      f.options.pidAlive = pid => pid === (f.options.now() ? 66 : 55);
    }
    const result = await restoreSnapshot(f.snapshot, f.options);
    assert.equal(result.failed[0].stage, stage);
    assert.deepEqual(f.ids(), ['other']);
    const dir = path.join(f.root, 'gb-reports'), name = fs.readdirSync(dir)[0];
    assert.match(name, /^ALERT-pinned-session-\d{8}-\d{6}\.md$/);
    const alert = fs.readFileSync(path.join(dir, name), 'utf8');
    for (const part of ['pin', '固定タイトル', stage, 'PID', '秒']) assert.ok(alert.includes(part));
    if (stage === 'プロセスなし') assert.deepEqual(f.calls, [90000, 240000, 390000, 540000, 690000, 840000]);
    if (stage === 'bridge なし') {
      assert.deepEqual(f.calls, []);
      assert.match(alert, /900秒/);
      assert.match(alert, /55/);
    }
  });
}

test('固定も通常も dry-run では起動や台帳変更をしない', async t => {
  const f = pinnedFixture(t);
  fs.writeFileSync(f.snapshot, '{"version":1,"sessions":[{"id":"ordinary","cwd":"work"}]}');
  const options = { ...f.options, dryRun: true };
  assert.deepEqual((await restoreSnapshot(f.snapshot, options)).planned, ['pin', 'ordinary']);
  assert.deepEqual((await ensurePinned(options)).planned, ['pin']);
  assert.deepEqual(f.ids(), ['pin', 'other']);
  assert.deepEqual(f.calls, []);
});

test('通常セッションでも死んだ PID の bridge を成功に数えない', async t => {
  const f = fixture(t), file = path.join(f.base, 'snap.json');
  fs.writeFileSync(file, '{"version":1,"sessions":[{"id":"ordinary","cwd":"work"}]}');
  writePidFile(f.sessionsDir, 44, 'ordinary', { bridgeSessionId: 'dead' });
  let clock = 0;
  const result = await restoreSnapshot(file, { base: f.base, codeCli: 'mock', pidAlive: () => false,
    now: () => clock, wait: async ms => { clock += ms; }, spawn: () => ({ status: 0 }) });
  assert.equal(result.connected.length, 0);
  assert.equal(result.failed[0].id, 'ordinary');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(f.base, 'closed-sessions.json'))).ids, ['ordinary']);
});

test('restore: exit code 2 on failure', async t => {
  const { base } = fixture(t);
  const snapFile = path.join(base, 'snap.json');
  const snapshot = {
    version: 1,
    at: new Date().toISOString(),
    sessions: [{ sessionId: 'cse_fail', cwd: 'C:\\work' }],
  };
  fs.writeFileSync(snapFile, JSON.stringify(snapshot, null, 2));

  const mockSpawn = (cmd, args, opts) => ({ status: 0, stdout: '', error: null });
  const mockWait = async (ms) => {};
  const mockNow = () => 0; // always past deadline

  const result = await restoreSnapshot(snapFile, {
    base,
    codeCli: 'C:\\code.cmd',
    spawn: mockSpawn,
    wait: mockWait,
    now: mockNow,
  });
  assert.equal(result.connected.length, 0);
  assert.equal(result.failed.length, 1);
  assert.equal(result.failed[0].id, 'cse_fail');
  assert.ok(result.failed[0].error.includes('bridge session not found'));
});

test('restore: invalid snapshot throws', async t => {
  const { base } = fixture(t);
  const snapFile = path.join(base, 'bad.json');
  fs.writeFileSync(snapFile, JSON.stringify({ version: 0, sessions: [] }));
  await assert.rejects(() => restoreSnapshot(snapFile, { base }), /Invalid reload snapshot/);
});

test('restore: missing sessionId or cwd in snapshot entry', async t => {
  const { base } = fixture(t);
  const snapFile = path.join(base, 'snap.json');
  const snapshot = {
    version: 1,
    at: new Date().toISOString(),
    sessions: [
      { cwd: 'C:\\work' }, // missing sessionId
      { sessionId: 'cse_no-cwd' }, // missing cwd
    ],
  };
  fs.writeFileSync(snapFile, JSON.stringify(snapshot, null, 2));

  const mockSpawn = (cmd, args, opts) => ({ status: 0, stdout: '', error: null });
  const mockWait = async (ms) => {};

  const result = await restoreSnapshot(snapFile, {
    base,
    codeCli: 'C:\\code.cmd',
    spawn: mockSpawn,
    wait: mockWait,
    now: () => Date.now(),
  });

  assert.equal(result.connected.length, 0);
  assert.equal(result.failed.length, 2);
  assert.ok(result.failed.every(f => f.error));
});

test('restore: spawn error is caught and reported', async t => {
  const { base } = fixture(t);
  const snapFile = path.join(base, 'snap.json');
  const snapshot = {
    version: 1,
    at: new Date().toISOString(),
    sessions: [{ sessionId: 'cse_spawn-err', cwd: 'C:\\work' }],
  };
  fs.writeFileSync(snapFile, JSON.stringify(snapshot, null, 2));

  const mockSpawn = (cmd, args, opts) => ({ status: 1, stdout: '', error: new Error('spawn failed') });
  const mockWait = async (ms) => {};

  const origExitCode = process.exitCode;
  process.exitCode = undefined;
  try {
    const result = await restoreSnapshot(snapFile, {
      base,
      codeCli: 'C:\\code.cmd',
      spawn: mockSpawn,
      wait: mockWait,
      now: () => Date.now(),
    });

    assert.equal(result.connected.length, 0);
    assert.equal(result.failed.length, 1);
    assert.ok(result.failed[0].error.includes('spawn failed'));
    assert.equal(fs.existsSync(path.join(base, 'closed-sessions.json')), false);
  } finally {
    process.exitCode = origExitCode;
  }
});


function regularFixture(t) {
  const f = fixture(t);
  const file = path.join(f.base, 'snap.json');
  fs.writeFileSync(file, '{"version":1,"sessions":[{"id":"normal","cwd":"work"}]}');
  let clock = 0;
  const calls = [];
  const options = { base: f.base, fixedWorkspacePath: 'fixed.code-workspace',
    listWorkspaceWindows: () => { throw Error('window timeout'); },
    now: () => clock, wait: async ms => { clock += ms; },
    pidAlive: () => true, pidIsSessionProcess: () => true,
    spawn(cmd, args) { calls.push([cmd, ...args]); return { status: 1 }; } };
  return { ...f, calls, options, restore: overrides => restoreSnapshot(file, { ...options, ...overrides }),
    closed: () => fs.existsSync(path.join(f.base, 'closed-sessions.json')) };
}

test('固定→通常→固定を explorer で開き、窓確認と再前面化の失敗でも接続を保つ', async t => {
  const f = regularFixture(t);
  fs.writeFileSync(path.join(f.base, 'pinned-sessions.json'), JSON.stringify({
    version: 1, sessions: [{ sessionId: 'pin', title: '固定', cwd: 'work' }] }));
  writeTranscript(f.projectsDir, 'pin', 'work');
  writePidFile(f.sessionsDir, 55, 'pin', { bridgeSessionId: 'bridge' });
  const result = await f.restore({ spawn(cmd, args) {
    f.options.spawn(cmd, args);
    if (f.calls.length === 2) writePidFile(f.sessionsDir, 56, 'normal', { bridgeSessionId: 'ok' });
    if (f.calls.length === 3) throw Error('timeout');
    return { status: 1 };
  } });
  assert.deepEqual(f.calls, ['pin', 'normal', 'pin'].map(id =>
    ['explorer.exe', 'vscode://anthropic.claude-code/open?session=' + id]));
  assert.deepEqual(result.connected.map(r => r.id), ['pin', 'normal']);
  assert.match(result.connected[0].warning, /timeout/);
  assert.deepEqual(result.failed, []);
});

test('bridge がなく途中でプロセスが消えても closed にしない', async t => {
  const f = regularFixture(t);
  writePidFile(f.sessionsDir, 55, 'normal');
  const result = await f.restore({ pidAlive: () => f.options.now() === 4000 });
  assert.equal(result.failed.length, 1);
  assert.equal(f.calls.length, 2);
  assert.equal(f.closed(), false);
});

test('PID の生存確認自体が失敗した場合は closed にしない', async t => {
  const f = regularFixture(t);
  writePidFile(f.sessionsDir, 55, 'normal');
  const result = await f.restore({ pidAlive() { throw Error('PID check failed'); } });
  assert.match(result.failed[0].error, /PID check failed/);
  assert.equal(f.closed(), false);
});

test('再試行で例外が出ても closed にしない', async t => {
  const f = regularFixture(t);
  const result = await f.restore({ spawn(cmd, args) {
    if (f.calls.length) throw Error('retry timeout');
    return f.options.spawn(cmd, args);
  } });
  assert.match(result.failed[0].error, /retry timeout/);
  assert.equal(f.closed(), false);
});

test('開始時刻が確認不能なら生存を信頼し、別プロセスや起動前の記録は除く', async t => {
  const f = regularFixture(t);
  const at = 500_000;
  writePidFile(f.sessionsDir, process.pid, 'normal', { startedAt: at, bridgeSessionId: 'ok' });
  const invalid = () => new Date(NaN);
  assert.equal(pidIsSessionProcess(process.pid, at, { spawn: invalid }), false);
  for (const spawn of [invalid, () => null, () => { throw Error('timeout'); }]) {
    const result = await f.restore({ bootTime: at, pidIsSessionProcess: (pid, time, opts) =>
      pidIsSessionProcess(pid, time, { ...opts, spawn }) });
    assert.equal(result.connected[0].bridgeSessionId, 'ok');
    assert.deepEqual(f.calls, []);
  }
  const mismatch = await f.restore({ bootTime: at, pidIsSessionProcess: (pid, time, opts) =>
    pidIsSessionProcess(pid, time, { ...opts, spawn: () => new Date(1) }) });
  assert.equal(mismatch.failed.length, 1);
  assert.equal(f.calls.length, 2);
  writePidFile(f.sessionsDir, process.pid, 'normal', { startedAt: new Date(1).toISOString(), bridgeSessionId: 'old' });
  assert.equal((await f.restore({ bootTime: at })).failed.length, 1);
});
