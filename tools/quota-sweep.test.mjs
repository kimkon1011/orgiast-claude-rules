import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { normalizeLandedChecks, filterWindowsForCurrentAuth, isTransientWindowReadError, claudeWindowReader, commandRunner, indexLockPath, tryRemoveStaleIndexLock, queueRepeatedFailure, queueRepeatedDeferral, writeWorktreePointer, prepareTree, preserveDirtyTree, DEFAULT_GOAL, MAX_TICKS, selectGoal, tickPrompt, contractPrompt, canRunWindow, interactiveClaude, main, makeLedger, runSweep, parseOutput, acquireLock, readWorktreePointer, createPullRequest } from './quota-sweep.mjs';
import { runBounded, killTree } from './lib/quota-sweep-process.mjs';
import { interactiveCodex, wslPath } from './lib/quota-sweep-host.mjs';
import { decideSweep, resetKey, sameReset } from './lib/quota-windows.mjs';
const now = Date.UTC(2026, 9, 21), minute = 60_000;
const decision = { provider: 'claude', window: '5h', usedPercent: 40, resetsAt: now + 60 * minute, deadline: now + 57 * minute };
const windows = [{ provider: 'claude', window: '5h', usedPercent: 40, resetsAt: decision.resetsAt }, { provider: 'claude', window: '7d', usedPercent: 20, resetsAt: now + 500 * minute }];
const temp = t => { const p = fs.mkdtempSync(path.join(os.tmpdir(), 'quota-sweep-')); t.after(() => fs.rmSync(p, { recursive: true, force: true })); return p; };
test('goal selection priority and none fallback', () => {
  const handoff = '## 残TODO\n1. fix import\n';
  assert.deepEqual(selectGoal({ goals: '- [x] done\n- [ ] test goal', handoff }), { goal: 'test goal', goalSource: 'quota-sweep-goals.md' });
  assert.equal(selectGoal({ handoff }).goal, 'fix import');
  assert.equal(selectGoal({ handoff: '## 残TODO\n1. なし\n' }).goal, null);
});
test('prompt binds slug, cumulative cap and proven FINAL', () => {
  assert.match(tickPrompt('quota-sweep-claude'), /^\[headless:quota-sweep\]/);
  assert.match(tickPrompt('quota-sweep-claude'), /\.loop\/quota-sweep-claude.md/);
  assert.match(tickPrompt('quota-sweep-claude'), /FINAL only when every criterion is proved/);
  assert.match(contractPrompt('codex', 'quota-sweep-codex', 'goal'), /\$makeloop:makeloop/);
  assert.ok(contractPrompt('claude', 'slug', 'goal').includes(`累積上限 ${MAX_TICKS}`));
});
test('terminal windows never rerun; failed/running gets one retry only', () => {
  assert.equal(canRunWindow({}, decision), true);
  for (const outcome of ['final', 'ceiling', 'exhausted', 'deadline', 'no-goal']) assert.equal(canRunWindow({ lastRun: { claude: { [decision.resetsAt]: { outcome } } } }, decision), false);
  for (const outcome of ['failed', 'running']) {
    assert.equal(canRunWindow({ lastRun: { claude: { [decision.resetsAt]: { outcome, attempts: 1 } } } }, decision), true);
    assert.equal(canRunWindow({ lastRun: { claude: { [decision.resetsAt]: { outcome, attempts: 2 } } } }, decision), false);
  }
});
test('interactive transcript detection distinguishes headless, age and first prompt', t => {
  const home = temp(t), dir = path.join(home, '.claude/projects/repo'); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'session.jsonl');
  const write = prompt => { fs.writeFileSync(file, JSON.stringify({ type: 'user', message: { content: [{ type: 'text', text: prompt }] } }) + '\n'); fs.utimesSync(file, now / 1000, now / 1000); };
  write('[headless:quota-sweep]\ngoal'); assert.equal(interactiveClaude({ home, now }), false);
  write('help'); assert.equal(interactiveClaude({ home, now }), true);
  assert.equal(interactiveClaude({ home, now: now + 11 * minute }), false);
});
test('SDK の単発実行（entrypoint=sdk-cli）は対話利用として数えない', t => {
  const home = temp(t), dir = path.join(home, '.claude/projects/repo'); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'probe.jsonl');
  const write = rows => { fs.writeFileSync(file, rows.map(r => JSON.stringify(r)).join('\n') + '\n'); fs.utimesSync(file, now / 1000, now / 1000); };
  // 2026-10-24T16:11Z の failed(interactive-active) の再現: cwd=C:\WINDOWS\system32 で
  // "OK とだけ返してください" を1回だけ実行した sdk-cli の記録。対話セッションではない。
  write([
    { type: 'attachment', entrypoint: 'sdk-cli', cwd: 'C:\\WINDOWS\\system32' },
    { type: 'user', message: { content: [{ type: 'text', text: 'OK とだけ返してください' }] } },
  ]);
  assert.equal(interactiveClaude({ home, now }), false);
  // cli の対話セッションは従来どおり検出する
  write([{ type: 'attachment', entrypoint: 'cli' }, { type: 'user', message: { content: [{ type: 'text', text: 'help' }] } }]);
  assert.equal(interactiveClaude({ home, now }), true);
});
test('Codex TUI vs exec and host path conversion', () => {
  assert.equal(interactiveCodex('/usr/bin/node /usr/bin/codex --model model'), true);
  assert.equal(interactiveCodex('/usr/bin/codex exec -s workspace-write -'), false);
  assert.equal(interactiveCodex('/bin/ps -eo args='), false);
  assert.equal(wslPath('C:\\Users\\kim\\repo'), '/mnt/c/Users/kim/repo');
});
test('dry run calls no spawn and creates no state, even with eligible windows', async t => {
  const home = temp(t); let calls = 0;
  const result = await main(['--dry-run', '--json', '--home', home], { now: () => now, readWindows: async () => windows, spawnImpl: () => { calls++; throw new Error('unexpected spawn'); }, print: () => {} });
  assert.equal(result.decision.length, 1); assert.equal(calls, 0); assert.equal(fs.existsSync(path.join(home, '.claude/quota-sweep-state.json')), false);
});
test('ledger schema preserves unknown usage and elapsed seconds', () => {
  const row = makeLedger({ decision, startedAt: now, endedAt: now + 2000, goal: 'test', goalSource: 'builtin', outcome: 'deadline' });
  assert.deepEqual(Object.keys(row), ['ts', 'provider', 'window', 'resetsAt', 'usedBefore', 'usedAfter', 'ticks', 'outcome', 'goal', 'goalSource', 'branch', 'prUrl', 'reason', 'failureKey', 'stopOutcome', 'deliveryError', 'durationSec']);
  assert.equal(row.durationSec, 2); assert.equal(row.usedAfter, null);
});
test('deadline kills process tree, never spawns after deadline', async () => {
  const child = new EventEmitter(); child.pid = 123; child.stdout = new PassThrough(); child.stderr = new PassThrough(); child.stdin = new PassThrough();
  let callback, killed = 0, calls = 0;
  const result = runBounded('fixture', [], { deadline: now + 1000, now: () => now, watchdog: false, platform: 'win32', spawnImpl: () => { calls++; return child; }, setTimer: fn => { callback = fn; return 1; }, clearTimer: () => {}, kill: pid => { assert.equal(pid, 123); killed++; child.emit('close', null); } });
  callback(); assert.equal((await result).timedOut, true); assert.equal(killed, 1);
  assert.equal((await runBounded('fixture', [], { deadline: now, now: () => now, spawnImpl: () => calls++ })).timedOut, true);
  assert.equal(calls, 1);
  let args; killTree(123, { platform: 'win32', spawnImpl: (exe, argv) => { assert.equal(exe, 'taskkill'); args = argv; return { status: 0 }; } });
  assert.deepEqual(args, ['/PID', '123', '/T', '/F']);
});
// 2026-10-26T20:17Z 実測: 期限到達時に watchdog と親のタイマーが同時に taskkill し、後勝ち側は
// 「プロセスが見つかりません」exit 128 になる（子は既に終了済み = 正常な二重 kill）。
// 2026-11-02 実測: Node.js spawnSync 経由だと taskkill は exit 255 を返す（native Windows API）。
// 128/255 は POSIX 分岐の ESRCH と同様に無視し、stderr / ledger の reason を汚さないこと。
// 0 ・ 128 ・ 255 以外（例: 1 = アクセス拒否）は子が残るため従来どおり投げること。
test('killTree tolerates taskkill 128 (process already exited)', () => {
  killTree(123, { platform: 'win32', spawnImpl: () => ({ status: 128 }) }); // must not throw
  assert.throws(() => killTree(123, { platform: 'win32', spawnImpl: () => ({ status: 1 }) }), /taskkill failed: 1/);
  assert.throws(() => killTree(123, { platform: 'win32', spawnImpl: () => ({ error: new Error('ENOENT') }) }), /ENOENT/);
});
test('killTree tolerates taskkill 255 (spawnSync native Windows path)', () => {
  // Node.js spawnSync 経由で taskkill を呼ぶと、プロセス不在時に 255 が返る（Git Bash の 128 に相当）。
  killTree(123, { platform: 'win32', spawnImpl: () => ({ status: 255 }) }); // must not throw
});
test('killTree tolerates taskkill ETIMEDOUT (kill timed out)', () => {
  // ETIMEDOUT from spawnSync means taskkill didn't finish within the 10s timeout.
  // This is normal at deadline (race: watchdog and parent both try to kill).
  killTree(123, { platform: 'win32', spawnImpl: () => ({ status: null, error: Object.assign(new Error('spawnSync taskkill ETIMEDOUT'), { code: 'ETIMEDOUT' }) }) }); // must not throw
  // Other error codes should still throw
  assert.throws(() => killTree(123, { platform: 'win32', spawnImpl: () => ({ status: null, error: Object.assign(new Error('spawnSync taskkill ENOENT'), { code: 'ENOENT' }) }) }), /ENOENT/);
});
test('FINAL only from final structured message, never quoted tool text', () => {
  assert.equal(parseOutput(JSON.stringify({ result: 'ITERATING: FINAL is not proven' })).final, false);
  assert.equal(parseOutput(JSON.stringify({ result: 'FINAL\nall evidence recorded', usage: { input_tokens: 4, output_tokens: 5 } })).final, true);
  assert.equal(parseOutput(JSON.stringify({ type: 'item.completed', item: { type: 'command_execution', text: 'FINAL' } })).final, false);
  assert.equal(parseOutput(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'FINAL' } })).final, true);
});
test('lock respects live/unknown owner and reclaims dead PID', t => {
  const file = path.join(temp(t), 'lock'); fs.writeFileSync(file, JSON.stringify({ pid: 999, startedAt: 'old' }));
  assert.equal(acquireLock(file, { alive: () => true }), null);
  const release = acquireLock(file, { alive: () => false }); assert.equal(typeof release, 'function'); release(); assert.equal(fs.existsSync(file), false);
});
// 2026-10-21 実測: worktree の .git が EPERM で開けず prepareTree が ticks=0 で6連続 failed。
// chmod して再試行し、Windows ネイティブ git なら絶対パスのまま続行することを固定する。
function worktreeFixture(t) {
  const home = temp(t), tree = path.join(home, '.claude', 'quota-sweep-repo');
  const shared = path.join(home, '.claude', 'nightly-repo'), sharedPointer = path.join(shared, '.git', 'worktrees', 'quota-sweep-repo');
  fs.mkdirSync(path.join(shared, '.git'), { recursive: true });
  fs.writeFileSync(path.join(shared, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  fs.mkdirSync(tree, { recursive: true });
  fs.writeFileSync(path.join(tree, '.git'), `gitdir: ${sharedPointer}\n`);
  const eperm = () => Object.assign(new Error('EPERM: operation not permitted, open'), { code: 'EPERM' });
  const run = (_exe, args) => args[0] === 'rev-parse' ? 'base' : '';
  return { home, tree, sharedPointer, eperm, run };
}
test('prepareTree は NUL 破損した shared HEAD を main ref の確認後に復元してから fetch する', t => {
  const { home } = worktreeFixture(t), shared = path.join(home, '.claude', 'nightly-repo');
  fs.mkdirSync(path.join(shared, '.git', 'refs', 'heads'), { recursive: true });
  fs.writeFileSync(path.join(shared, '.git', 'HEAD'), Buffer.alloc(41));
  fs.writeFileSync(path.join(shared, '.git', 'refs', 'heads', 'main'), `${'a'.repeat(40)}\n`);
  const calls = [], logs = [];
  prepareTree({ home, provider: 'codex', previous: null, log: text => logs.push(text), run: (_exe, args) => {
    calls.push(args);
    if (args[0] === 'rev-parse') return 'base';
    return '';
  } });
  assert.equal(fs.readFileSync(path.join(shared, '.git', 'HEAD'), 'utf8'), 'ref: refs/heads/main\n');
  assert.equal(calls[0][0], 'fetch');
  assert.match(logs[0], /repaired invalid shared repository HEAD/);
});
test('prepareTree は local main が無ければ packed origin/main へ detached HEAD を復元する', t => {
  const { home } = worktreeFixture(t), shared = path.join(home, '.claude', 'nightly-repo');
  fs.mkdirSync(path.join(shared, '.git'), { recursive: true });
  const head = path.join(shared, '.git', 'HEAD'); fs.writeFileSync(head, Buffer.alloc(41));
  fs.writeFileSync(path.join(shared, '.git', 'packed-refs'), `${'b'.repeat(40)} refs/remotes/origin/main\n`);
  prepareTree({ home, provider: 'codex', previous: null, run: (_exe, args) => args[0] === 'rev-parse' ? 'base' : '' });
  assert.equal(fs.readFileSync(head, 'utf8'), `${'b'.repeat(40)}\n`);
});
test('prepareTree は main ref の裏付けがない壊れた shared HEAD を書き換えない', t => {
  const { home } = worktreeFixture(t), shared = path.join(home, '.claude', 'nightly-repo');
  const head = path.join(shared, '.git', 'HEAD'); fs.writeFileSync(head, Buffer.alloc(41));
  assert.throws(() => prepareTree({ home, provider: 'codex', previous: null, run: () => assert.fail('fetch must not run') }), /no verified main ref/);
  assert.deepEqual(fs.readFileSync(head), Buffer.alloc(41));
});
test('prepareTree は dirty を commit・push してから新ブランチへ進む', t => {
  const { home } = worktreeFixture(t); const calls = []; let statuses = 0;
  const run = (_exe, args) => {
    calls.push(args);
    if (args[0] === 'status') return statuses++ === 0 ? ' M tools/work.mjs' : '';
    if (args[0] === 'branch') return 'quota-sweep/prior';
    if (args[0] === 'rev-parse') return 'base';
    return '';
  };
  assert.doesNotThrow(() => prepareTree({ home, provider: 'codex', run, previous: null }));
  const verbs = calls.map(args => args[0] === '-c' ? 'commit' : args[0]);
  assert.ok(verbs.indexOf('commit') >= 0);
  assert.ok(verbs.indexOf('commit') < verbs.indexOf('push'));
  assert.ok(verbs.indexOf('push') < verbs.indexOf('checkout'));
  // :!.loop の status（2回）＋ .loop/ の status（1回）＝3回
  assert.equal(statuses, 3);
  // :!.loop を付けると git 2.55 は exit 1 で拒否し救済 commit が作られない（2026-10-24 実測）。
  assert.deepEqual(calls.find(args => args[0] === 'add'), ['add', '-A', '--', '.']);
});
test('prepareTree は他レーンが別ブランチへ切り替えていても前回ブランチへ戻って再開する', t => {
  const { home } = worktreeFixture(t); const calls = [];
  const run = (_exe, args) => {
    calls.push(args);
    if (args[0] === 'branch' && args[1] === '--show-current') return 'quota-sweep/other-lane';
    if (args[0] === 'branch' && args[1] === '--list') return '  quota-sweep/prior';
    return '';
  };
  const prepared = prepareTree({ home, provider: 'claude', run, previous: { branch: 'quota-sweep/prior', base: 'b1', outcome: 'failed' } });
  assert.equal(prepared.branch, 'quota-sweep/prior');
  assert.deepEqual(calls.find(args => args[0] === 'switch'), ['switch', 'quota-sweep/prior']);
});
test('prepareTree は前回ブランチが消えていれば従来メッセージで停止する', t => {
  const { home } = worktreeFixture(t);
  const run = (_exe, args) => args[0] === 'branch' && args[1] === '--show-current' ? 'quota-sweep/other-lane' : '';
  assert.throws(() => prepareTree({ home, provider: 'claude', run, previous: { branch: 'quota-sweep/prior', base: 'b1', outcome: 'failed' } }), /Interrupted branch changed/);
});
test('prepareTree は救済 commit 後も dirty なら従来メッセージで停止する', t => {
  const { home } = worktreeFixture(t);
  const run = (_exe, args) => args[0] === 'status' ? ' M tools/work.mjs' : args[0] === 'branch' ? 'quota-sweep/prior' : '';
  assert.throws(() => prepareTree({ home, provider: 'codex', run, previous: null }), /Uncommitted prior work preserved in quota-sweep-repo; reconcile before starting a new branch/);
});
test('preserveDirtyTree は push 失敗を warning にしてローカル commit を保持する', t => {
  const { tree } = worktreeFixture(t); const logs = [];
  const result = preserveDirtyTree({ home: os.tmpdir(), tree, now: () => Date.UTC(2026, 9, 24, 1, 2, 3), log: text => logs.push(text), run: (_exe, args) => {
    if (args[0] === 'branch') return 'quota-sweep/prior';
    if (args[0] === 'push') throw new Error('offline');
    return '';
  } });
  assert.deepEqual(result, { branch: 'quota-sweep/prior', pushed: false, warning: 'preserved locally but push failed: offline' });
  assert.match(logs[0], /push failed: offline/);
});
test('preserveDirtyTree は detached HEAD に rescue ブランチを作る', t => {
  const { tree } = worktreeFixture(t); const calls = [];
  const result = preserveDirtyTree({ home: os.tmpdir(), tree, now: () => Date.UTC(2026, 9, 24, 1, 2, 3), run: (_exe, args) => { calls.push(args); return ''; } });
  assert.equal(result.branch, 'quota-sweep/rescue-20261024-010203');
  assert.deepEqual(calls[1], ['switch', '-c', result.branch]);
  assert.equal(result.pushed, true);
});
test('readWorktreePointer/writeWorktreePointer は EPERM のあと chmod して再試行する', t => {
  const file = path.join(temp(t), '.git');
  let reads = 0, writes = 0, chmods = 0;
  const read = readWorktreePointer(file, { readFile: () => { if (++reads === 1) throw Object.assign(new Error('x'), { code: 'EPERM' }); return 'gitdir: ../repo/.git/worktrees/x\n'; }, chmod: () => { chmods++; } });
  assert.equal(read, '../repo/.git/worktrees/x');
  assert.equal(chmods, 1); assert.equal(reads, 2);
  const seen = [];
  writeWorktreePointer(file, 'gitdir: rel\n', { writeFile: (_f, value) => { seen.push(value); if (++writes === 1) throw Object.assign(new Error('x'), { code: 'EPERM' }); }, chmod: () => { chmods++; } });
  assert.equal(writes, 2); assert.deepEqual(seen, ['gitdir: rel\n', 'gitdir: rel\n']); assert.equal(chmods, 2);
});
test('prepareTree は一時的な EPERM でも相対ポインタを書いて続行する', t => {
  const { home, tree, sharedPointer, eperm, run } = worktreeFixture(t);
  let writes = 0, chmods = 0;
  const io = { writeFile: (file, value) => { if (++writes === 1) throw eperm(); fs.writeFileSync(file, value); }, chmod: () => { chmods++; } };
  const prepared = prepareTree({ home, provider: 'codex', run, previous: null, io });
  assert.equal(prepared.tree, tree); assert.equal(prepared.base, 'base'); assert.equal(prepared.pointerWarning, undefined);
  assert.equal(writes, 2); assert.equal(chmods, 1);
  assert.equal(fs.readFileSync(path.join(tree, '.git'), 'utf8'), `gitdir: ${path.relative(tree, sharedPointer).replaceAll('\\', '/')}\n`);
});
test('prepareTree は書き込み不能でも native git なら落とさず、WSL 用の相対化が要るときだけ落とす', t => {
  const { home, tree, sharedPointer, eperm, run } = worktreeFixture(t);
  const io = { writeFile: () => { throw eperm(); }, chmod: () => {} };
  const prepared = prepareTree({ home, provider: 'codex', run, previous: null, io });
  assert.equal(prepared.tree, tree); assert.match(prepared.pointerWarning, /EPERM/);
  assert.equal(fs.readFileSync(path.join(tree, '.git'), 'utf8'), `gitdir: ${sharedPointer}\n`);
  assert.throws(() => prepareTree({ home, provider: 'codex', run, previous: null, io, needRelativePointer: true }), /EPERM/);
  // 読み取りが EPERM のままなら、native でも worktree は使えないので落とす。
  assert.throws(() => prepareTree({ home, provider: 'codex', run, previous: null, io: { readFile: () => { throw eperm(); }, chmod: () => {} } }), /EPERM/);
});
// 2026-11-02 実測: quota-sweep-repo に追跡された .loop/quota-sweep-claude-state.md があり、
// ローカル変更があると git checkout --detach origin/main が「Your local changes to the following files
// would be overwritten by checkout: .loop/quota-sweep-claude-state.md」で失敗する。
// prepareTree は .loop/ の追跡ファイルを復元してから checkout する。
test('prepareTree は追跡された .loop/ ファイルのローカル変更を復元してから checkout する', t => {
  const { home, tree } = worktreeFixture(t); const commands = [];
  const run = (_exe, args) => {
    commands.push(args);
    if (args[0] === 'status' && args[1] === '--porcelain') {
      // 通常の作業ファイルは clean、.loop/ にのみ変更がある状態
      if (args[2] === '--') {
        if (args[3] === '.loop/') return ' M .loop/quota-sweep-claude-state.md';
        return ''; // :!.loop では clean
      }
      return '';
    }
    if (args[0] === 'rev-parse') return 'base';
    if (args[0] === 'branch') return '';
    return '';
  };
  assert.doesNotThrow(() => prepareTree({ home, provider: 'claude', run, previous: null }));
  // .loop/ の status → checkout --quiet -- .loop/ の順が確認できる
  const statusIdx = commands.findIndex(a => a[0] === 'status' && a[3] === '.loop/');
  assert.ok(statusIdx >= 0, '.loop/ status を確認した');
  const resetIdx = commands.findIndex(a => a[0] === 'checkout' && a[1] === 'HEAD' && a[2] === '--' && a[3] === '.loop/');
  assert.ok(resetIdx >= 0, '.loop/ ファイルを復元した');
  assert.ok(resetIdx < commands.findIndex(a => a[0] === 'checkout' && a[1] === '--detach' && a[2] === 'origin/main'),
    '.loop/ の復元はチェックアウトより前');
});

// 2026-11-29: quota-sweep-repo がスタンドアロン clone（.git がディレクトリ）の場合、
// prepareTree はそれを検出して削除し worktree を作り直す。これにより git-status-128 3件連続の再発を防止する。
test('prepareTree は .git がディレクトリのスタンドアロン clone を削除して worktree を作り直す', t => {
  const { home, sharedPointer } = worktreeFixture(t);
  const tree = path.join(home, '.claude', 'quota-sweep-repo');
  // .git をファイル（ポインタ）ではなくディレクトリにする
  fs.rmSync(path.join(tree, '.git'));
  fs.mkdirSync(path.join(tree, '.git'));
  fs.writeFileSync(path.join(tree, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  let recreated = false;
  const run = (_exe, args) => {
    if (args[0] === 'worktree' && args[1] === 'add') {
      // prepareTree が削除した tree ディレクトリを再作成
      fs.mkdirSync(tree, { recursive: true });
      fs.writeFileSync(path.join(tree, '.git'), `gitdir: ${sharedPointer}\n`);
      recreated = true;
      return '';
    }
    if (args[0] === 'status' && args[1] === '--porcelain') return '';
    if (args[0] === 'rev-parse') return 'base';
    return '';
  };
  const logs = [];
  assert.doesNotThrow(() => prepareTree({ home, provider: 'codex', run, previous: null, log: text => logs.push(text) }));
  assert.ok(recreated, 'worktree が作り直された');
  const pointer = readWorktreePointer(path.join(tree, '.git'));
  assert.ok(pointer, 'recreated worktree has valid pointer');
  const hasLog = logs.some(l => l.includes('not a valid worktree'));
  assert.ok(hasLog, 'invalid worktree detection was logged');
});
function context(t, child) {
  const home = temp(t), tree = path.join(home, 'tree'); fs.mkdirSync(path.join(home, '.claude')); fs.mkdirSync(tree);
  fs.writeFileSync(path.join(home, '.claude/quota-sweep-goals.md'), `- [ ] ${DEFAULT_GOAL}\n`);
  const state = {};
  return { home, tree, state, save: () => {}, windows: async () => windows, active: async () => false, log: () => {}, env: {}, now: () => now, claudeExe: 'fixture', sleep: async () => {},
    prepareTree: () => ({ tree, branch: 'quota-sweep/test', base: 'base' }), command: (_exe, args) => args[0] === 'branch' ? 'quota-sweep/test' : args[0] === 'rev-list' ? '0' : '', runChild: child, notify: async () => {} };
}
test('runSweep は FINAL の未コミット作業を救済して同じ実行で配信する', async t => {
  const ctx = context(t, async () => ({ code: 0, stdout: JSON.stringify({ result: 'FINAL' }) }));
  const calls = [], logs = []; let committed = false;
  ctx.log = message => logs.push(message);
  ctx.command = (_exe, args) => {
    calls.push(args);
    if (args[0] === 'branch') return 'quota-sweep/test';
    if (args[0] === 'status') return committed ? '' : ' M tools/work.mjs';
    if (args.includes('commit')) committed = true;
    if (args[0] === 'rev-list') return committed ? '1' : '0';
    if (args[0] === 'pr' && args[1] === 'create') return 'https://github.com/example/repo/pull/1';
    return '';
  };
  await runSweep(decision, ctx);
  const row = ctx.state.lastRun.claude[decision.resetsAt];
  assert.equal(committed, true);
  assert.equal(row.outcome, 'final');
  assert.equal(row.prUrl, 'https://github.com/example/repo/pull/1');
  assert.ok(calls.findIndex(args => args.includes('commit')) < calls.findIndex(args => args[0] === 'rev-list'));
  assert.deepEqual(calls.find(args => args[0] === 'push'), ['push', '-u', 'origin', 'quota-sweep/test']);
  assert.ok(logs.some(message => message.includes('preserved final uncommitted work')));
});
test('runSweep は親 env の非 Claude 経路・モデル指定を claude child へ渡さない', async t => {
  let seen;
  const ctx = context(t, async (_exe, args, opts) => { seen = { args, env: opts.env }; return { code: 0, stdout: JSON.stringify({ result: 'FINAL' }) }; });
  ctx.env = { ANTHROPIC_BASE_URL: 'https://openrouter.ai/api', ANTHROPIC_MODEL: 'deepseek/deepseek-v4-flash', ANTHROPIC_DEFAULT_SONNET_MODEL: 'deepseek/x', CLAUDE_CODE_MAX_CONTEXT_TOKENS: '1000000', ORGIAST_QUOTA_SWEEP_MODEL: 'deepseek/deepseek-v4-flash' };
  await runSweep(decision, ctx);
  for (const k of ['ANTHROPIC_BASE_URL', 'ANTHROPIC_MODEL', 'ANTHROPIC_DEFAULT_SONNET_MODEL', 'CLAUDE_CODE_MAX_CONTEXT_TOKENS']) assert.equal(seen.env[k], undefined, k);
  assert.ok(!seen.args.some(a => String(a).includes('deepseek')), 'モデル引数に非 Claude 名を使わない');
});
test('runSweep は終了時の救済失敗をログに残し outcome を変えない', async t => {
  const ctx = context(t, async () => ({ code: 0, stdout: JSON.stringify({ result: 'FINAL' }) }));
  const logs = [], calls = [];
  ctx.log = message => logs.push(message);
  ctx.command = (_exe, args) => {
    calls.push(args);
    if (args[0] === 'branch') return 'quota-sweep/test';
    if (args[0] === 'status') return ' M tools/work.mjs';
    if (args.includes('commit')) throw new Error('commit failed');
    if (args[0] === 'rev-list') return '0';
    return '';
  };
  await runSweep(decision, ctx);
  assert.equal(ctx.state.lastRun.claude[decision.resetsAt].outcome, 'final');
  assert.ok(logs.some(message => message.includes('final dirty-tree preservation failed: commit failed')));
  assert.equal(calls.some(args => args[0] === 'push'), false);
});
test('fallback contract after generator failure, then final; ledger and usage persisted', async t => {
  let calls = 0;
  const ctx = context(t, async () => ++calls === 1 ? { code: 1, stdout: '' } : { code: 0, stdout: JSON.stringify({ result: 'FINAL', usage: { input_tokens: 10, output_tokens: 2 } }) });
  await runSweep(decision, ctx);
  const row = JSON.parse(fs.readFileSync(path.join(ctx.home, '.claude/quota-sweep.jsonl')));
  assert.equal(row.outcome, 'final'); assert.equal(row.ticks, 1); assert.equal(calls, 2);
  const contract = fs.readFileSync(path.join(ctx.tree, '.loop/quota-sweep-claude.md'), 'utf8');
  assert.ok(contract.includes(DEFAULT_GOAL)); assert.doesNotMatch(contract, /{{\w+}}/);
  const usage = JSON.parse(fs.readFileSync(path.join(ctx.home, '.claude/executor-usage.jsonl'))); assert.equal(usage.tokens, 12);
});
test('two failed ticks stop; before-spawn reservations survive interruption', async t => {
  const ctx = context(t, async () => ({ code: 1, stdout: '' }));
  await runSweep(decision, ctx);
  assert.equal(ctx.state.lastRun.claude[decision.resetsAt].outcome, 'failed');
  assert.equal(ctx.state.lastRun.claude[decision.resetsAt].ticks, 2);
  const budget = JSON.parse(fs.readFileSync(path.join(ctx.tree, '.loop/quota-sweep-claude-budget.json'))); assert.equal(budget.ticks, 2);
});
test('失敗した tick の理由と failureKey は executor-usage にも残す（no_output と誤診させない）', async t => {
  const ctx = context(t, async () => ({ code: 1, stdout: '', stderr: "EPERM: operation not permitted, open '.git'" }));
  await runSweep(decision, ctx);
  const rows = fs.readFileSync(path.join(ctx.home, '.claude/executor-usage.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.ok(rows.length >= 1);
  for (const usage of rows) {
    assert.equal(usage.provider, 'quota-sweep:claude');
    assert.equal(usage.status, 'failed');
    assert.match(usage.reason, /child exit=1/);
    assert.match(usage.reason, /EPERM/);
    assert.equal(usage.failureKey, 'child-1');
  }
});
test('ceiling refreshed before Phase A prevents any model invocation', async t => {
  let calls = 0; const ctx = context(t, async () => { calls++; });
  ctx.windows = async () => windows.map(w => ({ ...w, usedPercent: 98 }));
  await runSweep(decision, ctx); assert.equal(calls, 0); assert.equal(ctx.state.lastRun.claude[decision.resetsAt].outcome, 'ceiling');
});

test('fresh remaining below minimum blocks Phase A even before ceiling', async t => {
  let calls = 0; const ctx = context(t, async () => { calls++; });
  ctx.windows = async () => windows.map(w => ({ ...w, usedPercent: 90 }));
  await runSweep(decision, ctx); assert.equal(calls, 0); assert.equal(ctx.state.lastRun.claude[decision.resetsAt].outcome, 'exhausted');
});
// 2026-10-23T07:10Z/07:25Z 実測: 直前に窓が読めていたのに1回の読み取り失敗で ticks=0 failed になった。
test('利用窓の一時的な読み取り失敗は1回読み直して続行する', async t => {
  let reads = 0, calls = 0;
  const ctx = context(t, async () => { calls++; return { code: 0, stdout: JSON.stringify({ result: 'FINAL' }) }; });
  ctx.windows = async () => (++reads === 1 ? Object.assign([], { reasons: { claude: 'HTTP 429' } }) : windows);
  await runSweep(decision, ctx);
  const row = JSON.parse(fs.readFileSync(path.join(ctx.home, '.claude/quota-sweep.jsonl'), 'utf8').trim());
  assert.equal(row.outcome, 'final'); assert.ok(reads >= 2); assert.ok(calls >= 1);
});
// 2026-10-24T03:54Z 再発: 429 が2秒1回の再試行を越えて続き failed になった。
test('429 が続いても間隔を空けて3回読み直し、読めなければ failed でなく deferred で理由を残す', async t => {
  let calls = 0, reads = 0; const sleeps = []; const ctx = context(t, async () => { calls++; });
  ctx.sleep = async ms => { sleeps.push(ms); };
  ctx.windows = async () => { reads++; return Object.assign([], { reasons: { claude: 'HTTP 429' } }); };
  await runSweep(decision, ctx);
  const row = JSON.parse(fs.readFileSync(path.join(ctx.home, '.claude/quota-sweep.jsonl'), 'utf8').trim());
  assert.equal(row.outcome, 'deferred'); assert.equal(row.failureKey, null);
  assert.match(row.reason, /HTTP 429/); assert.equal(calls, 0);
  assert.deepEqual(sleeps, [2000, 15000, 30000]);
  const usage = JSON.parse(fs.readFileSync(path.join(ctx.home, '.claude/executor-usage.jsonl'), 'utf8').trim());
  assert.equal(usage.status, 'deferred'); assert.match(usage.reason, /HTTP 429/); assert.equal(usage.failureKey, undefined);
  assert.equal(canRunWindow(ctx.state, decision), true);
});
test('一時障害でない窓情報不足は従来どおり failed(window-info)', async t => {
  const ctx = context(t, async () => {});
  ctx.windows = async () => Object.assign([], { reasons: { claude: 'HTTP 401' } });
  await runSweep(decision, ctx);
  const row = JSON.parse(fs.readFileSync(path.join(ctx.home, '.claude/quota-sweep.jsonl'), 'utf8').trim());
  assert.equal(row.outcome, 'failed'); assert.equal(row.failureKey, 'window-info'); assert.match(row.reason, /HTTP 401/);
});
test('429→429→200: 2回読み取り失敗から3回目で成功し子プロセスが動く', async t => {
  let reads = 0, calls = 0;
  const ctx = context(t, async () => { calls++; return { code: 0, stdout: JSON.stringify({ result: 'FINAL' }) }; });
  ctx.windows = async () => {
    const n = ++reads;
    if (n <= 2) return Object.assign([], { reasons: { claude: 'HTTP 429' } });
    return windows;
  };
  await runSweep(decision, ctx);
  const row = JSON.parse(fs.readFileSync(path.join(ctx.home, '.claude/quota-sweep.jsonl'), 'utf8').trim());
  assert.equal(row.outcome, 'final'); assert.ok(reads >= 3); assert.ok(calls >= 1);
});
test('Retry-After が10分超のときは待たずに deferred にして API 呼び出しを節約する', async t => {
  const ctx = context(t, () => assert.fail('child started'));
  ctx.windows = async () => Object.assign([], { reasons: { claude: 'HTTP 429' }, retryAfterMs: 11 * 60_000 });
  await runSweep(decision, ctx);
  const row = JSON.parse(fs.readFileSync(path.join(ctx.home, '.claude/quota-sweep.jsonl'), 'utf8').trim());
  assert.equal(row.outcome, 'deferred'); assert.match(row.reason, /HTTP 429/);
});
test('一時障害の判定は 429/5xx/network だけで、認証・形式不一致は再試行しない', () => {
  for (const reason of ['HTTP 429', 'HTTP 503', 'HTTP 408', 'network: TimeoutError']) assert.equal(isTransientWindowReadError(reason), true);
  for (const reason of ['HTTP 401', 'HTTP 403', 'accessToken 未設定', 'credentials: ENOENT', 'usage response の形式が未対応', '', undefined]) assert.equal(isTransientWindowReadError(reason), false);
});
test('new reset preserves completed contract and cumulative budget', async t => {
  let calls = 0; const ctx = context(t, async () => { calls++; return { code: 0, stdout: JSON.stringify({ result: 'FINAL' }) }; });
  await runSweep(decision, ctx);
  const firstCalls = calls;
  const nextDecision = { ...decision, resetsAt: decision.resetsAt + minute, deadline: decision.deadline + minute };
  ctx.windows = async () => windows.map(w => w.window === '5h' ? { ...w, resetsAt: nextDecision.resetsAt } : w);
  await runSweep(nextDecision, ctx);
  assert.equal(calls, firstCalls); // replenished quota cannot restart a completed goal
  assert.equal(ctx.state.lastRun.claude[nextDecision.resetsAt].outcome, 'no-goal');
  assert.ok(!fs.readdirSync(path.join(ctx.tree, '.loop')).some(n => n.startsWith('archive-')));
});
test('a different goal archives the prior contract and gets a new attempt budget', async t => {
  let calls = 0; const ctx = context(t, async () => { calls++; return { code: 0, stdout: JSON.stringify({ result: 'FINAL' }) }; });
  await runSweep(decision, ctx);
  const firstCalls = calls;
  fs.writeFileSync(path.join(ctx.home, '.claude/quota-sweep-goals.md'), '- [ ] a different repair goal\n');
  const next = { ...decision, resetsAt: decision.resetsAt + minute, deadline: decision.deadline + minute };
  ctx.windows = async () => windows.map(w => w.window === '5h' ? { ...w, resetsAt: next.resetsAt } : w);
  await runSweep(next, ctx);
  assert.equal(calls, firstCalls + 2); // new contract generation and one tick
  assert.equal(ctx.state.lastRun.claude[next.resetsAt].outcome, 'final');
  assert.ok(fs.readdirSync(path.join(ctx.tree, '.loop')).some(n => n.startsWith('archive-')));
});
test('eight ticks is hard cap and a retry cannot reset it', async t => {
  let calls = 0; const ctx = context(t, async () => { calls++; return { code: 0, stdout: JSON.stringify({ result: 'ITERATING' }) }; });
  await runSweep(decision, ctx);
  assert.equal(ctx.state.lastRun.claude[decision.resetsAt].ticks, MAX_TICKS);
  assert.equal(calls, MAX_TICKS + 1); // generation + ticks
  await runSweep(decision, ctx);
  assert.equal(calls, MAX_TICKS + 1);
  const next = { ...decision, resetsAt: decision.resetsAt + minute, deadline: decision.deadline + minute };
  ctx.windows = async () => windows.map(w => w.window === '5h' ? { ...w, resetsAt: next.resetsAt } : w);
  await runSweep(next, ctx);
  assert.equal(calls, MAX_TICKS + 1); // the next quota window also cannot reset the cap
});
test('PR only for new commits; notification failure is nonfatal', async t => {
  const commands = []; const ctx = context(t, async () => ({ code: 0, stdout: JSON.stringify({ result: 'FINAL' }) }));
  ctx.command = (exe, args) => {
    commands.push([exe, ...args]);
    if (args[0] === 'branch') return 'quota-sweep/test';
    if (args[0] === 'rev-list') return '1';
    if (args[0] === 'pr' && args[1] === 'create') return 'https://github.com/example/repo/pull/1';
    return '';
  };
  ctx.notify = async () => { throw new Error('offline'); };
  await runSweep(decision, ctx);
  assert.ok(commands.some(c => c[1] === 'push'));
  assert.deepEqual(commands.find(c => c[1] === 'pr' && c[2] === 'create'),
    ['gh', 'pr', 'create', '--base', 'main', '--head', 'quota-sweep/test', '--fill']);
  assert.equal(commands.some(c => c.includes('merge')), false);
  assert.equal(ctx.state.lastRun.claude[decision.resetsAt].outcome, 'final');
});
test('create failure with no PR retries and records URL', async t => {
  const commands = [], logs = []; let attempts = 0;
  const ctx = context(t, async () => ({ code: 0, stdout: JSON.stringify({ result: 'FINAL' }) }));
  ctx.log = message => logs.push(message);
  ctx.command = (exe, args) => {
    commands.push([exe, ...args]);
    if (args[0] === 'branch') return 'quota-sweep/test';
    if (args[0] === 'rev-list') return '1';
    if (args[0] === 'pr' && args[1] === 'create') {
      if (++attempts === 1) throw new Error('temporary failure');
      return 'https://github.com/example/repo/pull/2';
    }
    return '';
  };
  await runSweep(decision, ctx);
  assert.deepEqual(commands.filter(c => c[1] === 'pr'), [
    ['gh', 'pr', 'list', '--head', 'quota-sweep/test', '--state', 'all', '--json', 'url', '--jq', '.[0].url // empty'],
    ['gh', 'pr', 'create', '--base', 'main', '--head', 'quota-sweep/test', '--fill'],
    ['gh', 'pr', 'list', '--head', 'quota-sweep/test', '--state', 'all', '--json', 'url', '--jq', '.[0].url // empty'],
    ['gh', 'pr', 'create', '--base', 'main', '--head', 'quota-sweep/test', '--fill'],
  ]);
  assert.equal(ctx.state.lastRun.claude[decision.resetsAt].prUrl, 'https://github.com/example/repo/pull/2');
  assert.equal(ctx.state.lastRun.claude[decision.resetsAt].outcome, 'final');
  assert.ok(logs.includes('quota-sweep: PR create failed; retrying without duplicate PR: temporary failure'));
});
test('label create failure with existing PR reuses URL without another create', async t => {
  const commands = [], logs = []; let created = false;
  const ctx = context(t, async () => ({ code: 0, stdout: JSON.stringify({ result: 'FINAL' }) }));
  ctx.log = message => logs.push(message);
  ctx.command = (exe, args) => {
    commands.push([exe, ...args]);
    if (args[0] === 'branch') return 'quota-sweep/test';
    if (args[0] === 'rev-list') return '1';
    if (args[0] === 'pr' && args[1] === 'create') {
      created = true;
      throw new Error('label failed');
    }
    if (args[0] === 'pr' && args[1] === 'list' && created) return 'https://github.com/example/repo/pull/3';
    return '';
  };
  await runSweep(decision, ctx);
  assert.deepEqual(commands.filter(c => c[1] === 'pr'), [
    ['gh', 'pr', 'list', '--head', 'quota-sweep/test', '--state', 'all', '--json', 'url', '--jq', '.[0].url // empty'],
    ['gh', 'pr', 'create', '--base', 'main', '--head', 'quota-sweep/test', '--fill'],
    ['gh', 'pr', 'list', '--head', 'quota-sweep/test', '--state', 'all', '--json', 'url', '--jq', '.[0].url // empty'],
  ]);
  assert.equal(ctx.state.lastRun.claude[decision.resetsAt].prUrl, 'https://github.com/example/repo/pull/3');
  assert.equal(ctx.state.lastRun.claude[decision.resetsAt].outcome, 'final');
  assert.ok(logs.includes('quota-sweep: PR create response failed; existing PR recovered: label failed'));
});
test('disable guard precedes observation and locking', async t => {
  const home = temp(t); fs.mkdirSync(path.join(home, '.claude'));
  fs.writeFileSync(path.join(home, '.claude/auto-session.env'), 'ORGIAST_QUOTA_SWEEP=0\n');
  const result = await main(['--home', home], { platform: 'win32', print: () => {}, readWindows: () => { throw new Error('unexpected read'); } });
  assert.equal(result.skipped, true); assert.equal(fs.existsSync(path.join(home, '.claude/quota-sweep.lock')), false);
});

test('real child is reaped at deadline with independent watchdog', { skip: process.platform === 'win32', timeout: 10_000 }, async () => {
  const start = Date.now();
  const result = await runBounded(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { deadline: start + 500 });
  assert.equal(result.timedOut, true);
  assert.ok(Date.now() - start < 5000);
});
test('usage monitor stops active process before its time limit', async () => {
  const child = new EventEmitter(); child.pid = 321; child.stdout = new PassThrough(); child.stderr = new PassThrough(); child.stdin = new PassThrough();
  const callbacks = [];
  const result = runBounded('fixture', [], { deadline: now + 1000, now: () => now, watchdog: false, platform: 'win32', spawnImpl: () => child,
    setTimer: fn => { callbacks.push(fn); return callbacks.length; }, clearTimer: () => {}, monitor: async () => 'ceiling',
    kill: () => child.emit('close', null) });
  await callbacks[1]();
  const stopped = await result; assert.equal(stopped.stopReason, 'ceiling'); assert.equal(stopped.timedOut, false);
});

// 2026-10-24T14:59Z 実測: monitor が deferred を返したあと taskkill が効かず子が残り、
// 期限タイマーが stopReason を 'deadline' に上書きした。結果は reason=deferred なのに
// status=failed / failureKey=child-deadline で台帳に載り、quota-sweep:claude の
// lane_outage_unrepaired が再発した。停止理由は最初に決めたものが勝たなければならない。
test('monitor が決めた停止理由は期限タイマーに上書きされない', async () => {
  const child = new EventEmitter(); child.pid = 322; child.stdout = new PassThrough(); child.stderr = new PassThrough(); child.stdin = new PassThrough();
  const callbacks = []; const kills = [];
  const result = runBounded('fixture', [], { deadline: now + 1000, now: () => now, watchdog: false, platform: 'win32', spawnImpl: () => child,
    setTimer: fn => { callbacks.push(fn); return callbacks.length; }, clearTimer: () => {}, monitor: async () => 'deferred',
    kill: () => { kills.push(now); } }); // kill しても子は閉じない（Windows の taskkill 失敗を再現）
  await callbacks[1]();     // monitor ポーリング → deferred で停止
  await callbacks[0]();     // 期限タイマー → 理由を変えず再 kill だけ行う
  child.emit('close', 1);
  const stopped = await result;
  assert.equal(stopped.stopReason, 'deferred');
  assert.equal(stopped.timedOut, false);
  assert.equal(kills.length, 2);
});

test('single Codex usage record is counted once', () => {
  const parsed = parseOutput(JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 11, output_tokens: 7 } }));
  assert.equal(parsed.input, 11); assert.equal(parsed.output, 7);
});

test('live reset timestamp millisecond jitter does not stop an eligible tick', async t => {
  let calls = 0; const ctx = context(t, async () => { calls++; return { code: 0, stdout: JSON.stringify({ result: 'FINAL' }) }; });
  ctx.windows = async () => windows.map(w => ({ ...w, resetsAt: w.resetsAt + 971 }));
  await runSweep(decision, ctx);
  assert.equal(calls, 2); assert.equal(ctx.state.lastRun.claude[decision.resetsAt].outcome, 'final');
});

test('Codex primary の resets_at が 5.6 分動いても同じ窓として実行を続ける', async t => {
  let calls = 0; const ctx = context(t, async () => { calls++; return { code: 0, stdout: JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'FINAL' } }) }; });
  const codexDecision = { provider: 'codex', window: 'primary', windowMinutes: 300, usedPercent: 70, resetsAt: now + 60 * minute, deadline: now + 57 * minute };
  ctx.windows = async () => [{ provider: 'codex', window: 'primary', windowMinutes: 300, usedPercent: 70, resetsAt: codexDecision.resetsAt + 5.6 * minute }];
  await runSweep(codexDecision, ctx);
  assert.equal(calls, 2);
  assert.equal(ctx.state.lastRun.codex[codexDecision.resetsAt].outcome, 'final');
});

test('Codex primary の resets_at が 30 分動いたら別窓として停止する', async t => {
  let calls = 0; const ctx = context(t, async () => { calls++; return { code: 0, stdout: '' }; });
  const codexDecision = { provider: 'codex', window: 'primary', windowMinutes: 300, usedPercent: 70, resetsAt: now + 60 * minute, deadline: now + 57 * minute };
  ctx.windows = async () => [{ provider: 'codex', window: 'primary', windowMinutes: 300, usedPercent: 70, resetsAt: codexDecision.resetsAt + 30 * minute }];
  await runSweep(codexDecision, ctx);
  assert.equal(calls, 0);
  assert.equal(ctx.state.lastRun.codex[codexDecision.resetsAt].outcome, 'deadline');
  assert.match(ctx.state.lastRun.codex[codexDecision.resetsAt].reason, /利用窓が切り替わった/);
});

test('Claude 5h の resets_at が 5 分動いたら従来どおり別窓として停止する', async t => {
  let calls = 0; const ctx = context(t, async () => { calls++; return { code: 0, stdout: '' }; });
  ctx.windows = async () => windows.map(w => w.window === '5h' ? { ...w, resetsAt: w.resetsAt + 5 * minute } : w);
  await runSweep(decision, ctx);
  assert.equal(calls, 0);
  assert.equal(ctx.state.lastRun.claude[decision.resetsAt].outcome, 'deadline');
  assert.match(ctx.state.lastRun.claude[decision.resetsAt].reason, /利用窓が切り替わった/);
});

test('external rescue branch switch stops ticks and never pushes the wrong ref', async t => {
  const commands = []; let currentBranch = 'quota-sweep/test';
  const ctx = context(t, async () => { currentBranch = 'rescue/external'; return { code: 0, stdout: JSON.stringify({ result: 'ITERATING' }) }; });
  ctx.command = (exe, args) => { commands.push([exe, ...args]); return args[0] === 'branch' ? currentBranch : '1'; };
  await runSweep(decision, ctx);
  assert.equal(ctx.state.lastRun.claude[decision.resetsAt].outcome, 'failed');
  assert.equal(commands.some(c => c[1] === 'push'), false);
  assert.equal(commands.some(c => c.includes('commit') || c[1] === 'add'), false);
});

test('reset jitter across a minute boundary keeps one identity', () => {
  const base = Date.UTC(2026, 9, 21, 2, 0, 0);
  assert.equal(resetKey(base - 400), base);           // 01:59:59.6 → 02:00:00
  assert.equal(resetKey(base + 192), base);           // 実測の 15:00:00.192Z
  assert.equal(sameReset(base - 1500, base), true);   // floor-to-second では別キーになっていた差分
  assert.equal(sameReset(base + 5 * minute, base), false);
});

test('minute-boundary jitter during a run does not abort an eligible tick', async t => {
  let calls = 0; const ctx = context(t, async () => { calls++; return { code: 0, stdout: JSON.stringify({ result: 'FINAL' }) }; });
  // 2026-10-21 10:29 JST の実測: decision=02:00:00.000Z, 再読で 01:59:59.x に揺れた
  ctx.windows = async () => windows.map(w => w.window === '5h' ? { ...w, resetsAt: w.resetsAt - 1500 } : w);
  await runSweep(decision, ctx);
  assert.equal(calls, 2); assert.equal(ctx.state.lastRun.claude[decision.resetsAt].outcome, 'final');
});

test('unused window without resets_at does not block the resetting window', () => {
  const at = now;
  const idle5h = { provider: 'claude', window: '5h', usedPercent: 0, resetsAt: null };
  const weekly = { provider: 'claude', window: '7d', usedPercent: 40, resetsAt: at + 60 * minute };
  const decisions = decideSweep({ windows: [idle5h, weekly], now: at });
  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].window, '7d');
  assert.equal(decisions[0].resetsAt, resetKey(weekly.resetsAt));
  // Unknown usage (non-finite reset with consumption) stays conservative.
  assert.equal(decideSweep({ windows: [{ ...idle5h, usedPercent: 30 }, weekly], now: at }).length, 0);
});

test('empty and completed goals never start work or send DM', async t => {
  for (const goal of ['', 'なし（完了）', 'なし', 'none (done)', '完了']) {
    const ctx = context(t, () => assert.fail('child started'));
    fs.writeFileSync(path.join(ctx.home, '.claude/quota-sweep-goals.md'), goal ? `- [ ] ${goal}\n` : '');
    fs.writeFileSync(path.join(ctx.home, '.claude/next-session.md'), `## 残TODO\n1. ${goal}\n`);
    ctx.prepareTree = () => assert.fail('prepared'); ctx.notify = () => assert.fail('DM');
    await runSweep(decision, ctx);
    assert.equal(ctx.state.lastRun.claude[decision.resetsAt].outcome, 'no-goal');
  }
});
test('fetch and push get a longer timeout and exactly one retry', () => {
  for (const verb of ['fetch', 'push', 'status']) {
    let calls = 0;
    const run = commandRunner((_exe, _args, options) => {
      calls++; assert.equal(options.timeout, verb === 'status' ? 120_000 : 300_000);
      return { error: Object.assign(new Error('spawnSync git ETIMEDOUT'), { code: 'ETIMEDOUT' }), status: null };
    });
    assert.throws(() => run('git', [verb], '/tmp'), new RegExp(`git ${verb}:.*ETIMEDOUT`));
    assert.equal(calls, verb === 'status' ? 1 : 2);
  }
  let calls = 0;
  assert.equal(commandRunner(() => ++calls === 1 ? { status: 1 } : { status: 0, stdout: 'ok' })('git', ['fetch']), 'ok');
});
test('index.lock 競合で失敗した git コマンドは1回だけ再試行し、若い lock は削除しない', () => {
  const lockStderr = "fatal: Unable to create 'C:/repo/.git/worktrees/sweep/index.lock': File exists.\n\nAnother git process seems to be running in this repository, or the lock file may be stale\n";
  let calls = 0;
  const run = commandRunner(() => ++calls === 1 ? { status: 128, stderr: lockStderr } : { status: 0, stdout: 'ok' });
  assert.equal(run('git', ['checkout', '--detach', 'origin/main'], '/tmp'), 'ok');
  assert.equal(calls, 2);
  // 競合が解消しない場合は従来どおり失敗として終わる（失敗検知・handoff 起票を壊さない）
  calls = 0;
  const run2 = commandRunner(() => { calls++; return { status: 128, stderr: lockStderr }; });
  assert.throws(() => run2('git', ['checkout', '--detach', 'origin/main'], '/tmp'), /git checkout:.*index\.lock/s);
  assert.equal(calls, 2);
  // 通常の git 失敗（lock 競合でない）は再試行しない
  calls = 0;
  const run3 = commandRunner(() => { calls++; return { status: 128, stderr: 'fatal: not a git repository\n' }; });
  assert.throws(() => run3('git', ['status'], '/tmp'), /git status:/);
  assert.equal(calls, 1);
});
test('stale index.lock（生成から5分超）は削除してから再試行し、若い lock は残す', t => {
  const dir = temp(t), lock = path.join(dir, 'index.lock');
  const lockStderr = () => `fatal: Unable to create '${lock}': File exists.\n\nAnother git process seems to be running in this repository, or the lock file may be stale\n`;
  // 生成から 60 秒以上経過した stale lock → 削除して再試行し成功する
  fs.writeFileSync(lock, ''); fs.utimesSync(lock, new Date(Date.now() - 360_000), new Date(Date.now() - 360_000));
  let calls = 0;
  const run = commandRunner(() => ++calls === 1 ? { status: 128, stderr: lockStderr() } : { status: 0, stdout: 'ok' });
  assert.equal(run('git', ['checkout', '--detach', 'origin/main'], dir), 'ok');
  assert.equal(calls, 2);
  assert.equal(fs.existsSync(lock), false, 'stale index.lock は削除される');
  // 生成直後の若い lock（稼働中 git の競合相当）→ 削除せず、再試行しても失敗したら throws
  fs.writeFileSync(lock, '');
  calls = 0;
  const run2 = commandRunner(() => { calls++; return { status: 128, stderr: lockStderr() }; });
  assert.throws(() => run2('git', ['checkout', '--detach', 'origin/main'], dir), /git checkout:.*index\.lock/s);
  assert.equal(calls, 2);
  assert.equal(fs.existsSync(lock), true, '若い index.lock は削除されない');
  // stale lock を削除しても再試行が失敗する場合は従来どおり failed（handoff 起票を壊さない）
  fs.utimesSync(lock, new Date(Date.now() - 360_000), new Date(Date.now() - 360_000));
  calls = 0;
  const run3 = commandRunner(() => { calls++; return { status: 128, stderr: lockStderr() }; });
  assert.throws(() => run3('git', ['checkout', '--detach', 'origin/main'], dir), /git checkout:.*index\.lock/s);
  assert.equal(calls, 2);
  assert.equal(fs.existsSync(lock), false, 'stale lock は削除の上で再試行し、それでも失敗したら failed');
});
test('indexLockPath / tryRemoveStaleIndexLock は相対パスを cwd 基準で解決し、Missing/young は触らない', t => {
  const dir = temp(t);
  assert.equal(indexLockPath(`Unable to create '${path.join(dir, 'index.lock')}': File exists.`), path.join(dir, 'index.lock'));
  assert.equal(indexLockPath("Unable to create 'relative/.git/index.lock': File exists.", { cwd: dir }), path.join(dir, 'relative', '.git', 'index.lock'));
  assert.equal(indexLockPath('fatal: not a git repository'), null);
  const lock = path.join(dir, 'index.lock');
  fs.writeFileSync(lock, '');
  // 若い lock は削除しない
  assert.equal(tryRemoveStaleIndexLock(`Unable to create '${lock}': File exists.`), false);
  assert.equal(fs.existsSync(lock), true);
  // 5分超の stale lock は削除する（mtime 注入で判定）
  fs.utimesSync(lock, new Date(Date.now() - 360_000), new Date(Date.now() - 360_000));
  assert.equal(tryRemoveStaleIndexLock(`Unable to create '${lock}': File exists.`), true);
  assert.equal(fs.existsSync(lock), false);
  // 既に消えている lock は false（削除不要だがエラーにもしない）
  assert.equal(tryRemoveStaleIndexLock(`Unable to create '${lock}': File exists.`), false);
  // 読めない/存在しない lock（テストのフェイクパス）は false
  assert.equal(tryRemoveStaleIndexLock("Unable to create 'C:/repo/no-such/index.lock': File exists."), false);
});
test('filtering current windows keeps provider read reasons', () => {
  const all = Object.assign([{ provider: 'claude', window: '5h', usedPercent: 0, resetsAt: null }, { provider: 'codex', observedAt: 2, window: 'primary' }], { reasons: { claude: 'HTTP 401', codex: null } });
  const filtered = filterWindowsForCurrentAuth(all, { codexAuthChangedAt: 1 });
  assert.deepEqual([...filtered], [{ provider: 'claude', window: '5h', usedPercent: 0, resetsAt: null }, { provider: 'codex', observedAt: 2, window: 'primary' }]);
  assert.deepEqual(filtered.reasons, { claude: 'HTTP 401', codex: null });
});
test('window-info failure records why the window read was empty', async t => {
  const ctx = context(t, () => assert.fail('child started'));
  ctx.windows = async () => Object.assign([], { reasons: { claude: 'HTTP 401', codex: null } });
  await runSweep(decision, ctx);
  const row = JSON.parse(fs.readFileSync(path.join(ctx.home, '.claude/quota-sweep.jsonl')));
  assert.equal(row.outcome, 'failed');
  assert.equal(row.failureKey, 'window-info');
  assert.match(row.reason, /HTTP 401/);
});
test('check failures and exceptions survive in ledger and DM', async t => {
  for (const kind of ['window-info', 'monitor-error', 'prepare']) {
    const ctx = context(t, () => assert.fail('child started')); let dm;
    if (kind === 'window-info') ctx.windows = async () => [];
    if (kind === 'interactive-active') ctx.active = async () => true;
    if (kind === 'monitor-error') ctx.windows = async () => { throw new Error('usage offline'); };
    if (kind === 'prepare') ctx.prepareTree = () => { throw new Error('git fetch timed out'); };
    ctx.notify = async text => { dm = text; };
    await runSweep(decision, ctx);
    const row = JSON.parse(fs.readFileSync(path.join(ctx.home, '.claude/quota-sweep.jsonl')));
    assert.equal(row.outcome, 'failed'); assert.ok(row.reason); assert.ok(row.failureKey);
    assert.ok(dm.includes(row.reason));
  }
});
// 2026-10-24T09:38Z 実測: 利用者が対話で Claude を使っている最中に sweep が走り
// 「対話セッションの使用を検出」で failed になった。レーンの故障ではないので failed にせず、
// 非終端の deferred にして delegation-health の lane_outage_unrepaired に数えさせない。
test('対話セッション使用中は failed ではなく deferred にする', async t => {
  const ctx = context(t, () => assert.fail('child started'));
  ctx.active = async () => true;
  await runSweep(decision, ctx);
  const row = JSON.parse(fs.readFileSync(path.join(ctx.home, '.claude/quota-sweep.jsonl')));
  assert.equal(row.outcome, 'deferred');
  assert.equal(row.stopOutcome, 'deferred');
  assert.equal(row.failureKey, null);
  assert.match(row.reason, /対話セッションの使用中/);
});
test('PR with failed child is partial, retaining exit reason', async t => {
  const ctx = context(t, async () => ({ code: 1, stderr: 'model unavailable' })); let dm;
  ctx.command = (_exe, args) => args[0] === 'branch' ? 'quota-sweep/test' : args[0] === 'rev-list' ? '1' : args[0] === 'pr' ? 'https://github.com/example/repo/pull/1' : '';
  ctx.notify = async text => { dm = text; };
  await runSweep(decision, ctx);
  const row = ctx.state.lastRun.claude[decision.resetsAt];
  assert.equal(row.outcome, 'partial'); assert.equal(row.stopOutcome, 'failed');
  assert.match(row.reason, /model unavailable/); assert.match(dm, /成果あり・未完了/);
});
test('delivery error retains original stop reason and is recorded', async t => {
  const ctx = context(t, async () => ({ code: 1, timedOut: true, stopReason: 'deadline', stderr: 'child timeout' }));
  ctx.command = (_exe, args) => {
    if (args[0] === 'branch') return 'quota-sweep/test';
    if (args[0] === 'rev-list') return '1';
    throw new Error('push timeout');
  };
  await runSweep(decision, ctx);
  const row = ctx.state.lastRun.claude[decision.resetsAt];
  assert.equal(row.outcome, 'failed'); assert.match(row.reason, /child timeout.*push timeout/);
  assert.equal(row.deliveryError, 'push timeout');
});
test('repeated cause enqueues one existing handoff task across reset windows', t => {
  const home = temp(t); fs.mkdirSync(path.join(home, '.claude'));
  const state = {}, file = path.join(home, '.claude/next-session.md');
  const row = { provider: 'claude', failureKey: 'git-fetch-ETIMEDOUT', reason: 'timeout' };
  queueRepeatedFailure(home, state, row); assert.equal(fs.existsSync(file), false);
  queueRepeatedFailure(home, state, row);
  const text = fs.readFileSync(file, 'utf8'); assert.match(text, /handoff-audit:/);
  queueRepeatedFailure(home, state, { ...row, reason: 'different timestamp' });
  assert.equal(fs.readFileSync(file, 'utf8'), text);
  queueRepeatedFailure(home, state, { ...row, failureKey: null });
  assert.equal(state.failureStreaks.claude.count, 0);
});
test('consecutive deferred enqueues a separate handoff without touching failure streaks', t => {
  const home = temp(t); fs.mkdirSync(path.join(home, '.claude'));
  const state = {}, file = path.join(home, '.claude/next-session.md');
  const row = { provider: 'claude', stopOutcome: 'deferred', failureKey: null, reason: 'HTTP 429' };
  queueRepeatedDeferral(home, state, row); queueRepeatedDeferral(home, state, row);
  assert.equal(fs.existsSync(file), false);
  assert.deepEqual(state.deferredStreaks.claude, { count: 2 });
  assert.equal(state.failureStreaks, undefined);
  queueRepeatedDeferral(home, state, row);
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /quota-sweep claude: deferred が 3 回連続/);
  assert.match(text, /HTTP 429/);
  queueRepeatedDeferral(home, state, { ...row, stopOutcome: 'final' });
  assert.equal(state.deferredStreaks.claude.count, 0);
});
test('対話セッションへの譲りは deferred 連続に数えず handoff も作らない', t => {
  const home = temp(t); fs.mkdirSync(path.join(home, '.claude'));
  const state = {}, file = path.join(home, '.claude/next-session.md');
  const yieldRow = { provider: 'claude', stopOutcome: 'deferred', failureKey: null, reason: '対話セッションの使用中のため次回へ延期' };
  for (let i = 0; i < 5; i++) queueRepeatedDeferral(home, state, yieldRow);
  assert.equal(fs.existsSync(file), false);
  assert.equal(state.deferredStreaks.claude, undefined);
  // 窓読取不能の deferred は従来どおり数えて 3 回で起票する
  const unreadable = { ...yieldRow, reason: '利用窓を読めない一時障害のため次回へ延期: HTTP 429' };
  queueRepeatedDeferral(home, state, unreadable); queueRepeatedDeferral(home, state, unreadable);
  assert.deepEqual(state.deferredStreaks.claude, { count: 2 });
  assert.equal(fs.existsSync(file), false);
});
test('persistent EPERM on opening pointer recovers through replacement', t => {
  const file = path.join(temp(t), '.git'); fs.writeFileSync(file, 'gitdir: /absolute\n');
  writeWorktreePointer(file, 'gitdir: ../relative\n', {
    writeFile: (target, ...args) => { if (target === file) throw Object.assign(new Error('locked open'), { code: 'EPERM' }); return fs.writeFileSync(target, ...args); }, chmod: () => {}
  });
  assert.equal(fs.readFileSync(file, 'utf8'), 'gitdir: ../relative\n');
});
test('gh 不在時に createPullRequestViaApi が credential fill + GitHub REST API にフォールバックする', async t => {
  const home = temp(t), tree = path.join(home, 'tree');
  fs.mkdirSync(tree, { recursive: true });
  const logs = [], commands = [];
  const run = (exe, args) => {
    if (exe === 'gh') throw Object.assign(new Error('spawnSync gh ENOENT'), { code: 'ENOENT' });
    commands.push([exe, ...args]);
    if (exe === 'git' && args[1] === 'get-url') return 'https://github.com/example/repo.git';
    return '';
  };
  let fetchCalls = 0;
  const fetchImpl = async (url, init) => {
    fetchCalls++;
    if (url.includes('pulls?head=')) {
      return { ok: true, json: async () => [] };
    }
    if (init?.method === 'POST' && url.includes('/pulls')) {
      return { ok: true, json: async () => ({ html_url: 'https://github.com/example/repo/pull/api-1', number: 1 }) };
    }
    if (url.includes('/labels')) {
      return { ok: true };
    }
    return { ok: false, status: 404, text: async () => 'not found' };
  };
  const spawnImpl = (exe, args, opts) => {
    if (exe === 'git' && args[0] === 'credential') {
      return { status: 0, stdout: 'protocol=https\nhost=github.com\npassword=gho_test_token_12345\n' };
    }
    return { error: Object.assign(new Error('spawnSync gh ENOENT'), { code: 'ENOENT' }) };
  };
  const result = await createPullRequest({ home: os.tmpdir(), run, tree, branch: 'quota-sweep/test-branch', log: msg => logs.push(msg), spawnImpl, fetchImpl });
  assert.equal(result, 'https://github.com/example/repo/pull/api-1');
  assert.ok(commands.some(c => c[1] === 'remote' && c[2] === 'get-url'), 'remote URL query called');
  assert.equal(fetchCalls, 2, '非kim席: PR list + create、ラベルなし');
  assert.ok(logs.some(msg => /gh not found/.test(msg)), 'fallback log');
});
test('createPullRequestViaApi は credential fill 失敗時にエラーを throw する', async t => {
  const run = (exe) => { if (exe === 'gh') throw Object.assign(new Error('spawnSync gh ENOENT'), { code: 'ENOENT' }); return ''; };
  const spawnImpl = () => ({ error: Object.assign(new Error('spawnSync git ENOENT'), { code: 'ENOENT' }), status: null });
  await assert.rejects(() => createPullRequest({ home: os.tmpdir(), run, tree: '/tmp', branch: 'test', log: () => {}, spawnImpl, fetchImpl: async () => ({ ok: false }) }), /credential fill failed/);
});
test('createPullRequestViaApi は既存 PR を検出して再利用する', async t => {
  const home = temp(t), tree = path.join(home, 'tree');
  fs.mkdirSync(tree, { recursive: true });
  const logs = [], commands = [];
  const run = (exe, args) => {
    if (exe === 'gh') throw Object.assign(new Error('spawnSync gh ENOENT'), { code: 'ENOENT' });
    commands.push([exe, ...args]);
    if (exe === 'git' && args[1] === 'get-url') return 'https://github.com/example/repo.git';
    return '';
  };
  const fetchImpl = async (url) => {
    if (url.includes('pulls?head=')) {
      return { ok: true, json: async () => [{ html_url: 'https://github.com/example/repo/pull/existing-42' }] };
    }
    return { ok: false, status: 404, text: async () => 'unexpected' };
  };
  const spawnImpl = () => ({ status: 0, stdout: 'password=gho_test_token_abc\n' });
  const result = await createPullRequest({ home: os.tmpdir(), run, tree, branch: 'quota-sweep/existing', log: msg => logs.push(msg), spawnImpl, fetchImpl });
  assert.equal(result, 'https://github.com/example/repo/pull/existing-42');
  assert.ok(logs.some(msg => /existing PR/.test(msg)));
  assert.equal(commands.filter(c => c[1] === 'remote').length, 1);
});
test('gh が exit 4（未認証）のときも GitHub API にフォールバックする（gh-pr-4 回帰防止）', async t => {
  const home = temp(t), tree = path.join(home, 'tree');
  fs.mkdirSync(tree, { recursive: true });
  const logs = [], commands = [];
  const run = (exe, args) => {
    if (exe === 'gh') throw new Error('gh pr: To get started with GitHub CLI, please run: gh auth login (exit 4, timeout 60000ms)');
    commands.push([exe, ...args]);
    if (exe === 'git' && args[1] === 'get-url') return 'https://github.com/example/repo.git';
    return '';
  };
  let fetchCalls = 0;
  const fetchImpl = async (url, init) => {
    fetchCalls++;
    if (url.includes('pulls?head=')) return { ok: true, json: async () => [] };
    if (init?.method === 'POST' && url.includes('/pulls')) return { ok: true, json: async () => ({ html_url: 'https://github.com/example/repo/pull/api-exit4' }) };
    return { ok: false, status: 404, text: async () => 'not found' };
  };
  const spawnImpl = () => ({ status: 0, stdout: 'password=gho_test_exit4_token\n' });
  const result = await createPullRequest({ home: os.tmpdir(), run, tree, branch: 'quota-sweep/gh-exit4', log: msg => logs.push(msg), spawnImpl, fetchImpl });
  assert.equal(result, 'https://github.com/example/repo/pull/api-exit4');
  assert.ok(logs.some(msg => /not authenticated/.test(msg)), 'fallback log mentions auth');
  assert.equal(fetchCalls, 2, 'PR list + create via API');
});
test('relative pointer is not rewritten', t => {
  const home = temp(t), tree = path.join(home, '.claude/quota-sweep-repo'); fs.mkdirSync(tree, { recursive: true });
  prepareTree({ home, provider: 'claude', run: (_exe, args) => args[0] === 'status' ? '' : 'base', io: {
    readFile: file => path.basename(file) === 'HEAD' ? 'ref: refs/heads/main\n' : 'gitdir: ../nightly-repo/.git/worktrees/sweep\n',
    writeFile: () => assert.fail('rewrote relative pointer')
  } });
});
const rateLimited = (retryAfter) => ({ ok: false, status: 429, headers: { get: k => (k === 'retry-after' ? retryAfter : null) } });
const okWindows = Object.assign([{ provider: 'claude', window: '5h', usedPercent: 10 }], {});
test('claudeWindowReader: 429 の Retry-After の間は API を叩かず残り秒数を返す', async () => {
  let at = now, calls = 0;
  const read = async ({ fetchImpl }) => { calls++; const r = await fetchImpl('u', {}); return r.ok ? [...okWindows] : Object.assign([], { reason: `HTTP ${r.status}` }); };
  const reader = claudeWindowReader({ read, fetchImpl: async () => rateLimited('300'), now: () => at });
  const first = await reader();
  assert.equal(first.length, 0); assert.equal(first.retryAfterMs, 300_000); assert.equal(calls, 1);
  at += 47_000;
  const second = await reader();
  assert.equal(calls, 1, '窓内で再度 oauth/usage を叩いてはいけない');
  assert.equal(second.reason, 'HTTP 429'); assert.equal(second.retryAfterMs, 253_000);
  assert.ok(isTransientWindowReadError(second.reason), '連続 deferred の検知は残る');
  at += 254_000;
  await reader();
  assert.equal(calls, 2, 'Retry-After 経過後は読み直す');
});
test('claudeWindowReader: 成功した読み取りだけ TTL 内で再利用し、失敗はキャッシュしない', async () => {
  let at = now, calls = 0, ok = true;
  const read = async () => { calls++; return ok ? [...okWindows] : Object.assign([], { reason: 'HTTP 500' }); };
  const reader = claudeWindowReader({ read, now: () => at, ttlMs: 15_000 });
  await reader(); at += 5_000; await reader();
  assert.equal(calls, 1);
  at += 20_000; ok = false;
  assert.equal((await reader()).length, 0);
  at += 1_000;
  assert.equal((await reader()).length, 0);
  assert.equal(calls, 3, '失敗結果は再利用しない');
});

test('landed check normalization is global, idempotent and preserves other bases', () => {
  const text = '`git merge-base --is-ancestor eee266e origin/main`\n git\tmerge-base --is-ancestor f94ee7a origin/main && echo ok\ngit merge-base --is-ancestor abc origin/main-other';
  const normalized = normalizeLandedChecks(text);
  assert.equal(normalized, '`node tools/commit-landed.mjs eee266e`\n node tools/commit-landed.mjs f94ee7a && echo ok\ngit merge-base --is-ancestor abc origin/main-other');
  assert.equal(normalizeLandedChecks(normalized), normalized);
  assert.match(contractPrompt('claude', 'slug', 'goal'), /node tools\/commit-landed\.mjs <sha>/);
});
for (const existing of [false, true]) {
  test(`runSweep normalizes ${existing ? 'existing' : 'generated'} contract before iteration`, async t => {
    let calls = 0;
    const ctx = context(t, async () => {
      calls++;
      if (!existing && calls === 1) {
        fs.writeFileSync(file, original);
        return { code: 0, stdout: '' };
      }
      assert.equal(fs.readFileSync(file, 'utf8'), 'C4: `node tools/commit-landed.mjs eee266e`');
      return { code: 0, stdout: JSON.stringify({ result: 'FINAL' }) };
    });
    const file = path.join(ctx.tree, '.loop/quota-sweep-claude.md');
    const original = 'C4: `git merge-base --is-ancestor eee266e origin/main`';
    if (existing) { fs.mkdirSync(path.dirname(file)); fs.writeFileSync(file, original); }
    await runSweep(decision, ctx);
    assert.equal(calls, existing ? 1 : 2);
    assert.equal(ctx.state.lastRun.claude[decision.resetsAt].outcome, 'final');
  });
}
