import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { detectHourly, hourlyStopSignal, sessionIsRunning, runningHourlyProcesses, acquireSessionLock, classifyHourly, HOURLY_CLASSIFIERS, HOURLY_EXCLUDED_PROVIDERS, heartbeatLine, publishHourlyHeartbeat, readHourlyTail, HEARTBEAT_GIT_GC_ARGS, heartbeatPublishStatusPath, hourlyCooldownMinutes, resetHourlyRunBudget } from './lib/stalled-session-hourly.mjs';
import { executeHourlyFork, run, options, usageNeedsOauthRefresh, formatUsageUnknownSkipReason, buildOauthRefreshArgs, OAUTH_REFRESH_PROMPT, appendOauthRefreshFailure, refreshClaudeOauthViaCli } from './stalled-session-resume.mjs';
import { buildBeacon } from './fleet-beacon.mjs';

function homeFor(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hourly-fork-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return home;
}
const assistant = (text, extra = {}) => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }], ...extra } });
const raw = (...events) => events.map(e => JSON.stringify(e)).join('\n') + '\n';
const policy = () => ({ hourlyResume: true, hourlyCap: 4, perSessionDailyCap: 6, planUsageStopPct: 85 });
const usage = async () => ({ available: true, fiveHour: { utilization: 10 }, sevenDay: { utilization: 20 } });
const guard = async () => ({ blocked: false, reason: 'below-threshold', weeklyPercent: 20, fiveHourPercent: 10 });

test('停止判定: 閉じ印・DONE・session-close実行を除き、tool/API/synthetic/未応答を拾う', () => {
  for (const text of ['このセッションを閉じてよい', 'このセッション: 閉じて可', 'DONE']) assert.equal(hourlyStopSignal(raw(assistant(text))), null);
  assert.equal(hourlyStopSignal(raw(assistant('作業の続きがあります'))).kind, 'no-close-marker');
  assert.equal(hourlyStopSignal(raw(assistant('', { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'node test' } }] }))).kind, 'tool-use');
  assert.equal(hourlyStopSignal(raw(assistant('API Error: 429'))).kind, 'api-error');
  assert.equal(hourlyStopSignal(raw(assistant('limit', { model: '<synthetic>' }))).kind, 'synthetic-limit');
  assert.equal(hourlyStopSignal(raw(assistant('', { content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'session-close' } }] }))), null);
  assert.equal(hourlyStopSignal(raw({ type: 'user', message: { content: '<command-name>/session-close</command-name>' } })), null);
  assert.equal(hourlyStopSignal(raw(assistant('DONE'), { type: 'user', message: { content: '追加の修正をして' } })).kind, 'unanswered-user');
  assert.equal(hourlyStopSignal(raw(assistant('このセッション: まだ閉じない（作業中）【11/25/10:00まで】')), new Date(2026, 10, 25, 12).getTime()).kind, 'footer-expired');
});

test('検出: 30分〜7日・subagents除外・実行中除外・レポート/terminalの合流と未特定数', async t => {
  const home = homeFor(t), now = Date.now();
  const project = path.join(home, '.claude', 'projects', 'fixture'); fs.mkdirSync(project, { recursive: true });
  const write = (id, age, sub = '') => {
    const dir = path.join(project, sub); fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${id}.jsonl`);
    fs.writeFileSync(file, raw({ type: 'user', sessionId: id, cwd: home, message: { role: 'user', content: '修正してください' } }, assistant('まだ作業が残っています')));
    fs.utimesSync(file, new Date(now - age), new Date(now - age)); return file;
  };
  write('stalled', 31 * 60000); write('fresh', 29 * 60000); write('old', 8 * 86400000); write('running', 60 * 60000); write('sub', 60 * 60000, 'subagents');
  const dir = path.join(home, 'gb-reports', 'nested', 'task'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'REPORT.md'), 'sessionId: stalled');
  const unknown = path.join(home, 'gb-reports', 'unknown', 'work'); fs.mkdirSync(unknown, { recursive: true });
  const terms = path.join(home, '.claude', 'terminals'); fs.mkdirSync(terms, { recursive: true }); fs.writeFileSync(path.join(terms, 'a.log'), 'sessionId: stalled\nunfinished'); fs.writeFileSync(path.join(terms, 'b.log'), 'no association');
  const records = await detectHourly({ home, now, processes: [{ Name: 'claude.exe', CommandLine: 'claude --resume running' }] });
  assert.deepEqual(records.map(r => r.sessionId), ['stalled']); assert.equal(records.unlinked, 2);
  assert.equal(sessionIsRunning('x', [{ Name: 'node.exe', CommandLine: 'claude --resume x' }]), true);
  assert.equal(sessionIsRunning('x', [{ Name: 'editor.exe', CommandLine: 'x' }]), false);
});

test('末尾ハッシュ: 長い行でも完全な最終行を読む、変更時だけ変わる', t => {
  const home = homeFor(t), file = path.join(home, 'large.jsonl');
  fs.writeFileSync(file, raw(assistant('x'.repeat(200000)), assistant('次の作業')));
  const first = readHourlyTail(file); assert.equal(first.raw.split('\n').length, 2);
  fs.appendFileSync(file, raw(assistant('変化'))); assert.notEqual(readHourlyTail(file).lastLineHash, first.lastLineHash);
});

test('PowerShellの単一プロセスJSONも配列に正規化する', () => {
  assert.equal(runningHourlyProcesses({ platform: 'win32', exec: () => '{"Name":"node.exe","CommandLine":"--resume abc"}' }).length, 1);
  assert.deepEqual(runningHourlyProcesses({ platform: 'win32', exec: () => 'null' }), []);
});

test('プロセス列挙のタイムアウト・失敗・不正JSONは未知扱いにして二重再開を防ぐ', async t => {
  for (const failure of [
    Object.assign(new Error('spawnSync powershell.exe ETIMEDOUT'), { code: 'ETIMEDOUT' }),
    new Error('Get-CimInstance failed'),
  ]) assert.equal(runningHourlyProcesses({ platform: 'win32', exec: () => { throw failure; } }), null);
  assert.equal(runningHourlyProcesses({ platform: 'win32', exec: () => '{bad json' }), null);
  assert.equal(sessionIsRunning('possibly-active', null), true);

  const home = homeFor(t), project = path.join(home, '.claude', 'projects', 'fixture');
  fs.mkdirSync(project, { recursive: true });
  const file = path.join(project, 'possibly-active.jsonl');
  fs.writeFileSync(file, raw({ type: 'user', message: { content: '続けて' } }, assistant('未完了')));
  fs.utimesSync(file, new Date(0), new Date(0));
  const records = await detectHourly({ home, processes: null });
  assert.equal(records.length, 0);
  assert.equal(records.processScanUnavailable, true);
});

test('セッションロック: 二重拒否、死PIDと2時間超の奪取、古い解放が新ロックを消さない', t => {
  const home = homeFor(t), now = Date.now(), opts = { home, now, pid: 1234, alive: () => true };
  const release = acquireSessionLock('session', opts); assert.equal(typeof release, 'function');
  assert.equal(acquireSessionLock('session', opts), null);
  const dead = acquireSessionLock('session', { ...opts, alive: () => false }); assert.equal(typeof dead, 'function');
  release(); assert.equal(acquireSessionLock('session', opts), null); dead();
  const old = acquireSessionLock('session', opts);
  const stolen = acquireSessionLock('session', { ...opts, now: now + 7200001 }); assert.equal(typeof stolen, 'function'); old(); stolen();
  assert.throws(() => acquireSessionLock('../escape', opts), /invalid/);
});

function memoryCache() {
  const saved = new Map();
  return { gate: (key, input) => ({ changed: saved.get(key)?.fingerprint !== input.fingerprint }), loadCursor: key => saved.get(key), commit: (key, value) => saved.set(key, value), recordRun() {} };
}
test('事前判定: 指定順でのみ試行、秘密を伏せ、cursor/Claudeを拒否、同一ハッシュは再照会しない', async t => {
  const home = homeFor(t), cache = memoryCache(), attempts = [];
  const record = { sessionId: 'classify', firstPrompt: '修正', lastLineHash: 'a', hourlyTail: 'OPENROUTER_API_KEY=sk-or-v1-' + 'a'.repeat(64) };
  const call = async opts => {
    attempts.push(opts.start.provider);
    assert.deepEqual(opts.chain, []); assert.equal(opts.allowGatewayFallback, false);
    const routed = opts.start.provider === 'mistral' ? { ...opts.start, provider: 'openrouter' } : opts.start;
    const request = opts.payloadFor(routed); assert.ok(request); assert.ok(!request.init.body.includes('a'.repeat(64)));
    assert.throws(() => opts.payloadFor({ provider: 'cursor', model: 'auto' }), /forbidden/);
    assert.throws(() => opts.payloadFor({ provider: 'openrouter', model: 'anthropic/claude-test' }), /forbidden/);
    if (opts.start.provider !== 'mistral') throw new Error('unavailable');
    const payload = JSON.parse(request.init.body);
    assert.equal(payload.response_format.type, 'json_schema');
    assert.deepEqual(payload.response_format.json_schema.schema.required, ['action', 'reason', 'nextStep']);
    assert.equal(payload.provider.require_parameters, true);
    assert.equal(payload.reasoning, undefined);
    return { response: new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ action: 'resume', reason: '未実装', nextStep: 'テストを実行' }) } }] })) };
  };
  const first = await classifyHourly(record, { home, cache, call, loadKey: () => 'fixture' });
  assert.equal(first.action, 'resume'); assert.equal(first.cached, false);
  assert.deepEqual(attempts, ['openrouter', 'openrouter', 'gemini', 'groq', 'mistral']);
  const second = await classifyHourly(record, { home, cache, call }); assert.equal(second.cached, true); assert.equal(attempts.length, 5);
  assert.ok(HOURLY_EXCLUDED_PROVIDERS.includes('cursor-agent')); assert.ok(HOURLY_CLASSIFIERS.every(c => !/claude|cursor/.test(c.model)));
  const third = await classifyHourly({ ...record, lastLineHash: 'b' }, { home, cache, call, loadKey: () => 'fixture' }); assert.equal(third.cached, false); assert.equal(attempts.length, 10);
});

test('fork: 元と先のロックが起動前に存在し、引数とnextStepが一致、fork transcriptを検証', async t => {
  const home = homeFor(t), file = path.join(home, 'source.jsonl'), forkId = '11111111-1111-4111-8111-111111111111';
  fs.writeFileSync(file, 'source'); fs.utimesSync(file, new Date(0), new Date(0)); let calls = 0;
  const io = { home, evaluateGuard: guard, fetchClaudePlanUsage: usage, hourlyResumePolicy: policy, runningProcesses: () => [], randomUUID: () => forkId,
    executable: 'fixture-claude', readReport: async () => ({ state: 'progressed', evidence: 'テスト成功' }),
    execFile: async (exe, args, opts) => {
      calls++; assert.equal(exe, 'fixture-claude'); assert.deepEqual(args.slice(0, 5), ['--resume', 'source', '--fork-session', '--session-id', forkId]);
      assert.match(args.at(-1), /次の検証/); assert.ok(args.includes('-p')); assert.ok(args.includes('--model')); assert.equal(opts.env.ANTHROPIC_API_KEY, undefined);
      for (const id of ['source', forkId]) assert.ok(fs.existsSync(path.join(home, '.claude', 'stalled-resume-locks', `${id}.lock`)));
      fs.writeFileSync(path.join(home, `${forkId}.jsonl`), raw(assistant('進めました'))); return { stdout: '{}' };
    },
  };
  const result = await executeHourlyFork({ sessionId: 'source', cwd: home, file }, { timeoutMs: 1000, nextStep: '次の検証' }, io);
  assert.equal(calls, 1); assert.equal(result.outcome, 'progressed'); assert.equal(result.forkSessionId, forkId); assert.equal(result.resumedInSession, true);
  assert.deepEqual(fs.readdirSync(path.join(home, '.claude', 'stalled-resume-locks')), []);
});

test('429の無料枠モデルは6時間待機し（次の毎時実行でも再試行しない）、他の安価モデルを使う', async t => {
  resetHourlyRunBudget();
  const home = homeFor(t), cache = memoryCache(), starts = [];
  const call = async opts => {
    starts.push(opts.start.model);
    if (opts.start.model.endsWith(':free')) {
      await opts.onAttempt({ candidate: opts.start, status: 'http_429' }); throw new Error('HTTP429');
    }
    return { response: new Response(JSON.stringify({ choices: [{ message: { content: '{"action":"done","reason":"完了","nextStep":""}' } }] })) };
  };
  const before = Date.now();
  for (const sessionId of ['one', 'two']) await classifyHourly({ sessionId, lastLineHash: sessionId, hourlyTail: 'log' }, { home, cache, call });
  assert.deepEqual(starts, ['google/gemma-4-31b-it:free', 'openai/gpt-oss-120b', 'openai/gpt-oss-120b']);
  const until = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'stalled-hourly-provider-health.json'), 'utf8'))['openrouter/google/gemma-4-31b-it:free'];
  assert.ok(until - before >= 359 * 60_000, '無料枠の429は6時間待機');
  assert.equal(hourlyCooldownMinutes('http_429', 'openai/gpt-oss-120b'), 60);
  assert.equal(hourlyCooldownMinutes('http_402', 'google/gemma-4-31b-it:free'), 60);
});

test('1実行あたりの呼び出し上限に達したら呼ばずに skip し、台帳へ run_cap を1行だけ残す', async t => {
  resetHourlyRunBudget();
  const home = homeFor(t), cache = memoryCache(); let calls = 0;
  const call = async () => { calls++; return { response: new Response(JSON.stringify({ choices: [{ message: { content: '{"action":"done","reason":"完了","nextStep":""}' } }] })) }; };
  const results = [];
  for (const sessionId of ['a', 'b', 'c', 'd']) results.push(await classifyHourly({ sessionId, lastLineHash: sessionId, hourlyTail: 'log' }, { home, cache, call, runCap: 2, loadKey: () => 'fixture' }));
  assert.equal(calls, 2);
  assert.deepEqual(results.map(r => Boolean(r.runCap)), [false, false, true, true]);
  const capRows = fs.readFileSync(path.join(home, '.claude', 'executor-usage.jsonl'), 'utf8').split('\n').filter(l => l.includes('"run_cap"'));
  assert.equal(capRows.length, 1);
  resetHourlyRunBudget();
});

test('seat-guard/85%/使用量不明/実行中の各停止でClaudeを起動しない', async t => {
  const home = homeFor(t), file = path.join(home, 'source.jsonl'); fs.writeFileSync(file, 'source'); fs.utimesSync(file, new Date(0), new Date(0));
  const base = { home, evaluateGuard: guard, fetchClaudePlanUsage: usage, hourlyResumePolicy: policy, runningProcesses: () => [], execFile: () => assert.fail('must not spawn') };
  for (const overrides of [
    { evaluateGuard: async () => ({ blocked: true, reason: 'weekly-threshold' }) },
    { fetchClaudePlanUsage: async () => ({ available: true, fiveHour: { utilization: 85 }, sevenDay: { utilization: 10 } }) },
    { fetchClaudePlanUsage: async () => ({ available: false }), evaluateGuard: async () => ({ blocked: false }) },
    { runningProcesses: () => [{ Name: 'node', CommandLine: '--resume source' }] },
  ]) assert.equal((await executeHourlyFork({ sessionId: 'source', file, cwd: home }, { timeoutMs: 1000 }, { ...base, ...overrides })).executor, 'none');
});

test('usage 401→OAuth更新→再試行で実行に進む', async t => {
  const home = homeFor(t), file = path.join(home, 'source.jsonl'), forkId = '22222222-2222-4222-8222-222222222222';
  fs.writeFileSync(file, 'source'); fs.utimesSync(file, new Date(0), new Date(0));
  let usageCalls = 0, refreshed = 0, forkCalls = 0;
  const result = await executeHourlyFork({ sessionId: 'source', cwd: home, file }, { timeoutMs: 1000, nextStep: '続行' }, {
    home, evaluateGuard: guard, hourlyResumePolicy: policy, runningProcesses: () => [], randomUUID: () => forkId,
    executable: 'fixture-claude', readReport: async () => ({ state: 'progressed', evidence: '再試行後に進行' }),
    fetchClaudePlanUsage: async () => {
      usageCalls++;
      if (usageCalls === 1) return { available: false, reason: 'HTTP 401' };
      return { available: true, fiveHour: { utilization: 10 }, sevenDay: { utilization: 20 } };
    },
    refreshClaudeOauth: async () => { refreshed++; },
    execFile: async () => { forkCalls++; fs.writeFileSync(path.join(home, `${forkId}.jsonl`), raw(assistant('進めました'))); return { stdout: '{}' }; },
  });
  assert.equal(usageCalls, 2); assert.equal(refreshed, 1); assert.equal(forkCalls, 1);
  assert.equal(result.outcome, 'progressed'); assert.equal(result.forkSessionId, forkId);
});

test('再試行でも usage 不明なら skip し理由に HTTP 401 を含む', async t => {
  const home = homeFor(t), file = path.join(home, 'source.jsonl');
  fs.writeFileSync(file, 'source'); fs.utimesSync(file, new Date(0), new Date(0));
  let refreshed = 0;
  const result = await executeHourlyFork({ sessionId: 'source', file, cwd: home }, { timeoutMs: 1000 }, {
    home, evaluateGuard: async () => ({ blocked: false }), hourlyResumePolicy: policy, runningProcesses: () => [],
    fetchClaudePlanUsage: async () => ({ available: false, reason: 'HTTP 401' }),
    refreshClaudeOauth: async () => { refreshed++; },
    execFile: () => assert.fail('must not spawn fork'),
  });
  assert.equal(refreshed, 1); assert.equal(result.executor, 'none'); assert.equal(result.outcome, 'skipped');
  assert.match(result.reason, /usage-unknown-or-blocked: HTTP 401/);
});

test('expiresAt 切れでも refresh を1回試し、429は refresh せず理由を残す', async t => {
  assert.equal(usageNeedsOauthRefresh({ available: false, reason: 'HTTP 401' }, { home: 'x', now: 10, readExpiresAt: () => 20 }), true);
  assert.equal(usageNeedsOauthRefresh({ available: false, reason: 'HTTP 429' }, { home: 'x', now: 10, readExpiresAt: () => 5 }), true);
  assert.equal(usageNeedsOauthRefresh({ available: false, reason: 'HTTP 429' }, { home: 'x', now: 10, readExpiresAt: () => 20 }), false);
  assert.equal(formatUsageUnknownSkipReason({ reason: 'HTTP 429' }), 'usage-unknown-or-blocked: HTTP 429');
  assert.equal(usageNeedsOauthRefresh({ available: false, reason: 'accessToken 未設定' }, { home: 'x', now: 10, readExpiresAt: () => 20 }), true, 'accessToken 未設定は expiresAt にかかわらず refresh が必要');
  const home = homeFor(t), file = path.join(home, 'source.jsonl');
  fs.writeFileSync(file, 'source'); fs.utimesSync(file, new Date(0), new Date(0));
  let refreshed = 0;
  const expired = await executeHourlyFork({ sessionId: 'source', file, cwd: home }, { timeoutMs: 1000 }, {
    home, now: () => 1000, evaluateGuard: async () => ({ blocked: false }), hourlyResumePolicy: policy, runningProcesses: () => [],
    readOauthExpiresAt: () => 500, fetchClaudePlanUsage: async () => ({ available: false, reason: 'network: TypeError' }),
    refreshClaudeOauth: async () => { refreshed++; }, execFile: () => assert.fail('must not spawn fork'),
  });
  assert.equal(refreshed, 1); assert.match(expired.reason, /usage-unknown-or-blocked: network: TypeError/);
  refreshed = 0;
  const limited = await executeHourlyFork({ sessionId: 'source', file, cwd: home }, { timeoutMs: 1000 }, {
    home, now: () => 1000, evaluateGuard: async () => ({ blocked: false }), hourlyResumePolicy: policy, runningProcesses: () => [],
    readOauthExpiresAt: () => 2000, fetchClaudePlanUsage: async () => ({ available: false, reason: 'HTTP 429' }),
    refreshClaudeOauth: async () => { refreshed++; }, execFile: () => assert.fail('must not spawn'), usageRetryMs: 0,
  });
  assert.equal(refreshed, 0); assert.match(limited.reason, /usage-unknown-or-blocked: HTTP 429/);
});

test('oauth refresh の引数は可変長オプションでプロンプトを飲み込まない', async () => {
  const args = buildOauthRefreshArgs();
  // --tools のような可変長オプションを渡すと、後続のプロンプトがツール名として吸われて
  // 「Input must be provided ...」で必ず失敗する（2026-12-05 018 実測）。
  assert.equal(args.includes('--tools'), false, '可変長オプションは渡さない');
  assert.equal(args[0], '-p');
  assert.equal(args[1], OAUTH_REFRESH_PROMPT, 'プロンプトは -p の直後の位置引数');
  assert.ok(args.includes('--model') && args.includes('haiku'));
  for (const [i, value] of args.entries()) {
    if (!value.startsWith('--')) continue;
    assert.notEqual(args[i + 1], OAUTH_REFRESH_PROMPT, `${value} の直後にプロンプトを置かない`);
  }
  let passed = null;
  await refreshClaudeOauthViaCli({ home: os.tmpdir(), executable: 'claude-stub', execFile: async (_exe, a) => { passed = a; return { stdout: '{}' }; }, env: { ANTHROPIC_API_KEY: 'x' } });
  assert.deepEqual(passed, args);
});

test('oauth refresh が失敗したら理由に残す（握りつぶさない）', async t => {
  assert.match(appendOauthRefreshFailure({ available: false, reason: 'accessToken 未設定' }, new Error('Input must be provided')).reason,
    /accessToken 未設定 \/ oauth-refresh 失敗: Input must be provided/);
  assert.match(appendOauthRefreshFailure({ available: false, reason: 'HTTP 401' }, { stderr: 'boom\n  boom2' }).reason, /oauth-refresh 失敗: boom boom2/);
  // stdin 警告だけで本当の原因が押し出されないこと
  const noisy = appendOauthRefreshFailure({ available: false, reason: 'accessToken 未設定' },
    { stderr: 'Warning: no stdin data received in 3s, proceeding without it.\nInvalid API key', message: 'Command failed' }).reason;
  assert.match(noisy, /Invalid API key/);
  assert.equal(/no stdin data received/.test(noisy), false, 'stdin 警告は理由から除く');
  const home = homeFor(t), file = path.join(home, 'source.jsonl');
  fs.writeFileSync(file, 'source'); fs.utimesSync(file, new Date(0), new Date(0));
  const result = await executeHourlyFork({ sessionId: 'source', file, cwd: home }, { timeoutMs: 1000 }, {
    home, evaluateGuard: async () => ({ blocked: false }), hourlyResumePolicy: policy, runningProcesses: () => [],
    fetchClaudePlanUsage: async () => ({ available: false, reason: 'accessToken 未設定' }),
    refreshClaudeOauth: async () => { throw new Error('Input must be provided either through stdin or as a prompt argument'); },
    execFile: () => assert.fail('must not spawn fork'),
  });
  assert.equal(result.outcome, 'skipped');
  assert.match(result.reason, /usage-unknown-or-blocked: accessToken 未設定 \/ oauth-refresh 失敗: Input must be provided/);
});

test('hourly分岐: resumeだけ実行、waiting-humanをsessionIdでask、done/skipは記録、dry-runは未実行', async t => {
  const home = homeFor(t), actions = ['resume', 'waiting-human', 'done', 'skip'], now = Date.now();
  const records = actions.map((action, i) => ({ sessionId: `session-${i}`, file: `file-${i}`, cwd: home, displayTitle: `Task ${i}`, lastAssistantText: '未完了', ageDays: 1, action, lastLineHash: `hash-${i}` }));
  let calls = 0; const asks = [], heartbeats = [];
  const io = { home, now: () => now, detect: async () => records, stat: async () => ({ mtimeMs: now - 86400000 }), hourlyResumePolicy: policy,
    evaluateGuard: guard, fetchClaudePlanUsage: usage, fetchBeacons: async () => ({ beacons: [] }), fleetRows: [],
    classifyHourly: async r => ({ action: r.action, reason: '判定根拠', nextStep: '次に進む', fingerprint: r.lastLineHash }),
    execute: async () => { calls++; return { outcome: 'progressed', executor: 'claude', launched: true, resumedInSession: true, forkSessionId: 'fork-id' }; },
    addItem: async (h, item) => { asks.push(item); return { id: 'ask-1' }; }, publishHeartbeat: async value => { heartbeats.push(value); return {}; }, notify: async () => {},
  };
  const dry = await run(options(['--hourly', '--dry-run'], {}), io); assert.equal(calls, 0); assert.equal(asks.length, 0); assert.equal(dry.rows.length, 4);
  const result = await run(options(['--hourly'], {}), io); assert.equal(calls, 1); assert.equal(asks.length, 1); assert.equal(asks[0].dedupeKey, 'session-1');
  assert.equal(result.results[0].forkSessionId, 'fork-id');
  const beat = JSON.parse(heartbeatLine({ ...heartbeats.at(-1), label: '000', account: 'kim@orgiast.jp' }));
  assert.equal(beat.candidates, 4); assert.equal(beat.resume, 1); assert.equal(beat['waiting-human'], 1); assert.equal(beat.done, 1); assert.equal(beat.skip, 1);
  assert.equal(beat.candidates, beat.resume + beat['waiting-human'] + beat.done + beat.skip);
  await run(options(['--hourly'], {}), io); assert.equal(calls, 1, 'unchanged source is not forked again');
});

test('seat-guard停止でも安い判定とハートビートは続く', async t => {
  const home = homeFor(t); let judged = 0, beats = 0;
  const result = await run(options(['--hourly'], {}), { home, detect: async () => [{ sessionId: 'blocked', file: 'fake', cwd: home, lastAssistantText: '未完了' }],
    stat: async () => ({ mtimeMs: Date.now() - 86400000 }), hourlyResumePolicy: policy, fetchClaudePlanUsage: usage,
    evaluateGuard: async () => ({ blocked: true, reason: 'manual-pause' }),
    classifyHourly: async () => { judged++; return { action: 'resume', nextStep: '続行', reason: '未完了' }; },
    execute: () => assert.fail('no Claude'), publishHeartbeat: async () => { beats++; return {}; }, fleetRows: [], notify: async () => {},
  });
  assert.equal(judged, 1); assert.equal(beats, 1); assert.match(result.rows[0].skip, /seat-guard/);
});

test('kim-inbox競合時は短時間で既存spoolへaskを永続化して処理を続ける', async t => {
  const home = homeFor(t); let queued;
  const result = await run(options(['--hourly'], {}), { home, detect: async () => [{ sessionId: 'ask-busy', file: 'fake', cwd: home, lastAssistantText: '未完了' }],
    stat: async () => ({ mtimeMs: Date.now() - 86400000 }), hourlyResumePolicy: policy, fetchClaudePlanUsage: usage, evaluateGuard: guard,
    classifyHourly: async () => ({ action: 'waiting-human', nextStep: '送信承認', reason: '確認待ち' }),
    addItem: async (home, item, opts) => { assert.equal(opts.lockWaitMs, 1000); assert.equal(opts.drain, false); throw new Error('kim-inbox: 台帳が使用中です'); },
    spoolItem: (home, item) => { queued = item; return { delivered: 'spooled' }; },
    execute: () => assert.fail('no Claude'), publishHeartbeat: async () => ({}), fleetRows: [], notify: async () => {},
  });
  assert.equal(queued.forceKind, true); assert.equal(queued.dedupeKey, 'ask-busy'); assert.equal(result.rows[0].askDelivery, 'spooled');
});

test('起動前にfork家系を永続化し、transcriptなしでは引継ぎ済みにしない。中断後は実在するforkを回復する', async t => {
  const home = homeFor(t), forkFile = path.join(home, 'child.jsonl'); let calls = 0;
  const ledgerFile = path.join(home, '.claude', 'stalled-session-resume.json');
  const read = () => JSON.parse(fs.readFileSync(ledgerFile, 'utf8'));
  const io = { home, detect: async () => [{ sessionId: 'source', file: 'fake', cwd: home, lastAssistantText: '未完了', lastLineHash: 'hash' }],
    stat: async () => ({ mtimeMs: Date.now() - 86400000 }), hourlyResumePolicy: policy, fetchClaudePlanUsage: usage, evaluateGuard: guard,
    classifyHourly: async () => ({ action: 'resume', nextStep: '続行', reason: '未完了', fingerprint: 'hash' }),
    execute: async (record, options, childIO) => {
      calls++; await childIO.beforeForkLaunch({ forkSessionId: 'child', forkFile });
      const ledger = read(); assert.equal(ledger.forks.child, 'source'); assert.equal(ledger.hourlyFamilies.source.noProgress, calls);
      return { outcome: 'not-in-session', executor: 'claude', launched: true, resumedInSession: false, forkSessionId: 'child' };
    }, publishHeartbeat: async () => ({}), fleetRows: [], notify: async () => {},
  };
  await run(options(['--hourly'], {}), io);
  assert.equal(Object.values(read().overdue)[0].forkSessionId, undefined);
  await run(options(['--hourly'], {}), io); assert.equal(calls, 2, 'failed spawn must not retire source');
  fs.writeFileSync(forkFile, raw(assistant('中断前に生成されたfork')));
  const recovered = await run(options(['--hourly'], {}), io);
  assert.equal(calls, 2); assert.equal(recovered.rows[0].skip, 'fork先へ引継ぎ済み');
  assert.equal(read().forks.child, 'source');
});

test('forkの連鎖でも進捗なし3回で停止し日次上限の家系を維持する', async t => {
  const home = homeFor(t); let id = 'root', calls = 0, now = Date.now();
  const io = { home, now: () => now, detect: async () => [{ sessionId: id, file: 'fake', cwd: home, lastAssistantText: '未完了', lastLineHash: id }],
    stat: async () => ({ mtimeMs: now - 86400000 }), hourlyResumePolicy: policy, fetchClaudePlanUsage: usage, evaluateGuard: guard,
    classifyHourly: async r => ({ action: 'resume', nextStep: '続行', reason: '未完了', fingerprint: r.lastLineHash }),
    execute: async () => { calls++; return { outcome: 'no-progress', executor: 'claude', launched: true, resumedInSession: true, forkSessionId: `fork-${calls}` }; },
    publishHeartbeat: async () => ({}), fleetRows: [], notify: async () => {}, addItem: async () => ({ id: 'ask' }),
  };
  for (let n = 0; n < 4; n++) { await run(options(['--hourly'], {}), io); id = `fork-${calls}`; now += 3600001; }
  assert.equal(calls, 3);
  const ledger = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'stalled-session-resume.json'), 'utf8'));
  assert.equal(ledger.hourlyFamilies.root.noProgress, 3); assert.equal(ledger.forks['fork-3'], 'fork-2');
});

test('seat-guardだけの停止でも既存の他PC移管を通る', async t => {
  const home = homeFor(t); let handoffs = 0;
  const result = await run(options(['--hourly'], {}), { home, detect: async () => [{ sessionId: 'handoff', file: 'fake', cwd: home, lastAssistantText: '未完了' }],
    stat: async () => ({ mtimeMs: Date.now() - 86400000 }), hourlyResumePolicy: policy, fetchClaudePlanUsage: usage,
    evaluateGuard: async () => ({ blocked: true, reason: 'manual-pause' }),
    classifyHourly: async () => ({ action: 'resume', nextStep: '続行', reason: '未完了' }),
    handoffSession: () => { handoffs++; return { handedOff: true, target: '004' }; },
    execute: () => assert.fail('no local Claude'), publishHeartbeat: async () => ({}), fleetRows: [], notify: async () => {},
  });
  assert.equal(handoffs, 1); assert.equal(result.rows[0].skip, '移管済み');
});

test('directiveSender の失敗はその移管だけ失敗にし残りを処理して最後に1回だけ通知する', async t => {
  const home = homeFor(t), now = Date.now(), notices = []; let sends = 0;
  const result = await run(options(['--hourly'], {}), { home, now: () => now,
    detect: async () => ['handoff-1', 'handoff-2'].map(sessionId => ({ sessionId, displayTitle: sessionId, file: 'fake', cwd: home, lastAssistantText: '未完了' })),
    stat: async () => ({ mtimeMs: now - 86400000 }), hourlyResumePolicy: policy, fetchClaudePlanUsage: usage,
    evaluateGuard: async () => ({ blocked: true, reason: 'manual-pause' }),
    classifyHourly: async () => ({ action: 'resume', nextStep: '続行', reason: '未完了' }),
    directiveSender: () => { if (++sends === 1) throw new Error('GH006 protected branch'); return { id: 'd2' }; },
    fleetRows: [{ label: '004-PC', hasBeacon: true, beaconAt: new Date(now).toISOString(), planFiveHourPct: 10, planSevenDayPct: 10 }],
    execute: () => assert.fail('no local resume'), publishHeartbeat: async () => ({}),
    notify: async msg => { assert.equal(sends, 2); notices.push(msg); },
  });
  assert.equal(sends, 2);
  assert.equal(result.rows.filter(r => r.skip === '移管失敗').length, 1);
  assert.equal(result.rows.filter(r => r.skip === '移管済み').length, 1);
  assert.equal(result.rows.find(r => r.skip === '移管失敗').error, 'GH006 protected branch');
  assert.equal(notices.length, 1); assert.match(notices[0], /1件失敗/); assert.match(notices[0], /GH006 protected branch/);
  assert.match(notices[0], /handoff-1/);
});

test('ハートビート: orphan専用ブランチへpush、main非変更、000へ他PCコピー、500行保持', t => {
  const root = homeFor(t), repo = path.join(root, 'remote.git'), seed = path.join(root, 'seed');
  const git = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git(root, ['init', '--bare', repo]); git(root, ['clone', repo, seed]); git(seed, ['checkout', '-b', 'main']);
  fs.writeFileSync(path.join(seed, 'main.txt'), 'untouched'); git(seed, ['add', '.']); git(seed, ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'initial']); git(seed, ['push', 'origin', 'main']);
  const mainSha = git(seed, ['rev-parse', 'HEAD']);
  git(repo, ['symbolic-ref', 'HEAD', 'refs/heads/main']);
  const other = path.join(root, 'other'), own = path.join(root, 'own'); fs.mkdirSync(other); fs.mkdirSync(own);
  const one = publishHourlyHeartbeat({ home: other, repo: seed, hostname: '004PC', account: 'test@example.com' }); assert.equal(one.pushed, true, one.line);
  const two = publishHourlyHeartbeat({ home: own, repo: seed, hostname: '000KimPC', account: 'kim@orgiast.jp' }); assert.equal(two.pushed, true, two.line);
  assert.ok(fs.existsSync(path.join(own, 'gb-reports', 'stalled-sessions-hourly', 'heartbeat', '004.log')));
  assert.equal(git(seed, ['ls-remote', 'origin', 'refs/heads/main']).split(/\s/)[0], mainSha);
  const clone = path.join(own, '.claude', 'fleet-heartbeat-repo'); assert.equal(git(clone, ['ls-tree', '--name-only', 'HEAD']), 'stalled-sessions');
  fs.appendFileSync(two.localFile, Array.from({ length: 550 }, (_, i) => JSON.stringify({ at: i })).join('\n') + '\n');
  const three = publishHourlyHeartbeat({ home: own, repo: seed, hostname: '000KimPC', account: 'kim@orgiast.jp' }); assert.equal(three.pushed, true);
  assert.equal(fs.readFileSync(path.join(clone, 'stalled-sessions', '000.log'), 'utf8').trim().split('\n').length, 500);
  let pushes = 0;
  const retried = publishHourlyHeartbeat({ home: own, repo: seed, hostname: '000KimPC', account: 'kim@orgiast.jp', exec: (cmd, args, opts) => {
    if (args.includes('push') && ++pushes < 3) throw Object.assign(new Error('rejected'), { stderr: 'non-fast-forward' });
    return execFileSync(cmd, args, opts);
  } });
  assert.equal(retried.pushed, true, retried.line); assert.equal(pushes, 3);
});

test('ハートビート: 専用クローンのtracked変更をpatch退避してrebaseを続行する', t => {
  const root = homeFor(t), repo = path.join(root, 'remote.git'), seed = path.join(root, 'seed');
  const git = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git(root, ['init', '--bare', repo]); git(root, ['clone', repo, seed]); git(seed, ['checkout', '--orphan', 'fleet-heartbeat']);
  fs.writeFileSync(path.join(seed, 'seed.txt'), 'clean\n'); git(seed, ['add', '.']); git(seed, ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'seed']); git(seed, ['push', 'origin', 'fleet-heartbeat']);
  const home = path.join(root, 'home'), other = path.join(root, 'other'); fs.mkdirSync(home); fs.mkdirSync(other);
  const first = publishHourlyHeartbeat({ home, repo: seed, hostname: '008PC', account: 'test@example.com' }); assert.equal(first.pushed, true, first.line);
  const clone = path.join(home, '.claude', 'fleet-heartbeat-repo'); fs.writeFileSync(path.join(clone, 'seed.txt'), 'dirty heartbeat clone\n');
  const advanced = publishHourlyHeartbeat({ home: other, repo: seed, hostname: '004PC', account: 'other@example.com' }); assert.equal(advanced.pushed, true, advanced.line);
  const second = publishHourlyHeartbeat({ home, repo: seed, hostname: '008PC', account: 'test@example.com' });
  assert.equal(second.pushed, true, second.line);
  assert.ok(second.discardedPatch);
  assert.match(fs.readFileSync(second.discardedPatch, 'utf8'), /dirty heartbeat clone/);
  assert.equal(git(clone, ['status', '--porcelain', '--untracked-files=no']), '');
});

test('ハートビート: rebaseにもcommitter identityを指定する', t => {
  const root = homeFor(t), repo = path.join(root, 'remote.git'), seed = path.join(root, 'seed'), home = path.join(root, 'home');
  const git = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git(root, ['init', '--bare', repo]); git(root, ['clone', repo, seed]);
  fs.mkdirSync(home);
  publishHourlyHeartbeat({ home, repo: seed, hostname: '019PC', account: 'test@example.com' });
  const calls = [];
  publishHourlyHeartbeat({ home, repo: seed, hostname: '019PC', account: 'test@example.com', exec: (cmd, args, opts) => {
    calls.push(args);
    return execFileSync(cmd, args, opts);
  } });
  const rebase = calls.find(args => args.includes('rebase') && !args.includes('--abort'));
  assert.ok(rebase);
  assert.deepEqual(rebase.slice(0, 4), [...HEARTBEAT_GIT_GC_ARGS]);
  assert.deepEqual(rebase.slice(4, 8), ['-c', 'user.name=Orgiast heartbeat', '-c', 'user.email=heartbeat@orgiast.jp']);
});

function mockHeartbeatGit(args) {
  if (args.includes('branch') && args.includes('--show-current')) return 'fleet-heartbeat';
  if (args.includes('ls-remote')) return 'abc123\trefs/heads/fleet-heartbeat';
  if (args.includes('diff') && args.includes('--cached') && args.includes('--quiet')) {
    const error = new Error('diff');
    error.status = 1;
    throw error;
  }
  return '';
}

test('ハートビート: 11分前の index.lock が残っていても publish が成功する', t => {
  const home = homeFor(t);
  const dir = path.join(home, '.claude', 'fleet-heartbeat-repo');
  fs.mkdirSync(path.join(dir, '.git', 'refs', 'heads'), { recursive: true });
  const lock = path.join(dir, '.git', 'index.lock');
  fs.writeFileSync(lock, '');
  const now = Date.now();
  const age = new Date(now - 11 * 60_000);
  fs.utimesSync(lock, age, age);
  const result = publishHourlyHeartbeat({
    home, repo: home, hostname: '019PC', account: 'test@example.com', now,
    exec: (_cmd, args) => mockHeartbeatGit(args),
  });
  assert.equal(result.pushed, true, result.line);
  assert.ok(!fs.existsSync(lock));
  assert.ok(!fs.existsSync(heartbeatPublishStatusPath(home)));
});

test('ハートビート: 5分前の index.lock は削除せず失敗する', t => {
  const home = homeFor(t);
  const dir = path.join(home, '.claude', 'fleet-heartbeat-repo');
  fs.mkdirSync(path.join(dir, '.git', 'refs', 'heads'), { recursive: true });
  const lock = path.join(dir, '.git', 'index.lock');
  fs.writeFileSync(lock, '');
  const now = Date.now();
  const age = new Date(now - 5 * 60_000);
  fs.utimesSync(lock, age, age);
  let gitCalls = 0;
  const result = publishHourlyHeartbeat({
    home, repo: home, hostname: '019PC', account: 'test@example.com', now,
    exec: () => { gitCalls++; return ''; },
  });
  assert.equal(result.pushed, false);
  assert.equal(gitCalls, 0, 'young lock must fail before git');
  assert.ok(fs.existsSync(lock));
  assert.match(JSON.parse(result.line).error, /git lock busy: index\.lock/);
  const status = JSON.parse(fs.readFileSync(heartbeatPublishStatusPath(home), 'utf8'));
  assert.equal(status.ok, false);
  assert.equal(status.id, 'heartbeat-publish');
  assert.ok(buildBeacon({ home, label: '019', identity: {}, pcMap: {} }).failing.includes('heartbeat-publish'));
});

test('ハートビート: git 呼び出しに gc.auto=0 が付く', t => {
  const home = homeFor(t);
  const dir = path.join(home, '.claude', 'fleet-heartbeat-repo');
  fs.mkdirSync(path.join(dir, '.git', 'refs', 'heads'), { recursive: true });
  const calls = [];
  publishHourlyHeartbeat({
    home, repo: home, hostname: '019PC', account: 'test@example.com',
    exec: (_cmd, args) => { calls.push(args); return mockHeartbeatGit(args); },
  });
  assert.ok(calls.length > 0);
  for (const args of calls) assert.deepEqual(args.slice(0, 4), [...HEARTBEAT_GIT_GC_ARGS]);
});

test('ハートビート: 11分前の refs/remotes/origin/fleet-heartbeat.lock が回収される', t => {
  const home = homeFor(t);
  const dir = path.join(home, '.claude', 'fleet-heartbeat-repo');
  fs.mkdirSync(path.join(dir, '.git', 'refs', 'remotes', 'origin'), { recursive: true });
  const lock = path.join(dir, '.git', 'refs', 'remotes', 'origin', 'fleet-heartbeat.lock');
  fs.writeFileSync(lock, '');
  const now = Date.now();
  const ageElevenMinutes = new Date(now - 11 * 60_000);
  fs.utimesSync(lock, ageElevenMinutes, ageElevenMinutes);

  // Mock exec function to avoid actual git commands
  const result = publishHourlyHeartbeat({
    home, repo: home, hostname: '019PC', account: 'test@example.com', now,
    exec: (_cmd, args) => {
      // Mock successful git operations
      if (args.includes('branch') && args.includes('--show-current')) return 'fleet-heartbeat';
      if (args.includes('ls-remote')) return 'abc123\trefs/heads/fleet-heartbeat';
      if (args.includes('diff') && args.includes('--cached') && args.includes('--quiet')) {
        const error = new Error('diff');
        error.status = 1;
        throw error;
      }
      return '';
    },
  });

  // Assert that the lock file is removed and publish succeeds
  assert.equal(result.pushed, true, result.line);
  assert.ok(!fs.existsSync(lock));
});

test('ハートビート: 5分前の refs/remotes/origin/fleet-heartbeat.lock は削除せず失敗する', t => {
  const home = homeFor(t);
  const dir = path.join(home, '.claude', 'fleet-heartbeat-repo');
  fs.mkdirSync(path.join(dir, '.git', 'refs', 'remotes', 'origin'), { recursive: true });
  const lock = path.join(dir, '.git', 'refs', 'remotes', 'origin', 'fleet-heartbeat.lock');
  fs.writeFileSync(lock, '');
  const now = Date.now();
  const ageFiveMinutes = new Date(now - 5 * 60_000);
  fs.utimesSync(lock, ageFiveMinutes, ageFiveMinutes);

  let gitCalls = 0;
  const result = publishHourlyHeartbeat({
    home, repo: home, hostname: '019PC', account: 'test@example.com', now,
    exec: () => { gitCalls++; return ''; },
  });

  // Assert that the operation fails due to young lock and lock file remains
  assert.equal(result.pushed, false);
  assert.equal(gitCalls, 0, 'young lock must fail before git');
  assert.ok(fs.existsSync(lock));
  assert.match(JSON.parse(result.line).error, /git lock busy: fleet-heartbeat\.lock/);
  const status = JSON.parse(fs.readFileSync(heartbeatPublishStatusPath(home), 'utf8'));
  assert.equal(status.ok, false);
  assert.equal(status.id, 'heartbeat-publish');
});

test('ハートビート: corrupt エラー時にディレクトリが rename され削除されない', t => {
  const home = homeFor(t);
  const dir = path.join(home, '.claude', 'fleet-heartbeat-repo');
  fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'keep.txt'), 'payload');
  const now = new Date(2026, 10, 26, 10, 2, 3).getTime();
  const result = publishHourlyHeartbeat({
    home, repo: home, hostname: '019PC', account: 'test@example.com', now,
    exec: () => { throw Object.assign(new Error('fatal: packfile ... index unavailable'), { stderr: 'index unavailable' }); },
  });
  assert.equal(result.pushed, false);
  assert.ok(!fs.existsSync(dir));
  const broken = path.join(home, '.claude', 'fleet-heartbeat-repo.broken-20261126100203');
  assert.ok(fs.existsSync(broken));
  assert.equal(fs.readFileSync(path.join(broken, 'keep.txt'), 'utf8'), 'payload');
  assert.match(JSON.parse(fs.readFileSync(heartbeatPublishStatusPath(home), 'utf8')).reason, /index unavailable/);
});

test('push失敗もローカル1行を残し致命傷にしない', t => {
  const home = homeFor(t);
  const result = publishHourlyHeartbeat({ home, repo: home, label: '019', account: 'test@example.com', exec: () => { throw new Error('offline'); } });
  assert.equal(result.pushed, false); const rows = fs.readFileSync(result.localFile, 'utf8').trim().split('\n'); assert.equal(rows.length, 1); assert.match(JSON.parse(rows[0]).error, /offline/);
});

test('ハートビート: 起動時に古い rebase-merge を abort する', t => {
  const root = homeFor(t), repo = path.join(root, 'remote.git'), seed = path.join(root, 'seed'), home = path.join(root, 'home');
  const git = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git(root, ['init', '--bare', repo]); git(root, ['clone', repo, seed]);
  fs.mkdirSync(home);
  // First heartbeat: create clone and push first entry
  publishHourlyHeartbeat({ home, repo: seed, hostname: '019PC', account: 'test@example.com' });
  const clone = path.join(home, '.claude', 'fleet-heartbeat-repo');
  const rebaseMerge = path.join(clone, '.git', 'rebase-merge');
  // Simulate stale rebase state by creating the marker directory
  fs.mkdirSync(rebaseMerge, { recursive: true });
  let aborted = false;
  const result = publishHourlyHeartbeat({ home, repo: seed, hostname: '019PC', account: 'test@example.com', exec: (cmd, args, opts) => {
    // Mock successful abort: clean up the directory to simulate what git would do
    if (cmd === 'git' && args.includes('rebase') && args.includes('--abort')) {
      aborted = true;
      try { fs.rmSync(rebaseMerge, { recursive: true }); } catch {}
      return '';
    }
    return execFileSync(cmd, args, opts);
  } });
  assert.equal(aborted, true, 'rebase --abort should be called on stale state');
  assert.ok(!fs.existsSync(rebaseMerge), 'rebase-merge should be cleaned up');
  assert.equal(result.pushed, true, result.line);
});

test('ハートビート: rebase 失敗時に abort してエラーログに記録する', t => {
  const root = homeFor(t), repo = path.join(root, 'remote.git'), seed = path.join(root, 'seed'), home = path.join(root, 'home');
  const git = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git(root, ['init', '--bare', repo]); git(root, ['clone', repo, seed]);
  fs.mkdirSync(home);
  // First heartbeat: create clone and push first entry so remote branch exists
  publishHourlyHeartbeat({ home, repo: seed, hostname: '019PC', account: 'test@example.com' });
  let aborted = false;
  const result = publishHourlyHeartbeat({ home, repo: seed, hostname: '019PC', account: 'test@example.com', exec: (cmd, args, opts) => {
    // Fail the actual rebase command (not --abort)
    if (cmd === 'git' && args.includes('rebase') && !args.includes('--abort') && args.indexOf('rebase') > 0) {
      throw Object.assign(new Error('rebase conflict'), { stderr: 'conflict', status: 1 });
    }
    if (cmd === 'git' && args.includes('rebase') && args.includes('--abort')) aborted = true;
    return execFileSync(cmd, args, opts);
  } });
  assert.equal(aborted, true, 'rebase --abort should clean up after failure');
  assert.equal(result.pushed, false);
  assert.match(JSON.parse(result.line).error, /rebase conflict/);
});

test('hourly: GPT-OSS reasoning は low、400/unusable はモデル単位で休止、試行を二重記録しない', async t => {
  const home = homeFor(t), cache = memoryCache(), attempts = [];
  const call = async opts => {
    attempts.push(opts.start.model);
    const payload = JSON.parse(opts.payloadFor(opts.start).init.body);
    if (opts.start.model === 'openai/gpt-oss-120b' && opts.start.provider === 'openrouter') {
      assert.deepEqual(payload.reasoning, { effort: 'low' });
      assert.equal(opts.validateResponse({ choices: [{ message: { content: '' } }] }).reason, 'empty-decision');
      await opts.onAttempt({ status: 'http_400', candidate: opts.start });
      throw new Error('HTTP400');
    }
    if (opts.start.model.endsWith(':free')) {
      assert.equal(opts.validateResponse({ choices: [{ message: { content: 'not JSON' } }] }).reason, 'invalid-json-decision');
      await opts.onAttempt({ status: 'unusable', candidate: opts.start });
      throw new Error('invalid-json-decision');
    }
    return { response: new Response(JSON.stringify({ choices: [{ message: { content: '{"action":"done","reason":"完了","nextStep":""}' } }] })) };
  };
  for (const sessionId of ['one', 'two']) {
    const result = await classifyHourly({ sessionId, lastLineHash: sessionId, hourlyTail: 'log' }, { home, cache, call, loadKey: () => 'fixture' });
    assert.equal(result.action, 'done');
  }
  assert.deepEqual(attempts, ['google/gemma-4-31b-it:free', 'openai/gpt-oss-120b', 'gemini-3.6-flash', 'gemini-3.6-flash']);
  assert.equal(fs.existsSync(path.join(home, '.claude', 'executor-usage.jsonl')), false);
});

test('OAuth refresh strips inherited model overrides without changing the parent env', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'oauth-model-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const env = Object.freeze({
    ANTHROPIC_MODEL: 'override',
    ANTHROPIC_DEFAULT_HAIKU_MODEL: 'override',
    ANTHROPIC_DEFAULT_OPUS_MODEL: 'override',
    ANTHROPIC_DEFAULT_SONNET_MODEL: 'override',
  });
  await refreshClaudeOauthViaCli({ home, executable: 'stub', env, execFile: async (_exe, _args, options) => {
    for (const key of Object.keys(env)) assert.equal(Object.hasOwn(options.env, key), false, key);
    return { stdout: '{}' };
  } });
});

test('OAuth refresh logs health_probe on success and failure without credentials', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'oauth-category-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  await refreshClaudeOauthViaCli({ home, executable: 'stub', env: {}, execFile: async (_exe, _args, options) => {
    assert.equal(options.env.ORGIAST_LLM_CATEGORY, 'health_probe');
    return { stdout: JSON.stringify({ usage: { input_tokens: 1, output_tokens: 1 } }) };
  } });
  await assert.rejects(refreshClaudeOauthViaCli({ home, executable: 'stub', env: {}, execFile: async () => { throw new Error('fixture-failure'); } }), /fixture-failure/);
  const rows = fs.readFileSync(path.join(home, '.claude', 'executor-usage.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(rows.map(row => row.status), ['ok', 'error']);
  assert.ok(rows.every(row => row.category === 'health_probe' && row.caller === 'stalled-session-resume'));
});
