import { readHookSettings } from './fixtures/read-hook-settings.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const toolsDir = path.dirname(fileURLToPath(import.meta.url));
const setup = path.join(toolsDir, 'setup.mjs');
const temp = (name) => fs.mkdtempSync(path.join(os.tmpdir(), name));
const write = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, value); };
const run = (args, env = {}) => {
  const childEnv = { ...process.env, ORGIAST_REPO: path.dirname(toolsDir), FLEET_BEACON: '0' };
  // CI escape: 親の CI 変数を子プロセスに渡さない（明示 env で上書き可）。
  if (!('CI' in env)) delete childEnv.CI;
  if (!('GITHUB_ACTIONS' in env)) delete childEnv.GITHUB_ACTIONS;
  Object.assign(childEnv, env);
  return spawnSync(process.execPath, [setup, ...args], { encoding: 'utf8', env: childEnv });
};
const manifest = (items) => ({ version: 1, items });
const item = (id, type, spec, severity = 'required', extra = {}) => ({ id, type, severity, spec, description: id, ...extra });

test('empty HOME fails and file fixtures converge to success', () => {
  const home = temp('setup-home-');
  const mf = path.join(home, 'manifest.json');
  const items = [
    item('contains', 'file-contains', { path: 'a.txt', contains: 'needle' }),
    item('nonempty', 'file-nonempty', { path: 'b.txt' }),
    item('json', 'json-valid', { path: 'c.json', bom: false }),
  ];
  write(mf, JSON.stringify(manifest(items)));
  assert.equal(run(['--verify', '--home', home, '--manifest', mf]).status, 1);
  write(path.join(home, 'a.txt'), 'a needle b');
  write(path.join(home, 'b.txt'), 'x');
  write(path.join(home, 'c.json'), '{"ok":true}\n');
  assert.equal(run(['--verify', '--home', home, '--manifest', mf]).status, 0);
});

test('BOM-prefixed JSON is invalid', () => {
  const home = temp('setup-bom-');
  const mf = path.join(home, 'manifest.json');
  write(path.join(home, '.claude/settings.json'), '\uFEFF{}');
  write(mf, JSON.stringify(manifest([item('settings', 'json-valid', { path: '.claude/settings.json', bom: false })])));
  const result = run(['--home', home, '--manifest', mf]);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /^\[NG \] settings/m);
});

test('broken manifest fails without stack trace', () => {
  const home = temp('setup-broken-');
  const mf = path.join(home, 'broken.json');
  write(mf, '{broken');
  const result = run(['--home', home, '--manifest', mf]);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /^\[NG \] manifest:invalid/m);
  assert.doesNotMatch(result.stdout + result.stderr, /\n\s+at\s|SyntaxError:/);
});

test('converge repairs, rechecks, and is idempotent', () => {
  const home = temp('setup-converge-');
  const target = path.join(home, 'fixed.txt');
  const helper = path.join(home, 'repair.mjs');
  const mf = path.join(home, 'manifest.json');
  write(helper, `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(target)}, 'ready');\n`);
  write(mf, JSON.stringify(manifest([item('fixed', 'file-contains', { path: 'fixed.txt', contains: 'ready' }, 'required', { repair: [helper] })])));
  const first = run(['--converge', '--json', '--home', home, '--manifest', mf]);
  assert.equal(first.status, 0);
  assert.deepEqual(JSON.parse(first.stdout).items[0], { id: 'fixed', severity: 'required', status: 'OK', checked: true, repaired: true });
  const before = fs.statSync(target).mtimeMs;
  const second = run(['--converge', '--json', '--home', home, '--manifest', mf]);
  assert.equal(second.status, 0);
  assert.equal(JSON.parse(second.stdout).items[0].status, 'OK');
  assert.equal(fs.statSync(target).mtimeMs, before);
});

test('win32: converge runs PowerShell repair scripts with PowerShell', { skip: process.platform !== 'win32' }, (t) => {
  const home = temp('setup-ps1-repair-');
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const target = path.join(home, 'fixed.txt');
  const helper = path.join(home, 'repair.ps1');
  const mf = path.join(home, 'manifest.json');
  write(helper, `Set-Content -LiteralPath '${target.replaceAll("'", "''")}' -Value 'ready' -NoNewline\n`);
  write(mf, JSON.stringify(manifest([item('fixed', 'file-contains', { path: 'fixed.txt', contains: 'ready' }, 'required', { repair: [helper] })])));
  const result = run(['--converge', '--json', '--home', home, '--manifest', mf]);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).items[0], { id: 'fixed', severity: 'required', status: 'OK', checked: true, repaired: true });
});

test('manifest schema rejects duplicate ids and unknown enums', () => {
  const home = temp('setup-schema-');
  for (const [name, items] of [
    ['duplicate', [item('same', 'file-nonempty', { path: 'a' }), item('same', 'file-nonempty', { path: 'b' })]],
    ['type', [item('bad-type', 'unknown', { path: 'a' })]],
    ['severity', [item('bad-severity', 'file-nonempty', { path: 'a' }, 'unknown')]],
  ]) {
    const mf = path.join(home, `${name}.json`);
    write(mf, JSON.stringify(manifest(items)));
    const result = run(['--home', home, '--manifest', mf]);
    assert.equal(result.status, 1, name);
    assert.match(result.stdout, /manifest invalid/, name);
  }
});

test('win32: command type resolves .cmd shims (npm-installed CLIs like codex)', { skip: process.platform !== 'win32' }, () => {
  const home = temp('setup-cmdshim-');
  const name = `orgiast-shim-${process.pid}`;
  const dir = path.join(home, 'bin');
  write(path.join(dir, `${name}.cmd`), '@echo 1.2.3\r\n');
  const mf = path.join(home, 'manifest.json');
  write(mf, JSON.stringify(manifest([item(`cmd:${name}`, 'command', { command: name, versionRegex: '\\d+\\.\\d+\\.\\d+' })])));
  const result = spawnSync(process.execPath, [setup, '--json', '--home', home, '--manifest', mf], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${dir};${process.env.PATH}` },
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(JSON.parse(result.stdout).items[0].status, 'OK');
});

test('git-origin: 未配置はNOTICE・届かないURL/認証エラーはNG・ネットワーク断はNOTICE・ローカルリモートはOK', (t) => {
  const home = temp('setup-git-origin-');
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const mf = path.join(home, 'manifest.json');
  write(mf, JSON.stringify(manifest([item('repo:rules-origin', 'git-origin', { path: '.claude/nightly-repo' }, 'required', { repair: ['access-doctor.mjs', '--origin-repair', '.claude/nightly-repo'] })])));
  const status = (env = {}) => JSON.parse(run(['--json', '--home', home, '--manifest', mf], env).stdout).items[0].status;
  // 未配置: 検査しない（bootstrap 後に評価される）
  assert.equal(status(), 'NOTICE');
  const bare = path.join(home, 'remote.git');
  execFileSync('git', ['init', '--bare', bare], { stdio: 'pipe' });
  const repo = path.join(home, '.claude', 'nightly-repo');
  execFileSync('git', ['init', '-q', repo], { stdio: 'pipe' });
  // 存在しないパスを origin に: not-found 扱い → NG（repair が向け替え対象になる）
  execFileSync('git', ['-C', repo, 'remote', 'add', 'origin', path.join(home, 'no-such-remote.git')], { stdio: 'pipe' });
  assert.equal(status(), 'NG');
  // 認証エラー（未認証が返す "could not read Username" は not-found と区別できない）→ NG
  // ネットワークも認証UIも使わせないため、GIT_SSH_COMMAND に node のシムを渡す（OS 非依存）。
  const sshDir = path.join(home, 'ssh');
  fs.mkdirSync(sshDir, { recursive: true });
  const denySsh = path.join(sshDir, 'deny-ssh.mjs');
  const silentSsh = path.join(sshDir, 'silent-ssh.mjs');
  write(denySsh, "import fs from 'node:fs';\nfs.writeSync(2, 'fatal: Permission denied (publickey).\\n');\nprocess.exit(255);\n");
  write(silentSsh, 'process.exit(255);\n');
  execFileSync('git', ['-C', repo, 'remote', 'set-url', 'origin', 'ssh://git@example.invalid/orgiast/nightly-repo.git'], { stdio: 'pipe' });
  assert.equal(status({ GIT_SSH_COMMAND: `"${process.execPath}" "${denySsh}"` }), 'NG');
  // ssh が空のまま失敗（= 接続不能相当）→ network 扱い → NOTICE
  assert.equal(status({ GIT_SSH_COMMAND: `"${process.execPath}" "${silentSsh}"` }), 'NOTICE');
  // ローカル bare リモートに届く → OK（ネットワーク不要）
  execFileSync('git', ['-C', repo, 'remote', 'set-url', 'origin', bare], { stdio: 'pipe' });
  assert.equal(status(), 'OK');
});

test('file-nonempty optional items are NOTICE in CI (env keys absent on clean runner)', () => {
  const home = temp('setup-env-ci-');
  const mf = path.join(home, 'manifest.json');
  write(mf, JSON.stringify(manifest([
    item('env:ci-key', 'file-nonempty', { path: '.claude/missing-key.env' }, 'optional'),
    item('env:ci-required', 'file-nonempty', { path: '.claude/missing-required.env' }, 'required'),
    item('env:ci-present', 'file-nonempty', { path: '.claude/present.env' }, 'optional'),
  ])));
  write(path.join(home, '.claude/present.env'), 'exists');
  // CI=true: optional missing → NOTICE, required missing → NG
  const ciResult = run(['--json', '--home', home, '--manifest', mf], { CI: 'true' });
  assert.equal(ciResult.status, 1, 'required NG in CI should exit 1');
  const ciItems = JSON.parse(ciResult.stdout).items;
  assert.equal(ciItems.find(i => i.id === 'env:ci-key').status, 'NOTICE');
  assert.equal(ciItems.find(i => i.id === 'env:ci-required').status, 'NG');
  assert.equal(ciItems.find(i => i.id === 'env:ci-present').status, 'OK');
  // CI なし（ローカル実PC相当）: optional missing → NG（自動修復対象として扱う）
  const localResult = run(['--json', '--home', home, '--manifest', mf]);
  assert.equal(localResult.status, 1, 'required NG without CI should exit 1');
  const localItems = JSON.parse(localResult.stdout).items;
  assert.equal(localItems.find(i => i.id === 'env:ci-key').status, 'NG');
  assert.equal(localItems.find(i => i.id === 'env:ci-required').status, 'NG');
  assert.equal(localItems.find(i => i.id === 'env:ci-present').status, 'OK');
  fs.rmSync(home, { recursive: true, force: true });
});

test('manifest: settings:unattended-elevation-gate is optional until rollout denyAfter', () => {
  const parsed = JSON.parse(fs.readFileSync(path.join(toolsDir, 'setup-manifest.json'), 'utf8'));
  const gate = parsed.items.find(x => x.id === 'settings:unattended-elevation-gate');
  assert.equal(gate.severity, 'optional', 'should be optional while gate-rollout-manifest denyAfter (2026-11-20) has not passed');
  const hookFile = parsed.items.find(x => x.id === 'hook:unattended-elevation-gate');
  assert.equal(hookFile.severity, 'required', 'hook file existence should remain required');
});

test('project manifest has unique known item types and severities', () => {
  const parsed = JSON.parse(fs.readFileSync(path.join(toolsDir, 'setup-manifest.json'), 'utf8'));
  const ids = parsed.items.map((entry) => entry.id);
  assert.equal(new Set(ids).size, ids.length);
  assert(parsed.items.every((entry) => ['command', 'file-contains', 'file-nonempty', 'json-valid', 'scheduled-task', 'git-origin'].includes(entry.type)));
  assert(parsed.items.every((entry) => ['required', 'optional', 'manual'].includes(entry.severity)));
  const outbound = parsed.items.find(entry => entry.id === 'settings:outbound-claim-evidence-gate');
  assert.deepEqual(outbound.spec, { path: '.claude/settings.json', hookEvent: 'PreToolUse', hookScript: 'outbound-claim-evidence-gate.mjs', hookRunner: 'gate-hook-runner.mjs', hookArgs: '', async: false, timeout: 15 });
});

test('hook 検証は既知のリポ tools のどのパスでも通る', (t) => {
  const home = temp('setup-known-tools-');
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const spec = { path: '.claude/settings.json', hookEvent: 'PreToolUse', hookScript: 'sample-gate.mjs', hookRunner: 'gate-hook-runner.mjs', hookArgs: '', async: false, timeout: 15 };
  const mf = path.join(home, 'manifest.json');
  write(mf, JSON.stringify(manifest([item('known-hook', 'json-valid', spec)])));
  for (const toolsPath of [
    path.join(home, 'orgiast-claude-rules', 'tools'),
    path.join(home, '.claude', 'nightly-repo', 'tools'),
    path.join(home, 'Downloads', 'orgiast-claude-rules', 'tools'),
  ]) {
    const command = `node "${path.join(toolsPath, spec.hookRunner)}" "${path.join(toolsPath, spec.hookScript)}"`;
    write(path.join(home, spec.path), JSON.stringify({ hooks: { PreToolUse: [{ hooks: [{ type: 'command', command, timeout: 15 }] }] } }));
    assert.equal(run(['--verify', '--home', home, '--manifest', mf]).status, 0);
  }
});

test('converge実経路がhook登録・旧通知削除・allow反映を行い再実行で不変', (t) => {
  const home = temp('setup-classifier-');
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const mf = path.join(home, 'manifest.json');
  write(mf, JSON.stringify(manifest([])));
  const file = path.join(home, '.claude', 'settings.json');
  write(file, JSON.stringify({ permissions: { allow: ['Bash(custom:*)'], deny: ['Bash(git push --force*)', 'Bash(git push -f*)'] }, hooks: { SessionStart: [{ hooks: [
    { command: 'node /old/ai-news-inject.mjs' }, { command: 'node /old/gtasks-pending-notice.mjs' }, { command: 'node custom.mjs' },
  ] }] } }));
  const args = ['--converge', '--json', '--home', home, '--manifest', mf];
  const first = run(args);
  assert.equal(first.status, 0, first.stdout + first.stderr);
  const settings = readHookSettings(file);
  assert(settings.permissions.allow.includes('Bash(gh pr:*)'));
  assert(settings.permissions.allow.includes('Bash(custom:*)'));
  assert(settings.permissions.deny.includes('Bash(git push -f*)'));
  assert(settings.permissions.deny.includes('Bash(rm -rf *)'));
  assert(settings.permissions.deny.includes('Read(**/.env)'));
  assert.equal(settings.permissions.defaultMode, 'bypassPermissions');
  assert.equal(settings.language, 'japanese');
  const hooks = JSON.stringify(settings.hooks);
  assert.doesNotMatch(hooks, /ai-news-inject|gtasks-pending-notice/);
  assert.match(hooks, /custom\.mjs/);
  assert.match(hooks, /setup\.mjs.*--converge/);
  assert.equal(run(args).status, 0);
  assert.deepEqual(readHookSettings(file), settings);
});

test('fleet mail scheduled task is skipped until its transport config exists', () => {
  const home = temp('setup-fleet-mail-');
  const mf = path.join(home, 'manifest.json');
  write(mf, JSON.stringify(manifest([item('task:fleet-mail', 'scheduled-task', { name: 'OrgiastFleetMail-test-missing', ifPresent: '.claude/fleet-sheet.env' }, 'optional')])));
  const first = run(['--json', '--home', home, '--manifest', mf]);
  assert.equal(JSON.parse(first.stdout).items[0].status, 'NOTICE');
  write(path.join(home, '.claude/fleet-sheet.env'), 'configured');
  const second = run(['--json', '--home', home, '--manifest', mf]);
  assert.equal(JSON.parse(second.stdout).items[0].status, 'NG');
  fs.rmSync(home, { recursive: true, force: true });
});

test('ifEnv 付き scheduled-task はフラグ未設定の PC で NOTICE になる', () => {
  const home = temp('setup-fleet-mail-guard-');
  const mf = path.join(home, 'manifest.json');
  const spec = { name: 'OrgiastFleetMailWatchdog-test-missing', ifPresent: '.claude/fleet-sheet.env', ifEnv: { path: '.claude/fleet-sheet.env', regex: '(?:^|\\r?\\n)\\s*FLEET_MAIL_WATCHDOG=1' } };
  write(mf, JSON.stringify(manifest([item('task:fleet-mail-watchdog', 'scheduled-task', spec, 'optional')])));
  // フラグが無い PC では登録側(.ps1)がタスクを作らないので、未登録でも NG にしない
  write(path.join(home, '.claude/fleet-sheet.env'), 'FLEET_SHEET_URL=x\n');
  assert.equal(JSON.parse(run(['--json', '--home', home, '--manifest', mf]).stdout).items[0].status, 'NOTICE');
  // フラグがある PC では登録を検査し、未登録なら NG
  write(path.join(home, '.claude/fleet-sheet.env'), 'FLEET_SHEET_URL=x\nFLEET_MAIL_WATCHDOG=1\n');
  assert.equal(JSON.parse(run(['--json', '--home', home, '--manifest', mf]).stdout).items[0].status, 'NG');
  fs.rmSync(home, { recursive: true, force: true });
});

test('async:false manifest accepts synchronous hooks and rejects async hooks', (t) => {
  const home = temp('setup-sync-hook-');
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const entry = JSON.parse(fs.readFileSync(path.join(toolsDir, 'setup-manifest.json'), 'utf8'))
    .items.find(entry => entry.id === 'settings:lane-health-SessionStart');
  assert.equal(entry.spec.async, false);
  const mf = path.join(home, 'manifest.json');
  for (const timeout of [undefined, 9]) {
    const spec = { ...entry.spec, ...(timeout === undefined ? {} : { timeout }) };
    write(mf, JSON.stringify(manifest([{ ...entry, spec }])));
    const hook = { type: 'command', command: `node "${path.join(toolsDir, spec.hookScript)}" --hook`, timeout: timeout ?? 5 };
    for (const [change, expected] of [[{}, 0], [{ async: false }, 0], [{ async: true }, 1], [{ async: null }, 1], [{ timeout: 3 }, 1], [{ command: hook.command.replace(' --hook', '') }, 1]]) {
      write(path.join(home, spec.path), JSON.stringify({ hooks: { [spec.hookEvent]: [{ hooks: [{ ...hook, ...change }] }] } }));
      const result = run(['--verify', '--home', home, '--manifest', mf]);
      assert.equal(result.status, expected, result.stdout + result.stderr);
    }
  }
});

test('manifest async default still requires async:true for both purge-sessions events', (t) => {
  const home = temp('setup-async-hook-');
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const entries = JSON.parse(fs.readFileSync(path.join(toolsDir, 'setup-manifest.json'), 'utf8'))
    .items.filter(entry => entry.id.startsWith('settings:purge-sessions-'));
  assert.equal(entries.length, 2);
  const mf = path.join(home, 'manifest.json');
  for (const entry of entries) {
    assert.equal(entry.spec.async, undefined);
    write(mf, JSON.stringify(manifest([entry])));
    const hook = { type: 'command', command: `node "${path.join(toolsDir, entry.spec.hookScript)}" --hook`, timeout: 5 };
    for (const [change, expected] of [[{}, 1], [{ async: false }, 1], [{ async: true }, 0], [{ async: true, timeout: 9 }, 1], [{ async: true, command: hook.command.replace(' --hook', '') }, 1]]) {
      write(path.join(home, entry.spec.path), JSON.stringify({ hooks: { [entry.spec.hookEvent]: [{ hooks: [{ ...hook, ...change }] }] } }));
      const result = run(['--verify', '--home', home, '--manifest', mf]);
      assert.equal(result.status, expected, entry.id + ': ' + result.stdout + result.stderr);
    }
  }
});

// --- fleet ビーコン送信（実 GAS には絶対に出ない。ローカル http サーバーか未到達ポートのみ） ---
const beaconEnv = (home, extra = {}) => ({ ...process.env, ORGIAST_REPO: path.dirname(toolsDir), FLEET_BEACON_ALLOW_MANIFEST: '1', ...extra });
const writeSheetEnv = (home, url) => write(path.join(home, '.claude', 'fleet-sheet.env'), `FLEET_SHEET_URL=${url}\nFLEET_SHEET_TOKEN=test-token\n`);
const beaconManifest = (home) => {
  const mf = path.join(home, 'manifest.json');
  write(mf, JSON.stringify(manifest([item('beacon-item', 'file-nonempty', { path: 'present.txt' })])));
  write(path.join(home, 'present.txt'), 'x');
  return mf;
};

test('beacon: --manifest converge does not send even when fleet-sheet.env exists', (t) => {
  const home = temp('setup-beacon-manifest-');
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const mf = beaconManifest(home);
  // 到達しない捨てポート。送れば接続失敗するが、そもそも送らないので exit 0 のまま。
  writeSheetEnv(home, 'http://127.0.0.1:1/exec');
  const env = { ...process.env, ORGIAST_REPO: path.dirname(toolsDir) };
  delete env.FLEET_BEACON_ALLOW_MANIFEST;
  const result = spawnSync(process.execPath, [setup, '--converge', '--home', home, '--manifest', mf], { encoding: 'utf8', env });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.doesNotMatch(result.stdout, /\[beacon\]/);
});

test('beacon: --no-beacon and FLEET_BEACON=0 suppress sending', (t) => {
  const home = temp('setup-beacon-off-');
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const mf = beaconManifest(home);
  writeSheetEnv(home, 'http://127.0.0.1:1/exec');
  const noBeacon = spawnSync(process.execPath, [setup, '--converge', '--no-beacon', '--home', home, '--manifest', mf], { encoding: 'utf8', env: beaconEnv(home) });
  assert.equal(noBeacon.status, 0, noBeacon.stdout + noBeacon.stderr);
  assert.doesNotMatch(noBeacon.stdout, /\[beacon\]/);
  const envOff = spawnSync(process.execPath, [setup, '--converge', '--home', home, '--manifest', mf], { encoding: 'utf8', env: beaconEnv(home, { FLEET_BEACON: '0' }) });
  assert.equal(envOff.status, 0, envOff.stdout + envOff.stderr);
  assert.doesNotMatch(envOff.stdout, /\[beacon\]/);
});

test('beacon: converge posts kind=fleet-beacon without secrets or absolute paths', async (t) => {
  const home = temp('setup-beacon-send-');
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const mf = beaconManifest(home);
  const received = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      received.push(JSON.parse(body));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, beacon: { label: 'test', reportedAt: new Date().toISOString() } }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  writeSheetEnv(home, `http://127.0.0.1:${server.address().port}/exec`);
  const child = spawn(process.execPath, [setup, '--converge', '--home', home, '--manifest', mf], { encoding: 'utf8', env: beaconEnv(home) });
  let stdout = '';
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  const code = await new Promise((resolve) => child.on('close', resolve));
  assert.equal(code, 0, stdout);
  assert.equal(received.length, 1);
  const payload = received[0];
  assert.equal(payload.kind, 'fleet-beacon');
  assert.equal(payload.token, 'test-token');
  const { token, ...rest } = payload;
  const serialized = JSON.stringify(rest);
  assert.doesNotMatch(serialized, /test-token/); // token 以外に秘密を含まない
  assert.doesNotMatch(serialized, /[A-Za-z]:\\/); // home の絶対パスを含まない
  assert.ok(payload.steps.some((step) => step.id === 'beacon-item'));
  assert.match(stdout, /\[beacon\] sent/);
});

test('beacon: server 500 or unreachable keeps exit code unchanged', (t) => {
  const home = temp('setup-beacon-fail-');
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const mf = beaconManifest(home);
  writeSheetEnv(home, 'http://127.0.0.1:1/exec');
  const result = spawnSync(process.execPath, [setup, '--converge', '--home', home, '--manifest', mf], { encoding: 'utf8', env: beaconEnv(home) });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /\[beacon\] failed/);
});

test('converge refuses scheduled-task repair under a temporary HOME before executing the script', t => {
  const home = temp('setup-guard-');
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const script = path.join(home, 'repair.mjs');
  const marker = path.join(home, 'ran');
  write(script, `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(marker)}, 'ran');`);
  const mf = path.join(home, 'manifest.json');
  write(mf, JSON.stringify(manifest([item('task:test', 'scheduled-task', { name: 'TestTask' }, 'optional', { repair: [script] })])));
  const fixture = path.join(home, 'task-info.json');
  write(fixture, '{}');
  const result = run(['--converge', '--json', '--home', home, '--manifest', mf], { ORGIAST_SETUP_TASK_INFO_FIXTURE: fixture });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /unstable task path \(home\)/);
  assert.equal(JSON.parse(result.stdout).items[0].repaired, false);
  assert.equal(fs.existsSync(marker), false);
});

test('E task:fleet-mail converge adds hub configuration even with the v2 migration already complete', t => {
  const home = fs.mkdtempSync(path.join(toolsDir, 'setup-fleet-hub-')); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  write(path.join(home, '.claude', 'fleet-sheet.env'), 'FLEET_SHEET_URL=fixture\nFLEET_SHEET_TOKEN=fixture\n');
  write(path.join(home, '.claude', 'cost-reporter.env'), 'REPORTER_LABEL=receiver-PC\n');
  write(path.join(home, '.claude', '.fleet-mail-v2-migrated'), 'already migrated');
  const standard = JSON.parse(fs.readFileSync(path.join(toolsDir, 'setup-manifest.json'), 'utf8'));
  const task = standard.items.find(i => i.id === 'task:fleet-mail');
  assert.equal(task.spec.hubMode, true);
  const mf = path.join(home, 'manifest.json'); write(mf, JSON.stringify(manifest([task])));
  // Windows でも実機の PowerShell にタスクを登録しない。
  const result = run(['--converge', '--json', '--home', home, '--manifest', mf], {
    PATH: path.dirname(process.execPath),
  });
  assert.equal(result.status, 0);
  assert.match(fs.readFileSync(path.join(home, '.claude', 'fleet-sheet.env'), 'utf8'), /FLEET_HUB=kim-PC/);
  const settings = readHookSettings(path.join(home, '.claude', 'settings.json'));
  assert.ok(settings.hooks.Stop.some(g => g.hooks.some(h => h.command.includes('fleet-question-relay.mjs') && h.timeout === 5)));
});

test('playbook配布は未導入だけコピーしPCの追記を保持する', async t => {
  const { distributePlaybooks } = await import('./lib/playbook-distribution.mjs');
  const repo = temp('playbook-repo-'), home = temp('playbook-home-'); t.after(() => { fs.rmSync(repo, { recursive: true, force: true }); fs.rmSync(home, { recursive: true, force: true }); });
  write(path.join(repo, 'playbooks', 'Example.md'), '実測');
  assert.equal(distributePlaybooks(repo, home), 1);
  const target = path.join(home, '.claude', 'playbooks', 'Example.md'); assert.equal(fs.readFileSync(target, 'utf8'), '実測');
  write(target, 'PCで追記した実測'); assert.equal(distributePlaybooks(repo, home), 0); assert.equal(fs.readFileSync(target, 'utf8'), 'PCで追記した実測');
  const mf = path.join(home, 'manifest.json'); write(mf, JSON.stringify(manifest([])));
  const result = run(['--converge', '--home', home, '--manifest', mf, '--json']); assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).items.find(i => i.id === 'playbooks').status, 'OK');
});


test('inbox verifier accepts nightly runtime with old bootstrap main and still rejects a missing hook', t => {
  const home = temp('setup-inbox-anchor-');
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const entry = JSON.parse(fs.readFileSync(path.join(toolsDir, 'setup-manifest.json'), 'utf8')).items.find(x => x.id === 'hook:auto-progress-inbox');
  const mf = path.join(home, 'manifest.json');
  write(mf, JSON.stringify(manifest([entry])));
  write(path.join(home, 'orgiast-claude-rules/tools/setup.mjs'), '// old main');
  assert.equal(run(['--verify', '--home', home, '--manifest', mf]).status, 1);
  write(path.join(home, '.claude/nightly-repo/tools/auto-progress-inbox-hook.mjs'), fs.readFileSync(path.join(toolsDir, 'auto-progress-inbox-hook.mjs')));
  const result = run(['--verify', '--home', home, '--manifest', mf]);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  // The original PR only inspected the old main installation: reproduce its failure.
  write(mf, JSON.stringify(manifest([{ ...entry, spec: { paths: entry.spec.paths.filter(p => !p.startsWith('.claude/')) } }])));
  assert.equal(run(['--verify', '--home', home, '--manifest', mf]).status, 1);
});

test('verify-before-done manifest validates synchronous wrapped Stop registration', t => {
  const home = temp('setup-verify-done-');
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const entry = JSON.parse(fs.readFileSync(path.join(toolsDir, 'setup-manifest.json'), 'utf8')).items.find(e => e.id === 'settings:verify-before-done');
  const mf = path.join(home, 'manifest.json');
  write(mf, JSON.stringify(manifest([entry])));
  const hook = { type: 'command', command: `node "${path.join(toolsDir, 'gate-hook-runner.mjs')}" "${path.join(toolsDir, 'verify-before-done-detector.mjs')}"`, timeout: 15 };
  for (const [change, event, expected] of [[{}, 'Stop', 0], [{ async: true }, 'Stop', 1], [{ command: 'pwsh -File verify-before-done-detector.ps1' }, 'Stop', 1], [{}, 'SessionStart', 1]]) {
    write(path.join(home, '.claude/settings.json'), JSON.stringify({ hooks: { [event]: [{ hooks: [{ ...hook, ...change }] }] } }));
    const result = run(['--verify', '--home', home, '--manifest', mf]);
    assert.equal(result.status, expected, result.stdout + result.stderr);
  }
});

for (const [name, change, expected] of [
  ['existing action targets and recent run are OK', {}, 'OK'],
  ['missing mjs in Arguments is NG', { missing: true }, 'NG'],
  ['run older than maxRunAgeHours is NG', { age: 60 }, 'NG'],
  ['never run required task is NOTICE and verify succeeds', { lastRunTime: '' }, 'NOTICE'],
  ['pre-2000 last run is NOTICE', { lastRunTime: '1999-12-31T00:00:00Z' }, 'NOTICE'],
  ['unregistered fixture task is NG', { registered: false }, 'NG'],
  ['task absent from fixture is NG', { absent: true }, 'NG'],
  ['legacy spec only checks registration with fixture', { legacy: true, missing: true, age: 60 }, 'OK'],
  ['hourly external watch must converge to thirty minutes', { cadence: true, intervals: [60] }, 'NG'],
  ['thirty minute watch with bounded execution passes', { cadence: true, intervals: [30] }, 'OK'],
  ['unknown repetition interval must be repaired', { cadence: true }, 'NG'],
  ['execution longer than interval must be repaired', { cadence: true, intervals: [30], executionMinutes: 55 }, 'NG'],
  ['old direct hourly action must be migrated to bootstrap', { requiredActionPattern: 'nightly-bootstrap\\.ps1.*--hourly' }, 'NG'],
  ['expected action pattern accepts matching arguments', { requiredActionPattern: 'stall-sweeper\\.mjs.*--apply' }, 'OK'],
  ['expectDisabled skips maxRunAgeHours so intentionally disabled tasks stay OK', { age: 60, expectDisabled: true, state: 'Disabled' }, 'OK'],
  ['expectDisabled rejects an enabled task', { expectDisabled: true, state: 'Ready' }, 'NG'],
  ['expectDisabled with unknown state stays OK', { expectDisabled: true, state: '' }, 'OK'],
]) {
  test(`scheduled-task: ${name}`, (t) => {
    const home = temp('setup-task-info-');
    t.after(() => fs.rmSync(home, { recursive: true, force: true }));
    const mf = path.join(home, 'manifest.json');
    const fixture = path.join(home, 'task-info.json');
    const wrapper = path.join(home, 'space dir', 'run-hidden.vbs');
    const script = path.join(home, 'space dir', 'stall-sweeper.mjs');
    write(wrapper, 'wrapper');
    if (!change.missing) write(script, 'script');
    const spec = { name: 'TestTask', ...(change.legacy ? {} : { requireActionTarget: true, maxRunAgeHours: 50 }), ...(change.cadence ? { maxIntervalMinutes: 30 } : {}), ...(change.requiredActionPattern ? { requiredActionPattern: change.requiredActionPattern } : {}), ...(change.expectDisabled ? { expectDisabled: true } : {}) };
    write(mf, JSON.stringify(manifest([item('task:test', 'scheduled-task', spec)])));
    write(fixture, JSON.stringify(change.absent ? {} : { TestTask: {
      registered: change.registered ?? true,
      state: change.state ?? 'Ready',
      intervals: change.intervals, executionMinutes: change.executionMinutes ?? 29,
      actions: [`wscript.exe //nologo "${wrapper}" "C:\\Program Files\\nodejs\\node.exe" "${script}" "--apply"`],
      lastRunTime: change.lastRunTime ?? new Date(Date.now() - (change.age ?? 1) * 3600000).toISOString(),
    } }));
    const result = run(['--verify', '--json', '--home', home, '--manifest', mf], { ORGIAST_SETUP_TASK_INFO_FIXTURE: fixture });
    assert.equal(result.status, expected === 'NG' ? 1 : 0, result.stdout + result.stderr);
    assert.equal(JSON.parse(result.stdout).items[0].status, expected);
  });
}

test('rule compliance missing task reaches manifest registrar on converge', async t => {
  const home = fs.mkdtempSync(path.join(toolsDir, 'setup-rule-task-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const entry = JSON.parse(fs.readFileSync(path.join(toolsDir, 'setup-manifest.json'), 'utf8')).items.find(x => x.id === 'task:rule-compliance');
  assert.deepEqual(entry.repair, ['register-rule-compliance-task.mjs']);
  const mf = path.join(home, 'manifest.json');
  write(mf, JSON.stringify(manifest([entry])));
  const fixture = path.join(home, 'tasks.json');
  write(fixture, '{}');
  // Windows でも実機の PowerShell にタスクを登録しない。
  const result = run(['--converge', '--json', '--home', home, '--manifest', mf], {
    PATH: path.dirname(process.execPath), ORGIAST_SETUP_TASK_INFO_FIXTURE: fixture,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).items[0].repaired, true);
  const { main } = await import('./register-rule-compliance-task.mjs');
  let called = false;
  main({ platform: 'win32', spawnImpl(command, args) {
    called = true;
    assert.equal(command, 'powershell.exe');
    assert.ok(args.at(-1).endsWith('register-rule-compliance-task.ps1'));
    return { status: 0, stdout: '' };
  } });
  assert.equal(called, true);
});


test('outbound gate verifier accepts the actual registered wrapper and still rejects a missing hook', t => {
  const home = temp('setup-outbound-wrapper-');
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const parsed = JSON.parse(fs.readFileSync(path.join(toolsDir, 'setup-manifest.json'), 'utf8'));
  const outbound = parsed.items.find(entry => entry.id === 'settings:outbound-claim-evidence-gate');
  assert.equal(outbound.severity, 'required');
  const mf = path.join(home, 'manifest.json');
  write(mf, JSON.stringify(manifest([outbound])));
  const registered = spawnSync(process.execPath, [path.join(toolsDir, 'register-hooks.mjs'), '--hooks-only'], {
    encoding: 'utf8', env: { ...process.env, ORGIAST_HOME: home, ORGIAST_REPO: path.dirname(toolsDir) },
  });
  assert.equal(registered.status, 0, registered.stderr);
  const verified = run(['--verify', '--home', home, '--manifest', mf]);
  assert.equal(verified.status, 0, verified.stdout + verified.stderr);
  write(path.join(home, '.claude/settings.json'), '{}');
  assert.equal(run(['--verify', '--home', home, '--manifest', mf]).status, 1);
});

test('owner recipient verifier accepts the actual SessionStart dispatch command', t => {
  const home = temp('setup-owner-recipient-');
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const parsed = JSON.parse(fs.readFileSync(path.join(toolsDir, 'setup-manifest.json'), 'utf8'));
  const ownerRecipient = parsed.items.find(entry => entry.id === 'settings:owner-recipient-SessionStart');
  assert.equal(ownerRecipient.severity, 'required');
  const mf = path.join(home, 'manifest.json');
  write(mf, JSON.stringify(manifest([ownerRecipient])));
  const registered = spawnSync(process.execPath, [path.join(toolsDir, 'register-hooks.mjs'), '--hooks-only'], {
    encoding: 'utf8', env: { ...process.env, ORGIAST_HOME: home, ORGIAST_REPO: path.dirname(toolsDir) },
  });
  assert.equal(registered.status, 0, registered.stderr);
  const verified = run(['--verify', '--home', home, '--manifest', mf]);
  assert.equal(verified.status, 0, verified.stdout + verified.stderr);
});

test('canonical notice passes live rule verifiers; missing notice still fails', () => {
  const home = temp('setup-canonical-'), mf = path.join(home, 'manifest.json');
  const actual = JSON.parse(fs.readFileSync(path.join(toolsDir, 'setup-manifest.json')));
  const ids = ['rules:claude-md-mission', 'rules:mission-doc', 'rules:discord-dm-line'];
  write(mf, JSON.stringify(manifest(actual.items.filter(x => ids.includes(x.id)))));
  const notice = fs.readFileSync(path.join(toolsDir, '../CLAUDE.md.template'), 'utf8');
  for (const file of ['CLAUDE.md', 'orgiast-mission.md']) write(path.join(home, '.claude', file), notice);
  assert.equal(run(['--verify', '--home', home, '--manifest', mf]).status, 0);
  write(path.join(home, '.claude/CLAUDE.md'), 'unrelated content');
  assert.equal(run(['--verify', '--home', home, '--manifest', mf]).status, 1);
});

test('rules-canon failure is optional and manifest repair still runs in strict converge', (t) => {
  // A custom --manifest bypasses rules-canon. Run the CLI with an isolated default manifest.
  const home = temp('setup-rules-canon-');
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const root = path.join(home, 'tools');
  const put = (name, content) => write(path.join(root, name), content);
  for (const name of ['setup.mjs', 'lib/setup-converge-lock.mjs', 'lib/task-path-guard.mjs',
    'hook-dispatch-registry.mjs', 'gate-contracts.mjs']) {
    put(name, fs.readFileSync(path.join(toolsDir, name)));
  }
  write(path.join(home, 'RULES-MASTER.md'), 'fixture');
  put('rules-canon.mjs', 'export function convergeRuleNotices() { throw new Error("notice failed\\r\\nsecond line"); }');
  put('setup-manifest.json', JSON.stringify(manifest([
    item('fixed', 'file-nonempty', { path: 'fixed.txt' }, 'required', { repair: ['repair.mjs'] }),
  ])));
  put('repair.mjs', "import fs from 'node:fs'; fs.writeFileSync(new URL('../fixed.txt', import.meta.url), 'ready');");
  put('register-hooks.mjs', '');
  put('lib/playbook-distribution.mjs', 'export const distributePlaybooks = () => 0;');
  put('lib/fleet-label.mjs', 'export const resolveFleetLabel = () => "test";');
  put('register-fleet-mail.mjs', 'export const fleetHubNeedsConfiguration = () => false;');
  put('allow-rules.mjs', 'export const convergeAllowRules = () => false;');
  put('mobile-standby.mjs', 'export const convergeMobileStandby = () => ({ok: true, lines: []});');
  put('order-poll-stale-patch.mjs', 'export const patchAll = () => [];');
  put('setup-task-hidden-actions.mjs', 'export const classifyTaskActions = () => [], inspectTaskHiddenActions = () => ({status: "OK"});');
  for (const [name, fn] of Object.entries({
    'nightly-reload': 'convergeNightlyReload',
    'dangling-token-optimizer': 'inspectDanglingTokenOptimizer',
    'deadline-watch': 'convergeDeadlineTasks',
    'usage-beat': 'convergeUsageBeat',
    'node-runtime-security': 'convergeNodeRuntimeSecurity',
    'telegram-desk-runner': 'convergeTelegramDeskRunner',
    'gbreports-sync': 'convergeGbReportsSync',
  })) {
    put('setup-' + name + '.mjs', 'export const ' + fn + ' = () => ({status: "OK", checked: true, repaired: false});');
  }

  const result = spawnSync(process.execPath, [path.join(root, 'setup.mjs'), '--home', home,
    '--converge', '--strict', '--no-beacon', '--json'], {
    encoding: 'utf8', env: { ...process.env, CI: 'true', RUNNER_TEMP: home },
  });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.match(result.stdout, /^\[rules-canon\] failed: notice failed$/m);
  assert.doesNotMatch(result.stdout, /second line/);
  const { items } = JSON.parse(result.stdout.trim().split(/\r?\n/).at(-1));
  assert.deepEqual(items.filter(row => row.status === 'NG'), [
    { id: 'rules-canon', severity: 'optional', status: 'NG', checked: true, repaired: false },
  ]);
  assert.deepEqual(items.find(row => row.id === 'fixed'),
    { id: 'fixed', severity: 'required', status: 'OK', checked: true, repaired: true });
  const log = fs.readFileSync(path.join(home, 'clean-install-logs/setup-steps.log'), 'utf8');
  assert.match(log, /begin: rules-canon.*end: rules-canon status=NG notice failed.*begin: manifest-repair.*end: manifest-repair status=ok/s);
});
