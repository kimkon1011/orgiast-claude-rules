import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const script = resolve('tools/nightly-bootstrap.ps1');
const hiddenRunner = resolve('tools/run-hidden.vbs');
const powershell = process.platform === 'win32'
  ? 'powershell.exe'
  : '/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe';
let root;
let launcherSequence = 0;

function toWindowsPath(path) {
  if (process.platform === 'win32') return path;
  return execFileSync('wslpath', ['-w', path], { encoding: 'utf8' }).trim();
}

function fixture(name) {
  const dir = join(root, name);
  const home = join(dir, 'home');
  const repo = join(dir, 'repo');
  mkdirSync(home, { recursive: true });
  mkdirSync(repo, { recursive: true });
  return { dir, home, repo };
}

function runBootstrap(fix, target, args = [], extraEnv = {}, shell, bootstrap = script, setup = []) {
  const windowsPowerShellDir = String.raw`C:\Windows\System32\WindowsPowerShell\v1.0`;
  const launcher = join(fix.dir, `invoke-bootstrap-${++launcherSequence}.ps1`);
  const psQuote = (value) => `'${String(value).replaceAll("'", "''")}'`;
  const bootstrapPath = toWindowsPath(bootstrap);
  const targetPath = toWindowsPath(target);
  const extraEnvLines = Object.entries(extraEnv).map(([name, value]) =>
    `$env:${name} = ${psQuote(value)}`);
  const shellArgument = shell === undefined ? '' : ` -Shell ${psQuote(shell)}`;
  writeFileSync(launcher, [
    `Set-Variable -Name HOME -Value ${psQuote(toWindowsPath(fix.home))} -Force`,
    `$env:ORGIAST_NIGHTLY_REPO = ${psQuote(toWindowsPath(fix.repo))}`,
    `$env:PATH = ${psQuote(windowsPowerShellDir)}`,
    "$env:ORGIAST_NIGHTLY_NO_SELF_UPDATE = '1'",
    "$env:ORGIAST_NIGHTLY_NO_GIT_FALLBACK = '1'",
    ...extraEnvLines,
    ...setup,
    `& ${psQuote(bootstrapPath)} -Target ${psQuote(targetPath)}${shellArgument} -TargetArguments $args`,
    'exit $LASTEXITCODE',
    '',
  ].join('\r\n'), 'utf8');
  return spawnSync(powershell, [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', toWindowsPath(launcher), '--', ...args,
  ], {
    encoding: 'utf8',
    env: {
      ...process.env,
      HOME: toWindowsPath(fix.home),
      USERPROFILE: toWindowsPath(fix.home),
      PATH: windowsPowerShellDir,
      ORGIAST_NIGHTLY_NO_GIT_FALLBACK: '1',
      ...extraEnv,
    },
  });
}

function runBootstrapAsync(fix, target, args = [], extraEnv = {}) {
  const windowsPowerShellDir = String.raw`C:\Windows\System32\WindowsPowerShell\v1.0`;
  const launcher = join(fix.dir, `invoke-bootstrap-${++launcherSequence}.ps1`);
  const psQuote = (value) => `'${String(value).replaceAll("'", "''")}'`;
  const extraEnvLines = Object.entries(extraEnv).map(([name, value]) =>
    `$env:${name} = ${psQuote(value)}`);
  writeFileSync(launcher, [
    `Set-Variable -Name HOME -Value ${psQuote(toWindowsPath(fix.home))} -Force`,
    `$env:ORGIAST_NIGHTLY_REPO = ${psQuote(toWindowsPath(fix.repo))}`,
    `$env:PATH = ${psQuote(windowsPowerShellDir)}`,
    "$env:ORGIAST_NIGHTLY_NO_SELF_UPDATE = '1'",
    "$env:ORGIAST_NIGHTLY_NO_GIT_FALLBACK = '1'",
    ...extraEnvLines,
    `& ${psQuote(toWindowsPath(script))} -Target ${psQuote(target)} -TargetArguments $args`,
    'exit $LASTEXITCODE',
    '',
  ].join('\r\n'), 'utf8');

  return new Promise((resolveResult) => {
    const child = spawn(powershell, [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', toWindowsPath(launcher), '--', ...args,
    ], {
      env: {
        ...process.env,
        HOME: toWindowsPath(fix.home),
        USERPROFILE: toWindowsPath(fix.home),
        PATH: windowsPowerShellDir,
        ORGIAST_NIGHTLY_NO_GIT_FALLBACK: '1',
        ...extraEnv,
      },
    });
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => resolveResult({ status: null, stderr: String(error) }));
    child.on('close', (status) => resolveResult({ status, stderr }));
  });
}

function logText(fix) {
  const logDir = join(fix.home, '.claude', 'logs');
  const logName = readdirSync(logDir).find((name) => /^nightly-bootstrap-\d{4}-\d{2}-\d{2}\.log$/.test(name));
  assert.ok(logName, 'nightly bootstrap log was not created');
  return readFileSync(join(logDir, logName), 'utf8');
}

function allLogText(fix) {
  const logDir = join(fix.home, '.claude', 'logs');
  return readdirSync(logDir)
    .filter((name) => /^nightly-bootstrap-\d{4}-\d{2}-\d{2}(?:\.\d+)?\.log$/.test(name))
    .map((name) => readFileSync(join(logDir, name), 'utf8'))
    .join('\n');
}

// git を PATH 先頭の stub で置き換え、実 git・ネットワークなしで同期分岐を踏む。
// 返り値は runBootstrap の extraEnv.PATH にそのまま渡せる文字列。
function gitShimPath(fix, headSha, remoteSha) {
  const shim = join(fix.dir, 'shim');
  mkdirSync(shim, { recursive: true });
  writeFileSync(join(shim, 'git.cmd'), [
    '@echo off',
    'rem 呼び出しは git -C <repo> <subcommand> ... の形。findstr に依存させない。',
    'if not "%~3"=="rev-parse" exit /b 0',
    'if "%~4"=="HEAD" echo ' + headSha,
    'if "%~4"=="origin/main" echo ' + remoteSha,
    'exit /b 0',
    '',
  ].join('\r\n'), 'utf8');
  return `${toWindowsPath(shim)};${toWindowsPath(dirname(process.execPath))};${String.raw`C:\Windows\System32\WindowsPowerShell\v1.0`}`;
}

const hasPowerShell = (() => {
  if (process.platform !== 'win32' && (!existsSync(powershell) || !/^[A-Za-z]:[\\/]/.test(toWindowsPath(script)))) return false;
  const probe = spawnSync(powershell, ['-NoProfile', '-Command', 'exit 0']);
  return !probe.error && probe.status === 0;
})();

const windowsPwshDir = String.raw`C:\Program Files\PowerShell\7`;
const hasPwsh = hasPowerShell && (() => {
  const probe = spawnSync(powershell, [
    '-NoProfile', '-Command',
    `if (Test-Path -LiteralPath '${windowsPwshDir}\\pwsh.exe') { exit 0 } else { exit 1 }`,
  ]);
  return !probe.error && probe.status === 0;
})();

before(() => {
  root = mkdtempSync(join(dirname(script), '.nightly-bootstrap-test-'));
});

test('does not self-update a copy outside the operational install path', { skip: !hasPowerShell }, () => {
  const fix = fixture('self-update-guard');
  const copy = join(fix.dir, 'arbitrary', 'nightly-bootstrap.ps1');
  const repoBootstrap = join(fix.repo, 'tools', 'nightly-bootstrap.ps1');
  const target = join(fix.dir, 'target.ps1');
  mkdirSync(dirname(copy), { recursive: true });
  mkdirSync(dirname(repoBootstrap), { recursive: true });
  writeFileSync(copy, readFileSync(script));
  writeFileSync(repoBootstrap, 'different repository version\r\n', 'utf8');
  writeFileSync(target, 'exit 0\r\n', 'utf8');
  const beforeBytes = readFileSync(copy);

  const result = runBootstrap(fix, target, [], {
    ORGIAST_NIGHTLY_NO_SELF_UPDATE: '0',
  }, undefined, copy);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(readFileSync(copy), beforeBytes, 'non-operational copy was modified');
  assert.match(logText(fix), /skip:自己更新\(運用の設置先でないため\)/);
});

test('self-updates the operational copy when PSModulePath is empty', { skip: !hasPowerShell }, () => {
  const fix = fixture('self-update-without-module-autoload');
  const installed = join(fix.home, '.claude', 'tools', 'nightly-bootstrap.ps1');
  const repoBootstrap = join(fix.repo, 'tools', 'nightly-bootstrap.ps1');
  const target = join(fix.dir, 'target.ps1');
  const installedBytes = readFileSync(script);
  const repoBytes = Buffer.concat([installedBytes, Buffer.from('\r\n# repository version\r\n', 'utf8')]);
  mkdirSync(dirname(installed), { recursive: true });
  mkdirSync(dirname(repoBootstrap), { recursive: true });
  writeFileSync(installed, installedBytes);
  writeFileSync(repoBootstrap, repoBytes);
  writeFileSync(target, 'exit 0\r\n', 'utf8');

  const result = runBootstrap(fix, target, [], {
    ORGIAST_NIGHTLY_NO_SELF_UPDATE: '0',
    PSModulePath: '',
  }, undefined, installed);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(readFileSync(installed), repoBytes, 'operational copy was not updated');
  assert.equal(
    readdirSync(dirname(installed)).some((name) => name.startsWith('nightly-bootstrap.ps1.new-')),
    false,
    'self-update temporary file was left behind',
  );
  const log = logText(fix);
  assert.match(log, /ok:自己更新\(次回から新版\)/);
  assert.doesNotMatch(log, /warn:.*Get-FileHash/);
});

test('self-updates run-hidden.vbs when installed content differs', { skip: !hasPowerShell }, () => {
  const fix = fixture('self-update-run-hidden-differs');
  const installedBootstrap = join(fix.home, '.claude', 'tools', 'nightly-bootstrap.ps1');
  const repoBootstrap = join(fix.repo, 'tools', 'nightly-bootstrap.ps1');
  const installedVbs = join(fix.home, '.claude', 'tools', 'run-hidden.vbs');
  const repoVbs = join(fix.repo, 'tools', 'run-hidden.vbs');
  const target = join(fix.dir, 'target.ps1');

  const bootstrapBytes = readFileSync(script);
  mkdirSync(dirname(installedBootstrap), { recursive: true });
  mkdirSync(dirname(repoBootstrap), { recursive: true });
  writeFileSync(installedBootstrap, bootstrapBytes);
  writeFileSync(repoBootstrap, bootstrapBytes);

  const installedVbsBytes = Buffer.from('old vbs content\r\n', 'utf8');
  const repoVbsBytes = Buffer.from('new vbs content\r\n', 'utf8');
  writeFileSync(installedVbs, installedVbsBytes);
  writeFileSync(repoVbs, repoVbsBytes);
  writeFileSync(target, 'exit 0\r\n', 'utf8');

  const result = runBootstrap(fix, target, [], {
    ORGIAST_NIGHTLY_NO_SELF_UPDATE: '0',
    PSModulePath: '',
  }, undefined, installedBootstrap);

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(readFileSync(installedVbs), repoVbsBytes, 'installed run-hidden.vbs was not updated');
  assert.equal(
    readdirSync(dirname(installedVbs)).some((name) => name.startsWith('run-hidden.vbs.new-')),
    false,
    'run-hidden.vbs temporary file was left behind',
  );
  const log = logText(fix);
  assert.match(log, /ok:run-hidden\.vbs更新\(次回起動から新版\)/);
});

test('does not create installed run-hidden.vbs if it does not exist', { skip: !hasPowerShell }, () => {
  const fix = fixture('self-update-run-hidden-missing');
  const installedBootstrap = join(fix.home, '.claude', 'tools', 'nightly-bootstrap.ps1');
  const repoBootstrap = join(fix.repo, 'tools', 'nightly-bootstrap.ps1');
  const repoVbs = join(fix.repo, 'tools', 'run-hidden.vbs');
  const target = join(fix.dir, 'target.ps1');

  const bootstrapBytes = readFileSync(script);
  mkdirSync(dirname(installedBootstrap), { recursive: true });
  mkdirSync(dirname(repoBootstrap), { recursive: true });
  writeFileSync(installedBootstrap, bootstrapBytes);
  writeFileSync(repoBootstrap, bootstrapBytes);

  const repoVbsBytes = Buffer.from('new vbs content\r\n', 'utf8');
  writeFileSync(repoVbs, repoVbsBytes);
  writeFileSync(target, 'exit 0\r\n', 'utf8');

  const result = runBootstrap(fix, target, [], {
    ORGIAST_NIGHTLY_NO_SELF_UPDATE: '0',
    PSModulePath: '',
  }, undefined, installedBootstrap);

  assert.equal(result.status, 0, result.stderr);
  const installedVbs = join(fix.home, '.claude', 'tools', 'run-hidden.vbs');
  assert.equal(existsSync(installedVbs), false, 'run-hidden.vbs was created even though it did not exist');
  const log = logText(fix);
  assert.doesNotMatch(log, /run-hidden\.vbs更新/);
});

test('skips run-hidden.vbs self-update when ORGIAST_NIGHTLY_NO_SELF_UPDATE=1', { skip: !hasPowerShell }, () => {
  const fix = fixture('self-update-run-hidden-disabled');
  const installedBootstrap = join(fix.home, '.claude', 'tools', 'nightly-bootstrap.ps1');
  const repoBootstrap = join(fix.repo, 'tools', 'nightly-bootstrap.ps1');
  const installedVbs = join(fix.home, '.claude', 'tools', 'run-hidden.vbs');
  const repoVbs = join(fix.repo, 'tools', 'run-hidden.vbs');
  const target = join(fix.dir, 'target.ps1');

  const bootstrapBytes = readFileSync(script);
  mkdirSync(dirname(installedBootstrap), { recursive: true });
  mkdirSync(dirname(repoBootstrap), { recursive: true });
  writeFileSync(installedBootstrap, bootstrapBytes);
  writeFileSync(repoBootstrap, bootstrapBytes);

  const installedVbsBytes = Buffer.from('old vbs content\r\n', 'utf8');
  const repoVbsBytes = Buffer.from('new vbs content\r\n', 'utf8');
  writeFileSync(installedVbs, installedVbsBytes);
  writeFileSync(repoVbs, repoVbsBytes);
  writeFileSync(target, 'exit 0\r\n', 'utf8');

  const result = runBootstrap(fix, target, [], {
    ORGIAST_NIGHTLY_NO_SELF_UPDATE: '1',
    PSModulePath: '',
  }, undefined, installedBootstrap);

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(readFileSync(installedVbs), installedVbsBytes, 'installed run-hidden.vbs was modified even though self-update is disabled');
  const log = logText(fix);
  assert.match(log, /skip:run-hidden\.vbs更新\(ORGIAST_NIGHTLY_NO_SELF_UPDATE=1のため\)/);
});

test('run-hidden.vbs self-update replaces the installed runner through a same-directory temporary file', () => {
  const source = readFileSync(script, 'utf8');
  const updateStart = source.indexOf("$repoRunHidden = Join-Path $repo 'tools\\run-hidden.vbs'");
  assert.ok(updateStart > 0, 'run-hidden.vbs update block start was not found');
  // 内側 try の "} catch {" ではなく、外側 catch の warn ログを終端にする（内側 catch の Remove-Item/throw を含めるため）
  const updateEnd = source.indexOf("Write-NightlyLog '自己更新' (\"warn:run-hidden.vbs更新 \"", updateStart);
  assert.ok(updateEnd > updateStart, 'run-hidden.vbs update block end was not found');
  const update = source.slice(updateStart, updateEnd);
  assert.match(update, /\$runHiddenTemp = \$installedRunHidden \+ '\.new-' \+ \$PID/);
  assert.match(update, /Copy-Item[^\r\n]+-Destination \$runHiddenTemp/);
  assert.match(update, /Move-Item -LiteralPath \$runHiddenTemp -Destination \$installedRunHidden -Force/);
  assert.match(update, /catch \{[\s\S]*Remove-Item -LiteralPath \$runHiddenTemp -Force -ErrorAction SilentlyContinue[\s\S]*throw/);
  assert.doesNotMatch(update, /Copy-Item[^\r\n]+-Destination \$installedRunHidden/);
});

test('self-update replaces the installed script through a same-directory temporary file', () => {
  const source = readFileSync(script, 'utf8');
  const updateStart = source.indexOf("if ($repoHash -ne $selfHash)");
  const updateEnd = source.indexOf("} elseif ($isInstalledPath)", updateStart);
  assert.ok(updateStart > 0 && updateEnd > updateStart, 'self-update block was not found');
  const update = source.slice(updateStart, updateEnd);
  assert.match(update, /\$selfUpdateTemp = \$selfPath \+ '\.new-' \+ \$PID/);
  assert.match(update, /Copy-Item[^\r\n]+-Destination \$selfUpdateTemp/);
  assert.match(update, /Move-Item -LiteralPath \$selfUpdateTemp -Destination \$selfPath -Force/);
  assert.match(update, /catch \{[\s\S]*Remove-Item -LiteralPath \$selfUpdateTemp -Force -ErrorAction SilentlyContinue[\s\S]*throw/);
  assert.doesNotMatch(update, /Copy-Item[^\r\n]+-Destination \$selfPath/);
});

test('hidden runner derives its log name from the target script, not the bootstrap wrapper', () => {
  const source = readFileSync(hiddenRunner, 'utf8');
  assert.match(source, /For i = 1 To args\.Count - 1/);
  const helper = source.match(/Function ScriptBaseName\(fsoRef, token\)[\s\S]*?End Function/)?.[0];
  assert.match(helper, /ext = LCase\(fsoRef\.GetExtensionName\(token\)\)/);
  assert.match(helper, /If ext = "ps1" Or ext = "mjs" Or ext = "js" Then/);
  assert.match(helper, /If LCase\(fsoRef\.GetFileName\(token\)\) <> "nightly-bootstrap\.ps1" Then\s+ScriptBaseName = fsoRef\.GetBaseName\(token\)/);
  assert.match(source, /found = ScriptBaseName\(fso, args\(i\)\)\s+If found <> "" Then Exit For/);
  assert.match(source, /If found = "" Then\s+For i = 1 To args\.Count - 1\s+tokens = Split\([^\r\n]+args\(i\)[^\r\n]+\s+For j = 0 To UBound\(tokens\)\s+found = ScriptBaseName\(fso, tokens\(j\)\)/);
  assert.match(source, /If found <> "" Then baseName = found/);
  assert.match(source, /baseName = fso\.GetBaseName\(exePath\)/);
  assert.doesNotMatch(source, /baseName = fso\.GetBaseName\(args\(1\)\)/);
});

after(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

test('script is UTF-8 with BOM', () => {
  assert.deepEqual([...readFileSync(script).subarray(0, 3)], [0xef, 0xbb, 0xbf]);
});

test('heartbeat is fail-open and runs before target extension dispatch', () => {
  const source = readFileSync(script, 'utf8');
  const heartbeat = source.indexOf("--job nightly-bootstrap --startedAt");
  const dispatch = source.indexOf("$extension = [IO.Path]::GetExtension($targetPath)");
  assert.ok(heartbeat > 0 && heartbeat < dispatch);
  assert.match(source.slice(source.lastIndexOf('try {', heartbeat), dispatch), /catch \{ \}/);
});

test('finish heartbeat reports completion after target dispatch', () => {
  const source = readFileSync(script, 'utf8');
  const dispatch = source.indexOf("$extension = [IO.Path]::GetExtension($targetPath)");
  const finish = source.indexOf('Send-NightlyHeartbeat -StartedAt $nightlyStartedAt -Ok $true', dispatch);
  assert.ok(dispatch > 0, 'target dispatch was not found');
  assert.ok(finish > dispatch, 'finish heartbeat call must run after target dispatch');
  const fnStart = source.indexOf('function Send-NightlyHeartbeat');
  const fnEnd = source.indexOf('function ', fnStart + 1);
  assert.ok(fnStart > 0 && fnEnd > fnStart, 'Send-NightlyHeartbeat definition was not found');
  const fn = source.slice(fnStart, fnEnd);
  assert.match(fn, /--finishedAt/);
  assert.match(fn, /'--cycleMinutes', '1440'/);
  // 空の --startedAt を渡すと後続の --finishedAt を値として食う(実測)。空のときは組み立てないこと。
  assert.match(fn, /IsNullOrEmpty\(\$StartedAt\)/);
});

test('Stop-Nightly reports a failed heartbeat', () => {
  const source = readFileSync(script, 'utf8');
  const stopStart = source.indexOf('function Stop-Nightly');
  const stopEnd = source.indexOf('function ', stopStart + 1);
  assert.ok(stopStart > 0 && stopEnd > stopStart, 'Stop-Nightly definition was not found');
  const stop = source.slice(stopStart, stopEnd);
  assert.match(stop, /Send-NightlyHeartbeat[^\r\n]*-Ok \$false/);
});

test('missing target exits 1 and writes readable Japanese log', { skip: !hasPowerShell }, () => {
  const fix = fixture('missing');
  // git 不在を再現する: 既定の設置先からの補完も止める（CI ランナーには C:\Program Files\Git がある）
  const result = runBootstrap(fix, join(fix.dir, 'missing.ps1'), [], { ORGIAST_NIGHTLY_NO_GIT_FALLBACK: '1' });
  assert.equal(result.status, 1, result.stderr);
  const log = logText(fix);
  assert.match(log, /対象確認 \/ error:対象が見つからない .* pid=\d+/);
  assert.match(log, /gitが見つからない/);
  assert.doesNotMatch(log, /�/);
});

test('does not delete a non-repository directory with contents', { skip: !hasPowerShell }, () => {
  const fix = fixture('non-repository');
  const sentinel = join(fix.repo, 'keep.txt');
  writeFileSync(sentinel, 'keep', 'utf8');
  const result = runBootstrap(fix, join(fix.dir, 'missing.ps1'), [], {
    PATH: String.raw`C:\Program Files\Git\cmd;C:\Windows\System32\WindowsPowerShell\v1.0`,
  });
  assert.equal(result.status, 1, result.stderr);
  assert.equal(existsSync(sentinel), true, 'existing directory contents were deleted');
  assert.match(logText(fix), /リポではないディレクトリが既にある/);
});

test('propagates PowerShell target exit code 7', { skip: !hasPowerShell }, () => {
  const fix = fixture('exit-code');
  const target = join(fix.dir, 'exit-seven.ps1');
  writeFileSync(target, 'exit 7\r\n', 'utf8');
  const result = runBootstrap(fix, target);
  assert.equal(result.status, 7, result.stderr);
  const log = logText(fix);
  const start = log.match(/nightly-bootstrap \/ ok:開始 pid=(\d+) target=([^\r\n]+)/);
  assert.ok(start, log);
  assert.equal(start[2], toWindowsPath(target));
  assert.match(log, new RegExp(`排他制御 / ok:取得 pid=${start[1]} 待ち=\\d+\\.\\d{3}`));
  assert.match(log, new RegExp(`対象開始 / ok:exit-seven\\.ps1 pid=${start[1]}`));
  assert.match(log, new RegExp(`対象実行 / ok:exit-seven\\.ps1 終了コード=7 pid=${start[1]} 所要=\\d+\\.\\d{3}`));
});

test('forwards all target arguments and discards leading separator', { skip: !hasPowerShell }, () => {
  const fix = fixture('arguments');
  const target = join(fix.dir, 'capture.ps1');
  const output = join(fix.dir, 'arguments.txt');
  writeFileSync(target, [
    'param([Parameter(ValueFromRemainingArguments=$true)][string[]]$Values)',
    '[IO.File]::WriteAllLines($env:CAPTURE_PATH, $Values, (New-Object Text.UTF8Encoding($false)))',
    'exit 0',
    '',
  ].join('\r\n'), 'utf8');
  const result = runBootstrap(fix, target, ['alpha', '日本語', '--flag'], {
    CAPTURE_PATH: toWindowsPath(output),
  });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(readFileSync(output, 'utf8').trim().split(/\r?\n/), ['alpha', '日本語', '--flag']);
});

test('-Shell pwsh runs a PowerShell target in Core', { skip: !hasPwsh }, () => {
  const fix = fixture('shell-pwsh');
  const target = join(fix.dir, 'edition.ps1');
  const output = join(fix.dir, 'edition.txt');
  writeFileSync(target, '[IO.File]::WriteAllText($env:CAPTURE_PATH, $PSVersionTable.PSEdition)\r\n', 'utf8');
  const result = runBootstrap(fix, target, [], {
    CAPTURE_PATH: toWindowsPath(output),
    PATH: `${windowsPwshDir};C:\\Windows\\System32\\WindowsPowerShell\\v1.0`,
  }, 'pwsh');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(output, 'utf8'), 'Core');
});

test('omitting -Shell runs a PowerShell target in Desktop', { skip: !hasPowerShell }, () => {
  const fix = fixture('shell-default');
  const target = join(fix.dir, 'edition.ps1');
  const output = join(fix.dir, 'edition.txt');
  writeFileSync(target, '[IO.File]::WriteAllText($env:CAPTURE_PATH, $PSVersionTable.PSEdition)\r\n', 'utf8');
  const result = runBootstrap(fix, target, [], { CAPTURE_PATH: toWindowsPath(output) });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(output, 'utf8'), 'Desktop');
});

test('-Shell bogus exits 1 and logs the unknown value', { skip: !hasPowerShell }, () => {
  const fix = fixture('shell-bogus');
  const target = join(fix.dir, 'target.ps1');
  writeFileSync(target, 'exit 0\r\n', 'utf8');
  const result = runBootstrap(fix, target, [], {}, 'bogus');
  assert.equal(result.status, 1, result.stderr);
  assert.match(logText(fix), /未知の-Shell bogus/);
});

test('-Shell is not forwarded to the PowerShell target', { skip: !hasPwsh }, () => {
  const fix = fixture('shell-not-forwarded');
  const target = join(fix.dir, 'capture.ps1');
  const output = join(fix.dir, 'arguments.txt');
  writeFileSync(target, [
    'param([Parameter(ValueFromRemainingArguments=$true)][string[]]$Values)',
    '[IO.File]::WriteAllLines($env:CAPTURE_PATH, $Values, (New-Object Text.UTF8Encoding($false)))',
    '',
  ].join('\r\n'), 'utf8');
  const result = runBootstrap(fix, target, ['alpha'], {
    CAPTURE_PATH: toWindowsPath(output),
    PATH: `${windowsPwshDir};C:\\Windows\\System32\\WindowsPowerShell\\v1.0`,
  }, 'pwsh');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(readFileSync(output, 'utf8').trim().split(/\r?\n/), ['alpha']);
});

test('six concurrent runs retain every start and target-execution log line', { skip: !hasPowerShell }, async () => {
  const fix = fixture('concurrent-logging');
  const target = join(fix.repo, 'tools', 'target.ps1');
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, 'Start-Sleep -Milliseconds 100\r\nexit 0\r\n', 'utf8');

  const results = await Promise.all(Array.from({ length: 6 }, () =>
    runBootstrapAsync(fix, String.raw`tools\target.ps1`)));
  for (const result of results) assert.equal(result.status, 0, result.stderr);

  const log = allLogText(fix);
  assert.equal((log.match(/nightly-bootstrap \/ ok:開始/g) || []).length, 6, log);
  assert.equal((log.match(/対象実行 \/ ok:target\.ps1 終了コード=0/g) || []).length, 6, log);
  assert.doesNotMatch(log, /対象が見つからない/);
});

test('boosts BelowNormal during fetch and restores it before the target', { skip: process.platform !== 'win32' }, () => {
  const fix = fixture('mutex-priority');
  mkdirSync(join(fix.repo, '.git'));
  const target = join(fix.dir, 'target.ps1');
  const trace = join(fix.dir, 'priority.txt');
  writeFileSync(target, [
    '$priority = (Get-Process -Id $env:BOOTSTRAP_PID -ErrorAction Stop).PriorityClass',
    'Add-Content -LiteralPath $env:PRIORITY_TRACE -Value $priority -Encoding ASCII',
  ].join('\r\n'));
  writeFileSync(join(fix.dir, 'git.cmd'), [
    '@echo off',
    'if "%~3"=="fetch" powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0target.ps1"',
    'exit /b 0',
  ].join('\r\n'));
  const result = runBootstrap(fix, target, [], {
    PATH: fix.dir + String.raw`;C:\Windows\System32\WindowsPowerShell\v1.0`,
    PRIORITY_TRACE: trace,
  }, undefined, script, [
    '$env:BOOTSTRAP_PID = $PID',
    "$process = Get-Process -Id $PID",
    "$process.PriorityClass = 'BelowNormal'",
    "if ((Get-Process -Id $PID).PriorityClass -ne 'BelowNormal') { exit 2 }",
  ]);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(readFileSync(trace, 'ascii').trim().split(/\r?\n/), ['Normal', 'BelowNormal']);
});

test('mutex timeout logs a warning and continues with the existing target', { skip: !hasPowerShell }, async () => {
  const fix = fixture('mutex-timeout');
  const target = join(fix.repo, 'tools', 'target.ps1');
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, 'exit 0\r\n', 'utf8');

  const holder = runBootstrapAsync(fix, String.raw`tools\target.ps1`, [], {
    ORGIAST_NIGHTLY_MUTEX_HOLD_MS: '2000',
  });
  await new Promise((resolveWait) => setTimeout(resolveWait, 500));
  const contender = await runBootstrapAsync(fix, String.raw`tools\target.ps1`, [], {
    ORGIAST_NIGHTLY_MUTEX_TIMEOUT_MS: '50',
  });
  assert.equal(contender.status, 0, contender.stderr);
  await holder;
  assert.match(allLogText(fix), /warn:他のタスクが同期中のためタイムアウト。既存版で続行 pid=\d+ 待ち=\d+\.\d{3}/);
});

test('stale index.lock cleanup runs after fetch and before checkout with a strict ten-minute threshold', () => {
  const source = readFileSync(script, 'utf8');
  const fetch = source.indexOf('& $git.Source @gitAuth -C $repo fetch origin main');
  const cleanup = source.indexOf("$indexLock = Join-Path $gitDir 'index.lock'", fetch);
  const checkout = source.indexOf('& $git.Source -C $repo checkout --detach origin/main', fetch);
  assert.ok(fetch >= 0 && cleanup > fetch && checkout > cleanup);
  const block = source.slice(cleanup, checkout);
  assert.match(block, /Test-Path -LiteralPath \$indexLock -PathType Leaf/);
  assert.match(block, /if \(\$indexLockInfo.LastWriteTime -lt \(Get-Date\).AddMinutes\(-10\)\) \{\s*Remove-Item -LiteralPath \$indexLock -Force -ErrorAction Stop/);
  assert.match(block, /catch \{\s*Write-NightlyLog 'リポ同期' \("warn:index.lock の削除失敗 "/);
});

for (const ageMinutes of [11, 9]) test(`index.lock cleanup respects LastWriteTime: age=${ageMinutes} minutes`, { skip: !hasPowerShell }, () => {
  const fix = fixture(`index-lock-${ageMinutes}`);
  mkdirSync(join(fix.repo, '.git'), { recursive: true });
  const lock = join(fix.repo, '.git', 'index.lock');
  writeFileSync(lock, 'git lock');
  const modified = new Date(Date.now() - ageMinutes * 60_000);
  utimesSync(lock, modified, modified);
  const target = join(fix.dir, 'target.ps1');
  writeFileSync(target, 'exit 0\r\n', 'utf8');
  const sha = '1111111111111111111111111111111111111111';

  const result = runBootstrap(fix, target, [], { PATH: gitShimPath(fix, sha, sha) });

  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(lock), ageMinutes <= 10);
  if (ageMinutes > 10) assert.match(logText(fix), /warn:古い index.lock を削除 \d{4}-/);
  else {
    assert.equal(readFileSync(lock, 'utf8'), 'git lock');
    assert.doesNotMatch(logText(fix), /古い index.lock を削除/);
  }
});

test('logs ok:origin/main only when HEAD matches origin/main', { skip: !hasPowerShell }, () => {
  const fix = fixture('sync-sha-match');
  mkdirSync(join(fix.repo, '.git'), { recursive: true });
  const target = join(fix.dir, 'target.ps1');
  writeFileSync(target, 'exit 0\r\n', 'utf8');
  const sha = '1111111111111111111111111111111111111111';

  const result = runBootstrap(fix, target, [], { PATH: gitShimPath(fix, sha, sha) });

  assert.equal(result.status, 0, result.stderr);
  assert.match(logText(fix), /ok:origin\/main 1111111/);
});

test('logs ng and keeps running when HEAD does not match origin/main', { skip: !hasPowerShell }, () => {
  const fix = fixture('sync-sha-mismatch');
  mkdirSync(join(fix.repo, '.git'), { recursive: true });
  const target = join(fix.dir, 'target.ps1');
  writeFileSync(target, 'exit 0\r\n', 'utf8');

  const result = runBootstrap(fix, target, [], {
    PATH: gitShimPath(
      fix,
      '1111111111111111111111111111111111111111',
      '2222222222222222222222222222222222222222',
    ),
  });

  assert.equal(result.status, 0, result.stderr);
  const log = logText(fix);
  assert.match(log, /ng:HEAD 1111111 != origin\/main 2222222 既存版で続行/);
  assert.doesNotMatch(log, /ok:origin\/main/);
});

const windowsGit = process.platform === 'win32'
  ? 'C:\\Program Files\\Git\\cmd\\git.exe'
  : '/mnt/c/Program Files/Git/cmd/git.exe';
for (const dirty of [true, false]) test(`real git bootstrap preserves dirty tree / updates clean tree: dirty=${dirty}`, {
  skip: !hasPowerShell || !existsSync(windowsGit),
}, () => {
  const fix = fixture(`real-git-${dirty}`);
  const gitRun = (dir, args) => execFileSync(windowsGit, ['-C', toWindowsPath(dir), ...args], { encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'] });
  const git = (dir, args) => execFileSync(windowsGit, ['-C', toWindowsPath(dir), ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const remote = join(fix.dir, 'remote.git');
  gitRun(fix.dir, ['init', '--bare', toWindowsPath(remote)]);
  gitRun(fix.repo, ['init', '-b', 'main']);
  gitRun(fix.repo, ['config', 'user.name', 'Test']);
  gitRun(fix.repo, ['config', 'user.email', 'test@example.invalid']);
  const target = join(fix.repo, 'target.ps1');
  writeFileSync(target, 'exit 0\r\n');
  writeFileSync(join(fix.repo, 'tracked'), 'original');
  gitRun(fix.repo, ['add', 'tracked', 'target.ps1']);
  gitRun(fix.repo, ['commit', '-m', 'initial']);
  gitRun(fix.repo, ['remote', 'add', 'origin', toWindowsPath(remote)]);
  gitRun(fix.repo, ['push', '-u', '--quiet', 'origin', 'main']);
  if (dirty) {
    writeFileSync(join(fix.repo, 'tracked'), 'changed');
    writeFileSync(join(fix.repo, 'untracked'), 'precious');
  } else {
    gitRun(fix.repo, ['commit', '--allow-empty', '-m', 'upstream']);
    gitRun(fix.repo, ['push', '--quiet', 'origin', 'main']);
    gitRun(fix.repo, ['checkout', '--detach', 'HEAD~1']);
  }
  const shim = join(fix.dir, 'real-shim');
  mkdirSync(shim);
  const trace = join(fix.dir, 'git-trace.txt');
  writeFileSync(join(shim, 'git.cmd'), [
    '@echo off',
    `echo %* >> "${toWindowsPath(trace)}"`,
    `"C:\\Program Files\\Git\\cmd\\git.exe" %*`,
    'exit /b %errorlevel%', '',
  ].join('\r\n'));
  const result = runBootstrap(fix, target, [], { PATH: `${toWindowsPath(shim)};${toWindowsPath(dirname(process.execPath))};C:\\Program Files\\Git\\cmd;C:\\Windows\\System32\\WindowsPowerShell\\v1.0` });
  assert.equal(result.status, 0, result.stderr);
  const commands = readFileSync(trace, 'utf8');
  if (dirty) {
    assert.doesNotMatch(commands, /reset --hard|clean -qfd|checkout --detach/);
    assert.match(logText(fix), /skip:dirty worktree preserved/);
    assert.doesNotMatch(logText(fix), /ok:origin\/main/);
    assert.equal(readFileSync(join(fix.repo, 'untracked'), 'utf8'), 'precious');
    assert.equal(readFileSync(join(fix.repo, 'tracked'), 'utf8'), 'changed');
    // An older checkout without the recovery helper must never publish dirty work.
    assert.equal(git(fix.repo, ['branch', '--show-current']).trim(), 'main');
    assert.equal(git(remote, ['for-each-ref', '--format=%(refname)', 'refs/heads/rescue/']).trim(), '');
  } else {
    assert.match(commands, /reset --hard/);
    assert.match(commands, /clean -qfd/);
    assert.equal(git(fix.repo, ['rev-parse', 'HEAD']), git(fix.repo, ['rev-parse', 'origin/main']));
  }
});

for (const enabled of [true, false]) test(`hourly sync installed script follows verified main: enabled=${enabled}`, { skip: !hasPowerShell }, () => {
  const fix = fixture(`sync-self-update-${enabled}`);
  mkdirSync(join(fix.repo, '.git'));
  mkdirSync(join(fix.repo, 'tools'));
  const source = join(fix.repo, 'tools', 'sync-orgiast-main.ps1');
  const installed = join(fix.home, '.claude', 'tools', 'sync-orgiast-main.ps1');
  mkdirSync(dirname(installed), { recursive: true });
  writeFileSync(source, 'new sync script'); writeFileSync(installed, 'old sync script');
  const target = join(fix.dir, 'target.ps1'); writeFileSync(target, 'exit 0');
  const sha = '1111111111111111111111111111111111111111';
  const result = runBootstrap(fix, target, [], {
    PATH: gitShimPath(fix, sha, sha), ORGIAST_NIGHTLY_NO_SELF_UPDATE: enabled ? '0' : '1',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(installed, 'utf8'), enabled ? 'new sync script' : 'old sync script');
  if (enabled) assert.match(logText(fix), /SYNC_SELF_UPDATE \/ sync-orgiast-main.ps1 updated 1111111/);
});
