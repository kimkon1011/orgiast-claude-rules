import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { skipCoolingBackends } from './fallback-backend-health.mjs';
import { runGeminiBudgetGuard } from './gemini-budget-guard.mjs';
import { chainUnitExcess } from './timeout-waste-judge.mjs';

const tool = fileURLToPath(new URL('./codex-do.mjs', import.meta.url));
const { cheapFirstFailureReason, needsWorktreeRepair, detectQuotaLimit, detectCodexAuthFailure, isCodexAuthFailure, killProcessTree, shouldFlagEmptyFallbackDiff, assessFallbackQuality, captureWorkingTree, changedWorkingTreeFiles, snapshotWorkingTree, buildQwenArgs, buildQwenEnv, buildGeminiArgs, buildGeminiEnv, prepareGeminiWorkerPolicy, fallbackBackendTimeoutSecs, chainBackendBudgetSecs, backendSpecificTimeoutSecs, fallbackBackendFailureDomain, shouldSkipFallbackBackendAfterTimeout, effectiveBackendTimeoutSecs, COOLING_PROBE_TIMEOUT_SECS, countPolicyDenials, shouldAbortPolicyStall, shouldAbortFirstOutputStall, isProgressStderrChars, deepseekFirstOutputTimeoutSecs, loadDeepseekKey, loadGeminiKey, loadEnvKey, resolveFallbackBackends, reserveGeminiLaunch, resolveQwenBackends, findExecutable, isBackendCliMissing, shouldAdvanceToNextBackend, isBackendExhausted, isLaneIncompatible, isBackendBillingFailure, isProviderBillingBlocked, validateCwd, wslCodexLaunchPlan, WSL_PROBE_TIMEOUT_MS, wantsEdit, buildUsageRow, remainingPrimaryBudgetSecs, primaryTimeoutLimitSecs, parseCodexOutput, detectOutsideScopeChanges, isCheapFirstEnabled, detectCheapFirstUnsuitable, shouldAutoInstallQwen, maybeAutoInstallQwen, detectIrreversibleSideEffect, decideExecutionPolicy, findCursorAgentCommand, isCursorAgentLoggedIn, buildCursorAgentArgs, cursorAgentChildEnv, resolveCursorAgentBackend, parseWslDistros, readCodexFallbackOrder, hasAbortCondition, isIntentionalAbort, isHelpInstruction, mentionsProtectedFile, findShrinkGuardFiles, restoreShrunkFiles } = await import('./codex-do.mjs');

const runDirs = [];
function workDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codexdo-run-'));
  runDirs.push(dir);
  return dir;
}
after(() => { for (const dir of runDirs) fs.rmSync(dir, { recursive: true, force: true }); });

test('remainingPrimaryBudgetSecs は起動前経過を主経路予算から差し引き、最低 1 秒を残す', () => {
  assert.equal(remainingPrimaryBudgetSecs(210, 16), 194);
  assert.equal(remainingPrimaryBudgetSecs(210, 209.5), 1);
  assert.equal(remainingPrimaryBudgetSecs(210, 240), 1);
});

test('明示した主経路の上限はフォールバックの上限と独立している', () => {
  const env = { CODEX_DO_FALLBACK_BACKEND_TIMEOUT_SECS: '300' };
  assert.equal(primaryTimeoutLimitSecs(3600, true, env), 3600);
  assert.equal(primaryTimeoutLimitSecs(30, true, env), 30);
  assert.equal(primaryTimeoutLimitSecs(1800, false, {}), 900);
  assert.equal(primaryTimeoutLimitSecs(1800, false, env), 300);
  assert.equal(chainBackendBudgetSecs(3600, 0, {}), 900);
});

test('CLI は主経路の上限を起動時に stderr で一度だけ報告する', () => {
  for (const [args, expected] of [[['--timeout', '3600'], 3600], [[], 900]]) {
    const result = run(['--review', '--no-fallback', ...args, 'Review this patch'], {
      env: {
        CODEX_DO_FALLBACK_BACKEND_TIMEOUT_SECS: '',
        CODEX_DO_MOCK_RESULTS: JSON.stringify([{ output: 'review complete' }]),
      },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.stderr.split(/\r?\n/).filter(line => line.includes('主経路の上限=')),
      [`[codex-do] 主経路の上限=${expected}秒`]);
  }
});

test('CLI --help / -h は usage を表示してエージェントを起動せず exit 0', () => {
  for (const flag of ['--help', '-h']) {
    const result = run([flag], {
      env: {
        // モックがあっても help では使わないこと（＝エージェント起動なし）を担保する。
        CODEX_DO_MOCK_RESULTS: JSON.stringify([{ output: 'should-not-run' }]),
      },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /使い方: node tools\/codex-do\.mjs/);
    assert.match(result.stdout, /--help, -h/);
    assert.match(result.stdout, /--prompt-file/);
    assert.equal(result.stdout.includes('should-not-run'), false);
  }
});

test('isHelpInstruction: --help/-h（前後空白可）だけをヘルプ要求とみなす', () => {
  assert.equal(isHelpInstruction('--help'), true);
  assert.equal(isHelpInstruction(' -h '), true);
  assert.equal(isHelpInstruction('\n--help\n'), true);
  assert.equal(isHelpInstruction(''), false);
  assert.equal(isHelpInstruction('fix --help'), false);
  assert.equal(isHelpInstruction('--help please'), false);
});

test('安いレーンは next-session.md を含む指示を protected_file_cheap_lane で保留する', () => {
  const home = workDir();
  const result = run(['--cwd', home, '--kind', 'implement', 'next-session.md の1行を修正する'], {
    home,
    env: {
      CODEX_DO_CHEAP_FIRST: '1',
      OPENROUTER_API_KEY: 'sk-test',
      CODEX_DO_MOCK_RESULTS: JSON.stringify([{ output: 'must not run' }]),
    },
  });
  assert.equal(result.status, 75, result.stderr + result.stdout);
  assert.match(result.stderr, /protected_file_cheap_lane/);
  assert.doesNotMatch(result.stdout, /must not run/);
});

test('縮小ガードは非 git cwd の100行→7行を復元して失敗にする', () => {
  const home = workDir();
  const target = path.join(home, 'notes.txt');
  const original = Array.from({ length: 100 }, (_, i) => `line-${i}`).join('\n');
  fs.writeFileSync(target, original);
  const result = run(['--cwd', home, '--no-fallback', 'notes.txt を更新する'], {
    home,
    env: { CODEX_DO_MOCK_RESULTS: JSON.stringify([{ output: 'done', writeFiles: { 'notes.txt': '1\n2\n3\n4\n5\n6\n7' } }]) },
  });
  assert.equal(result.status, 1, result.stderr + result.stdout);
  assert.match(result.stderr, /shrink_guard_restored:.*100→7 行/);
  assert.equal(fs.readFileSync(target, 'utf8'), original);
});

test('--allow-shrink は明示的な縮小を復元しない', () => {
  const home = workDir();
  const target = path.join(home, 'notes.txt');
  fs.writeFileSync(target, Array.from({ length: 100 }, (_, i) => `line-${i}`).join('\n'));
  const shortened = '1\n2\n3\n4\n5\n6\n7';
  const result = run(['--cwd', home, '--no-fallback', '--allow-shrink', 'notes.txt を全文置換する'], {
    home,
    env: { CODEX_DO_MOCK_RESULTS: JSON.stringify([{ output: 'done', writeFiles: { 'notes.txt': shortened } }]) },
  });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.equal(fs.readFileSync(target, 'utf8'), shortened);
});

test('--allow-shrink は縮小意図の明記がなければ起動前に拒否する', () => {
  const home = workDir();
  fs.writeFileSync(path.join(home, 'notes.txt'), 'a\nb\nc');
  const result = run(['--cwd', home, '--allow-shrink', 'notes.txt を更新する'], {
    home,
    env: { CODEX_DO_MOCK_RESULTS: JSON.stringify([{ output: 'must not run' }]) },
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /明示的な縮小意図/);
  assert.doesNotMatch(result.stdout, /must not run/);
});

test('40%未満の縮小は許可する', () => {
  const home = workDir();
  const target = path.join(home, 'notes.txt');
  fs.writeFileSync(target, Array.from({ length: 100 }, (_, i) => `line-${i}`).join('\n'));
  const shortened = Array.from({ length: 61 }, (_, i) => `line-${i}`).join('\n');
  const result = run(['--cwd', home, '--no-fallback', 'notes.txt を整理する'], {
    home,
    env: { CODEX_DO_MOCK_RESULTS: JSON.stringify([{ output: 'done', writeFiles: { 'notes.txt': shortened } }]) },
  });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.equal(fs.readFileSync(target, 'utf8'), shortened);
});

test('縮小ガード対象は絶対パス・~ 展開・cwd直下の名前を抽出する', () => {
  const cwd = workDir();
  const home = workDir();
  const local = path.join(cwd, 'local.md');
  const homeFile = path.join(home, 'home.md');
  fs.writeFileSync(local, 'local');
  fs.writeFileSync(homeFile, 'home');
  const found = findShrinkGuardFiles(`local.md と ~/home.md`, { cwd, home });
  assert.deepEqual(new Set(found), new Set([local, homeFile]));
  assert.equal(mentionsProtectedFile('C:\\tmp\\MEMORY.md を直す'), true);
  assert.equal(restoreShrunkFiles([], {}).length, 0);
});

test('findShrinkGuardFiles: .git ファイルは .gitignore 言及で対象に入らない（名前全体照合＋.git除外）', () => {
  const cwd = workDir();
  fs.writeFileSync(path.join(cwd, '.git'), 'gitdir: ../../.git/worktrees/rules-fix14');
  const found = findShrinkGuardFiles('.gitignore を直す', { cwd });
  assert.equal(found.length, 0);
});

test('findShrinkGuardFiles: README.md は "README.md" 言及で一致し "README.md.bak" だけでは一致しない', () => {
  const cwd = workDir();
  fs.writeFileSync(path.join(cwd, 'README.md'), '# Readme');
  const found1 = findShrinkGuardFiles('README.md を更新', { cwd });
  assert.equal(found1.length, 1);
  assert.equal(found1[0], path.join(cwd, 'README.md'));
  const found2 = findShrinkGuardFiles('README.md.bak を削除', { cwd });
  assert.equal(found2.length, 0);
});

test('restoreShrunkFiles: EPERM 読み取り失敗は skipped: unreadable で飛ばす', () => {
  const snapshots = [{ file: '/test/file.txt', content: Buffer.from('original'), bytes: 8, lines: 1 }];
  const readFileImpl = () => { const err = new Error('permission denied'); err.code = 'EPERM'; throw err; };
  const result = restoreShrunkFiles(snapshots, { readFileImpl });
  assert.equal(result.length, 1);
  assert.equal(result[0].file, '/test/file.txt');
  assert.equal(result[0].skipped, 'unreadable');
  assert.equal(result[0].code, 'EPERM');
});

test('restoreShrunkFiles: EPERM 書き戻し失敗は skipped: unwriteable で記録し例外を投げない', () => {
  const snapshots = [{ file: '/test/file.txt', content: Buffer.from('original'), bytes: 8, lines: 1 }];
  const readFileImpl = () => Buffer.from('x');
  const writeFileImpl = () => { const err = new Error('permission denied'); err.code = 'EPERM'; throw err; };
  const result = restoreShrunkFiles(snapshots, { readFileImpl, writeFileImpl });
  assert.equal(result.length, 1);
  assert.equal(result[0].file, '/test/file.txt');
  assert.equal(result[0].skipped, 'unwriteable');
  assert.equal(result[0].code, 'EPERM');
});

test('restoreShrunkFiles: ENOENT 読み取りは従来どおり書き戻す（Buffer.alloc(0)扱い）', () => {
  const snapshots = [{ file: '/test/file.txt', content: Buffer.from('original'), bytes: 8, lines: 1 }];
  let writeCalled = false;
  const readFileImpl = () => { const err = new Error('not found'); err.code = 'ENOENT'; throw err; };
  const writeFileImpl = (f, c) => { writeCalled = true; };
  const result = restoreShrunkFiles(snapshots, { readFileImpl, writeFileImpl });
  assert.equal(writeCalled, true);
  assert.equal(result.length, 1);
  assert.equal(result[0].file, '/test/file.txt');
  assert.equal(result[0].afterBytes, 0);
});

test('指示本文が --help だけのときも usage を出してエージェントを起動しない', () => {
  const home = workDir();
  const promptFile = path.join(home, 'help-only.txt');
  fs.writeFileSync(promptFile, '  --help  \n');
  for (const args of [[' --help '], ['--prompt-file', promptFile]]) {
    const result = run(args, {
      home,
      env: {
        CODEX_DO_MOCK_RESULTS: JSON.stringify([{ output: 'should-not-run' }]),
      },
    });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    assert.match(result.stdout, /使い方: node tools\/codex-do\.mjs/);
    assert.equal(result.stdout.includes('should-not-run'), false);
    assert.equal(result.stdout.includes('## 実装指示'), false);
  }
});

function run(args, options = {}) {
  const home = options.home ?? workDir();
  return spawnSync(process.execPath, [tool, ...args], {
    encoding: 'utf8',
    // CLI tests own their working tree; do not scan the checkout or other tests' fixtures.
    cwd: home,
    timeout: 45000,
    env: {
      ...process.env,
      ORGIAST_HOME: home,
      // 既存のテストは全て sol/astra 前提。probeChatGptAuth が実機の WSL/auth.json を
      // 読みに行くと、テストを回すマシンの実際の認証状態に依存して非決定的に壊れる
      // (2026-09-21 実測: 開発機で ChatGPT 認証が実在し auto テストが軒並み落ちた)。
      // ChatGPT 認証時の挙動そのものを見るテストだけ options.env で明示的に上書きする。
      CODEX_DO_AUTH_MODE: 'apikey',
      CODEX_DO_WSL_PROBE: 'absent',
      CODEX_DO_NATIVE_PROBE: 'present',
      // 既存テストは全て Codex 先行（sol/astra/既定モデル）を前提としているため、
      // cheap-first を既定で無効にする。cheap-first のテストだけ options.env で上書きする。
      CODEX_DO_CHEAP_FIRST: '0',
      // 実機に Cursor がログイン済みでも、既存 cheap-first モック連鎖を横取りしない。
      // Cursor 挿入そのものを見るテストは CODEX_DO_SKIP_CURSOR_AGENT=0 で上書きする。
      CODEX_DO_SKIP_CURSOR_AGENT: '1',
      // 実機の CURSOR_API_KEY を子プロセスへ持ち込まない（値は使わず空文字で覆う）。
      CURSOR_API_KEY: '',
      // 裏での npm install はテストでは起動しない（shouldAutoInstallQwen のテストは直接関数を呼ぶ）
      CODEX_DO_NO_AUTOINSTALL: '1',
      ...options.env
    },
  });
}

// resolveFallbackBackends は実行ファイルの実在を PATH で確認する。gemini-cli を連鎖に
// 残したいテストは、先頭に空の gemini を置いた PATH を渡す（実機に gemini がある/ないで
// 期待値が変わらないようにする）。
function geminiOnPathEnv() {
  const dir = workDir();
  fs.writeFileSync(path.join(dir, process.platform === 'win32' ? 'gemini.CMD' : 'gemini'), '', 'utf8');
  const pathKey = Object.keys(process.env).find((key) => key.toUpperCase() === 'PATH') || 'PATH';
  return { PATH: `${dir}${path.delimiter}${process.env[pathKey] || ''}` };
}

function cursorAgentOnPathEnv() {
  const dir = workDir();
  fs.writeFileSync(path.join(dir, process.platform === 'win32' ? 'cursor-agent.CMD' : 'cursor-agent'), '', {
    encoding: 'utf8',
    mode: 0o755,
  });
  const pathKey = Object.keys(process.env).find((key) => key.toUpperCase() === 'PATH') || 'PATH';
  return { PATH: `${dir}${path.delimiter}${process.env[pathKey] || ''}` };
}

function writePrompt(body) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'codexdo-')), 'prompt.md');
  fs.writeFileSync(file, body, 'utf8');
  return file;
}

test('validateCwd は存在・不存在・壊れた Windows パス・省略を判定する', () => {
  const existing = validateCwd('/work', { resolveImpl: (value) => value, existsImpl: () => true, statImpl: () => ({ isDirectory: () => true }), platform: 'linux' });
  assert.deepEqual(existing, { cwd: '/work', ok: true });

  const missing = validateCwd('/missing', { resolveImpl: (value) => value, existsImpl: () => false, platform: 'linux' });
  assert.deepEqual(missing, { cwd: '/missing', ok: false, reason: 'cwd_not_found' });

  const mangled = validateCwd(String.raw`C:Userskimko.claudeauto-session-repo`, { resolveImpl: (value) => `resolved/${value}`, existsImpl: () => false, platform: 'win32' });
  assert.deepEqual(mangled, { cwd: 'resolved/C:Userskimko.claudeauto-session-repo', ok: false, reason: 'cwd_mangled' });

  const omitted = validateCwd(undefined, { processCwd: '/current', resolveImpl: (value) => value, existsImpl: () => true, statImpl: () => ({ isDirectory: () => true }) });
  assert.deepEqual(omitted, { cwd: '/current', ok: true });
});

test('存在しない --cwd は起動せず status 2 で具体的な案内を出す', () => {
  const home = workDir();
  const missing = path.join(home, 'missing');
  const result = run(['--dry-run', '--cwd', missing, '実装する'], { home });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /cwd_not_found/);
  assert.match(result.stderr, /--cwd のディレクトリが存在しません/);
  assert.doesNotMatch(result.stdout, /executor=codex/);
  assert.equal(fs.existsSync(path.join(home, '.claude', 'executor-usage.jsonl')), false);
});

test('即時の出力ゼロ失敗を1回だけ再試行し、成功と試行回数を台帳に記録する', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-fastfail-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const result = run(['--force-native', '--cwd', home, '--model', 'sol', '説明して'], {
    home,
    env: { CODEX_DO_MOCK_RESULTS: JSON.stringify([
      { status: 1, output: '', stderr: 'failed to lookup address information' },
      { status: 0, output: 'done', stderr: '' },
    ]) },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /1 回だけ再試行します/);
  const rows = fs.readFileSync(path.join(home, '.claude', 'executor-usage.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].attempts, 2);
  assert.equal(rows[0].status, 'ok');
  assert.equal(rows[0].exitCode, 0);
});

test('--prompt-file の中身をそのまま指示として使う', () => {
  const file = writePrompt('# 見出し\n新規ファイルを作る\n');
  const result = run(['--dry-run', '--prompt-file', file]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /新規ファイルを作る/);
});

test('--prompt-file に完了条件が無ければ警告するがブロックしない', () => {
  const result = run(['--dry-run', '--prompt-file', writePrompt('# 指示\n新規ファイルを作る\n')]);
  assert.equal(result.status, 0);
  assert.match(result.stderr, /\[codex-do\] 警告: 指示ファイルに完了条件がありません/);
});

test('Codex/cheap-code に渡す prompt の先頭に全プロジェクト共通の禁止事項が常に入る', () => {
  const result = run(['--dry-run', 'ツールを実装する']);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /## 全プロジェクト共通の禁止事項/);
  assert.match(result.stdout, /claude-\* モデル/);
  assert.ok(result.stdout.indexOf('## 全プロジェクト共通の禁止事項') < result.stdout.indexOf('ツールを実装する'));
});

test('バッククォート・$()・改行を含む指示が欠落せず原文のまま届く', () => {
  // argv で渡すとシェルがコマンド置換として実行し、仕様の一部が消えたプロンプトが
  // Codex に届く(2026-08-26 実害)。ファイル経路ではそれが起きないことを固定する。
  const body = 'ファイル `scripts/import-x.mjs` を作る\nテーブルは `booth_customer_aliases`\n$(rm -rf /) は文字列のまま\n';
  const result = run(['--dry-run', '--prompt-file', writePrompt(body)]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /`scripts\/import-x\.mjs`/);
  assert.match(result.stdout, /`booth_customer_aliases`/);
  assert.match(result.stdout, /\$\(rm -rf \/\)/);
});

test('--prompt-file が読めなければ実行せず終了する', () => {
  const result = run(['--dry-run', '--prompt-file', path.join(os.tmpdir(), 'codexdo-missing-prompt.md')]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /--prompt-file を読めません/);
});

test('--prompt-file にパスが無ければ使い方を出す', () => {
  const result = run(['--dry-run', '--prompt-file']);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /--prompt-file/);
});

test('--timeout が数値でなければ実行しない', () => {
  const result = run(['--dry-run', '--timeout', 'abc', 'なにか実装する']);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /--timeout は正の秒数/);
});

test('--timeout と --cwd を付けても指示文が引数として食われない', () => {
  const result = run(['--dry-run', '--timeout', '60', '--cwd', workDir(), 'これは指示文です']);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /これは指示文です/);
  assert.doesNotMatch(result.stdout, /--timeout|--cwd|60/);
});

test('fallbackBackendTimeoutSecs は全体枠・既定値・環境変数・下限を反映する', () => {
  // 既定は 900 秒（2026-10-15: 600 では全体枠に余裕があっても打ち切って時間を捨てていた）
  assert.equal(fallbackBackendTimeoutSecs(1800, {}), 900);
  // 全体枠が既定より小さいときは全体枠が上限になる（総予算は超えない）
  assert.equal(fallbackBackendTimeoutSecs(600, {}), 600);
  assert.equal(fallbackBackendTimeoutSecs(300, {}), 300);
  assert.equal(fallbackBackendTimeoutSecs(1800, { CODEX_DO_FALLBACK_BACKEND_TIMEOUT_SECS: '900' }), 900);
  assert.equal(fallbackBackendTimeoutSecs(1800, { CODEX_DO_FALLBACK_BACKEND_TIMEOUT_SECS: 'garbage' }), 900);
  assert.equal(fallbackBackendTimeoutSecs(10, {}), 60);
});

test('chainBackendBudgetSecs は連鎖の残り予算を超えない（全体枠を使い切ったら0で打ち切る）', () => {
  // 1本目が未消費: これまでどおり1バックエンド上限(既定900)が効く
  assert.equal(chainBackendBudgetSecs(1800, 0, {}), 900);
  // 全体枠600を1本目で使い切った: 2本目に渡す予算は無い（従来は最大1200秒を消費していた）
  assert.equal(chainBackendBudgetSecs(600, 600.047, {}), 0);
  assert.equal(chainBackendBudgetSecs(600, 601, {}), 0);
  // 全体枠1800のうち600秒消費: 残り1200だが1バックエンド上限900が効く
  assert.equal(chainBackendBudgetSecs(1800, 600, {}), 900);
  // 残りが上限より小さいときは残りが上限になる
  assert.equal(chainBackendBudgetSecs(1800, 1650, {}), 150);
  // 残りが下限(60)未満でも残りを返し、0 以下は 0（呼び出し側が打ち切る）
  assert.equal(chainBackendBudgetSecs(1800, 1790, {}), 10);
  assert.equal(chainBackendBudgetSecs(1800, 1800, {}), 0);
  assert.equal(chainBackendBudgetSecs(1800, 1801, {}), 0);
  // 環境変数の上限は残り予算にも反映される
  assert.equal(chainBackendBudgetSecs(1800, 0, { CODEX_DO_FALLBACK_BACKEND_TIMEOUT_SECS: '900' }), 900);
  assert.equal(chainBackendBudgetSecs(1800, 1500, { CODEX_DO_FALLBACK_BACKEND_TIMEOUT_SECS: '900' }), 300);
});

test('backendSpecificTimeoutSecs は gemini-cli に既定200秒・cheap-code:deepseek に既定200秒と正の上書きを適用する', () => {
  // 2026-11-09 実測: 3623件の成功の p99=241秒。200秒に設定して廃棄を削減。
  assert.equal(backendSpecificTimeoutSecs('gemini-cli', {}), 200);
  assert.equal(backendSpecificTimeoutSecs('gemini-cli', { CODEX_DO_GEMINI_TIMEOUT_SECS: '450' }), 450);
  assert.equal(backendSpecificTimeoutSecs('gemini-cli', { CODEX_DO_GEMINI_TIMEOUT_SECS: 'garbage' }), 200);
  assert.equal(backendSpecificTimeoutSecs('gemini-cli', { CODEX_DO_GEMINI_TIMEOUT_SECS: '0' }), 200);
  // 2026-11-28 delegation-health 実測 2件/361秒 の廃棄に基づき 400→200 秒に引き下げ
  assert.equal(backendSpecificTimeoutSecs('cheap-code:deepseek', {}), 200);
  assert.equal(backendSpecificTimeoutSecs('cheap-code:deepseek', { CODEX_DO_DEEPSEEK_TIMEOUT_SECS: '450' }), 450);
  assert.equal(backendSpecificTimeoutSecs('cheap-code:deepseek', { CODEX_DO_DEEPSEEK_TIMEOUT_SECS: 'garbage' }), 200);
  assert.equal(backendSpecificTimeoutSecs('cheap-code:deepseek', { CODEX_DO_DEEPSEEK_TIMEOUT_SECS: '0' }), 200);
  // qwen 直結の deepseek は同じ upstream なので同一扱い
  assert.equal(backendSpecificTimeoutSecs('deepseek', {}), 200);
  // 対象外のバックエンドは「バックエンド固有の頭打ちなし」＝null のまま
  // 2026-11-29: delegation-health 実測 4件/3229秒の廃棄に基づき glm も 200 秒に引き下げ
  assert.equal(backendSpecificTimeoutSecs('cheap-code:glm', {}), 200);
  assert.equal(backendSpecificTimeoutSecs('qwen', {}), null);
  assert.equal(backendSpecificTimeoutSecs('openrouter-free', {}), null);
});

// 2026-11-25 修正: 直近4件で deepseek 系が合計1664秒を廃棄したため、連鎖時の
// 既定を180秒に短縮する。長時間が必要な席は既存の環境変数で上書きできる。
test('backendSpecificTimeoutSecs は kind=implement の連鎖を既定180秒に制限する', () => {
  assert.equal(backendSpecificTimeoutSecs('cheap-code:deepseek', {}, { kind: 'implement' }), 180);
  assert.equal(backendSpecificTimeoutSecs('deepseek', {}, { kind: 'implement' }), 180);
  assert.equal(backendSpecificTimeoutSecs('gemini-cli', {}, { kind: 'implement' }), 180);
  assert.equal(backendSpecificTimeoutSecs('cheap-code:glm', {}, { kind: 'implement' }), 180);
});

test('deepseek 系は同じ upstream の timeout 後に連鎖内で二重実行しない', () => {
  assert.equal(fallbackBackendFailureDomain('cheap-code:deepseek'), 'deepseek-upstream');
  assert.equal(fallbackBackendFailureDomain('deepseek'), 'deepseek-upstream');
  assert.equal(fallbackBackendFailureDomain('gemini-cli'), 'gemini-cli');

  const timedOut = [{ backend: 'cheap-code:deepseek', outcome: 'timeout' }];
  assert.equal(shouldSkipFallbackBackendAfterTimeout('deepseek', timedOut), true);
  assert.equal(shouldSkipFallbackBackendAfterTimeout('gemini-cli', timedOut), false);
  assert.equal(shouldSkipFallbackBackendAfterTimeout('deepseek', [{ backend: 'cheap-code:deepseek', outcome: 'probe_timeout' }]), false);
  assert.equal(shouldSkipFallbackBackendAfterTimeout('deepseek', [{ backend: 'cheap-code:deepseek', outcome: 'ok' }]), false);
});

test('backendSpecificTimeoutSecs は kind が無い・implement 以外の場合は 200/200 (deepseek を 400→200 に短縮)', () => {
  assert.equal(backendSpecificTimeoutSecs('cheap-code:deepseek', {}), 200);
  assert.equal(backendSpecificTimeoutSecs('gemini-cli', {}), 200);
  assert.equal(backendSpecificTimeoutSecs('cheap-code:glm', {}), 200);
  assert.equal(backendSpecificTimeoutSecs('cheap-code:deepseek', {}, { kind: 'verify' }), 200);
  assert.equal(backendSpecificTimeoutSecs('gemini-cli', {}, { kind: 'verify' }), 200);
  assert.equal(backendSpecificTimeoutSecs('cheap-code:glm', {}, { kind: 'verify' }), 200);
});

test('backendSpecificTimeoutSecs は kind=implement でも env 指定を優先する（既定180秒より env が勝つ）', () => {
  assert.equal(backendSpecificTimeoutSecs('cheap-code:deepseek', { CODEX_DO_DEEPSEEK_TIMEOUT_SECS: '450' }, { kind: 'implement' }), 450);
  assert.equal(backendSpecificTimeoutSecs('deepseek', { CODEX_DO_DEEPSEEK_TIMEOUT_SECS: '900' }, { kind: 'implement' }), 900);
  assert.equal(backendSpecificTimeoutSecs('gemini-cli', { CODEX_DO_GEMINI_TIMEOUT_SECS: '180' }, { kind: 'implement' }), 180);
  assert.equal(backendSpecificTimeoutSecs('cheap-code:glm', { CODEX_DO_GLM_TIMEOUT_SECS: '450' }, { kind: 'implement' }), 450);
  assert.equal(backendSpecificTimeoutSecs('cheap-code:glm', { CODEX_DO_GLM_TIMEOUT_SECS: '180' }, { kind: 'implement' }), 180);
  assert.equal(backendSpecificTimeoutSecs('openrouter-code', { CODEX_DO_OPENROUTER_CODE_TIMEOUT_SECS: '240' }, { kind: 'implement' }), 240);
});

// 2026-11-28 実測: openrouter-code 成功4件は35〜124秒、timeout 1件は固有上限が無く900秒。
test('openrouter-code は180秒の固有上限を使い、未設定 backend は従来の既定900秒を保つ', () => {
  assert.equal(backendSpecificTimeoutSecs('openrouter-code', {}, { kind: 'implement' }), 180);
  assert.equal(chainBackendBudgetSecs(1800, 0, {}, { backendName: 'openrouter-code', kind: 'implement' }), 180);
  assert.equal(effectiveBackendTimeoutSecs('openrouter-code', { chainBudget: 900, env: {}, kind: 'implement' }), 180);
  assert.equal(backendSpecificTimeoutSecs('unconfigured-backend', {}, { kind: 'implement' }), null);
  assert.equal(chainBackendBudgetSecs(1800, 0, {}, { backendName: 'unconfigured-backend', kind: 'implement' }), 900);
  assert.equal(effectiveBackendTimeoutSecs('unconfigured-backend', { chainBudget: 900, env: {}, kind: 'implement' }), 900);
});

// 2026-11-02 実測（delegation-health:fallback_chain_timeout 6件 / 捨てた秒数 合計3607秒）:
// 全バックエンドが冷却中だと keepAtLeastOne で元の配列が丸ごと戻り、gemini-cli 300秒 +
// cheap-code:deepseek 600秒 を同じだけ再試行して 900 秒を毎回捨てていた（10:00/10:03/10:05 の
// 3連続 timeout と 12:23 の 900 秒全捨て）。末尾以外は探り予算で復帰を確認する。
test('effectiveBackendTimeoutSecs は冷却中の backend を探り予算まで縮め、通常時は従来どおりの上限を返す', () => {
  // 通常時: backend 固有の上限がそのまま効く
  assert.equal(effectiveBackendTimeoutSecs('gemini-cli', { chainBudget: 720, cooling: false }), 200);
  assert.equal(effectiveBackendTimeoutSecs('cheap-code:deepseek', { chainBudget: 720, cooling: false }), 200);
  // 冷却中: 探り予算(120秒)まで縮む＝同じ停滞を繰り返しても捨てる秒数が 3〜5 分の1になる
  assert.equal(effectiveBackendTimeoutSecs('gemini-cli', { chainBudget: 720, cooling: true }), COOLING_PROBE_TIMEOUT_SECS);
  assert.equal(effectiveBackendTimeoutSecs('cheap-code:deepseek', { chainBudget: 720, cooling: true }), COOLING_PROBE_TIMEOUT_SECS);
  // 固有上限を持たない backend も冷却中は探り予算、通常時は連鎖の残り予算
  assert.equal(effectiveBackendTimeoutSecs('openrouter-free', { chainBudget: 720, cooling: false }), 720);
  assert.equal(effectiveBackendTimeoutSecs('openrouter-free', { chainBudget: 40, cooling: false }), 40);
  // 連鎖の残り予算が探り予算より小さいときは残り予算が優先（総予算を超えない）
  assert.equal(effectiveBackendTimeoutSecs('gemini-cli', { chainBudget: 90, cooling: true }), 90);
  // 環境変数の上書きも通常時は効く
  assert.equal(effectiveBackendTimeoutSecs('gemini-cli', { chainBudget: 720, cooling: false, env: { CODEX_DO_GEMINI_TIMEOUT_SECS: '450' } }), 450);
});

test('全冷却の3 backend は先頭2件が120秒、末尾は通常上限になる', () => {
  const candidates = ['openrouter-free', 'gemini-cli', 'cheap-code:deepseek'].map((name) => ({ name }));
  const cooling = new Set(candidates.map(({ name }) => name));
  const backends = skipCoolingBackends(candidates, cooling);
  const budgets = backends.map((backend, index) => effectiveBackendTimeoutSecs(backend.name, {
    chainBudget: chainBackendBudgetSecs(1800, index * 120, {}),
    cooling: cooling.has(backend.name),
    env: {},
    isLastBackend: index === backends.length - 1,
  }));
  assert.deepEqual(budgets, [120, 120, 200]);
});

test('冷却なしの3 backend は末尾指定にかかわらず通常上限になる', () => {
  const candidates = ['openrouter-free', 'gemini-cli', 'cheap-code:deepseek'].map((name) => ({ name }));
  const cooling = new Set();
  const backends = skipCoolingBackends(candidates, cooling);
  const budgets = backends.map((backend, index) => effectiveBackendTimeoutSecs(backend.name, {
    chainBudget: 720,
    cooling: cooling.has(backend.name),
    env: {},
    isLastBackend: index === backends.length - 1,
  }));
  assert.deepEqual(budgets, [720, 200, 200]);
});

test('全冷却で1 backend だけなら通常上限・環境変数・残り予算を適用する', () => {
  const cooling = new Set(['gemini-cli']);
  const backends = skipCoolingBackends([{ name: 'gemini-cli' }], cooling);
  const budgets = backends.map((backend, index) => effectiveBackendTimeoutSecs(backend.name, {
    chainBudget: 720,
    cooling: cooling.has(backend.name),
    env: {},
    isLastBackend: index === backends.length - 1,
  }));
  assert.deepEqual(budgets, [200]);
  assert.equal(effectiveBackendTimeoutSecs('gemini-cli', {
    chainBudget: 720, cooling: true, env: { CODEX_DO_GEMINI_TIMEOUT_SECS: '450' }, isLastBackend: true,
  }), 450);
  for (const chainBudget of [200, 40, 0]) {
    assert.equal(effectiveBackendTimeoutSecs('gemini-cli', {
      chainBudget, cooling: true, env: {}, isLastBackend: true,
    }), chainBudget);
  }
  assert.equal(effectiveBackendTimeoutSecs('openrouter-free', {
    chainBudget: 720, cooling: true, env: {}, isLastBackend: true,
  }), 720);
});

// 実測シナリオ（2026-11-04）: cheap-code:deepseek と gemini-cli の chain-timeout が3件発生。
// 2026-11-09 実測の gemini p99=241s に基づき、既定を200秒に短縮して廃棄を削減。
test('実測シナリオ: cheap-code:deepseek と gemini-cli の連鎖を200秒・200秒で頭打ちにする（deepseek 400→200 短縮）', () => {
  const chainBudget = () => chainBackendBudgetSecs(1800, 0, {});
  const geminiTimeout = Math.min(chainBudget(), backendSpecificTimeoutSecs('gemini-cli', {}));
  const deepseekTimeout = Math.min(chainBudget(), backendSpecificTimeoutSecs('cheap-code:deepseek', {}));
  assert.equal(geminiTimeout, 200);
  assert.equal(deepseekTimeout, 200);
  // 従来（deepseek が null → 既定900秒）と比べて頭打ちが短くなっていることを示す
  assert.ok(backendSpecificTimeoutSecs('cheap-code:deepseek', {}) < fallbackBackendTimeoutSecs(1800, {}));
  // 環境変数で 450 秒へ短縮もできる（0 出力停滞は待たずに切る運用例）
  assert.equal(backendSpecificTimeoutSecs('cheap-code:deepseek', { CODEX_DO_DEEPSEEK_TIMEOUT_SECS: '450' }), 450);
});

test('countPolicyDenials は大文字小文字を区別せず拒否回数を数える', () => {
  assert.equal(countPolicyDenials('通常のエラー'), 0);
  assert.equal(countPolicyDenials('Tool execution denied by policy.\ntool execution denied by policy'), 2);
  assert.equal(countPolicyDenials('TOOL EXECUTION DENIED BY POLICY'), 1);
});

// 実測（2026-10-27T14:11Z / 10-28T03:11Z / 10-28T10:12Z）: gemini-cli が 600 秒 out0 で timeout したが、
// stderr は別文言の読み取り拒否で policyDenials=0 のため停滞打ち切りが働かなかった。
test('countPolicyDenials は gemini-cli のワークスペース外・ignore 拒否も数え、停滞打ち切りに繋がる', () => {
  const outside = 'Path "C:\\x\\a.json" resolves outside the allowed workspace directories: C:\\repo or the project temp directory: C:\\t\n';
  const ignored = 'File path is ignored by configured ignore patterns.\n';
  assert.equal(countPolicyDenials(outside + ignored + outside), 3);
  assert.equal(shouldAbortPolicyStall({ elapsedSecs: 600, outputChars: 0, stderr: outside + ignored + outside }), true);
  assert.equal(shouldAbortPolicyStall({ elapsedSecs: 600, outputChars: 1726, stderr: outside + ignored + outside }), false, '出力が出ている run は切らない');
});

test('shouldAbortPolicyStall は長時間・低出力・拒否3回が揃ったときだけ中断する', () => {
  const denied3 = 'tool execution denied by policy\n'.repeat(3);
  assert.equal(shouldAbortPolicyStall({ elapsedSecs: 900, outputChars: 164, stderr: denied3 }), true);
  assert.equal(shouldAbortPolicyStall({ elapsedSecs: 452, outputChars: 4048, stderr: denied3 }), false);
  assert.equal(shouldAbortPolicyStall({ elapsedSecs: 299, outputChars: 164, stderr: denied3 }), false);
  assert.equal(shouldAbortPolicyStall({ elapsedSecs: 900, outputChars: 400, stderr: denied3 }), false);
  assert.equal(shouldAbortPolicyStall({ elapsedSecs: 900, outputChars: 164, stderr: denied3.replace(/[^\n]+\n$/, '') }), false);
  assert.equal(shouldAbortPolicyStall({ elapsedSecs: '900', outputChars: 164, stderr: denied3 }), false);
  assert.equal(shouldAbortPolicyStall({ elapsedSecs: 900, outputChars: NaN, stderr: denied3 }), false);
});

// 実測（2026-10-12〜10-14 の executor-usage.jsonl）: fallback 行が毎回 secs≈600.05 で
// cheap-code:deepseek を打ち切っていた（chain の1本目が必ず600秒）。同時期の成功runは
// 507/517/524/576 秒に分布＝600 の直下で切られていた。--timeout 900 のセッションが最も多く
// （transcripts 実測 18回）、そこで既定600が上限になっていたのが時間を捨てていた原因。
test('実測シナリオ: --timeout 900 の連鎖は1本600秒で打ち切られない', () => {
  assert.equal(fallbackBackendTimeoutSecs(900, {}), 900);
  // 1本目が全体枠を使い切ったら2本目は実行しない（600+600=1200 を捨てない）
  assert.equal(chainBackendBudgetSecs(900, 900.05, {}), 0);
  // 1本目が短く終われば残り(900-120=780)が2本目に渡る
  assert.equal(chainBackendBudgetSecs(900, 120, {}), 780);
});

// delegation-health:fallback_chain_timeout 再発防止（2026-10-28起票、10-29 reorder・10-30/11-06/11-09 timeout短縮）
// gemini-cli が既定順の最後にあっても到達時は backendSpecificTimeoutSecs(200) で廃棄を制限される。
test('gemini-cli が連鎖の最後でタイムアウトしても廃棄は backendSpecificTimeoutSecs(200) に制限される', () => {
  // gemini-cli が単独で全予算を使えるときも 200 秒で頭打ち
  const chainBudgetFull = chainBackendBudgetSecs(1800, 0, {});
  assert.equal(Math.min(chainBudgetFull, backendSpecificTimeoutSecs('gemini-cli', {}) ?? Infinity), 200);
  // 残り予算が 200 未満ならそちらを優先（予算超過しない）
  assert.equal(Math.min(chainBackendBudgetSecs(1800, 1600, {}), 200), 200);
  // 残り0なら打ち切り（gemini-cli は試行されない）
  assert.equal(Math.min(chainBackendBudgetSecs(1800, 1800, {}), 200), 0);
  // 環境変数で gemini タイムアウトを個別短縮できる
  const short = backendSpecificTimeoutSecs('gemini-cli', { CODEX_DO_GEMINI_TIMEOUT_SECS: '180' });
  assert.equal(short, 180);
  // 既定 200 秒が既定 chainBudget 内で効くことの確認
  assert.equal(effectiveBackendTimeoutSecs('gemini-cli', { chainBudget: 1800, cooling: false }), 200);
  // 既定順（cheap-code:deepseek → cheap-code:glm → gemini-cli）の確認
  // gemini-cli は最終手段なので遅延を生むとしても被害が最小
});

test('deepseek と gemini-cli が両方 timeout しても既定の最大廃棄は400秒に収まる（600→400 に短縮）', () => {
  const chainBudget = chainBackendBudgetSecs(1800, 0, {});
  const wastedSecs = ['cheap-code:deepseek', 'gemini-cli']
    .map((backend) => Math.min(chainBudget, backendSpecificTimeoutSecs(backend, {}) ?? Infinity))
    .reduce((sum, seconds) => sum + seconds, 0);
  assert.equal(wastedSecs, 400);
  assert.ok(wastedSecs < 500);
});

// delegation-health:fallback_chain_timeout の再発防止（2026-11-07 起票）。
// 実測 3件/621秒 の廃棄が、gemini 200s + deepseek 200s の上限で
// 3件の timeout でも 3 × min(200, chainBudget) に抑えられることを確認する。
test('3件の chain timeout でも gemini の timeout 廃棄は 200 秒/件に制限される', () => {
  const chainBudget = chainBackendBudgetSecs(1800, 0, {});
  const geminiPerTimeout = Math.min(chainBudget, backendSpecificTimeoutSecs('gemini-cli', {}) ?? Infinity);
  assert.equal(geminiPerTimeout, 200);
  // 3件の gemini timeout で 600 秒、旧 250 秒時代の 750 秒より 150 秒少ない
  assert.ok(geminiPerTimeout * 3 < 750);
});

// delegation-health:fallback_chain_timeout 再発防止（2026-11-29 起票）。
// cheap-code:glm のタイムアウト廃棄を既定 900 秒から 200 秒に短縮したことで、
// chain timeout 時に捨てる秒数が 4件×200=800秒以内に収まることを確認する。
test('cheap-code:glm の chain timeout 廃棄は 200 秒/件に制限される（900→200 短縮）', () => {
  const chainBudget = chainBackendBudgetSecs(1800, 0, {});
  const glmPerTimeout = Math.min(chainBudget, backendSpecificTimeoutSecs('cheap-code:glm', {}) ?? Infinity);
  assert.equal(glmPerTimeout, 200);
  // 旧 900 秒時代は 4件で 3600 秒の廃棄可能性があったが、200 秒なら 800 秒に収まる
  assert.equal(glmPerTimeout * 4, 800);
});

test('指示が空なら使い方を出して終了する', () => {
  const result = run(['--dry-run']);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /使い方/);
});

test('Windows 絶対パスの gitdir だけ worktree repair 対象にする', () => {
  assert.equal(needsWorktreeRepair('gitdir: C:/Users/example/repo/.git/worktrees/linked\n'), true);
  assert.equal(needsWorktreeRepair('gitdir: ../../../.git/worktrees/linked\n'), false);
});

test('detectQuotaLimit: 枠切れメッセージ (You\'ve hit your usage limit) を検出する', () => {
  const stdout = 'ERROR: You\'ve hit your usage limit. Upgrade to Pro...';
  const check = detectQuotaLimit(stdout, '');
  assert.equal(check.matched, true);
  assert.equal(check.pattern, "You've hit your usage limit");
  assert.match(check.snippet, /You've hit your usage limit/);
});

test('detectQuotaLimit: 枠切れメッセージ (Upgrade to Pro) を検出する', () => {
  const stderr = 'WARN: Upgrade to Pro to continue';
  const check = detectQuotaLimit('', stderr);
  assert.equal(check.matched, true);
  assert.equal(check.pattern, "Upgrade to Pro");
});

test('detectQuotaLimit: 枠切れメッセージ (rate limit / 429) を検出する', () => {
  const checkStderr = detectQuotaLimit('', 'Error: Rate limit exceeded (429)');
  assert.equal(checkStderr.matched, true);
  assert.equal(checkStderr.pattern, "rate limit");

  const check429 = detectQuotaLimit('', 'HTTP 429 Too Many Requests');
  assert.equal(check429.matched, true);
  assert.equal(check429.pattern, "429");
});

test('detectQuotaLimit: 通常のエラー出力やテスト失敗では検出しない', () => {
  const stderr = 'Error: AssertionError [ERR_ASSERTION]: Expected true but got false\nReferenceError: x is not defined';
  const check = detectQuotaLimit('', stderr);
  assert.equal(check.matched, false);
});

test('detectQuotaLimit: exit 0 の stdout でも Codex の上限エラー行を検出する', () => {
  const stdout = "work completed\nERROR: You've hit your usage limit. Try again at Sep 9th 10:08 AM";
  assert.equal(detectQuotaLimit(stdout, '', 0).matched, true);
});

// 2026-10-10 18:23 JST に実際に出た行(U+2019・Upgrade to Pro のURL2本・AM/PM 付き再開時刻)。
// この検出は本物だった(同じ秒の codex rollout に "codex_error_info":"usage_limit_exceeded")ので、
// 「偽陽性」として緩めない。誤っていたのは実測値の側(delegation-health-check の primary 読み)。
test('detectQuotaLimit: 実機の usage limit 行(U+2019/URL/AM PM)を検出する', () => {
  const real = 'ERROR: You’ve hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/codex/settings/usage to purchase more credits or try again at Oct 14th, 2026 9:53 PM.';
  const check = detectQuotaLimit('', real, 1, 'do something');
  assert.equal(check.matched, true);
  assert.equal(check.pattern, "You've hit your usage limit");
  // executor-usage.jsonl は stderr の末尾200字しか残さないため、先頭が切れた断片は検出できない。
  // 台帳の stderrTail だけを見て「検出漏れ」と誤診しないための記録。
  assert.equal(detectQuotaLimit('', `M. ${real}`, 1, '').matched, false);
});

// 2026-11-06〜07 に実測した ChatGPT Plus(cr@orgiast.jp) の月次上限到達メッセージ。
// 月次リセット日(Nov 11)が明示されている。この検出により codex の全滅判定が混在
// (timeout + usage_limit → lane_outage_unrepaired)になるのを防ぐ。
test('detectQuotaLimit: 2026-11-06 実測の月次上限メッセージ（Nov 11 リセット）を検出する', () => {
  const actualStderr = "ERROR: You've hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/settings/usage to purchase more credits or try again at Nov 11th, 2026 5:00 PM.";
  assert.equal(detectQuotaLimit('', actualStderr, 1, 'do something').matched, true);
  // stderrTail（末尾200字）でも検出できることを確認（台帳の記録形式）
  const tail200 = actualStderr.slice(-200);
  assert.equal(detectQuotaLimit('', tail200, 1, '').matched, true);
  // 行頭欠落した断片（M. が付く）は先頭のプレフィックス一致が必要なパターンには一致しない
  //（既存 line 433 と同様の挙動: 末尾200字の先頭"mit."からは pattern が起動しない）
  assert.equal(detectQuotaLimit('', `M. ${tail200}`, 1, '').matched, false);
});

// 2026-10-20 19:15Z の実測メッセージ全文。この検出自体は正しく（同セッションの rate_limits は
// "primary":null / credits 0）、偽陽性だったのは再開時刻のパースと delegation-health の突き合わせ。
test('detectQuotaLimit: 2026-10-20 実測の日付なし再開時刻を含む全文を検出する', () => {
  const message = "ERROR: You've hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/settings/usage to purchase more credits or try again at 8:20 AM.";
  const check = detectQuotaLimit('', message, 1, 'do something');
  assert.equal(check.matched, true);
  assert.equal(check.pattern, "You've hit your usage limit");
});

test('detectQuotaLimit: テストランナー、コード、行番号の疑似一致を除外する', () => {
  assert.equal(detectQuotaLimit("✔ detectQuotaLimit: 枠切れメッセージ (You've hit your usage limit) を検出する (1.2ms)", '', 0).matched, false);
  assert.equal(detectQuotaLimit('return json({ ok:false, error:"rate limit exceeded" }, 429)', '', 0).matched, false);
  assert.equal(detectQuotaLimit('src/CaseList.js:429:function foo()', '', 0).matched, false);
});

test('detectQuotaLimit: 2026-09-08 に実発生した偽陽性ラインを弾く（回帰）', () => {
  const lines = [
    'if (m) { src/BulkImportFromTaskMgmt.js:429: trailing whitespace. +    const y = m[',
    'src/CaseList.js:429:function CaseList_touchUpdatedAt(caseId',
    'rovider_unhealthy は failRate 0.20 / http429 50 の境界で発火し codex は除外される (0.6032ms) ✔ 27',
    '登録 seed だけを返し、title の前後空白と全角空白を同一視する (0.4297ms) ✔ 役割を固定優先順にし、それ以外は出現順を保つ (0.3027ms)',
    '  80 63 319.4251888363211 100 56 333.4470429659536 120 48 347.85853020441544 150 42 ',
    'ookへPOSTするときUser-Agentを明示しないとCloudflareが429/error code 1015で弾く。送信結果は必ずレスポンスコードで検証する',
    'ides の modifiedTime に更新 - *   - partial（429 残あり）→ 時刻更新せず、次回 trigger で同じ判定が走り resume',
  ];
  for (const line of lines) {
    assert.equal(detectQuotaLimit(line, '', 0, '').matched, false, `偽陽性ライン: ${line}`);
  }
});

test('detectQuotaLimit: 行頭429の直後にコロン（grep -h 行番号）は弾く', () => {
  for (const line of [
    '429:rate limit 対策のメモ',
    '429:## Rate Limit の扱い',
    '429:quota exceeded と書かれたドキュメント行',
  ]) {
    assert.equal(detectQuotaLimit(line, '', 0, '').matched, false, `行番号形式: ${line}`);
  }

  for (const line of [
    '429 Too Many Requests',
    'HTTP 429 Too Many Requests',
    'ERROR: 429 too many requests, retry later',
  ]) {
    const check = detectQuotaLimit(line, '', 0, '');
    assert.equal(check.matched, true, `真陽性: ${line}`);
    assert.equal(check.pattern, '429', `検出パターン: ${line}`);
  }

  const rateLimit = detectQuotaLimit('Error: Rate limit exceeded (429)', '', 0, '');
  assert.equal(rateLimit.matched, true);
  assert.equal(rateLimit.pattern, 'rate limit');
});

test('行番号付きの本文を上限・認証・課金エラーにしない', () => {
  for (const prefix of ['   429\t', '429 | ', '429→']) {
    const line = prefix + '**サンプル** 429/usage_limit は quota_wait と記録する';
    assert.equal(detectQuotaLimit('', line, 1).matched, false, line);
    assert.equal(isBackendExhausted(line, ''), false);
    assert.equal(isCodexAuthFailure({ status: 1, stderr: prefix + 'HTTP 401 Unauthorized' }), false);
    assert.equal(isBackendBillingFailure('', prefix + 'HTTP 402 Payment Required'), false);
    assert.equal(isBackendCliMissing('', prefix + 'command not found'), false);
    assert.equal(countPolicyDenials(prefix + 'tool execution denied by policy'), 0);
  }
  assert.equal(detectQuotaLimit('', '429\tquota\nHTTP 429 Too Many Requests', 1).matched, true);
  assert.equal(isBackendBillingFailure('HTTP 402 Payment Required', '', 0), false);
  assert.equal(isBackendBillingFailure('HTTP 402 Payment Required', '', 1), true);
  const result = { status: 1, stderr: '402\tPayment Required\nother failure' };
  assert.equal(buildUsageRow({ result, seconds: 1 }).stderrTail, 'other failure');
});

test('detectQuotaLimit: 最終報告があれば引用を無視し、報告なしの末尾エラーは拾う', () => {
  const limit = "You've hit your usage limit.";
  const report = '検証を完了しました。';
  assert.equal(detectQuotaLimit(report, limit, 0).matched, false);
  assert.equal(detectQuotaLimit('429\tquota', limit, 0).matched, true);
  assert.equal(detectQuotaLimit('', limit + '\ncodex\n' + report + '\ntokens used\n1,234', 0).matched, false);
  assert.equal(detectQuotaLimit('', limit + '\ntokens used\n0', 0).matched, true);
  assert.equal(detectQuotaLimit(limit + '\n' + report, '', 0).matched, false);
  for (const status of [0, 1]) {
    assert.equal(detectQuotaLimit('', 'exec\nERROR: ' + limit, status).matched, true);
    assert.equal(detectQuotaLimit('途中経過\n' + limit, '', status).matched, true);
  }
});

test('detectQuotaLimit: promptText に含まれる指示文エコーを除外する', () => {
  const echoed = '「Usage limit」を検知したら…';
  assert.equal(detectQuotaLimit(echoed, '', 1, echoed).matched, false);
});

test('detectQuotaLimit: stderr の上限行は終了コードに関係なく検出する', () => {
  for (const status of [0, 1, null]) {
    assert.equal(detectQuotaLimit('', "ERROR: You've hit your usage limit.", status).matched, true);
  }
  assert.equal(detectQuotaLimit('', '[2026-09-09T00:00:00] error: Rate limit reached for requests', 0).matched, true);
});

test('fallback の実装系指示で空 diff なら失敗扱いにする', () => {
  assert.equal(shouldFlagEmptyFallbackDiff({
    executorName: 'fallback',
    wantedEdit: true,
    timedOut: false,
    diffText: '  \n',
  }), true);
});

test('fallback の読み取り専用指示なら空 diff でも失敗扱いにしない', () => {
  assert.equal(shouldFlagEmptyFallbackDiff({
    executorName: 'fallback',
    wantedEdit: false,
    timedOut: false,
    diffText: '',
  }), false);
});

test('shouldFlagEmptyFallbackDiff returns false when treeChanged is true', () => {
  assert.equal(shouldFlagEmptyFallbackDiff({
    executorName: 'fallback',
    wantedEdit: true,
    timedOut: false,
    diffText: '',
    treeChanged: true,
  }), false);
});

test('detectOutsideScopeChanges: 範囲外のファイルを検出する', () => {
  const before = '';
  const after = 'M  tools/foo.js\n?? untracked/test.txt\n';
  const instruction = 'tools/foo.js を修正';
  assert.deepEqual(detectOutsideScopeChanges(before, after, instruction), ['untracked/test.txt']);
});

test('detectOutsideScopeChanges: 範囲外なし（全ファイルが指示に含まれる）', () => {
  const before = '';
  const after = 'M  tools/foo.js\n';
  const instruction = 'tools/foo.js を修正';
  assert.deepEqual(detectOutsideScopeChanges(before, after, instruction), []);
});

test('detectOutsideScopeChanges: 実行前から変更済みのファイルは除外する', () => {
  const before = 'M  tools/bar.js\n';
  const after = 'M  tools/bar.js\n?? new.txt\n';
  const instruction = 'new.txt を作成';
  assert.deepEqual(detectOutsideScopeChanges(before, after, instruction), []);
});

test('detectOutsideScopeChanges: ディレクトリ名で指示されたパス配下は範囲内扱い', () => {
  const before = '';
  const after = '?? tools/sub/deep/file.js\n';
  const instruction = 'tools/ 以下を修正';
  assert.deepEqual(detectOutsideScopeChanges(before, after, instruction), []);
});

// 2026-10-19 実測: fallback の「直近3件すべて失敗」のうち2件は kind:verify だった。
// 「〜を修正したか検証して」を implement と誤認して wantedEdit=true にし、空diff→astra昇格→
// gemini fallback まで走らせて error として台帳に残していた。読み取り専用の kind は編集を要求しない。
test('wantsEdit は kind=implement のときだけ真になる', () => {
  assert.equal(wantsEdit('implement', 'この不具合を修正してください'), true);
  assert.equal(wantsEdit('verify', 'この不具合を修正したか検証してください'), false);
  assert.equal(wantsEdit('investigate', '修正箇所を調べて'), false);
  assert.equal(wantsEdit('classify', 'この修正依頼を分類して'), false);
  assert.equal(wantsEdit('summarize', '修正内容を要約して'), false);
  assert.equal(wantsEdit('implement', 'この不具合を修正してください', true), false);
  assert.equal(wantsEdit('implement', '一覧を出して'), false);
});

// 2026-11-25 実害: 読み取り専用と明記しても「修正が入る予定」等で EDIT_HINT に当たり
// wantedEdit=true → 空diff失敗 → 安いレーン連鎖になっていた。
test('wantsEdit は読み取り専用の明示があるとき false になる', () => {
  assert.equal(
    wantsEdit('implement', '読み取り調査のみ。コード変更は禁止。修正が入る予定の箇所を列挙して'),
    false,
  );
  assert.equal(
    wantsEdit('implement', 'Read-only investigation. Do not modify files. List where a fix is needed'),
    false,
  );
  assert.equal(wantsEdit('implement', 'この不具合を修正してください'), true);
  assert.equal(wantsEdit('implement', '修正して。変更後にテストを追加して'), true);
});

function dirtyTreeFixture() {
  const home = workDir();
  const git = (...args) => {
    const result = spawnSync('git', ['-C', home, ...args], { encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  git('init');
  fs.writeFileSync(path.join(home, 'tracked.txt'), 'base');
  fs.writeFileSync(path.join(home, 'untouched.txt'), 'base');
  fs.writeFileSync(path.join(home, '.gitignore'), '.claude/\n');
  git('add', 'tracked.txt', 'untouched.txt', '.gitignore');
  fs.writeFileSync(path.join(home, 'tracked.txt'), 'edit');
  fs.writeFileSync(path.join(home, 'untouched.txt'), 'edit');
  fs.mkdirSync(path.join(home, '資料'));
  fs.writeFileSync(path.join(home, '資料', '下書き 1.txt'), 'edit');
  return { home, git };
}

for (const file of ['資料/下書き 1.txt', 'tracked.txt', 'new.txt']) {
  test(`CLI は今回の内容変更だけを1件と数える（${file}）`, () => {
    const { home, git } = dirtyTreeFixture();
    const before = git('status', '--porcelain');
    const result = run(['--force-native', '--cwd', home, '--kind', 'implement', '修正して'], {
      home, env: { CODEX_DO_MOCK_RESULTS: JSON.stringify([{ output: '修正しました', writeFiles: { [file]: 'done' } }]) },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /変更ファイル 1 件/);
    assert.ok(result.stderr.includes('範囲外の変更: ' + file), result.stderr);
    assert.doesNotMatch(result.stderr + result.stdout, /書き込めていません|empty_diff|範囲外の変更: .*untouched\.txt/);
    if (file !== 'new.txt') assert.equal(git('status', '--porcelain'), before);
  });
}

test('変更済みのツリーでも同じ内容の再保存は0件。実装だけを失敗にし、レビューを通す', () => {
  const { home } = dirtyTreeFixture();
  for (const review of [false, true]) {
    const result = run(['--force-native', '--cwd', home, '--model', 'sol', '--no-fallback',
      ...(review ? ['--review'] : []), '修正して'], {
      home, env: { CODEX_DO_MOCK_RESULTS: JSON.stringify([{ output: '完了', writeFiles: { 'tracked.txt': 'edit' } }]) },
    });
    assert.equal(result.status, review ? 0 : 1, result.stderr);
    assert.match(result.stderr, /変更ファイル 0 件/);
    assert.equal(result.stderr.includes('書き込めていません'), !review);
  }
});

test('未追跡ファイルだけの更新は代替実行でも成功し、既存の未ステージ差分だけなら失敗する', () => {
  for (const edit of [true, false]) {
    const { home } = dirtyTreeFixture();
    fs.mkdirSync(path.join(home, '.claude'));
    fs.writeFileSync(path.join(home, '.claude', 'codex-fallback-order.json'), '["cheap-code:deepseek"]');
    const result = run(['--force-native', '--cwd', home, '--kind', 'implement', '実装して'], {
      home, env: {
        OPENROUTER_API_KEY: 'sk-test',
        CODEX_DO_MOCK_RESULTS: JSON.stringify([
          { status: 1, output: "You've hit your usage limit. Please try again later." },
          { output: '実装完了', writeFiles: edit ? { '資料/下書き 1.txt': 'done' } : {} },
        ]),
      },
    });
    assert.equal(result.status, edit ? 0 : 1, result.stderr);
    assert.match(result.stdout, /executor=fallback:cheap-code:deepseek/);
    assert.equal(result.stderr.includes('1行も変更していません'), !edit);
    assert.ok(result.stderr.includes(`変更ファイル ${edit ? 1 : 0} 件`));
  }
});

test('同サイズ・同時刻の更新、削除、新規を区別し、内容不変の touch は数えない', () => {
  const { home } = dirtyTreeFixture();
  const stamp = new Date('2026-01-01T00:00:00Z');
  const targets = ['資料/下書き 1.txt', 'tracked.txt'].map(f => path.join(home, f));
  for (const file of targets) fs.utimesSync(file, stamp, stamp);
  const before = captureWorkingTree(home);
  for (const file of targets) {
    fs.writeFileSync(file, 'done');
    fs.utimesSync(file, stamp, stamp);
  }
  fs.unlinkSync(path.join(home, 'untouched.txt'));
  fs.writeFileSync(path.join(home, 'new.txt'), '');
  fs.utimesSync(path.join(home, '.gitignore'), stamp, stamp);
  assert.deepEqual(changedWorkingTreeFiles(before, captureWorkingTree(home)),
    ['new.txt', 'tracked.txt', 'untouched.txt', '資料/下書き 1.txt']);
});

test('5,000件より後も比較し、依存ディレクトリの列挙と巨大ファイルの読み込みをしない', t => {
  const home = workDir();
  const deps = path.join(home, 'src', 'node_modules');
  fs.mkdirSync(deps, { recursive: true });
  const large = path.join(home, 'large.bin');
  fs.writeFileSync(large, '');
  fs.truncateSync(large, 16 * 1024 * 1024);
  const last = path.join(home, 'zz.txt');
  fs.writeFileSync(last, 'a');
  const read = fs.readFileSync, list = fs.readdirSync;
  const visited = [];
  t.mock.method(fs, 'readFileSync', (file, ...args) => {
    if (file === large) { visited.push(file); return Buffer.alloc(0); }
    return read(file, ...args);
  });
  t.mock.method(fs, 'readdirSync', (dir, ...args) => {
    if (dir === deps) visited.push(dir);
    const entries = list(dir, ...args);
    // 実ファイルを大量生成せず、末尾ファイルを旧上限の外に置く。
    if (dir === home) return [...Array(5001).fill(entries.find(e => e.name === 'large.bin')), ...entries];
    return entries;
  });
  const before = captureWorkingTree(home);
  fs.writeFileSync(last, 'b');
  fs.truncateSync(large, 17 * 1024 * 1024);
  assert.deepEqual(changedWorkingTreeFiles(before, captureWorkingTree(home)), ['large.bin', 'zz.txt']);
  assert.deepEqual(visited, []);
});

test('代替実行でも既存の差分より今回の変更を優先し、検証依頼に差分を要求しない', () => {
  const args = { backendName: 'openrouter-code', taskKind: 'implement', output: '完了' };
  assert.equal(assessFallbackQuality({ ...args, changedFiles: ['new.txt'], diffText: '' }), '');
  assert.equal(assessFallbackQuality({ ...args, changedFiles: [], diffText: 'old.txt | 1 +' }), 'empty_diff');
  assert.equal(assessFallbackQuality({ ...args, taskKind: 'verify', changedFiles: [] }), '');
  assert.equal(shouldFlagEmptyFallbackDiff({ executorName: 'fallback', wantedEdit: true,
    treeChanged: false, diffText: 'old.txt | 1 +' }), true);
});

test('snapshotWorkingTree non-git directory: snapshot changes when file is added', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'codexdo-nongit-'));
  try {
    const snap1 = snapshotWorkingTree(tempDir);
    
    // Add a file
    const testFile = path.join(tempDir, 'test_file.txt');
    fs.writeFileSync(testFile, 'hello', 'utf8');
    
    const snap2 = snapshotWorkingTree(tempDir);
    assert.notEqual(snap1, snap2);
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {}
  }
});

test('snapshotWorkingTree non-git directory: snapshot is identical when nothing changes', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'codexdo-nongit-same-'));
  try {
    const testFile = path.join(tempDir, 'test_file.txt');
    fs.writeFileSync(testFile, 'hello', 'utf8');

    const snap1 = snapshotWorkingTree(tempDir);
    const snap2 = snapshotWorkingTree(tempDir);
    assert.equal(snap1, snap2);
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {}
  }
});

test('snapshotWorkingTree git repo: detects changes in .gitignore-d files (2026-11-16 regression)', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'codexdo-gitignore-'));
  try {
    // Init a git repo with a .gitignore that excludes scratch/
    const git = (...args) => spawnSync('git', ['-C', tempDir, ...args], { windowsHide: true, encoding: 'utf8' });
    git('init');
    git('config', 'user.name', 'Test');
    git('config', 'user.email', 'test@test.com');
    fs.writeFileSync(path.join(tempDir, '.gitignore'), 'scratch/\n', 'utf8');
    fs.writeFileSync(path.join(tempDir, '.gitattributes'), '* text=auto\n', 'utf8');
    git('add', '.gitignore', '.gitattributes');
    git('commit', '-m', 'init');

    // Create a file inside the .gitignore-d scratch/ directory
    const scratchDir = path.join(tempDir, 'scratch');
    fs.mkdirSync(scratchDir, { recursive: true });
    const ignoredFile = path.join(scratchDir, 'output.txt');
    fs.writeFileSync(ignoredFile, 'initial content\n', 'utf8');

    const snap1 = snapshotWorkingTree(tempDir);

    // Modify the .gitignore-d file (this is what Codex would do)
    fs.writeFileSync(ignoredFile, 'modified content\n', 'utf8');

    const snap2 = snapshotWorkingTree(tempDir);
    // The snapshots MUST differ even though the file is gitignored
    assert.notEqual(snap1, snap2, 'snapshotWorkingTree should detect changes in .gitignore-d files');
  } finally {
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
  }
});

test('snapshotWorkingTree git repo: detects new file in .gitignore-d directory', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'codexdo-gitignore2-'));
  try {
    const git = (...args) => spawnSync('git', ['-C', tempDir, ...args], { windowsHide: true, encoding: 'utf8' });
    git('init');
    git('config', 'user.name', 'Test');
    git('config', 'user.email', 'test@test.com');
    fs.writeFileSync(path.join(tempDir, '.gitignore'), 'scratch/\n', 'utf8');
    git('add', '.gitignore');
    git('commit', '-m', 'init');

    const snap1 = snapshotWorkingTree(tempDir);

    // Create a new file inside the .gitignore-d directory
    const scratchDir = path.join(tempDir, 'scratch');
    fs.mkdirSync(scratchDir, { recursive: true });
    fs.writeFileSync(path.join(scratchDir, 'new_file.txt'), 'new content\n', 'utf8');

    const snap2 = snapshotWorkingTree(tempDir);
    // The snapshots MUST differ even though the file is gitignored
    assert.notEqual(snap1, snap2, 'snapshotWorkingTree should detect new files in .gitignore-d directories');
  } finally {
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
  }
});

test('--no-fallback が指定されても指示文が引数として食われず、正しく除外される', () => {
  const result = run(['--dry-run', '--no-fallback', 'これは指示文です']);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /これは指示文です/);
  assert.doesNotMatch(result.stdout, /--no-fallback/);
});

test('枠切れ発生時に --no-fallback を指定した場合はフォールバックせず非ゼロ終了する', () => {
  const mockResults = [
    { status: 1, output: "You've hit your usage limit. Please try again later.", stderr: "" }
  ];
  // --force-native: このテストは「枠切れ→フォールバック」の経路だけを見る。WSL の有無で
  // 分岐が変わると Windows 実機で必ず落ちるため、codex 実行経路を固定する。
  // Mock-only quota test: avoid scanning the developer's large real worktree.
  const result = run(['--force-native', '--cwd', workDir(), '--no-fallback', '指示内容'], {
    env: { CODEX_DO_MOCK_RESULTS: JSON.stringify(mockResults) }
  });
  // フォールバックしないため非ゼロ終了
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Codex usage limit detected/);
  assert.match(result.stderr, /--no-fallback is specified/);
  assert.match(result.stdout, /executor=codex/);
});

test('detectCodexAuthFailure は 401 / 未ログインを検知し、指示文に含まれる文言は無視する', () => {
  assert.equal(detectCodexAuthFailure('', 'error: 401 Unauthorized'), true);
  assert.equal(detectCodexAuthFailure('', 'Error: Missing bearer or basic authentication in header'), true);
  assert.equal(detectCodexAuthFailure('Not logged in. Run `codex login` to authenticate.', ''), true);
  assert.equal(detectCodexAuthFailure('', 'invalid_api_key'), true);
  assert.equal(detectCodexAuthFailure('all good', ''), false);
  // 指示文に同じ文言が入っているだけのときは認証失敗とみなさない。
  assert.equal(detectCodexAuthFailure('error: 401 Unauthorized', '', '401 Unauthorized の扱いを直して'), false);
});

test('isCodexAuthFailure は失敗終了した Codex の認証エラーだけを検知する', () => {
  assert.equal(isCodexAuthFailure({ status: 0, output: 'error: 401 Unauthorized' }), false);
  assert.equal(isCodexAuthFailure({ status: 1, output: 'error: 401 Unauthorized' }), true);
  assert.equal(isCodexAuthFailure({ status: 'error', stderr: 'error: 401 Unauthorized' }), true);
  assert.equal(isCodexAuthFailure({ status: 1, timedOut: true, stderr: 'error: 401 Unauthorized' }), false);
  assert.equal(isCodexAuthFailure({ status: 1, output: 'error: 401 Unauthorized' }, '401 Unauthorized の扱いを直して'), false);
  assert.equal(isCodexAuthFailure(undefined), false);
});

test('Codex が認証失敗(401)したら再試行せず代替バックエンドへ回す', () => {
  const mockResults = [
    { status: 1, output: '', stderr: '401 Unauthorized: Missing bearer or basic authentication' },
    { status: 0, output: 'Qwen Code CLI has successfully edited files.', stderr: '' },
  ];
  const result = run(['--force-native', '--cwd', workDir(), '指示内容'], {
    env: { CODEX_DO_MOCK_RESULTS: JSON.stringify(mockResults), GEMINI_API_KEY: '', OPENROUTER_API_KEY: 'sk-test' },
  });
  assert.equal(result.status, 0);
  assert.match(result.stderr, /Codex の認証に失敗しました/);
  assert.match(result.stdout, /executor=fallback:cheap-code:deepseek/);
  assert.match(result.stdout, /Codex 未ログイン\(認証失敗\)/);
});

test('枠切れ発生時にフォールバックが成功した場合は 0 で終了しヘッダ・フッタを出力する', () => {
  const mockResults = [
    { status: 1, output: "You've hit your usage limit. Please try again later.", stderr: "" },
    { status: 0, output: "Qwen Code CLI has successfully edited files.", stderr: "" }
  ];
  // Mock-only quota test: avoid scanning the developer's large real worktree.
  const result = run(['--force-native', '--cwd', workDir(), '指示内容'], {
    env: { CODEX_DO_MOCK_RESULTS: JSON.stringify(mockResults), GEMINI_API_KEY: '', OPENROUTER_API_KEY: 'sk-test' }
  });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /executor=fallback:cheap-code:deepseek/);
  assert.match(result.stderr, /Falling back to an agentic CLI/);
});

test('第1フォールバック(cheap-code:deepseek)がタイムアウトしたら次のバックエンドへ進み成功する', () => {
  // 2026-10-29 の既定順入れ替え（deepseek → glm → gemini）後は、deepseek がタイムアウトすると
  // 次は gemini-cli が試される（ZAI キー無しの環境では cheap-code:glm は候補から外れる）。
  const mockResults = [
    { status: 1, output: "You've hit your usage limit. Please try again later.", stderr: '' },
    { status: 124, output: '', stderr: '', timedOut: true },
    { status: 0, output: 'Qwen Code CLI has successfully completed.', stderr: '' }
  ];
  // Mock-only quota test: avoid scanning the developer's large real worktree.
  const result = run(['--force-native', '--cwd', workDir(), '指示内容'], {
    env: {
      ...geminiOnPathEnv(),
      CODEX_DO_MOCK_RESULTS: JSON.stringify(mockResults),
      GEMINI_API_KEY: 'gemini-test',
      OPENROUTER_API_KEY: 'deepseek-test'
    }
  });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /executor=fallback:gemini-cli/);
  assert.match(result.stderr, /タイムアウトしたため次のバックエンドへ/);
});

// 2026-10-17〜18 に fallback が 3 件連続で全滅した実障害の再発防止:
// 先頭バックエンドの CLI が存在せず cmd.exe が「コマンドが見つからない」で exit 1 しても、
// 次のバックエンドへ進んで成功すること。
test('フォールバック先の CLI が無い(コマンドが見つからない)場合は次のバックエンドへ進む', () => {
  const mockResults = [
    { status: 1, output: "You've hit your usage limit. Please try again later.", stderr: '' },
    { status: 1, output: '', stderr: "'gemini' は、内部コマンドまたは外部コマンド、 操作可能なプログラムまたはバッチ ファイルとして認識されていません。" },
    { status: 0, output: 'DeepSeek edited the files.', stderr: '' }
  ];
  // 2026-10-29 以降の既定順は deepseek 先頭だが、この再発防止テストは「先頭バックエンドの CLI 不在」
  // の実障害（gemini の CLI が無く cmd.exe が「コマンドが見つからない」で exit 1）を固定するため、
  // codex-fallback-order.json で gemini を先頭に固定して再現する。
  const home = workDir();
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'codex-fallback-order.json'), JSON.stringify(['gemini-cli', 'cheap-code:deepseek']), 'utf8');
  const result = run(['--force-native', '--cwd', workDir(), '指示内容'], {
    home,
    env: {
      ...geminiOnPathEnv(),
      CODEX_DO_MOCK_RESULTS: JSON.stringify(mockResults),
      GEMINI_API_KEY: 'gemini-test',
      OPENROUTER_API_KEY: 'deepseek-test'
    }
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /executor=fallback:cheap-code:deepseek/);
  assert.match(result.stderr, /CLI が見つからないため次のバックエンドへ/);
});

test('gemini-cli が HTTP 402 を返したら記録して OpenRouter の次候補へ進む', () => {
  const home = workDir();
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'codex-fallback-order.json'), JSON.stringify(['gemini-cli', 'cheap-code:deepseek']));
  const result = run(['--force-native', '--cwd', home, '指示内容'], {
    home,
    env: {
      ...geminiOnPathEnv(),
      CODEX_DO_MOCK_RESULTS: JSON.stringify([
        { status: 1, output: "You've hit your usage limit. Please try again later.", stderr: '' },
        { status: 1, output: '', stderr: 'HTTP 402: Your prepayment credits are depleted' },
        { status: 0, output: 'OpenRouter backend completed.', stderr: '' }
      ]),
      GEMINI_API_KEY: 'gemini-test',
      OPENROUTER_API_KEY: 'openrouter-test'
    }
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /fallback backend=gemini-cli/);
  assert.match(result.stdout, /executor=fallback:cheap-code:deepseek/);
  assert.equal(isProviderBillingBlocked(home, 'gemini'), true);
});

test('フォールバック連鎖の各試行が台帳1行の chain に残る', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-chain-a-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const mockResults = [
    { status: 1, output: "You've hit your usage limit. Please try again later.", stderr: '' },
    { status: 1, output: '', stderr: 'rate limit' },
    { status: 124, output: '', stderr: '', timedOut: true },
    { status: 0, output: 'Qwen Code CLI has successfully completed.', stderr: '' }
  ];
  const result = run(['--force-native', '--cwd', home, '指示内容'], {
    home,
    env: {
      ...geminiOnPathEnv(),
      CODEX_DO_MOCK_RESULTS: JSON.stringify(mockResults),
      GEMINI_API_KEY: 'gemini-test',
      OPENROUTER_API_KEY: 'deepseek-test',
      ZAI_API_KEY: 'zai-test'
    }
  });
  assert.equal(result.status, 0);

  const ledgerFile = path.join(home, '.claude', 'executor-usage.jsonl');
  const rows = fs.readFileSync(ledgerFile, 'utf8').trim().split('\n').map(JSON.parse);
  const fallbackRows = rows.filter(r => r.provider === 'fallback');

  assert.equal(fallbackRows.length, 1);
  const row = fallbackRows[0];
  assert.ok(row.chain);
  assert.equal(row.chain.length, 3);

  assert.equal(row.chain[0].outcome, 'exhausted');
  assert.equal(row.chain[1].outcome, 'timeout');
  assert.equal(row.chain[1].timedOut, true);
  assert.equal(row.chain[2].outcome, 'ok');
  assert.equal(row.chain[2].status, 0);

  for (const item of row.chain) {
    assert.equal(typeof item.backend, 'string');
    assert.equal(typeof item.model, 'string');
    assert.equal(typeof item.secs, 'number');
    assert.equal(typeof item.stderrTail, 'string');
  }

  assert.equal(row.attempts, 1);
});

test('単一バックエンドで成功した場合 chain は1要素', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-chain-b-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const mockResults = [
    { status: 1, output: "You've hit your usage limit. Please try again later.", stderr: '' },
    { status: 0, output: 'done', stderr: '' }
  ];
  const result = run(['--force-native', '--cwd', home, '指示内容'], {
    home,
    env: {
      CODEX_DO_MOCK_RESULTS: JSON.stringify(mockResults),
      GEMINI_API_KEY: '',
      OPENROUTER_API_KEY: 'sk-test'
    }
  });
  assert.equal(result.status, 0);

  const ledgerFile = path.join(home, '.claude', 'executor-usage.jsonl');
  const rows = fs.readFileSync(ledgerFile, 'utf8').trim().split('\n').map(JSON.parse);
  const fallbackRows = rows.filter(r => r.provider === 'fallback');

  assert.equal(fallbackRows.length, 1);
  const row = fallbackRows[0];
  assert.ok(row.chain);
  assert.equal(row.chain.length, 1);
  assert.equal(row.chain[0].outcome, 'ok');
});

test('codex 行には chain キーが付かない', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-chain-c-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const result = run(['--force-native', '--cwd', home, '--model', 'sol', '説明して'], {
    home,
    env: { CODEX_DO_MOCK_RESULTS: JSON.stringify([
      { status: 1, output: '', stderr: 'failed to lookup address information' },
      { status: 0, output: 'done', stderr: '' },
    ]) },
  });
  assert.equal(result.status, 0);

  const ledgerFile = path.join(home, '.claude', 'executor-usage.jsonl');
  const rows = fs.readFileSync(ledgerFile, 'utf8').trim().split('\n').map(JSON.parse);
  const codexRows = rows.filter(r => r.provider === 'codex');

  assert.equal(codexRows.length, 1);
  const row = codexRows[0];
  assert.equal('chain' in row, false);
});

test('Codex もフォールバック(Qwen Code) も失敗した場合は非ゼロで終了する', () => {
  const mockResults = [
    { status: 1, output: "You've hit your usage limit. Please try again later.", stderr: "" },
    { status: 12, output: "", stderr: "Qwen Code execution error" }
  ];
  // Mock-only quota test: avoid scanning the developer's large real worktree.
  const result = run(['--force-native', '--cwd', workDir(), '指示内容'], {
    env: { CODEX_DO_MOCK_RESULTS: JSON.stringify(mockResults), GEMINI_API_KEY: '', OPENROUTER_API_KEY: 'sk-test' }
  });
  assert.equal(result.status, 12);
  assert.match(result.stdout, /executor=fallback:cheap-code:deepseek/);
});

test('枠切れ発生時に OPENROUTER_API_KEY が無ければフォールバックせず非ゼロで終了する', () => {
  const mockResults = [
    { status: 1, output: "You've hit your usage limit. Please try again later.", stderr: "" }
  ];
  const prev = process.env.OPENROUTER_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
  try {
    // Mock-only quota test: avoid scanning the developer's large real worktree.
    const result = run(['--force-native', '--cwd', workDir(), '指示内容'], {
      env: { CODEX_DO_MOCK_RESULTS: JSON.stringify(mockResults), GEMINI_API_KEY: '', OPENROUTER_API_KEY: '' }
    });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /executor=fallback:unknown/);
    assert.match(result.stderr, /GEMINI_API_KEY、OPENROUTER_API_KEY、ZAI_API_KEY が無いため/);
  } finally {
    if (prev !== undefined) process.env.OPENROUTER_API_KEY = prev;
  }
});

test('buildQwenArgs は -y を含み、run_shell_command を除外しない', () => {
  // 2026-10-12 実測: --exclude-tools run_shell_command を付けると qwen からシェル実行ツールが
  // 消え、`echo` 1つ実行できない(モデルが「shell 実行ツールが無い」と回答する)。
  // 代替実行者はテスト・git を回す必要があるので除外しない。
  const args = buildQwenArgs();
  assert.ok(args.includes('-y'));
  assert.ok(!args.includes('--exclude-tools'));
  assert.ok(!args.includes('run_shell_command'));
});

test('buildQwenArgs は --bare を含み、managed-auto-memory-extractor を抑制する', () => {
  const args = buildQwenArgs();
  assert.ok(args.includes('--bare'));
  // --bare は -y の直後に置かれる
  const yIndex = args.indexOf('-y');
  assert.ok(yIndex >= 0);
  assert.equal(args[yIndex + 1], '--bare');
});

test('buildQwenArgs は --approval-mode を含まない', () => {
  const args = buildQwenArgs();
  assert.ok(!args.includes('--approval-mode'));
});

test('buildQwenArgs の最後は [-p, marker] で終わる', () => {
  const args = buildQwenArgs();
  assert.deepEqual(args.slice(-2), ['-p', 'Follow-the-instructions-provided-on-stdin.']);
});

test('buildQwenArgs の戻り値のどの要素にも空白文字(半角スペース・タブ・改行)が含まれない', () => {
  // shell:true の Windows では引数がエスケープされず連結されるため、空白を含む引数は
  // qwen が位置引数と誤認して即死する(2026-09-03 実測)。既定値とカスタム marker の両方で検証する。
  const cases = [buildQwenArgs(), buildQwenArgs({ marker: 'Custom-marker-without-spaces.' })];
  for (const args of cases) {
    for (const arg of args) {
      assert.ok(!/[\s]/.test(arg), `argv 要素に空白が含まれる: ${JSON.stringify(arg)}`);
    }
  }
});

test('buildQwenArgs は timeoutSecs を --max-wall-time の次に置く', () => {
  const args = buildQwenArgs({ timeoutSecs: 42 });
  const wallIndex = args.indexOf('--max-wall-time');
  assert.ok(wallIndex >= 0);
  assert.equal(args[wallIndex + 1], '42');
});

test('buildQwenArgs は既定値と上書き値の両方で正しい引数を返す', () => {
  const defaults = buildQwenArgs();
  assert.deepEqual(defaults, [
    '--auth-type', 'openai',
    '-m', 'deepseek/deepseek-v4-flash',
    '-y',
    '--bare',
    '--max-wall-time', '1800',
    '--max-tool-calls', '80',
    '-p', 'Follow-the-instructions-provided-on-stdin.'
  ]);
  const custom = buildQwenArgs({ model: 'deepseek-flash', timeoutSecs: 300, maxToolCalls: 40 });
  assert.deepEqual(custom, [
    '--auth-type', 'openai',
    '-m', 'deepseek-flash',
    '-y',
    '--bare',
    '--max-wall-time', '300',
    '--max-tool-calls', '40',
    '-p', 'Follow-the-instructions-provided-on-stdin.'
  ]);
});

test('buildQwenEnv は OPENAI_* を設定し GEMINI/GOOGLE キーを削除し baseEnv を変えない', () => {
  const base = { PATH: '/usr/bin', GEMINI_API_KEY: 'g', GOOGLE_API_KEY: 'gg', OPENAI_API_KEY: 'old' };
  const snapshot = { ...base };
  const env = buildQwenEnv(base, 'deepseek-key');
  assert.equal(env.OPENAI_API_KEY, 'deepseek-key');
  assert.equal(env.OPENAI_BASE_URL, 'https://openrouter.ai/api/v1');
  assert.equal(env.OPENAI_MODEL, 'deepseek/deepseek-v4-flash');
  assert.equal(env.QWEN_CODE_SUPPRESS_YOLO_WARNING, '1');
  assert.ok(!('GEMINI_API_KEY' in env));
  assert.ok(!('GOOGLE_API_KEY' in env));
  assert.deepEqual(base, snapshot);
});

test('buildQwenEnv は model と baseUrl を上書きできる', () => {
  const env = buildQwenEnv({}, 'key', { model: 'deepseek-flash', baseUrl: 'https://example.com/v1' });
  assert.equal(env.OPENAI_MODEL, 'deepseek-flash');
  assert.equal(env.OPENAI_BASE_URL, 'https://example.com/v1');
});

test('buildGeminiArgs は yolo を使い -y を含めず、末尾に空白なし marker を置く', () => {
  // 2026-10-12 実測: auto_edit は編集ツールのみ自動承認でシェル実行ツールが使えず、
  // 代替実行者がテスト・git を一度も実行できない（qwen の --exclude-tools と同じ実害）。
  // yolo は全ツール自動承認なのでシェルが使える。
  const marker = 'Custom-marker-without-spaces.';
  const args = buildGeminiArgs({ marker });
  const approvalIndex = args.indexOf('--approval-mode');
  assert.ok(approvalIndex >= 0);
  assert.equal(args[approvalIndex + 1], 'yolo');
  assert.ok(!args.includes('-y'));
  assert.deepEqual(args.slice(-2), ['-p', marker]);
  for (const arg of args) assert.ok(!/\s/.test(arg), `argv 要素に空白が含まれる: ${JSON.stringify(arg)}`);
});

test('buildGeminiEnv は Gemini キーと trust を設定し、OPENAI_* と baseEnv を変えない', () => {
  const base = { PATH: '/usr/bin', GEMINI_API_KEY: 'old', OPENAI_API_KEY: 'openai-key', OPENAI_BASE_URL: 'https://example.test' };
  const snapshot = { ...base };
  const env = buildGeminiEnv(base, 'gemini-key');
  assert.equal(env.GEMINI_API_KEY, 'gemini-key');
  assert.equal(env.GEMINI_CLI_TRUST_WORKSPACE, 'true');
  assert.equal(env.OPENAI_API_KEY, 'openai-key');
  assert.equal(env.OPENAI_BASE_URL, 'https://example.test');
  assert.deepEqual(base, snapshot);
});

test('buildGeminiArgs は policyFile 指定時 --policy を -p の前に入れる', () => {
  const args = buildGeminiArgs({ policyFile: '/tmp/policy.toml' });
  const policyIndex = args.indexOf('--policy');
  assert.ok(policyIndex >= 0);
  assert.equal(args[policyIndex + 1], '/tmp/policy.toml');
  const pIndex = args.indexOf('-p');
  assert.ok(pIndex > policyIndex + 1, '--policy は -p より前にある');
  for (const arg of args) assert.ok(!/\s/.test(arg), `argv 要素に空白が含まれる: ${JSON.stringify(arg)}`);
});

test('buildGeminiArgs は policyFile 未指定なら従来の引数列と完全一致する', () => {
  const noPolicy = buildGeminiArgs({});
  const traditional = buildGeminiArgs();
  assert.deepEqual(noPolicy, traditional);
  assert.ok(!noPolicy.includes('--policy'));
});

test('buildGeminiArgs は policyFile が未指定・undefined でも従来と同じ7要素を返す', () => {
  const args = buildGeminiArgs();
  assert.equal(args.length, 7);
  assert.deepEqual(args.slice(0, 5), ['-m', 'gemini-3.6-flash', '--approval-mode', 'yolo', '--skip-trust']);
  assert.deepEqual(args.slice(-2), ['-p', 'Follow-the-instructions-provided-on-stdin.']);
});

test('prepareGeminiWorkerPolicy は git と node と echo の allow を含むファイルを書く', () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'codexdo-policy-'));
  const file = prepareGeminiWorkerPolicy(tmpHome);
  assert.ok(fs.existsSync(file));
  const content = fs.readFileSync(file, 'utf8');
  assert.match(content, /tool = "run_shell_command"/);
  assert.match(content, /commandPrefix = "git"/);
  assert.match(content, /commandPrefix = "node"/);
  assert.match(content, /commandPrefix = "echo"/);
  assert.match(content, /priority = 900/);
  fs.rmSync(tmpHome, { recursive: true, force: true });
});

test('prepareGeminiWorkerPolicy は内容が同じなら書き直さない（mtime が変わらない）', () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'codexdo-policy-'));
  const file = prepareGeminiWorkerPolicy(tmpHome);
  const mtime1 = fs.statSync(file).mtimeMs;
  const file2 = prepareGeminiWorkerPolicy(tmpHome);
  assert.equal(file, file2);
  const mtime2 = fs.statSync(file).mtimeMs;
  assert.equal(mtime1, mtime2);
  fs.rmSync(tmpHome, { recursive: true, force: true });
});

test('loadDeepseekKey は process.env を最優先する', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codexdo-ds-'));
  fs.mkdirSync(path.join(dir, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'openrouter.env'), 'OPENROUTER_API_KEY=from-file\n', 'utf8');
  const prev = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = 'from-env';
  try {
    assert.equal(loadDeepseekKey(dir), 'from-env');
  } finally {
    if (prev === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = prev;
  }
});

test('loadDeepseekKey はファイルから export OPENROUTER_API_KEY="..." 形式を読める', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codexdo-ds-'));
  fs.mkdirSync(path.join(dir, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'openrouter.env'), [
    '# コメント行は無視',
    'export OPENROUTER_API_KEY="sk-abc-123"',
    'OTHER=ignored'
  ].join('\n'), 'utf8');
  const prev = process.env.OPENROUTER_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
  try {
    assert.equal(loadDeepseekKey(dir), 'sk-abc-123');
  } finally {
    if (prev !== undefined) process.env.OPENROUTER_API_KEY = prev;
  }
});

test('loadDeepseekKey はキーが無ければ null を返す', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codexdo-ds-'));
  const prev = process.env.OPENROUTER_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
  try {
    assert.equal(loadDeepseekKey(dir), null);
  } finally {
    if (prev !== undefined) process.env.OPENROUTER_API_KEY = prev;
  }
});

// ---- fallback backend resolution / key loading / exhaustion detection ----

function makeHomeWithEnv(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codexdo-home-'));
  fs.mkdirSync(path.join(dir, '.claude'), { recursive: true });
  for (const [name, body] of Object.entries(files)) {
    const file = name === '.gemini/.env' ? path.join(dir, name) : path.join(dir, '.claude', name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body, 'utf8');
  }
  return dir;
}

// process.env の影響を受けないよう、テスト中は両キーを退避・削除・復元する。
function withEnvKeysCleared(fn) {
  const prevOR = process.env.OPENROUTER_API_KEY;
  const prevDS = process.env.OPENROUTER_API_KEY;
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevModel = process.env.CODEX_DO_FREE_MODEL;
  const prevGeminiModel = process.env.CODEX_DO_GEMINI_MODEL;
  const prevPreferFree = process.env.CODEX_DO_PREFER_FREE;
  delete process.env.OPENROUTER_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.CODEX_DO_FREE_MODEL;
  delete process.env.CODEX_DO_GEMINI_MODEL;
  delete process.env.CODEX_DO_PREFER_FREE;
  try {
    return fn();
  } finally {
    if (prevOR === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = prevOR;
    if (prevDS === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = prevDS;
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGemini;
    if (prevModel === undefined) delete process.env.CODEX_DO_FREE_MODEL;
    else process.env.CODEX_DO_FREE_MODEL = prevModel;
    if (prevGeminiModel === undefined) delete process.env.CODEX_DO_GEMINI_MODEL;
    else process.env.CODEX_DO_GEMINI_MODEL = prevGeminiModel;
    if (prevPreferFree === undefined) delete process.env.CODEX_DO_PREFER_FREE;
    else process.env.CODEX_DO_PREFER_FREE = prevPreferFree;
  }
}

test('resolveFallbackBackends は既定で cheap-code:deepseek → cheap-code:glm → gemini-cli の順に置く（gemini-cli は最終手段）', () => {
  // 2026-10-29 実測: gemini-cli を先頭にした根拠（2026-09-03 の 5/5 品質実測）は、gemini CLI 側の
  // sandbox 不調（run_shell_command のポリシー拒否・workspace 解決失敗で無音停滞）により
  // 10-23〜10-28 のフォールバックで 15/15 が最大600秒を廃棄してタイムアウトし成立しなくなった
  // （delegation-health:fallback_chain_timeout 2026-10-27 起票）。同時期に cheap-code:deepseek は
  // 141〜482 秒で成功したため、既定は「成功が速く確実な cheap-code → 最終手段の gemini-cli」にする。
  // kind:qwen(実在しない qwen バイナリ依存)は既定に出さない（2026-09-21・[[project-tetsuko-growth-loop]]）。
  withEnvKeysCleared(() => {
    const dir = makeHomeWithEnv({
      'openrouter.env': 'OPENROUTER_API_KEY=sk-or-1\n',
      'zai.env': 'ZAI_API_KEY=sk-zai-1\n',
      'gemini.env': 'GEMINI_API_KEY=sk-gemini-1\n'
    });
    const backends = resolveFallbackBackends(dir, { executableAvailable: () => true });
    assert.deepEqual(backends.map(({ name }) => name), ['cheap-code:deepseek', 'cheap-code:glm', 'gemini-cli']);
    assert.deepEqual(backends.map(({ kind }) => kind), ['cheap-code', 'cheap-code', 'gemini']);
    assert.ok(!backends.some((b) => b.kind === 'qwen'), '既定の並びに kind:qwen(実在しないqwenバイナリ依存)を含めない');
    assert.equal(backends[0].provider, 'deepseek');
    assert.equal(backends[1].provider, 'glm');
    assert.equal(backends[2].model, 'gemini-3.6-flash');
    assert.equal(backends[2].apiKey, 'sk-gemini-1');
  });
});

test('resolveFallbackBackends は CODEX_DO_PREFER_FREE=1 を設定しても既定と同じ順を保つ（後方互換）', () => {
  // 2026-10-29 から CODEX_DO_PREFER_FREE の読取を廃止した（既定が cheapest 順になったため同一）。
  // 環境変数を設定しても順序は変わらないことを後方互換として固定する。
  withEnvKeysCleared(() => {
    const prev = process.env.CODEX_DO_PREFER_FREE;
    process.env.CODEX_DO_PREFER_FREE = '1';
    try {
      const dir = makeHomeWithEnv({
        'openrouter.env': 'OPENROUTER_API_KEY=sk-or-1\n',
        'zai.env': 'ZAI_API_KEY=sk-zai-1\n',
        'gemini.env': 'GEMINI_API_KEY=sk-gemini-1\n'
      });
      const backends = resolveFallbackBackends(dir, { executableAvailable: () => true });
      assert.deepEqual(backends.map(({ name }) => name), ['cheap-code:deepseek', 'cheap-code:glm', 'gemini-cli']);
    } finally {
      if (prev === undefined) delete process.env.CODEX_DO_PREFER_FREE;
      else process.env.CODEX_DO_PREFER_FREE = prev;
    }
  });
});

test('resolveFallbackBackends はキーが一部だけなら存在する分だけを順序どおり返す（OpenRouter単独でもDeepSeekが使える）', () => {
  withEnvKeysCleared(() => {
    // OpenRouter のキーだけで DeepSeek coding lane を選択できる。
    const onlyOR = resolveFallbackBackends(makeHomeWithEnv({ 'openrouter.env': 'OPENROUTER_API_KEY=sk-or-1\n' }), { executableAvailable: () => true });
    assert.deepEqual(onlyOR.map(b => b.name), ['cheap-code:deepseek']);

    const onlyDS = resolveFallbackBackends(makeHomeWithEnv({ 'deepseek.env': 'DEEPSEEK_API_KEY=sk-ds-1\n' }), { executableAvailable: () => true });
    assert.deepEqual(onlyDS, [], 'native credentials must not enable the gateway lane');

    const geminiAndOR = resolveFallbackBackends(makeHomeWithEnv({
      'gemini.env': 'GEMINI_API_KEY=sk-gemini-1\n',
      'openrouter.env': 'OPENROUTER_API_KEY=sk-or-1\n'
    }), { executableAvailable: () => true });
    // 2026-10-29: 既定順の入れ替え（cheap-code 先頭・gemini-cli 最終手段）に追随。
    assert.deepEqual(geminiAndOR.map(({ name }) => name), ['cheap-code:deepseek', 'gemini-cli']);
  });
});

test('resolveFallbackBackends はどのキーも無ければ空配列を返す', () => {
  withEnvKeysCleared(() => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codexdo-home-'));
    assert.deepEqual(resolveFallbackBackends(dir, { executableAvailable: () => true }), []);
  });
});

test('resolveFallbackBackends は codex-fallback-order.json があればその順を尊重する', () => {
  withEnvKeysCleared(() => {
    const dir = makeHomeWithEnv({
      'openrouter.env': 'OPENROUTER_API_KEY=sk-or-1\n',
      'gemini.env': 'GEMINI_API_KEY=sk-gemini-1\n'
    });
    fs.writeFileSync(path.join(dir, '.claude', 'codex-fallback-order.json'), JSON.stringify(['qwen', 'openrouter-free', 'gemini-cli']));
    const backends = resolveFallbackBackends(dir, { executableAvailable: () => true });
    assert.deepEqual(backends.map(({ name }) => name), ['deepseek', 'openrouter-free', 'gemini-cli']);
    // cheap-code:glm は ZAI キーが無いとスキップされ、残りだけが返る
    fs.writeFileSync(path.join(dir, '.claude', 'codex-fallback-order.json'), JSON.stringify(['gemini-cli', 'cheap-code:glm']));
    const withCheap = resolveFallbackBackends(dir, { executableAvailable: () => true });
    assert.deepEqual(withCheap.map(({ name }) => name), ['gemini-cli']);
  });
});

test('resolveQwenBackends は CODEX_DO_FREE_MODEL で openrouter-free の model を上書きできる（明示指定時）', () => {
  // openrouter-free(kind:'qwen') は2026-09-21に既定順から外れたため、既定のキーだけでは出てこない。
  // codex-fallback-order.json で明示指定した機体（qwen CLI 導入済み等）向けの挙動として検証する。
  withEnvKeysCleared(() => {
    process.env.CODEX_DO_FREE_MODEL = 'z-ai/glm-5.2:free';
    const dir = makeHomeWithEnv({ 'openrouter.env': 'OPENROUTER_API_KEY=sk-or-1\n' });
    fs.writeFileSync(path.join(dir, '.claude', 'codex-fallback-order.json'), JSON.stringify(['openrouter-free']));
    const backends = resolveQwenBackends(dir, { executableAvailable: () => true });
    assert.equal(backends[0].name, 'openrouter-free');
    assert.equal(backends[0].model, 'z-ai/glm-5.2:free');
  });
});

test('resolveQwenBackends は resolveFallbackBackends の後方互換別名である', () => {
  withEnvKeysCleared(() => {
    const dir = makeHomeWithEnv({
      'gemini.env': 'GEMINI_API_KEY=sk-gemini-1\n',
      'openrouter.env': 'OPENROUTER_API_KEY=sk-ds-1\n'
    });
    const options = { executableAvailable: () => true };
    assert.deepEqual(resolveQwenBackends(dir, options), resolveFallbackBackends(dir, options));
  });
});

test('resolveFallbackBackends は gemini CLI が無ければキーがあっても候補から外す', () => {
  withEnvKeysCleared(() => {
    const dir = makeHomeWithEnv({
      'gemini.env': 'GEMINI_API_KEY=sk-gemini-1\n',
      'openrouter.env': 'OPENROUTER_API_KEY=sk-ds-1\n'
    });
    const backends = resolveFallbackBackends(dir, { executableAvailable: (cmd) => cmd !== 'gemini' });
    assert.deepEqual(backends.map(({ name }) => name), ['cheap-code:deepseek']);
  });
});

test('findExecutable は PATH と PATHEXT から最初に存在する実行ファイルを返す', () => {
  const options = {
    env: { PATH: 'C:\\a;C:\\b', PATHEXT: '.EXE;.CMD' },
    platform: 'win32',
    existsImpl: (candidate) => candidate === 'C:\\b\\gemini.CMD'
  };
  assert.equal(findExecutable('gemini', options), 'C:\\b\\gemini.CMD');
  assert.equal(findExecutable('missing', options), null);
});

test('isBackendCliMissing は CLI 欠落だけを検出する', () => {
  assert.equal(isBackendCliMissing('', "'gemini' は、内部コマンドまたは外部コマンド、 操作可能なプログラムまたはバッチ ファイルとして認識されていません。"), true);
  assert.equal(isBackendCliMissing('', '/bin/sh: gemini: not found'), true);
  assert.equal(isBackendCliMissing('', 'gemini: not found'), true);
  assert.equal(isBackendCliMissing('', 'src/app.ts(3,1): error TS1005'), false);
  // アプリ側の ENOENT（ファイル不在）は spawn 失敗ではないので進めてはならない。
  assert.equal(isBackendCliMissing('', "Error: ENOENT: no such file or directory, open 'data/x.csv'"), false);
  assert.equal(isBackendCliMissing('', 'spawn gemini ENOENT'), true);
});

test('shouldAdvanceToNextBackend は次のバックエンドへ進む結果を分類する', () => {
  assert.deepEqual(shouldAdvanceToNextBackend({ aborted: true, timedOut: true }), { advance: true, outcome: 'blocked' });
  assert.deepEqual(shouldAdvanceToNextBackend({ cliMissing: true, status: 1 }), { advance: true, outcome: 'cli_missing' });
  assert.deepEqual(shouldAdvanceToNextBackend({ exhausted: true, status: 1 }), { advance: true, outcome: 'exhausted' });
  assert.deepEqual(shouldAdvanceToNextBackend({ timedOut: true }), { advance: true, outcome: 'timeout' });
  assert.deepEqual(shouldAdvanceToNextBackend({ status: 0 }), { advance: false, outcome: 'ok' });
  assert.deepEqual(shouldAdvanceToNextBackend({ status: 1 }), { advance: false, outcome: 'failed' });
  // status 0 は exhausted/cliMissing より優先（成功終了は絶対に捨てない）
  assert.deepEqual(shouldAdvanceToNextBackend({ status: 0, exhausted: true }), { advance: false, outcome: 'ok' });
  assert.deepEqual(shouldAdvanceToNextBackend({ status: 0, cliMissing: true }), { advance: false, outcome: 'ok' });
});

// フォールバック連鎖での変更0件検出のテスト群（2026-11-11 実測: openrouter-free が exit 0 で
// 変更0件を返す問題への対策）。
test('implement + 全バックエンドが変更0件 → 非ゼロ終了し、次のバックエンドへ進むメッセージが出る', () => {
  // 2つのフォールバック backend が両方とも exit 0 だが変更0件。
  const mockResults = [
    { status: 1, output: "You've hit your usage limit. Please try again later.", stderr: '' },
    { status: 0, output: '実装完了しました', stderr: '' },
    { status: 0, output: 'done', stderr: '' },
  ];
  const home = workDir();
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  // 既定候補や実機の CLI に左右されず、検証する chain を固定する。
  fs.writeFileSync(path.join(home, '.claude/codex-fallback-order.json'), JSON.stringify(["cheap-code:deepseek", "gemini-cli"]));
  const result = run(['--force-native', '--cwd', home, '--kind', 'implement', '実装して'], {
    home,
    env: {
      CODEX_DO_MOCK_RESULTS: JSON.stringify(mockResults),
      ...geminiOnPathEnv(),
      GEMINI_API_KEY: 'test',
      OPENROUTER_API_KEY: 'sk-test',
    },
  });
  assert.notEqual(result.status, 0);
  // 先頭バックエンド(cheap-code:deepseek)が変更0件 → 次のバックエンドへ進んだ証拠
  assert.match(result.stderr, /変更ファイルが 0 件のため次のバックエンドへ移ります/);
  // 末尾バックエンド(gemini-cli)も変更0件
  assert.match(result.stderr, /1行も変更していません|変更ファイル 0 件/);
});
test('implement + 変更0件の1 backendのみでも非ゼロ終了（最後の1件は shouldFlagEmptyFallbackDiff で捕捉）', () => {
  // フォールバック backend が1件だけ（cheap-code:deepseek）で exit 0 だが変更0件。
  // isLast=true なのでループ内ではスキップせず、後続の shouldFlagEmptyFallbackDiff が捕捉する。
  const mockResults = [
    { status: 1, output: "You've hit your usage limit. Please try again later.", stderr: '' },
    { status: 0, output: '実装完了しました', stderr: '' },
  ];
  const home = workDir();
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  // 既定候補や実機の CLI に左右されず、検証する chain を固定する。
  fs.writeFileSync(path.join(home, '.claude/codex-fallback-order.json'), JSON.stringify(["cheap-code:deepseek"]));
  const result = run(['--force-native', '--cwd', home, '--kind', 'implement', '実装して'], {
    home,
    env: {
      CODEX_DO_MOCK_RESULTS: JSON.stringify(mockResults),
      GEMINI_API_KEY: '',
      OPENROUTER_API_KEY: 'sk-test',
    },
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /1行も変更していません/);
});
test('review で変更0件でも終了コード 0（非 implement は空 diff を許容する）', () => {
  const mockResults = [
    { status: 0, output: '問題なし', stderr: '' },
  ];
  const home = workDir();
  const result = run(['--force-native', '--cwd', home, '--review', 'レビューして'], {
    home,
    env: {
      CODEX_DO_MOCK_RESULTS: JSON.stringify(mockResults),
      GEMINI_API_KEY: '',
      OPENROUTER_API_KEY: 'sk-test',
    },
  });
  assert.equal(result.status, 0);
});

test('detectIrreversibleSideEffect は各外部操作と複数行の指示を検出する', () => {
  for (const instruction of [
    'node tools/seisaku-mail.mjs send --yes を1回だけ実行',
    'node tools/gmail-draft.mjs draft-id --send',
    'gmail-draft.mjs を使う。\nオプションは --send',
    'send_message channel hello',
    'node tools/fleet-mail.mjs --send',
    'node tools/notify-kim.mjs done',
    'discord send_dm user hello',
    'discord send_message channel hello',
    'discord send hello',
    'curl -X POST https://example.com/hook',
    'curl -XPOST https://example.com/hook',
    'curl --request POST https://example.com/hook',
    'curl -X "POST" https://example.com/hook',
    'curl -X POST https://example.com/localhost',
    'curl -X POST https://localhost.example.com/hook',
    'curl -X POST https://127.0.0.1.example.com/hook',
    'curl -X POST https://localhost@external.example/hook',
    'curl -X POST https://localhost:443@external.example/hook',
    'node tools/delete-draft.mjs draft-id',
    'gh pr merge 123 --squash',
    'git push origin main',
    'vercel deploy --prod',
    'GIT PUSH origin main',
    '修正してから\nnode tools/seisaku-mail.mjs send --yes\n完了条件: 送信は1回',
  ]) {
    assert.equal(detectIrreversibleSideEffect(instruction), true, instruction);
  }
});

test('detectIrreversibleSideEffect は通常の実装・読み取り指示では false', () => {
  for (const instruction of [
    '', undefined, null,
    'tools/foo.mjs に関数を追加しテストする',
    'バグを修正する',
    'node tools/seisaku-mail.mjs list',
    'node tools/gmail-draft.mjs draft-id',
    'node tools/fleet-mail.mjs --dry-run',
    'curl https://example.com/hook',
    'curl -X POST http://localhost:3000/test',
    'curl -X POST http://localhost?test=1',
    'curl -X POST http://127.0.0.1:3000/test',
    'curl -X POST http://[::1]:3000/test',
    'git status', 'gh pr view 123', 'vercel deploy',
  ]) {
    assert.equal(detectIrreversibleSideEffect(instruction), false, String(instruction));
  }
});

test('decideExecutionPolicy は外部操作で全 chain・再試行・空差分判定を無効化する', () => {
  for (const noFallback of [false, true]) {
    const instruction = '修正してから node tools/seisaku-mail.mjs send --yes';
    assert.deepEqual(decideExecutionPolicy({ instruction, noFallback }), {
      irreversible: true, sideEffectReasons: ['seisaku-mail.mjs send'], noFallback: true, cheapFirstAllowed: false,
      maxAttempts: 1, allowModelRetry: false, requireTreeChanges: false,
    });
    assert.equal(isCheapFirstEnabled({ kind: 'implement', instruction, env: { CODEX_DO_CHEAP_FIRST: '1' } }), true);
  }
});

test('decideExecutionPolicy は通常の指示と明示 noFallback の既存動作を保つ', () => {
  for (const noFallback of [false, true]) {
    assert.deepEqual(decideExecutionPolicy({ instruction: '関数を実装して', noFallback }), {
      irreversible: false, sideEffectReasons: [], noFallback, cheapFirstAllowed: true,
      maxAttempts: 2, allowModelRetry: true, requireTreeChanges: true,
    });
  }
});

test('外部操作の no_changes を失敗にせず実行結果を改変しない', () => {
  const { irreversible, requireTreeChanges } = decideExecutionPolicy({ instruction: '修正してから git push' });
  assert.equal(requireTreeChanges && wantsEdit('implement', '修正してから git push'), false);
  for (const status of [0, 1, 3]) {
    const result = Object.freeze({ status, output: '修正後の送信が完了', stderr: '' });
    assert.equal(cheapFirstFailureReason({ kind: 'implement', result, treeChanged: false, irreversible }), '');
    assert.equal(result.status, status);
  }
  assert.equal(cheapFirstFailureReason({ kind: 'implement', result: { status: 0, output: '完了' }, treeChanged: false }), 'no_changes');
});

// ── 中止条件（abort-on-failure）テスト ──────────────────────────────
// 2026-11-21 実害: Codex が指示どおり「テスト失敗のため中止」した結果を empty_diff 扱いにして
// astra→cursor-agent→deepseek へ回し、deepseek が禁止事項を破って PR #2510 を作った。

test('hasAbortCondition: 中止条件を含む指示を検出する', () => {
  for (const instruction of [
    '中止条件: テスト失敗なら中止',
    'abort if tests fail',
    'abort on test failure',
    'abort when tests fail',
    'テスト失敗で中止',
    'テスト失敗なら中止すること',
    'test failure should abort',
    'abort tests on failure',
  ]) {
    assert.equal(hasAbortCondition(instruction), true, instruction);
  }
});

test('hasAbortCondition: 通常の指示では false', () => {
  for (const instruction of [
    '', undefined, null,
    'tools/foo.mjs に関数を追加しテストする',
    'バグを修正する',
    'レビューして',
    'テストを通すように修正',
  ]) {
    assert.equal(hasAbortCondition(instruction), false, String(instruction));
  }
});

test('isIntentionalAbort: 中止条件あり + 出力にテスト失敗＋中止 → true', () => {
  for (const [output, instruction] of [
    ['テスト失敗のため中止しました', '中止条件: テスト失敗なら中止'],
    ['Tests failed, aborting as instructed', 'abort if tests fail'],
    ['Aborting: tests failed', 'abort on test failure'],
    ['tests failed, stopping per condition', 'abort when tests fail'],
    ['テストが失敗したので中止します', 'テスト失敗で中止'],
  ]) {
    assert.equal(isIntentionalAbort(output, instruction), true, `output="${output}" instruction="${instruction}"`);
  }
});

test('isIntentionalAbort: 中止条件なし → 常に false', () => {
  assert.equal(isIntentionalAbort('テスト失敗のため中止しました', '通常の実装指示'), false);
  assert.equal(isIntentionalAbort('Tests failed, aborting', '修正してテスト'), false);
});

test('isIntentionalAbort: 中止条件ありでも出力に中止の証拠なし → false', () => {
  assert.equal(isIntentionalAbort('実装完了しました', '中止条件: テスト失敗なら中止'), false);
  assert.equal(isIntentionalAbort('正常に終了', 'abort if tests fail'), false);
});

test('isIntentionalAbort: 中止条件ありでも出力にテスト失敗なし → false', () => {
  assert.equal(isIntentionalAbort('エラーが発生したため中止', '中止条件: テスト失敗なら中止'), false);
  assert.equal(isIntentionalAbort('aborting for other reason', 'abort if tests fail'), false);
});

// ── cheap-first テスト ───────────────────────────────────────────────

test('detectCheapFirstUnsuitable: デザイン・PR着地・ルール文を検出し通常実装は許可する', () => {
  for (const instruction of [
    'チラシ裏面の住所を1行直して',
    'node tools/pr-land.mjs --title x で着地',
    'ONBOARDING.md の §1.17 に1行追記',
  ]) {
    assert.equal(detectCheapFirstUnsuitable(instruction), true, instruction);
  }
  assert.equal(detectCheapFirstUnsuitable('tools/foo.mjs の引数パースのバグを直す'), false);
});

test('isCheapFirstEnabled: unsuitable 指示は無効、通常実装は有効、env=0 は従来どおり無効', () => {
  for (const instruction of [
    'チラシ裏面の住所を1行直して',
    'node tools/pr-land.mjs --title x で着地',
    'ONBOARDING.md の §1.17 に1行追記',
  ]) {
    assert.equal(isCheapFirstEnabled({ kind: 'implement', instruction, env: { CODEX_DO_CHEAP_FIRST: '1' } }), false, instruction);
  }
  assert.equal(isCheapFirstEnabled({ kind: 'implement', instruction: 'tools/foo.mjs の引数パースのバグを直す', env: { CODEX_DO_CHEAP_FIRST: '1' } }), true);
  assert.equal(isCheapFirstEnabled({ kind: 'implement', instruction: 'tools/foo.mjs の引数パースのバグを直す', env: { CODEX_DO_CHEAP_FIRST: '0' } }), false);
});

test('isCheapFirstEnabled: implement 既定で有効、review では無効、lane:codex 記載で無効、env=0 で無効', () => {
  // implement 既定: 有効
  assert.equal(isCheapFirstEnabled({ env: {}, kind: 'implement', instruction: '何か実装して' }), true);
  // review: 無効
  assert.equal(isCheapFirstEnabled({ env: {}, kind: 'implement', instruction: 'レビュー', review: true }), false);
  // lane:codex あり: 無効
  assert.equal(isCheapFirstEnabled({ env: {}, kind: 'implement', instruction: '<!-- lane: codex --> 実装して' }), false);
  assert.equal(isCheapFirstEnabled({ env: {}, kind: 'implement', instruction: 'Lane: Codex 実装して' }), false);
  // CODEX_DO_CHEAP_FIRST=0: 無効
  assert.equal(isCheapFirstEnabled({ kind: 'implement', instruction: '実装して', env: { CODEX_DO_CHEAP_FIRST: '0' } }), false);
  // CODEX_DO_CHEAP_FIRST=1: 有効
  assert.equal(isCheapFirstEnabled({ kind: 'implement', instruction: '実装して', env: { CODEX_DO_CHEAP_FIRST: '1' } }), true);
  // CODEX_DO_CHEAP_FIRST 未設定: 有効
  assert.equal(isCheapFirstEnabled({ kind: 'implement', instruction: '実装して', env: {} }), true);
  // implement 以外: 無効
  assert.equal(isCheapFirstEnabled({ env: {}, kind: 'verify', instruction: '確認して' }), false);
  assert.equal(isCheapFirstEnabled({ env: {}, kind: 'investigate', instruction: '調べて' }), false);
  assert.equal(isCheapFirstEnabled({ env: {}, kind: 'classify', instruction: '分類して' }), false);
});

test('cheap-first: implement with zero changed files starts Codex', () => {
  const home = workDir();
  const result = run(['--force-native', '--cwd', home, '--kind', 'implement', 'implement feature'], {
    home, env: {
      CODEX_DO_CHEAP_FIRST: '1', GEMINI_API_KEY: '', OPENROUTER_API_KEY: 'sk-test',
      CODEX_DO_MOCK_RESULTS: JSON.stringify([
        { status: 0, output: 'Edited six files, tested and committed.' },
        { status: 0, output: 'Codex completed.' },
      ]),
    },
  });
  assert.match(result.stderr, /failed validation \(no_changes\)/);
  assert.match(result.stdout, /executor=codex/);
  assert.doesNotMatch(result.stderr, /代替 AI が成功したため/);
});

test('cheap-first: 先頭レーンが unrecognized_model なら incompatible を記録して次レーンを呼ぶ', () => {
  const home = workDir();
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  // テスト対象は deepseek→gemini の連鎖なので Cursor 挿入を明示的に外す
  fs.writeFileSync(path.join(home, '.claude', 'codex-fallback-order.local.json'), JSON.stringify(['cheap-code:deepseek', 'gemini-cli']), 'utf8');
  fs.writeFileSync(path.join(home, '.claude', 'codex-fallback-order.json'), JSON.stringify(['cheap-code:deepseek', 'gemini-cli']), 'utf8');
  const result = run(['--force-native', '--cwd', home, '--kind', 'implement', 'implement feature'], {
    home,
    env: {
      ...geminiOnPathEnv(),
      CODEX_DO_CHEAP_FIRST: '1',
      CODEX_DO_SKIP_CURSOR_AGENT: '1',
      GEMINI_API_KEY: 'gemini-test',
      OPENROUTER_API_KEY: 'openrouter-test',
      CODEX_DO_MOCK_RESULTS: JSON.stringify([
        { status: 3, output: '', stderr: '[claude-code:unrecognized_model] {"model":"deepseek/deepseek-v4-flash"}' },
        { status: 0, output: 'Gemini completed the requested implementation.', stderr: '' },
        { status: 0, output: 'Codex completed.', stderr: '' },
      ]),
    },
  });
  assert.match(result.stdout, /cheap-first: cheap-code:deepseek model=/);
  assert.match(result.stdout, /cheap-first: gemini-cli model=/);
  assert.match(result.stderr, /cheap-code:deepseek はモデル非対応 \(incompatible\)/);
  const history = fs.readFileSync(path.join(home, '.claude', 'fallback-backend-history.jsonl'), 'utf8')
    .trim().split(/\r?\n/).map((line) => JSON.parse(line));
  assert.equal(history.some((row) => row.backend === 'cheap-code:deepseek' && row.outcome === 'incompatible'), true);
});

test('cheap-first: implement 既定 → fallback 全滅 → Codex が呼ばれる', () => {
  // cheap-first で全滅したあと、Codex が実行されることだけ確認する（空diff検出等の成否は問わない）
  const mockResults = [
    // cheap-first: 1 backend が失敗
    { status: 1, output: '', stderr: 'rate limit' },
    // Codex（SOL）試行1回目
    { status: 1, output: '', stderr: 'fast fail' },
    // Codex（SOL）試行2回目
    { status: 1, output: '', stderr: 'fast fail 2' },
  ];
  const home = workDir();
  const result = run(['--force-native', '--cwd', home, '実装して'], {
    home,
    env: {
      CODEX_DO_CHEAP_FIRST: '1',
      CODEX_DO_MOCK_RESULTS: JSON.stringify(mockResults),
      GEMINI_API_KEY: '',
      OPENROUTER_API_KEY: 'sk-test',
    },
  });
  // cheap-first 全滅のログ
  assert.match(result.stderr, /cheap-first/);
  assert.match(result.stderr, /全て失敗したため Codex を起動します/);
  // Codex が実行された証拠
  assert.match(result.stdout, /executor=codex/);
});

test('cheap-first: 全 backend 冷却中は起動せず Codex に回る（keepAtLeastOne=false）', () => {
  // 2026-11-29 実測: cheap-first が冷却中 backend を keepAtLeastOne で復活させて
  // 120秒×2件を浪費。keepAtLeastOne=false の導入により、全冷却中は諦めて Codex に回す。
  const mockResults = [
    // cheap-first: openrouter-code 失敗（冷却中ではないが mock が必要）
    { status: 1, output: '', stderr: 'cheap-first error' },
    // Codex（SOL）試行1回目
    { status: 1, output: '', stderr: 'error 1' },
    // Codex（SOL）試行2回目（昇格→ASTRA）
    { status: 1, output: '', stderr: 'error 2' },
    // Codex（ASTRA）昇格後も成功
    { status: 0, output: 'codex done', stderr: '' },
  ];
  const home = workDir();
  const claude = path.join(home, '.claude');
  fs.mkdirSync(claude, { recursive: true });
  fs.writeFileSync(path.join(claude, 'openrouter.env'), 'OPENROUTER_API_KEY=sk-test\n', 'utf8');
  // 両方の cheap-first 候補を冷却状態にする
  fs.writeFileSync(path.join(claude, 'fallback-backend-history.jsonl'), [
    JSON.stringify({ t: Date.now(), backend: 'cheap-code:deepseek', outcome: 'timeout' }),
    JSON.stringify({ t: Date.now(), backend: 'cheap-code:glm', outcome: 'timeout' }),
  ].join('\n') + '\n', 'utf8');
  const result = run(['--force-native', '--cwd', home, '実装して'], {
    home,
    env: {
      CODEX_DO_CHEAP_FIRST: '1',
      CODEX_DO_SKIP_CURSOR_AGENT: '1',
      CODEX_DO_MOCK_RESULTS: JSON.stringify(mockResults),
      GEMINI_API_KEY: '',
      OPENROUTER_API_KEY: 'sk-test',
    },
  });
  // cheap-first で冷却中 backend を起動していないこと（keepAtLeastOne=false）
  assert.doesNotMatch(result.stderr, /cheap-first: cheap-code:deepseek/);
  assert.doesNotMatch(result.stderr, /cheap-first: cheap-code:glm/);
  // Codex が実行された（冷却中 backend に浪費せずに本来のコード実行者へ回った証拠）
  assert.match(result.stdout, /executor=codex/, `stdout: ${result.stdout}`);
});

test('cheap-first: lane:codex 記載 → Codex が先に呼ばれる（cheap-first 無効）', () => {
  // 指示に lane: codex が書いてあるので cheap-first は無効
  // Codex SOL → Codex ASTRA → fallback 連鎖まで mock を用意する
  const mockResults = [
    // Codex（SOL）: fast fail、2回までループ
    { status: 1, output: '', stderr: 'error 1' },
    { status: 1, output: '', stderr: 'error 2' },
    // ASTRA 昇格後の retry
    { status: 1, output: '', stderr: 'error 3' },
    { status: 1, output: '', stderr: 'error 4' },
    // fallback cheap-code:deepseek
    { status: 0, output: 'fallback done', stderr: '' },
  ];
  const home = workDir();
  const result = run(['--force-native', '--cwd', home, '<!-- lane: codex --> 実装して'], {
    home,
    env: {
      CODEX_DO_CHEAP_FIRST: '1',
      CODEX_DO_MOCK_RESULTS: JSON.stringify(mockResults),
      GEMINI_API_KEY: '',
      OPENROUTER_API_KEY: 'sk-test',
    },
  });
  // cheap-first のログが出ないこと
  assert.doesNotMatch(result.stderr, /cheap-first/);
  // Codex（SOL→ASTRA）→ fallback の順に実行されている
  assert.match(result.stdout, /executor=codex/, `stdout: ${result.stdout}`);
});

test('cheap-first: review は従来どおり Codex 先（cheap-first 無効）', () => {
  const mockResults = [
    { status: 0, output: 'Review result', stderr: '' },
  ];
  const home = workDir();
  const result = run(['--force-native', '--cwd', home, '--review', 'レビューして'], {
    home,
    env: {
      CODEX_DO_CHEAP_FIRST: '1',
      CODEX_DO_MOCK_RESULTS: JSON.stringify(mockResults),
      GEMINI_API_KEY: '',
      OPENROUTER_API_KEY: 'sk-test',
    },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stderr, /cheap-first/);
  assert.match(result.stdout, /executor=codex/);
});

test('cheap-first: CODEX_DO_CHEAP_FIRST=0 → 従来どおり Codex 先', () => {
  // env で無効化されているので Codex が先
  const mockResults = [
    // Codex（SOL）: fast fail、2回までループ
    { status: 1, output: '', stderr: 'error 1' },
    { status: 1, output: '', stderr: 'error 2' },
    // ASTRA 昇格後の retry
    { status: 1, output: '', stderr: 'error 3' },
    { status: 1, output: '', stderr: 'error 4' },
    // fallback cheap-code:deepseek
    { status: 0, output: 'fallback done', stderr: '' },
  ];
  const home = workDir();
  const result = run(['--force-native', '--cwd', home, '実装して'], {
    home,
    env: {
      CODEX_DO_CHEAP_FIRST: '0',
      CODEX_DO_MOCK_RESULTS: JSON.stringify(mockResults),
      GEMINI_API_KEY: '',
      OPENROUTER_API_KEY: 'sk-test',
    },
  });
  // cheap-first のログが出ないこと（CODEX_DO_CHEAP_FIRST=0 で無効）
  assert.doesNotMatch(result.stderr, /cheap-first/);
  // Codex が実行された証拠
  assert.match(result.stdout, /executor=codex/);
});

test('loadGeminiKey は process.env、.claude/gemini.env、~/.gemini/.env の順で読む', () => {
  withEnvKeysCleared(() => {
    const dir = makeHomeWithEnv({
      'gemini.env': 'GEMINI_API_KEY=from-claude\n',
      '.gemini/.env': 'GEMINI_API_KEY=from-gemini-home\n'
    });
    assert.equal(loadGeminiKey(dir), 'from-claude');
    process.env.GEMINI_API_KEY = 'from-process';
    assert.equal(loadGeminiKey(dir), 'from-process');

    delete process.env.GEMINI_API_KEY;
    const fallbackDir = makeHomeWithEnv({ '.gemini/.env': 'export GEMINI_API_KEY="from-gemini-home"\n' });
    assert.equal(loadGeminiKey(fallbackDir), 'from-gemini-home');
  });
});

test('isBackendExhausted は上限系メッセージで true を返す', () => {
  assert.equal(isBackendExhausted('HTTP 429 Too Many Requests', ''), true);
  assert.equal(isBackendExhausted('', 'Error: rate limit exceeded'), true);
  assert.equal(isBackendExhausted('', 'rate-limited'), true);
  assert.equal(isBackendExhausted('Request too large for model', ''), true);
  assert.equal(isBackendExhausted('', 'HTTP 413 Payload Too Large'), true);
  assert.equal(isBackendExhausted('quota exceeded', ''), true);
  assert.equal(isBackendExhausted('', 'insufficient_quota'), true);
});

test('isBackendExhausted はクールダウンによる起動省略で true を返す', () => {
  assert.equal(isBackendExhausted('', '[cheap-code] deepseek はクールダウン中です(2026-10-28T04:00:33.800Zまで)。起動を省略しました。'), true);
  assert.equal(isBackendExhausted('', 'provider glm is in cooldown until ...'), true);
});

test('isBackendExhausted は通常の成功出力で false を返す', () => {
  assert.equal(isBackendExhausted('Qwen Code CLI has successfully edited files.', ''), false);
  assert.equal(isBackendExhausted('', 'All tests passed'), false);
  assert.equal(isBackendExhausted('', 'normal failure'), false);
});

test('isBackendExhausted は 429/413 がファイル行番号(コロン隣接)なら誤検出しない', () => {
  assert.equal(isBackendExhausted('tools/codex-do.mjs:429:12', ''), false);
  assert.equal(isBackendExhausted('', 'Applied edit in tools/codex-do.mjs:429: added helper function'), false);
  assert.equal(isBackendExhausted('src/CaseList.js:413:function foo()', ''), false);
});

test('isBackendExhausted は unrecognized_model 警告では false を返す（警告は枯渇ではない）', () => {
  assert.equal(isBackendExhausted('', '[claude-code:unrecognized_model] {"model":"deepseek/deepseek-v4-flash","query_source":"sdk"}'), false);
  assert.equal(isBackendExhausted('', 'unrecognized_model'), false);
  assert.equal(isBackendExhausted('', 'Unrecognized_Model'), false);
});

test('isLaneIncompatible はモデル警告と残りの出力、終了コードを判定する', () => {
  const warning = '[claude-code:unrecognized_model] {"model":"deepseek/deepseek-v4-flash"}';
  assert.equal(isLaneIncompatible('', warning, 0), true);
  assert.equal(isLaneIncompatible('', '[openrouter:deepseek/deepseek-v4-flash]\n' + warning, 0), true);
  assert.equal(isLaneIncompatible('OK', warning, 0), false);
  assert.equal(isLaneIncompatible('', warning + '\r\nprocessed', 0), false);
  assert.equal(isLaneIncompatible('OK', warning, 1), true);
  assert.equal(isLaneIncompatible('', 'normal failure', 1), false);
});

test('isLaneIncompatible は実データの trust 警告を残差から外して発火する', () => {
  // 2026-11-27-8.json の実 stderr（バナー / trust 警告 / unrecognized_model）
  const realStderr = [
    '[openrouter:deepseek/deepseek-v4-flash]',
    'Ignoring 114 permissions.allow entries from .claude/settings.json: this workspace has not been trusted. Run Claude Code interactively here once and accept the trust dialog, or set projects["C:/Users/kimko"].hasTrustDialogAccepted: true in C:\\Users\\kimko\\.claude\\cheap-code-worker\\.claude.json.',
    '[claude-code:unrecognized_model] {"model":"deepseek/deepseek-v4-flash","query_source":"sdk"}',
  ].join('\n');
  assert.equal(isLaneIncompatible('\n', realStderr, 0), true);

  // 回帰: 同じ trust 警告があっても stdout に回答本文があれば success 維持
  assert.equal(isLaneIncompatible('実作業の回答本文です', realStderr, 0), false);

  // 回帰: trust 警告だけ（unrecognized_model 無し）は対象外
  const trustOnly = [
    '[openrouter:deepseek/deepseek-v4-flash]',
    'Ignoring 114 permissions.allow entries from .claude/settings.json: this workspace has not been trusted. Run Claude Code interactively here once and accept the trust dialog, or set projects["C:/Users/kimko"].hasTrustDialogAccepted: true in C:\\Users\\kimko\\.claude\\cheap-code-worker\\.claude.json.',
  ].join('\n');
  assert.equal(isLaneIncompatible('\n', trustOnly, 0), false);

  // 行が分かれている trust 警告も残差から落ちる
  const splitTrust = [
    '[openrouter:deepseek/deepseek-v4-flash]',
    'Ignoring 3 permissions.allow entries from .claude/settings.json: this workspace has not been trusted.',
    'Run Claude Code interactively here once and accept the trust dialog, or set projects["C:/Users/kimko"].hasTrustDialogAccepted: true in C:\\Users\\kimko\\.claude\\cheap-code-worker\\.claude.json.',
    '[claude-code:unrecognized_model] {"model":"deepseek/deepseek-v4-flash","query_source":"sdk"}',
  ].join('\n');
  assert.equal(isLaneIncompatible('\n', splitTrust, 0), true);

  // 実データ 2026-11-25-8: 単数 "entry" も残差から落とす（entries 専用 regex だと false になる）
  const singularTrust = [
    '[openrouter:deepseek/deepseek-v4-flash]',
    'Ignoring 1 permissions.allow entry from .claude/settings.local.json: this workspace has not been trusted. Run Claude Code interactively here once and accept the trust dialog, or set projects["d:/CLAUDE.md配布"].hasTrustDialogAccepted: true in C:\\Users\\kimko\\.claude\\cheap-code-worker\\.claude.json.',
    '[claude-code:unrecognized_model] {"model":"deepseek/deepseek-v4-flash","query_source":"sdk"}',
  ].join('\n');
  assert.equal(isLaneIncompatible('\n', singularTrust, 0), true);
});

test('shouldAdvanceToNextBackend は laneIncompatible=true で incompatible を返す', () => {
  assert.deepEqual(shouldAdvanceToNextBackend({ laneIncompatible: true, status: 1 }), { advance: true, outcome: 'incompatible' });
  assert.deepEqual(shouldAdvanceToNextBackend({ laneIncompatible: true, exhausted: true, status: 3 }), { advance: true, outcome: 'incompatible' });
  assert.deepEqual(shouldAdvanceToNextBackend({ laneIncompatible: true, status: 0 }), { advance: false, outcome: 'ok' }); // status 0 overrides laneIncompatible
});

test('冷却中 backend の probe 成功 → 通常予算で実行され chain に probe_failed が入らない', (t) => {
  const mockResults = [
    { status: 1, output: "You've hit your usage limit. Please try again later.", stderr: '' },
    // probe: 成功
    { status: 0, output: 'OK', stderr: '' },
    // 本番: 成功
    { status: 0, output: 'Qwen Code CLI has successfully completed.', stderr: '' },
  ];
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-probe-success-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const claude = path.join(home, '.claude');
  fs.mkdirSync(claude, { recursive: true });
  fs.writeFileSync(path.join(claude, 'openrouter.env'), 'OPENROUTER_API_KEY=sk-test\n', 'utf8');
  // cheap-code を冷却状態にする（fallback-backend-history.jsonl に timeout 行を追加）
  const coolingFile = path.join(claude, 'fallback-backend-history.jsonl');
  // 全候補を冷却して先頭の probe を必ず通す（末尾だけなら probe されない）。
  fs.writeFileSync(path.join(claude, 'codex-fallback-order.json'), JSON.stringify(['cheap-code:deepseek', 'gemini-cli']));
  fs.writeFileSync(coolingFile, ['cheap-code:deepseek', 'gemini-cli'].map(backend =>
    JSON.stringify({ t: Date.now(), backend, outcome: 'timeout' })
  ).join('\n') + '\n', 'utf8');
  const result = run(['--force-native', '--cwd', home, '指示内容'], {
    home,
    env: { ...geminiOnPathEnv(), CODEX_DO_MOCK_RESULTS: JSON.stringify(mockResults), GEMINI_API_KEY: 'sk-gemini', OPENROUTER_API_KEY: 'sk-test' },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /信号確認成功/);
  assert.match(result.stdout, /executor=fallback:cheap-code:deepseek/);
  // chain に probe_failed がなく、ok で終わっている
  const ledger = fs.readFileSync(path.join(home, '.claude/executor-usage.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
  const fallbackRow = ledger.find(r => r.provider === 'fallback');
  assert.ok(fallbackRow, 'fallback 行が存在');
  assert.ok(fallbackRow.chain, 'chain が存在');
  assert.equal(fallbackRow.chain.filter(a => a.outcome === 'probe_failed').length, 0, 'probe_failed がないこと');
  assert.equal(fallbackRow.chain.filter(a => a.outcome === 'ok').length, 1, 'ok が 1 件あること');
});

test('冷却中 backend の probe 失敗 → probe_failed で次のバックエンドへ進む', (t) => {
  const mockResults = [
    { status: 1, output: "You've hit your usage limit. Please try again later.", stderr: '' },
    // probe: 失敗（gemini が無い）
    { status: 1, output: '', stderr: "'gemini' is not recognized", timedOut: false },
    // 2つめのバックエンド: 成功
    { status: 0, output: 'done', stderr: '' },
  ];
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-probe-fail-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const claude = path.join(home, '.claude');
  fs.mkdirSync(claude, { recursive: true });
  fs.writeFileSync(path.join(claude, 'openrouter.env'), 'OPENROUTER_API_KEY=sk-test\n', 'utf8');
  const coolingFile = path.join(claude, 'fallback-backend-history.jsonl');
  // 両方の backend を冷却状態にする → skipCoolingBackends は keepAtLeastOne で全件残す
  fs.writeFileSync(coolingFile, [
    JSON.stringify({ t: Date.now(), backend: 'gemini-cli', outcome: 'timeout' }),
    JSON.stringify({ t: Date.now(), backend: 'cheap-code:deepseek', outcome: 'timeout' }),
  ].join('\n') + '\n', 'utf8');
  fs.writeFileSync(path.join(claude, 'codex-fallback-order.json'), JSON.stringify(['gemini-cli', 'cheap-code:deepseek']));
  const result = run(['--force-native', '--cwd', home, '指示内容'], {
    home,
    env: { ...geminiOnPathEnv(), CODEX_DO_MOCK_RESULTS: JSON.stringify(mockResults), GEMINI_API_KEY: 'sk-gemini', OPENROUTER_API_KEY: 'sk-test' },
  });
  assert.equal(result.status, 0, result.stderr);
  // 2つめのバックエンド(cheap-code:deepseek)が成功
  assert.match(result.stdout, /executor=fallback:cheap-code:deepseek/);
  const ledger = fs.readFileSync(path.join(home, '.claude/executor-usage.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
  const fallbackRow = ledger.find(r => r.provider === 'fallback');
  assert.ok(fallbackRow?.chain, 'chain が存在');
  assert.ok(fallbackRow.chain.some(a => a.outcome === 'probe_failed'), 'probe_failed が存在');
});

test('probeBackendAlive は本番 cwd ではなく一時ディレクトリで起動される（cwd 引数廃止の構造的保証）', (t) => {
  // 2026-11-11 修正: probeBackendAlive の cwd 引数を廃止した。probeDir(os.tmpdir()配下)が
  // 常に使われるため、ping 中の AI が本番リポジトリを読んだり触ったりしない。
  // 既存の冷却 probe 統合テストの仕組みを流用し、probe 成功 → 本番実行が流れることと、
  // production cwd に probe の残骸が残らないことを検証する。
  const mockResults = [
    { status: 1, output: "You've hit your usage limit. Please try again later.", stderr: '' },
    // probe: 成功 (production cwd ではなく一時ディレクトリで実行される)
    { status: 0, output: 'OK', stderr: '' },
    // 本番: 成功
    { status: 0, output: 'Qwen Code CLI has successfully completed.', stderr: '' },
  ];
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-probe-cwd-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const claude = path.join(home, '.claude');
  fs.mkdirSync(claude, { recursive: true });
  fs.writeFileSync(path.join(claude, 'openrouter.env'), 'OPENROUTER_API_KEY=sk-test\n', 'utf8');
  // cheap-code を冷却状態 → probe が実行される条件を作る
  const coolingFile = path.join(claude, 'fallback-backend-history.jsonl');
  // 全候補を冷却して先頭の probe を必ず通す（末尾だけなら probe されない）。
  fs.writeFileSync(path.join(claude, 'codex-fallback-order.json'), JSON.stringify(['cheap-code:deepseek', 'gemini-cli']));
  fs.writeFileSync(coolingFile, ['cheap-code:deepseek', 'gemini-cli'].map(backend =>
    JSON.stringify({ t: Date.now(), backend, outcome: 'timeout' })
  ).join('\n') + '\n', 'utf8');
  const result = run(['--force-native', '--cwd', home, '指示内容'], {
    home,
    env: { ...geminiOnPathEnv(), CODEX_DO_MOCK_RESULTS: JSON.stringify(mockResults), GEMINI_API_KEY: 'sk-gemini', OPENROUTER_API_KEY: 'sk-test' },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /信号確認成功/);
  // chain に probe_failed が無く、ok で終わっている
  const ledger = fs.readFileSync(path.join(home, '.claude/executor-usage.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
  const fallbackRow = ledger.find(r => r.provider === 'fallback');
  assert.ok(fallbackRow, 'fallback 行が存在');
  assert.ok(fallbackRow.chain, 'chain が存在');
  assert.equal(fallbackRow.chain.filter(a => a.outcome === 'probe_failed').length, 0, 'probe_failed がないこと');
  assert.equal(fallbackRow.chain.filter(a => a.outcome === 'ok').length, 1, 'ok が 1 件あること');
  // production cwd (home) に probe の一時ディレクトリが作成されていないことを確認
  const cwdProbeDirs = fs.readdirSync(home).filter(n => n.startsWith('codex-probe-'));
  assert.equal(cwdProbeDirs.length, 0, 'production cwd に probe 用ディレクトリが作成されないこと');
});

test('loadEnvKey は process.env を最優先し、ファイルの export VAR="..." 形式も読める', () => {
  const dir = makeHomeWithEnv({ 'openrouter.env': 'export OPENROUTER_API_KEY="sk-or-file"\n' });
  const prev = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = 'sk-or-env';
  try {
    assert.equal(loadEnvKey(dir, 'openrouter.env', 'OPENROUTER_API_KEY'), 'sk-or-env');
  } finally {
    if (prev === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = prev;
  }

  delete process.env.OPENROUTER_API_KEY;
  try {
    assert.equal(loadEnvKey(dir, 'openrouter.env', 'OPENROUTER_API_KEY'), 'sk-or-file');
  } finally {
    if (prev === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = prev;
  }
});

test('loadEnvKey はキーが無ければ null を返す', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codexdo-home-'));
  const prev = process.env.OPENROUTER_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
  try {
    assert.equal(loadEnvKey(dir, 'openrouter.env', 'OPENROUTER_API_KEY'), null);
  } finally {
    if (prev !== undefined) process.env.OPENROUTER_API_KEY = prev;
  }
});

test('loadDeepseekKey は loadEnvKey の薄いラッパとして振る舞いが変わらない', () => {
  const dir = makeHomeWithEnv({ 'openrouter.env': 'export OPENROUTER_API_KEY="sk-ds-1"\n' });
  const prev = process.env.OPENROUTER_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
  try {
    assert.equal(loadDeepseekKey(dir), 'sk-ds-1');
    assert.equal(loadEnvKey(dir, 'openrouter.env', 'OPENROUTER_API_KEY'), 'sk-ds-1');
  } finally {
    if (prev !== undefined) process.env.OPENROUTER_API_KEY = prev;
  }
});

test('codex-fallback: cheap-code:glm が usage_limit クールダウン中なら deepseek へ差し替える', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codexdo-cooldown-'));
  const claude = path.join(home, '.claude'); fs.mkdirSync(claude, { recursive: true });
  fs.writeFileSync(path.join(claude, 'zai.env'), 'ZAI_API_KEY=zai-test\n', 'utf8');
  fs.writeFileSync(path.join(claude, 'openrouter.env'), 'OPENROUTER_API_KEY=ds-test\n', 'utf8');
  fs.writeFileSync(path.join(claude, 'provider-cooldown.json'), JSON.stringify({ glm: { until: Date.now() + 5 * 60 * 60 * 1000, reason: 'usage_limit', at: new Date().toISOString() } }));
  fs.writeFileSync(path.join(claude, 'codex-fallback-order.json'), JSON.stringify(['cheap-code:glm', 'gemini-cli']));
  const backends = resolveFallbackBackends(home, { executableAvailable: () => true });
  assert.ok(backends.length >= 1);
  assert.equal(backends[0].provider, 'deepseek');
  assert.equal(backends[0].name, 'cheap-code:deepseek');
});

test('codex-fallback: cheap-code:deepseek が provider-cooldown 中（http_402）なら候補から外す', () => {
  // deepseek は HTTP 402 Insufficient Balance の恒久課金切れ状態。provider-cooldown.json に
  // billing provider(openrouter) の cooldown があるときは cheap-code:deepseek を候補に入れない。
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codexdo-deepseek-cooldown-'));
  const claude = path.join(home, '.claude'); fs.mkdirSync(claude, { recursive: true });
  fs.writeFileSync(path.join(claude, 'openrouter.env'), 'OPENROUTER_API_KEY=ds-test\n', 'utf8');
  fs.writeFileSync(path.join(claude, 'gemini.env'), 'GEMINI_API_KEY=sk-gemini-1\n', 'utf8');
  fs.writeFileSync(path.join(claude, 'provider-cooldown.json'), JSON.stringify({ openrouter: { until: Date.now() + 24 * 60 * 60 * 1000, reason: 'http_402', at: new Date().toISOString() } }));
  const backends = resolveFallbackBackends(home, { executableAvailable: () => true });
  // openrouter が cooldown 中なので cheap-code:deepseek は除外される
  assert.equal(backends.some((b) => b.name === 'cheap-code:deepseek'), false, 'deepseek should be excluded when openrouter is in cooldown');
  // gemini-cli はキーがあるので残る
  assert.equal(backends.some((b) => b.name === 'gemini-cli'), true, 'gemini-cli should survive');
});

test('codex-fallback: Gemini の直 API が billing と判定済みなら gemini-cli を候補から外す', () => {
  const home = makeHomeWithEnv({
    'gemini.env': 'GEMINI_API_KEY=sk-gemini-1\n',
    'openrouter.env': 'OPENROUTER_API_KEY=sk-or-1\n'
  });
  const claude = path.join(home, '.claude');
  fs.writeFileSync(path.join(claude, 'lane-health.json'), JSON.stringify({ lanes: { gemini: { alive: false, reason: 'billing', via: 'openrouter' }, openrouter: { alive: true } } }));
  assert.equal(isProviderBillingBlocked(home, 'gemini'), true);
  assert.deepEqual(resolveFallbackBackends(home, { executableAvailable: () => true }).map((b) => b.name), ['cheap-code:deepseek']);
});

test('Gemini 402/前払い残高切れは枯渇として次候補へ進める', () => {
  const error = 'HTTP 402: Your prepayment credits are depleted';
  assert.equal(isBackendBillingFailure('', error), true);
  assert.equal(isBackendExhausted('', error), true);
  assert.deepEqual(shouldAdvanceToNextBackend({ status: 1, exhausted: isBackendExhausted('', error) }), { advance: true, outcome: 'exhausted' });
});

test('codex-fallback: glm 差し替えで deepseek と重複しても連鎖に同名 backend は1回だけ入る（timeout 済みの再投入で時間を捨てない）', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codexdo-dedupe-'));
  const claude = path.join(home, '.claude'); fs.mkdirSync(claude, { recursive: true });
  fs.writeFileSync(path.join(claude, 'zai.env'), 'ZAI_API_KEY=zai-test\n', 'utf8');
  fs.writeFileSync(path.join(claude, 'openrouter.env'), 'OPENROUTER_API_KEY=ds-test\n', 'utf8');
  fs.writeFileSync(path.join(claude, 'provider-cooldown.json'), JSON.stringify({ glm: { until: Date.now() + 5 * 60 * 60 * 1000, reason: 'usage_limit', at: new Date().toISOString() } }));
  const options = { executableAvailable: () => true };
  // 既定順（cheap-code:deepseek → cheap-code:glm → gemini-cli）で glm が cooldown 差し替えにより deepseek と重複しても1回だけ
  assert.deepEqual(resolveFallbackBackends(home, options).map((b) => b.name), ['cheap-code:deepseek']);
  fs.writeFileSync(path.join(claude, 'codex-fallback-order.json'), JSON.stringify(['cheap-code:deepseek', 'cheap-code:glm']));
  assert.deepEqual(resolveFallbackBackends(home, options).map((b) => b.name), ['cheap-code:deepseek']);
});

test('codex-fallback: クールダウン無しなら glm を維持する', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codexdo-normal-'));
  const claude = path.join(home, '.claude'); fs.mkdirSync(claude, { recursive: true });
  fs.writeFileSync(path.join(claude, 'zai.env'), 'ZAI_API_KEY=zai-test\n', 'utf8');
  fs.writeFileSync(path.join(claude, 'openrouter.env'), 'OPENROUTER_API_KEY=ds-test\n', 'utf8');
  fs.writeFileSync(path.join(claude, 'codex-fallback-order.json'), JSON.stringify(['cheap-code:glm']));
  const backends = resolveFallbackBackends(home, { executableAvailable: () => true });
  assert.equal(backends[0].provider, 'glm');
  assert.equal(backends[0].name, 'cheap-code:glm');
});

test('wslCodexLaunchPlan: 起動確認成功ならそのまま WSL codex を使う', () => {
  assert.equal(wslCodexLaunchPlan({ distroFound: true, codexPresent: true, versionOk: true, installAttempted: false, retried: false }), 'wsl');
});

test('wslCodexLaunchPlan: codex が在るのに --version だけ失敗したら再インストールでなく再試行する(2026-09-08 out=0 空出力の根本原因)', () => {
  // 旧実装は --version 失敗を「codex が無い」と誤認し npm i -g(非root の WSL では EACCES で必ず失敗)へ
  // 進み、22秒を消費した末にネイティブ(非git では trust エラーで空出力・即終了)へ落ちて out=0 行を残した。
  assert.equal(wslCodexLaunchPlan({ distroFound: true, codexPresent: true, versionOk: false, installAttempted: false, retried: false }), 'retry');
  // 再試行も失敗したら、再インストールや暗黙のネイティブ移行はせず中断する。
  assert.equal(wslCodexLaunchPlan({ distroFound: true, codexPresent: true, versionOk: false, installAttempted: false, retried: true }), 'abort');
});

test('wslCodexLaunchPlan: 本当に codex が無いときだけ1回インストールし、それも失敗なら中断する', () => {
  assert.equal(wslCodexLaunchPlan({ distroFound: true, codexPresent: false, versionOk: false, installAttempted: false, retried: false }), 'install');
  assert.equal(wslCodexLaunchPlan({ distroFound: true, codexPresent: false, versionOk: false, installAttempted: true, retried: false }), 'abort');
});

test('wslCodexLaunchPlan: ディストリが見つからなければ中断する', () => {
  assert.equal(wslCodexLaunchPlan({ distroFound: false, codexPresent: false, versionOk: false, installAttempted: false, retried: false }), 'abort');
  // distro が無いのに codex だけ在る、という矛盾した入力でも 'retry'(=再試行)へ進めない。
  assert.equal(wslCodexLaunchPlan({ distroFound: false, codexPresent: true, versionOk: false, installAttempted: false, retried: false }), 'abort');
});

test('wslCodexLaunchPlan: ネイティブが解決できるときネイティブへ移行する', () => {
  assert.equal(wslCodexLaunchPlan({ distroFound: false, codexPresent: false, versionOk: false, installAttempted: false, retried: false, nativeAvailable: true }), 'native');
  assert.equal(wslCodexLaunchPlan({ distroFound: true, codexPresent: true, versionOk: false, installAttempted: false, retried: true, nativeAvailable: true }), 'native');
  assert.equal(wslCodexLaunchPlan({ distroFound: true, codexPresent: false, versionOk: false, installAttempted: true, retried: false, nativeAvailable: true }), 'native');
});

test('parseWslDistros: WSL1 だけの出力からは all にのみ名前が入り、wsl2 は空になる', () => {
  const wsl1Only = '  NAME      STATE           VERSION\n* Ubuntu    Stopped         1\n';
  const result = parseWslDistros(wsl1Only);
  assert.deepEqual(result, { all: ['Ubuntu'], wsl2: [] });
});

test('parseWslDistros: WSL1 と WSL2 が混在する出力からは wsl2 に WSL2 の名前だけが入る', () => {
  const mixed = '  NAME      STATE           VERSION\n* Ubuntu    Stopped         1\n  Debian    Running         2\n';
  const result = parseWslDistros(mixed);
  assert.deepEqual(result.all, ['Ubuntu', 'Debian']);
  assert.deepEqual(result.wsl2, ['Debian']);
});

test('parseWslDistros: UTF-16 由来の NUL 文字とヘッダ行が混ざっていても壊れない', () => {
  const withNul = '  NAME\0      STATE\0           VERSION\0\n* Ubuntu\0    Stopped\0         1\0\n';
  const result = parseWslDistros(withNul);
  assert.deepEqual(result, { all: ['Ubuntu'], wsl2: [] });
});

test('WSL codex のプローブはコールドスタートを待てる', () => {
  assert.ok(WSL_PROBE_TIMEOUT_MS >= 60000);
});

// WSL 経路の中断は win32 でしか通らないため、他OSでは明示的に skip する
// （CI は Linux。ここを skip しても Windows 実機での回帰は検出できる）。
test('WSL が使えず中断するときも台帳に launched:false の1行を残す', { skip: process.platform !== 'win32' }, (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codexdo-wslabort-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const result = run(['--no-fallback', '--cwd', home, '--model', 'sol', '説明して'], {
    home,
    env: { CODEX_DO_WSL_PROBE: 'absent', CODEX_DO_NATIVE_PROBE: 'absent' },
  });
  assert.equal(result.status, 3, result.stderr);
  const ledger = path.join(home, '.claude', 'executor-usage.jsonl');
  assert.ok(fs.existsSync(ledger), '中断経路でも台帳に行が残ること（無音故障の回帰）');
  const rows = fs.readFileSync(ledger, 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].provider, 'codex');
  assert.equal(rows[0].out, 0);
  assert.equal(rows[0].status, 'error');
  assert.equal(rows[0].exitCode, 3);
  assert.equal(rows[0].launched, false);
});

// 2026-09-19 実測: この PC は `wsl -l -q` が空で、起動失敗のまま process.exit(3) していたため
// codex-do 本来のフォールバック連鎖へ到達せず委譲が毎回死んでいた（台帳に launched:false が残り続けた）。
test('WSL ディストリが無くても代替バックエンドがあるなら起動失敗で死なず委譲を続ける', { skip: process.platform !== 'win32' }, (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codexdo-wslfallback-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const result = run(['--cwd', home, '--model', 'sol', '説明して'], {
    home,
    env: {
      CODEX_DO_WSL_PROBE: 'absent',
      CODEX_DO_NATIVE_PROBE: 'absent',
      CODEX_DO_MOCK_RESULTS: JSON.stringify([{ status: 0, output: 'done', stderr: '' }]),
      GEMINI_API_KEY: '',
      OPENROUTER_API_KEY: 'sk-test'
    },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /executor=fallback:cheap-code:deepseek/);
  const rows = fs.readFileSync(path.join(home, '.claude', 'executor-usage.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  const codexRow = rows.find((item) => item.provider === 'codex');
  assert.ok(codexRow, '起動失敗は台帳に残すこと（無音故障の回帰）');
  assert.equal(codexRow.launched, false);
  assert.equal(codexRow.out, 0);
  assert.match(codexRow.stderrTail, /WSL ディストリが見つかりませんでした/);
  // WSL 不在は一過性でないので再試行しない（再試行の記録 attempts が 1 のまま）
  assert.equal(codexRow.attempts, 1);
});

test('起動に成功した行は launched:true で記録される', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codexdo-launched-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const result = run(['--force-native', '--cwd', home, '--model', 'sol', '説明して'], {
    home,
    env: { CODEX_DO_MOCK_RESULTS: JSON.stringify([{ status: 0, output: 'done', stderr: '' }]) },
  });
  assert.equal(result.status, 0, result.stderr);
  const rows = fs.readFileSync(path.join(home, '.claude', 'executor-usage.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rows[0].launched, true);
});

test('spawn エラーのメッセージを台帳の spawnError と stderrTail に残す', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codexdo-spawnerr-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  // child.on('error') 経路の模擬: status が数値で残らず、原因は error だけに載る(spawn codex ENOENT)。
  // 即時失敗は1回だけ再試行されるので mock は2件ぶん用意する。
  const spawnError = 'spawn codex ENOENT';
  const result = run(['--force-native', '--cwd', home, '--model', 'sol', '説明して'], {
    home,
    env: { CODEX_DO_MOCK_RESULTS: JSON.stringify([
      { status: null, error: spawnError },
      { status: null, error: spawnError },
    ]) },
  });
  assert.notEqual(result.status, 0);
  const rows = fs.readFileSync(path.join(home, '.claude', 'executor-usage.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].provider, 'codex');
  assert.equal(rows[0].launched, true);
  assert.equal(rows[0].status, 'error');
  assert.equal(rows[0].exitCode, null);
  assert.equal(rows[0].spawnError, spawnError);
  assert.equal(rows[0].stderrTail, spawnError);
});

const { decideCodexLane, buildCodexExecArgs, isInsideGitRepo, normalizeCodexModel, wslCodexArgs, detectChatGptAuth, probeChatGptAuth } = await import('./codex-do.mjs');
const ASTRA = 'gpt-6-astra', SOL = 'gpt-5.6-sol', MISTRAL = 'mistralai/mistral-medium-3-5', NEON = 'gemini-2.5-pro';
for (const [name, input, slug, reason] of [
  ['explicit model wins', { model: 'sol', lane: 'astra' }, SOL, 'explicit_model'],
  ['explicit Astra ignores cooldown', { model: ASTRA, astraCooldownMs: 1 }, ASTRA, 'explicit_model'],
  ['alias ignores cooldown', { model: 'astra', astraCooldownMs: 1 }, ASTRA, 'explicit_model'],
  ['unknown model passes through', { model: 'custom-model' }, 'custom-model', 'explicit_model'],
  ['astra lane', { lane: 'astra' }, ASTRA, 'lane_astra'],
  ['sol lane wins over header', { lane: 'sol', promptText: '<!-- lane: astra -->' }, SOL, 'lane_sol'],
  ['HTML Astra header wins over review', { promptText: '<!-- lane: astra -->', review: true }, ASTRA, 'header_astra'],
  ['text Astra header', { promptText: '# Task\nLane: astra' }, ASTRA, 'header_astra'],
  ['Sol header wins over timeout', { promptText: '<!-- lane: sol -->', timeoutSecs: 3000 }, SOL, 'header_sol'],
  ['line 40 included', { promptText: '\n'.repeat(39) + '<!-- lane: astra -->' }, ASTRA, 'header_astra'],
  ['line 41 excluded', { promptText: '\n'.repeat(40) + '<!-- lane: astra -->' }, SOL, 'default_sol'],
  ['inline Lane text excluded', { promptText: 'Example Lane: astra' }, SOL, 'default_sol'],
  ['review conserves quota', { review: true, timeoutSecs: 3000, promptText: 'E2E Playwright' }, SOL, 'review_sol'],
  ['long timeout boundary', { timeoutSecs: 2700 }, ASTRA, 'long_timeout'],
  ['short timeout boundary', { timeoutSecs: 2699 }, SOL, 'default_sol'],
  ['two keywords', { promptText: 'migration と根本原因' }, ASTRA, 'complex_task'],
  ['case insensitive keywords', { promptText: 'e2e PLAYWRIGHT' }, ASTRA, 'complex_task'],
  ['duplicate keyword counts once', { promptText: 'E2E e2e E2E' }, SOL, 'default_sol'],
  ['default Sol', {}, SOL, 'default_sol'],
  ['auto cooldown', { timeoutSecs: 2700, astraCooldownMs: 1 }, SOL, 'astra_cooldown:long_timeout'],
  ['astra lane cooldown', { lane: 'astra', astraCooldownMs: 1 }, SOL, 'astra_cooldown:lane_astra'],
  // ChatGPT アカウント認証では sol/astra が invalid_request_error(400) で拒否される(2026-09-21実測)ため、
  // auto かつ明示指定が無い時だけ既定モデル(slug undefined)へ倒す。
  ['chatgpt auth overrides default sol', { chatgptAuth: true }, undefined, 'chatgpt_auth_default:default_sol'],
  ['chatgpt auth respects explicit --model', { chatgptAuth: true, model: 'sol' }, SOL, 'explicit_model'],
  ['chatgpt auth respects explicit --lane', { chatgptAuth: true, lane: 'astra' }, ASTRA, 'lane_astra'],
  ['chatgpt auth false behaves like unset(apikey環境)', { chatgptAuth: false }, SOL, 'default_sol'],
  // null(プローブ失敗) + timeoutSecs: 2700 は effort=high 維持のため別テストで検証
  // T3 Code 3階層ルーティング
  ['cheap lane', { lane: 'cheap' }, MISTRAL, 'lane_cheap'],
  ['neon lane', { lane: 'neon' }, NEON, 'lane_neon'],
  ['HTML cheap header', { promptText: '<!-- lane: cheap -->' }, MISTRAL, 'header_cheap'],
  ['HTML neon header', { promptText: '<!-- lane: neon -->' }, NEON, 'header_neon'],
  ['auto cheap by extract keyword', { promptText: 'このPDFから仕様を抽出して' }, MISTRAL, 'auto_cheap'],
  ['auto cheap by classify keyword', { promptText: 'データを分類してタグ付け' }, MISTRAL, 'auto_cheap'],
  ['auto cheap by summarize keyword', { promptText: '内容を要約してください' }, MISTRAL, 'auto_cheap'],
  ['auto neon by plan keyword', { promptText: '全体の設計を計画して' }, NEON, 'auto_neon'],
  ['auto neon by analyze keyword', { promptText: '市場調査と分析レポート' }, NEON, 'auto_neon'],
  ['auto neon by architecture keyword', { promptText: 'アーキテクチャ全体を調査' }, NEON, 'auto_neon'],
  // 起票行の再現: ChatGPT 認証 + auto_neon キーワード → 既定モデル（sol/astra を選ばない）
  ['chatgpt auth overrides auto neon', { chatgptAuth: true, promptText: '市場調査と分析レポート' }, undefined, 'chatgpt_auth_default:auto_neon'],
  ['auto sol for implement (no cheap/neon keyword)', { promptText: 'このバグを修正して' }, SOL, 'default_sol'],
]) {
  test(`decideCodexLane: ${name}`, () => {
    assert.deepEqual(decideCodexLane(input), { slug, effort: slug === ASTRA ? 'high' : undefined, reason });
  });
}

test('decideCodexLane: chatgpt auth は astra 相当の選択でも effort=high は保つ(モデルだけ既定へ倒す)', () => {
  assert.deepEqual(
    decideCodexLane({ chatgptAuth: true, timeoutSecs: 2700 }),
    { slug: undefined, effort: 'high', reason: 'chatgpt_auth_default:long_timeout' },
  );
});

test('normalizeCodexModel: aliases and unknown slugs', () => {
  assert.equal(normalizeCodexModel('astra'), ASTRA);
  assert.equal(normalizeCodexModel('sol'), SOL);
  assert.equal(normalizeCodexModel('mistral'), MISTRAL);
  assert.equal(normalizeCodexModel('cheap'), MISTRAL);
  assert.equal(normalizeCodexModel('neon'), NEON);
  assert.equal(normalizeCodexModel('future-slug'), 'future-slug');
});

for (const [name, json, expected] of [
  ['null/空文字は null', null, null],
  ['壊れたJSONは null', '{not valid json', null],
  ['配列(objectでない)は null', '[1,2,3]', null],
  ['OPENAI_API_KEY があれば apikey(false)', JSON.stringify({ OPENAI_API_KEY: 'sk-x' }), false],
  ['api_key があれば apikey(false)', JSON.stringify({ api_key: 'sk-x' }), false],
  ['tokens.id_token があれば chatgpt(true)', JSON.stringify({ tokens: { id_token: 'x' } }), true],
  ['tokens.access_token だけでも chatgpt(true)', JSON.stringify({ tokens: { access_token: 'x' } }), true],
  ['tokens はあるが中身が空なら null', JSON.stringify({ tokens: {} }), null],
  ['どちらの目印も無ければ null', JSON.stringify({ other: 1 }), null],
  // auth_mode の明示がある場合、OPENAI_API_KEY より優先（2026-12-27 追記: 実測 auth.json の auth_mode
  // が chatgpt でも OPENAI_API_KEY: null なら従来コードでも true だったが、将来のエッジケース対策）。
  ['auth_mode=chatgpt なら tokens 無しでも true', JSON.stringify({ auth_mode: 'chatgpt' }), true],
  ['auth_mode=chatgpt + OPENAI_API_KEY でも true', JSON.stringify({ auth_mode: 'chatgpt', OPENAI_API_KEY: 'sk-x' }), true],
  ['auth_mode=chatgpt + api_key でも true', JSON.stringify({ auth_mode: 'chatgpt', api_key: 'sk-x' }), true],
  ['auth_mode=apikey なら tokens があっても false', JSON.stringify({ auth_mode: 'apikey', tokens: { id_token: 'x' } }), false],
  ['auth_mode=apikey + OPENAI_API_KEY で false', JSON.stringify({ auth_mode: 'apikey', OPENAI_API_KEY: 'sk-x' }), false],
  ['auth_mode=unknown なら従来の判定に委ねる(null)', JSON.stringify({ auth_mode: 'unknown', other: 1 }), null],
  ['auth_mode=unknown + tokens は従来どおり true', JSON.stringify({ auth_mode: 'unknown', tokens: { id_token: 'x' } }), true],
]) {
  test(`detectChatGptAuth: ${name}`, () => {
    assert.equal(detectChatGptAuth(json), expected);
  });
}

test('probeChatGptAuth: CODEX_DO_AUTH_MODE で実機を触らず上書きできる(WSL の無い CI 用)', () => {
  assert.equal(probeChatGptAuth({ env: { CODEX_DO_AUTH_MODE: 'chatgpt' } }), true);
  assert.equal(probeChatGptAuth({ env: { CODEX_DO_AUTH_MODE: 'apikey' } }), false);
  assert.equal(probeChatGptAuth({ env: { CODEX_DO_AUTH_MODE: 'unknown' } }), null);
});

test('probeChatGptAuth: native 経路は auth.json を注入したファイル読み取りで判定する', () => {
  const home = '/home/test';
  const read = (file) => {
    assert.equal(file, path.join(home, '.codex', 'auth.json'));
    return JSON.stringify({ tokens: { id_token: 'x' } });
  };
  assert.equal(probeChatGptAuth({ forceNative: true, platform: 'win32', env: {}, readFileImpl: read, homeDir: home }), true);
  assert.equal(probeChatGptAuth({ platform: 'linux', env: {}, readFileImpl: read, homeDir: home }), true);
});

test('probeChatGptAuth: 読めない・壊れている場合は null を返す(decideCodexLane が安全側へ倒す)', () => {
  const throwing = () => { throw new Error('ENOENT'); };
  assert.equal(probeChatGptAuth({ forceNative: true, platform: 'win32', env: {}, readFileImpl: throwing, homeDir: '/home/test' }), null);
});

test('probeChatGptAuth: Windows/WSL 経路は distro 一覧と auth.json 読取を spawnImpl に注入できる', () => {
  const spawnImpl = (cmd, args) => {
    assert.equal(cmd, 'wsl');
    // wsl -l -v の出力形式: '  NAME      STATE           VERSION\n* Ubuntu    Running         2\n'
    if (args[0] === '-l') return { status: 0, stdout: '  NAME      STATE           VERSION\n* Ubuntu    Running         2\n' };
    assert.deepEqual(args.slice(0, 2), ['-d', 'Ubuntu']);
    return { status: 0, stdout: JSON.stringify({ tokens: { id_token: 'x' } }) };
  };
  assert.equal(probeChatGptAuth({ platform: 'win32', forceNative: false, env: {}, spawnImpl }), true);
});

test('probeChatGptAuth: WSL 側の distro 一覧・cat が失敗し Windows 側も読めなければ null', () => {
  const throwing = () => { throw new Error('ENOENT'); };
  assert.equal(probeChatGptAuth({
    platform: 'win32', env: {}, spawnImpl: () => ({ status: 1, stdout: '' }),
    readFileImpl: throwing, homeDir: '/home/test',
  }), null, 'distro一覧が失敗＋Windows側も読めない');
  assert.equal(probeChatGptAuth({
    platform: 'win32', env: {},
    spawnImpl: (cmd, args) => args[0] === '-l' ? { status: 0, stdout: '' } : ({ status: 0, stdout: '' }),
    readFileImpl: throwing, homeDir: '/home/test',
  }), null, 'distroが1件も無い＋Windows側も読めない');
  assert.equal(probeChatGptAuth({
    platform: 'win32', env: {},
    spawnImpl: (cmd, args) => args[0] === '-l' ? { status: 0, stdout: 'Ubuntu\0\r\n\0' } : ({ status: 1, stdout: '' }),
    readFileImpl: throwing, homeDir: '/home/test',
  }), null, 'auth.json の cat が失敗＋Windows側も読めない');
});

test('probeChatGptAuth: WSL 一覧失敗でも Windows 側 auth.json が ChatGPT なら true を返す', () => {
  // 再現: WSL 不在の PC（HP）で probe が必ず null に落ちていた → Windows 側フォールバック
  assert.equal(probeChatGptAuth({
    platform: 'win32', env: {}, spawnImpl: () => ({ status: 1, stdout: '' }),
    readFileImpl: () => JSON.stringify({ tokens: { id_token: 'x' } }), homeDir: '/home/test',
  }), true, 'WSL一覧失敗＋Windows側chatgpt');
});

test('probeChatGptAuth: wsl2 distro 無しでも Windows 側 auth.json が ChatGPT なら true', () => {
  // HP の再現: wsl -l -v がヘルプ文言のみで distro 0件
  assert.equal(probeChatGptAuth({
    platform: 'win32', env: {},
    spawnImpl: (cmd, args) => args[0] === '-l' ? { status: 0, stdout: 'NAME      VERSION\n' } : ({ status: 1, stdout: '' }),
    readFileImpl: () => JSON.stringify({ tokens: { id_token: 'x' } }), homeDir: '/home/test',
  }), true, 'wsl2 distro無し＋Windows側chatgpt');
});

test('probeChatGptAuth: WSL cat 失敗でも Windows 側 auth.json が ChatGPT なら true', () => {
  assert.equal(probeChatGptAuth({
    platform: 'win32', env: {},
    spawnImpl: (cmd, args) => args[0] === '-l' ? { status: 0, stdout: '  NAME      STATE           VERSION\n* Ubuntu    Running         2\n' } : ({ status: 1, stdout: '' }),
    readFileImpl: () => JSON.stringify({ tokens: { id_token: 'x' } }), homeDir: '/home/test',
  }), true, 'WSL cat失敗＋Windows側chatgpt');
});

test('probeChatGptAuth: WSL 側が API キーでも Windows 側が ChatGPT なら true（アカウント乖離）', () => {
  // WSL 側 auth.json に OPENAI_API_KEY があるが、Windows 側は ChatGPT 認証
  const spawnImpl = (cmd, args) => {
    if (args[0] === '-l') return { status: 0, stdout: '  NAME      STATE           VERSION\n* Ubuntu    Running         2\n' };
    return { status: 0, stdout: JSON.stringify({ OPENAI_API_KEY: 'sk-old' }) };
  };
  assert.equal(probeChatGptAuth({
    platform: 'win32', env: {}, spawnImpl,
    readFileImpl: () => JSON.stringify({ tokens: { id_token: 'x' } }), homeDir: '/home/test',
  }), true, 'WSL apikey＋Windows側chatgpt');
});

test('probeChatGptAuth: WSL 側も Windows 側も API キーなら false', () => {
  const spawnImpl = (cmd, args) => {
    if (args[0] === '-l') return { status: 0, stdout: '  NAME      STATE           VERSION\n* Ubuntu    Running         2\n' };
    return { status: 0, stdout: JSON.stringify({ OPENAI_API_KEY: 'sk-wsl' }) };
  };
  assert.equal(probeChatGptAuth({
    platform: 'win32', env: {}, spawnImpl,
    readFileImpl: () => JSON.stringify({ api_key: 'sk-win' }), homeDir: '/home/test',
  }), false, 'WSL apikey＋Windows側apikey');
});

test('probeChatGptAuth: WSL 側が ChatGPT 確定なら Windows 側が読めなくても true', () => {
  const spawnImpl = (cmd, args) => {
    if (args[0] === '-l') return { status: 0, stdout: '  NAME      STATE           VERSION\n* Ubuntu    Running         2\n' };
    return { status: 0, stdout: JSON.stringify({ tokens: { id_token: 'x' } }) };
  };
  const throwing = () => { throw new Error('ENOENT'); };
  assert.equal(probeChatGptAuth({
    platform: 'win32', env: {}, spawnImpl,
    readFileImpl: throwing, homeDir: '/home/test',
  }), true, 'WSL chatgpt＋Windows側読取不可');
});

// detectChatGptAuth と decideCodexLane の判定照合: detectChatGptAuth の返り値が
// decideCodexLane に正しく反映されることを検証する（delegation-health の model_auth_mismatch 再発防止）。
test('decideCodexLane: detectChatGptAuth との判定照合 — true→slug undefined, false→通常選択, null→安全側', () => {
  // ChatGPT 認証 (detectChatGptAuth → true)
  const chatgptJson = JSON.stringify({ tokens: { id_token: 'x' } });
  assert.equal(detectChatGptAuth(chatgptJson), true);
  assert.deepEqual(decideCodexLane({ chatgptAuth: true }), { slug: undefined, effort: undefined, reason: 'chatgpt_auth_default:default_sol' });

  // API キー認証 (detectChatGptAuth → false)
  const apikeyJson = JSON.stringify({ api_key: 'sk-x' });
  assert.equal(detectChatGptAuth(apikeyJson), false);
  assert.deepEqual(decideCodexLane({ chatgptAuth: false }), { slug: SOL, effort: undefined, reason: 'default_sol' });

  // 判定不能 (detectChatGptAuth → null) → 安全側へ倒す
  const unknownJson = JSON.stringify({ other: 1 });
  assert.equal(detectChatGptAuth(unknownJson), null);
  assert.deepEqual(decideCodexLane({ chatgptAuth: null }), { slug: undefined, effort: undefined, reason: 'chatgpt_auth_default:default_sol' });
});

test('decideCodexLane: detectChatGptAuth auth_mode との判定照合 — auth_mode=chatgpt が OPENAI_API_KEY より優先', () => {
  // auth_mode=chatgpt + OPENAI_API_KEY のエッジケース: detectChatGptAuth が true を返し、
  // decideCodexLane が sol/astra を選ばないことを検証（2026-12-27 追記）。
  const edgeJson = JSON.stringify({ auth_mode: 'chatgpt', OPENAI_API_KEY: 'sk-x' });
  assert.equal(detectChatGptAuth(edgeJson), true, 'auth_mode=chatgpt が優先される');
  assert.deepEqual(decideCodexLane({ chatgptAuth: true }), { slug: undefined, effort: undefined, reason: 'chatgpt_auth_default:default_sol' });

  // auth_mode=apikey + tokens は false を返し sol を選ぶ（auth_mode が明示的ならそちらを信じる）
  const apikeyEdge = JSON.stringify({ auth_mode: 'apikey', tokens: { id_token: 'x' } });
  assert.equal(detectChatGptAuth(apikeyEdge), false, 'auth_mode=apikey が優先される');
  assert.deepEqual(decideCodexLane({ chatgptAuth: false }), { slug: SOL, effort: undefined, reason: 'default_sol' });
});

test('decideCodexLane: probe失敗(null)でも明示--modelは尊重される', () => {
  // --model 指定時は chatgptAuth に関わらず明示モデルを尊重（decideCodexLane の !model 条件で除外）
  assert.deepEqual(decideCodexLane({ chatgptAuth: null, model: 'sol' }), { slug: SOL, effort: undefined, reason: 'explicit_model' });
  assert.deepEqual(decideCodexLane({ chatgptAuth: null, lane: 'astra' }), { slug: ASTRA, effort: 'high', reason: 'lane_astra' });
});

test('decideCodexLane: probe失敗(null) + long timeout も安全側へ倒し effort=high は維持', () => {
  // 再現: WSL プローブが null を返し、かつ timeout が長い場合 → sol/astra を選ばず既定モデル
  assert.deepEqual(
    decideCodexLane({ chatgptAuth: null, timeoutSecs: 2700 }),
    { slug: undefined, effort: 'high', reason: 'chatgpt_auth_default:long_timeout' },
  );
});

test('decideCodexLane: probe失敗(null) + 複雑キーワードも安全側へ倒す', () => {
  // 再現: WSL プローブが null を返し、かつ指示に migration+refactor が含まれる場合
  assert.deepEqual(
    decideCodexLane({ chatgptAuth: null, promptText: 'migration と refactor' }),
    { slug: undefined, effort: 'high', reason: 'chatgpt_auth_default:complex_task' },
  );
});

test('decideCodexLane: chatgptAuth 未提供(undefined)は従来動作を維持', () => {
  // 従来のデフォルト動作: chatgptAuth が undefined のときは従来どおり sol/astra を選ぶ
  assert.deepEqual(decideCodexLane({}), { slug: SOL, effort: undefined, reason: 'default_sol' });
  assert.deepEqual(decideCodexLane({ timeoutSecs: 2700 }), { slug: ASTRA, effort: 'high', reason: 'long_timeout' });
  assert.deepEqual(decideCodexLane({ promptText: 'migration と 根本原因' }), { slug: ASTRA, effort: 'high', reason: 'complex_task' });
});

const expectedDisableArgs = [
  'browser_use', 'browser_use_external', 'browser_use_full_cdp_access',
  'computer_use', 'image_generation', 'in_app_browser', 'in_app_dictation',
  'sleep_tool', 'view_image',
].flatMap(feature => ['--disable', feature]);

test('buildCodexExecArgs: model, effort, sandbox and stdin without spaces', () => {
  const args = buildCodexExecArgs({ slug: ASTRA, effort: 'high' });
  assert.deepEqual(args, ['exec', '-m', ASTRA, '-c', 'model_reasoning_effort="high"', '-c', 'plugins={"makeloop@makeloop"={enabled=false}}', ...expectedDisableArgs, '-s', 'workspace-write', '-']);
  assert.ok(args.every((arg) => !/\s/.test(arg)));
  assert.deepEqual(buildCodexExecArgs({ slug: SOL, review: true }), ['exec', '-m', SOL, '-c', 'plugins={"makeloop@makeloop"={enabled=false}}', ...expectedDisableArgs, '-s', 'read-only', '-']);
});

// Fixtures may live below the checkout (custom TMPDIR); their parent repo is not part of this test.
function fixtureGitIo(root) {
  return { stat(file) {
    if (!file.startsWith(root + path.sep)) throw new Error('outside fixture');
    return fs.statSync(file);
  } };
}

test('isInsideGitRepo: cwd または祖先の実在する .git を検出する', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'codexdo-gitdir-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const nested = path.join(root, 'packages', 'app');
  fs.mkdirSync(nested, { recursive: true });
  // 2026-09-23 実測の再現: `.git` は在るが HEAD を持たない空殻。Windows の existsSync は true でも
  // git は "not a git repository" を返す(auto-session の起動ディレクトリ CLAUDE.md配布 がこの形)。
  // ここを repo と誤判定すると codex に --skip-git-repo-check が渡らず、exit 1 / 出力ゼロで死ぬ。
  fs.mkdirSync(path.join(root, '.git', 'info'), { recursive: true });
  assert.equal(fs.existsSync(path.join(root, '.git')), true);
  assert.equal(isInsideGitRepo(root, fixtureGitIo(root)), false);
  assert.equal(isInsideGitRepo(nested, fixtureGitIo(root)), false);
  // 誤判定しないので WSL 経路には skip フラグが入る(出力ゼロ即死の回避)
  const codexArgs = buildCodexExecArgs({ slug: SOL });
  assert.ok(wslCodexArgs({ distro: 'Ubuntu', cwd: root, codexArgs, inGitRepo: isInsideGitRepo(root, fixtureGitIo(root)) }).includes('--skip-git-repo-check'));
  // HEAD が生えた時点で初めてリポジトリとして扱う
  fs.writeFileSync(path.join(root, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  assert.equal(isInsideGitRepo(root, fixtureGitIo(root)), true);
  assert.equal(isInsideGitRepo(nested, fixtureGitIo(root)), true);
});

test('isInsideGitRepo: worktree の gitfile は指す先が実在するときだけリポジトリ', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'codexdo-gitfile-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const worktree = path.join(root, 'wt');
  fs.mkdirSync(worktree, { recursive: true });
  fs.writeFileSync(path.join(worktree, '.git'), `gitdir: ${path.join(root, 'missing')}\n`);
  assert.equal(isInsideGitRepo(worktree, fixtureGitIo(root)), false);
  fs.mkdirSync(path.join(root, 'real'));
  fs.writeFileSync(path.join(root, 'real', 'HEAD'), 'ref: refs/heads/main\n');
  fs.writeFileSync(path.join(worktree, '.git'), `gitdir: ${path.join(root, 'real')}\n`);
  assert.equal(isInsideGitRepo(worktree, fixtureGitIo(root)), true);
});

test('isInsideGitRepo: 祖先方向に .git が無ければ false', () => {
  assert.equal(isInsideGitRepo(path.resolve('/virtual/plain')), false);
  assert.equal(isInsideGitRepo(path.resolve('/elsewhere/deep/path')), false);
});

test('wslCodexArgs: 非リポジトリだけ stdin マーカー直前に skip フラグを入れる', () => {
  const cwd = '/work/task';
  const codexArgs = buildCodexExecArgs({ slug: SOL });
  assert.deepEqual(wslCodexArgs({ distro: 'Ubuntu', cwd, codexArgs, inGitRepo: false }),
    ['-d', 'Ubuntu', '--cd', cwd, '--', 'codex', 'exec', '-m', SOL, '-c', 'plugins={"makeloop@makeloop"={enabled=false}}', ...expectedDisableArgs, '-s', 'workspace-write', '--skip-git-repo-check', '-']);
  assert.deepEqual(wslCodexArgs({ distro: 'Ubuntu', cwd, codexArgs, inGitRepo: true }),
    ['-d', 'Ubuntu', '--cd', cwd, '--', 'codex', ...codexArgs]);
});

test('CLI validates routing options and dry-run reports model/effort', () => {
  for (const args of [['--effort', 'ultra'], ['--lane', 'invalid'], ['--model'], ['--effort'], ['--lane']]) {
    assert.equal(run(['--dry-run', '指示', ...args]).status, 2);
  }
  const result = run(['--dry-run', '--lane', 'astra', '--effort', 'max', '--no-escalate', '指示']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /executor=codex model=gpt-6-astra effort=max lane=lane_astra/);
  assert.doesNotMatch(result.stdout, /--lane|--effort|--no-escalate/);
});

test('CLI: ChatGPT アカウント認証では dry-run が sol/astra ではなく既定モデルを報告する', () => {
  // CODEX_DO_AUTH_MODE で実機の WSL/auth.json に触らず決定的に検証する。
  const chatgpt = run(['--dry-run', '指示'], { env: { CODEX_DO_AUTH_MODE: 'chatgpt' } });
  assert.equal(chatgpt.status, 0, chatgpt.stderr);
  assert.match(chatgpt.stdout, /executor=codex model=既定\(codexのデフォルト\) effort=default lane=chatgpt_auth_default:default_sol/);
  assert.match(chatgpt.stderr, /chatgpt_auth_default: ChatGPTアカウント認証のため sol\/astra を使わず codex 既定モデルで実行します/);

  // apikey では従来どおり sol が既定。unknown(プローブ失敗)は安全側へ倒す。
  const apikey = run(['--dry-run', '指示'], { env: { CODEX_DO_AUTH_MODE: 'apikey' } });
  assert.match(apikey.stdout, /executor=codex model=gpt-5\.6-sol effort=default lane=default_sol/);
  const unknown = run(['--dry-run', '指示'], { env: { CODEX_DO_AUTH_MODE: 'unknown' } });
  assert.match(unknown.stdout, /executor=codex model=既定\(codexのデフォルト\) effort=default lane=chatgpt_auth_default:default_sol/);

  // 明示 --model / --lane は ChatGPT 認証下でも尊重される(ユーザーの意図的な指定のため)。
  const explicitModel = run(['--dry-run', '--model', 'sol', '指示'], { env: { CODEX_DO_AUTH_MODE: 'chatgpt' } });
  assert.match(explicitModel.stdout, /executor=codex model=gpt-5\.6-sol effort=default lane=explicit_model/);
  const explicitLane = run(['--dry-run', '--lane', 'astra', '指示'], { env: { CODEX_DO_AUTH_MODE: 'chatgpt' } });
  assert.match(explicitLane.stdout, /executor=codex model=gpt-6-astra effort=high lane=lane_astra/);

  // auto_neon キーワードでも ChatGPT 認証下では既定モデルへ倒れる（起票行の再現）
  // 「調査して実装」は implement 分類（Codex 経路）かつ auto_neon キーワードを含む
  const neonText = run(['--dry-run', '調査して実装'], { env: { CODEX_DO_AUTH_MODE: 'chatgpt' } });
  assert.equal(neonText.status, 0, neonText.stderr);
  assert.match(neonText.stdout, /executor=codex model=既定\(codexのデフォルト\) effort=default lane=chatgpt_auth_default:auto_neon/);
  assert.match(neonText.stderr, /chatgpt_auth_default: ChatGPTアカウント認証のため sol\/astra を使わず codex 既定モデルで実行します/);
});

function runRouting(t, args, mocks, cooldown = null) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-routing-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const claude = path.join(home, '.claude');
  fs.mkdirSync(claude);
  if (cooldown) fs.writeFileSync(path.join(claude, 'provider-cooldown.json'), JSON.stringify(cooldown));
  fs.writeFileSync(path.join(claude, 'codex-fallback-order.json'), JSON.stringify(['cheap-code:deepseek']));
  const result = run(['--force-native', '--cwd', home, ...args], {
    home, env: { CODEX_DO_MOCK_RESULTS: JSON.stringify(mocks), OPENROUTER_API_KEY: 'test-key' },
  });
  const read = (name) => {
    try { return fs.readFileSync(path.join(claude, name), 'utf8'); } catch { return ''; }
  };
  return { ...result, ledger: read('executor-usage.jsonl').trim().split('\n').filter(Boolean).map(JSON.parse),
    cooldown: JSON.parse(read('provider-cooldown.json') || '{}'),
    history: read('codex-limit-history.jsonl').trim().split('\n').filter(Boolean).map(JSON.parse) };
}
const quotaResult = { status: 1, stderr: "ERROR: You've hit your usage limit. Try again in 2 hours" };

test('Astra quota retreats to Sol, writes isolated cooldown/history and both ledger rows', (t) => {
  const result = runRouting(t, ['--model', 'astra', '--no-fallback', '説明して'], [quotaResult, quotaResult, { output: 'done' }]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /astra usage limit → sol へ退避/);
  assert.deepEqual(result.ledger.map((r) => r.model), [`codex-cli/${ASTRA}`, `codex-cli/${SOL}`]);
  assert.ok(result.ledger.every((r) => r.escalated === false && r.lane));
  assert.ok(result.cooldown['codex-astra'].until > Date.now());
  assert.equal(result.cooldown.codex, undefined);
  assert.equal(result.history.length, 1);
  assert.equal(result.history[0].model, ASTRA);
  assert.equal(result.history[0].pattern, "You've hit your usage limit");
});

test('Astra and Sol quota proceed to cheap-code once', (t) => {
  const result = runRouting(t, ['--lane', 'astra', '説明して'], [quotaResult, quotaResult, quotaResult, quotaResult, { output: 'done' }]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /executor=fallback:cheap-code:deepseek/);
  assert.ok(result.cooldown.codex.until > Date.now());
  assert.equal(result.ledger.length, 3);
  assert.deepEqual(result.ledger.map((r) => [r.timedOut, r.status]), [[false, 'error'], [false, 'error'], [false, 'ok']]);
});

for (const [name, first, prompt] of [
  ['nonzero', { status: 9 }, '説明して'],
  ['timeout', { status: 124, timedOut: true }, '説明して'],
  ['empty diff', { output: 'done' }, '実装して'],
]) {
  test(`auto Sol escalates once on ${name}`, (t) => {
    const attempts = name === 'nonzero' ? [first, first, { output: 'done' }] : [first, { output: 'done' }];
    const result = runRouting(t, ['--no-fallback', prompt], attempts);
    assert.equal(result.status, name === 'empty diff' ? 1 : 0, result.stderr);
    assert.match(result.stdout, /sol 失敗 → astra へ昇格/);
    assert.deepEqual(result.ledger.map((r) => [r.model, r.escalated]), [[`codex-cli/${SOL}`, false], [`codex-cli/${ASTRA}`, true]]);
    assert.deepEqual(result.ledger.map((r) => [r.timedOut, r.status]), [[first.timedOut === true, first.timedOut || first.status === 124 ? 'timeout' : first.status ? 'error' : 'ok'], [false, 'ok']]);
  });
}

test('failed escalation goes to existing fallback without quota cooldown', (t) => {
  const result = runRouting(t, ['説明して'], [{ status: 9 }, { status: 9 }, { status: 9 }, { status: 9 }, { output: 'done' }]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /executor=fallback:cheap-code:deepseek/);
  assert.deepEqual(result.cooldown, {});
});

test('quota after escalation retreats without escalating again', (t) => {
  const result = runRouting(t, ['説明して'], [{ status: 9 }, { status: 9 }, quotaResult, quotaResult, { output: 'done' }]);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.ledger.map((r) => r.model), [`codex-cli/${SOL}`, `codex-cli/${ASTRA}`, `codex-cli/${SOL}`]);
});

for (const flags of [['--no-escalate'], ['--model', 'sol'], ['--lane', 'sol']]) {
  test(`escalation disabled by ${flags.join(' ')}`, (t) => {
    const result = runRouting(t, [...flags, '説明して'], [{ status: 9 }, { status: 9 }]);
    assert.equal(result.status, 9, result.stderr);
    assert.equal(result.ledger.length, 1);
  });
}

test('Astra cooldown downgrades and suppresses escalation but explicit model bypasses it', (t) => {
  const cooldown = { 'codex-astra': { until: Date.now() + 3600000 } };
  const result = runRouting(t, ['--lane', 'astra', '説明して'], [{ status: 9 }, { status: 9 }], cooldown);
  assert.equal(result.status, 9, result.stderr);
  assert.match(result.stderr, /astra_cooldown/);
  assert.equal(result.ledger[0].model, `codex-cli/${SOL}`);
  const automatic = runRouting(t, ['説明して'], [{ status: 9 }, { status: 9 }], cooldown);
  assert.equal(automatic.ledger.length, 1);
  const explicit = runRouting(t, ['--model', 'astra', '説明して'], [{ output: 'done' }], cooldown);
  assert.equal(explicit.ledger[0].model, `codex-cli/${ASTRA}`);
});

test('successful auto Sol does not escalate', (t) => {
  const result = runRouting(t, ['説明して'], [{ output: 'done' }]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.ledger.length, 1);
  assert.equal(result.ledger[0].model, `codex-cli/${SOL}`);
});

test('review is read-only even when an edit keyword occurs in the prompt', (t) => {
  const result = runRouting(t, ['--review', '実装をレビューして'], [{ output: 'implemented code reviewed' }]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.ledger.length, 1);
});

test('CLI header boundary counts leading blank lines', () => {
  const result = run(['--dry-run', '--prompt-file', writePrompt('\n'.repeat(40) + '<!-- lane: astra -->\n説明して')]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /model=gpt-5\.6-sol/);
});

test('native retry preserves stdin and passes model/effort as separate argv', { skip: process.platform === 'win32' }, (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-native-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const capture = path.join(home, 'capture.jsonl');
  const executable = path.join(home, 'codex');
  fs.writeFileSync(executable, `#!/usr/bin/env node
const fs = require('node:fs');
const input = fs.readFileSync(0, 'utf8');
fs.appendFileSync(process.env.CAPTURE, JSON.stringify({ args: process.argv.slice(2), input }) + '\\n');
if (process.argv.includes('gpt-6-astra')) { console.error("ERROR: You've hit your usage limit. Try again in 1 hour"); process.exit(1); }
console.log('done');
`, { mode: 0o755 });
  const instruction = '説明して: `literal` $(literal)\n次の行';
  const result = run(['--cwd', home, '--force-native', '--model', 'astra', '--prompt-file', writePrompt(instruction)], {
    home, env: { PATH: `${home}${path.delimiter}${process.env.PATH}`, CAPTURE: capture, CODEX_DO_MOCK_RESULTS: '' },
  });
  assert.equal(result.status, 0, result.stderr);
  const calls = fs.readFileSync(capture, 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(calls.length, 3);
  const expectedArgs = (options) => {
    const args = buildCodexExecArgs(options);
    if (!isInsideGitRepo(home)) args.splice(-1, 0, '--skip-git-repo-check');
    return args;
  };
  assert.deepEqual(calls[0].args, expectedArgs({ slug: ASTRA, effort: 'high' }));
  assert.deepEqual(calls[1].args, expectedArgs({ slug: ASTRA, effort: 'high' }));
  assert.deepEqual(calls[2].args, expectedArgs({ slug: SOL }));
  assert.equal(calls[0].input, calls[1].input);
  assert.equal(calls[1].input, calls[2].input);
  assert.ok(calls[0].input.endsWith(instruction));
  assert.ok(calls.every((call) => !call.args.some((arg) => arg.includes('literal'))));
});

// ---- 実行レーンの保留(A) / 無人割当(B) / 作業種別の振り分け(C) ----
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function futureLimitText(daysAhead = 2) {
  const d = new Date(Date.now() + daysAhead * 86400000);
  d.setHours(3, 12, 0, 0);
  return `ERROR: You've hit your usage limit. Upgrade to Pro, or try again at ${MONTHS_EN[d.getMonth()]} ${d.getDate()}th, ${d.getFullYear()} 3:12 AM.`;
}
const readLedger = (home) => fs.readFileSync(path.join(home, '.claude', 'executor-usage.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
const lastJson = (stdout) => JSON.parse(stdout.trim().split('\n').filter((l) => l.startsWith('{')).pop());
const tmpHome = (t, name) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), `${name}-`));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  return home;
};
const unattendedRow = (extra = {}) => JSON.stringify({ t: new Date().toISOString(), provider: 'codex', origin: 'unattended', status: 'ok', ...extra });

test('CLI: 正常完了時に読んだ本文で代替へ切り替えず、停止印も残さない', t => {
  const home = tmpHome(t, 'codex-quoted-limit');
  const output = '検証を完了しました。';
  const stderr = "exec\n   429\t**サンプル** 429/usage_limit は quota_wait\nYou've hit your usage limit.\ncodex\n" + output + '\ntokens used\n1,234';
  const result = run(['--force-native', '--cwd', home, '--model', 'sol', '内容を確認して'], {
    home, env: { CODEX_DO_MOCK_RESULTS: JSON.stringify([{ status: 0, output, stderr }]) },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout, /executor=fallback/);
  for (const file of ['codex-cooldown.json', 'provider-cooldown.json']) {
    assert.equal(fs.existsSync(path.join(home, '.claude', file)), false, file);
  }
});

test('A: 上限メッセージの stderr で codex-cooldown.json が書かれ、次回起動は Codex を呼ばず deferred(75) になる', (t) => {
  const home = tmpHome(t, 'codex-cooldown-gate');
  const first = run(['--force-native', '--cwd', home, '--no-fallback', '--model', 'sol', '新機能を実装して'], {
    home,
    env: { CODEX_DO_MOCK_RESULTS: JSON.stringify([{ status: 1, output: 'partial', stderr: futureLimitText(2) }]) },
  });
  assert.notEqual(first.status, 0);
  const cooldown = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'codex-cooldown.json'), 'utf8'));
  // 本文が示す再開時刻は約2日先だが、writer が 5 時間へ丸める。
  // 2026-10-11〜14 は週次リセットの 90.5 時間がそのまま入り、Codex 本体は健全なのに
  // 3 日間一度も再試行されなかった(丸めが無いと枠回復後も無音で死ぬ)。
  assert.equal(cooldown.reason, 'usage_limit:capped');
  assert.ok(Math.abs(cooldown.until - (Date.now() + 5 * 3600 * 1000)) < 60000, 'until は約5時間後');
  assert.ok(Math.abs(cooldown.t - Date.now()) < 60000);
  // 2回目はモックを渡さない。本物の Codex を起動しようとしたら deferred にならず失敗する。
  const second = run(['--force-native', '--cwd', home, '新機能を実装して'], { home });
  assert.equal(second.status, 75, second.stderr);
  const payload = lastJson(second.stdout);
  assert.equal(payload.status, 'deferred');
  assert.equal(payload.reason, 'codex_cooldown');
  assert.equal(payload.retryAt, cooldown.until);
  const row = readLedger(home).at(-1);
  assert.equal(row.status, 'deferred');
  assert.equal(row.launched, false);
});

test('A: cooldown 中でも代替バックエンドがあれば deferred にせず codex を起動しないままフォールバックへ回る', (t) => {
  const home = tmpHome(t, 'codex-cooldown-fallback');
  fs.writeFileSync(path.join(home, '.claude', 'codex-cooldown.json'), JSON.stringify({ until: Date.now() + 4 * 86400000, reason: 'usage_limit', t: Date.now() }));
  fs.writeFileSync(path.join(home, '.claude', 'codex-cooldown-recheck.json'), JSON.stringify({ at: Date.now() }));
  // モックは1件だけ。codex が起動されればこの1件を codex が消費してフォールバックが失敗する。
  const mock = JSON.stringify([{ status: 0, output: 'Qwen Code CLI has successfully completed.', stderr: '' }]);
  const result = run(['--force-native', '--cwd', home, '--kind', 'implement', '指示内容'], {
    home, env: { CODEX_DO_MOCK_RESULTS: mock, GEMINI_API_KEY: '', OPENROUTER_API_KEY: 'sk-test' },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /executor=fallback:cheap-code:deepseek \(理由: Codex usage limit クールダウン中\)/);
  assert.match(result.stderr, /codex_cooldown.*代替バックエンドへ回します/);
  assert.doesNotMatch(result.stderr, /保留: codex_cooldown/);
  assert.doesNotMatch(result.stdout, /"status":"deferred"/);
  // --no-fallback の明示があれば従来どおり保留(75)。
  const strict = run(['--force-native', '--cwd', home, '--kind', 'implement', '--no-fallback', '指示内容'], {
    home, env: { CODEX_DO_MOCK_RESULTS: mock, GEMINI_API_KEY: '', OPENROUTER_API_KEY: 'sk-test' },
  });
  assert.equal(strict.status, 75, strict.stderr);
  assert.equal(lastJson(strict.stdout).reason, 'codex_cooldown');
  // deferred 行に fallbackSkipped が記録されていることを確認
  const deferredRow = readLedger(home).at(-1);
  assert.equal(deferredRow.status, 'deferred');
  assert.equal(deferredRow.fallbackSkipped, 'no_fallback_flag');
});

test('A: 解析できない上限メッセージは24時間後を既定にしつつ writer が5時間へ丸める', (t) => {
  const home = tmpHome(t, 'codex-cooldown-24h');
  run(['--force-native', '--cwd', home, '--no-fallback', '--model', 'sol', '実装して'], {
    home,
    env: { CODEX_DO_MOCK_RESULTS: JSON.stringify([{ status: 1, output: 'partial', stderr: "ERROR: You've hit your usage limit. Please try again later." }]) },
  });
  const cooldown = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'codex-cooldown.json'), 'utf8'));
  assert.equal(cooldown.reason, 'usage_limit:capped');
  assert.ok(Math.abs(cooldown.until - (Date.now() + 5 * 3600 * 1000)) < 120000, '24時間既定も5時間へ丸める');
});

test('A: cooldown 中で代替バックエンドが無い場合、deferred 行に fallbackSkipped=no_backends が記録される', (t) => {
  const home = tmpHome(t, 'codex-cooldown-no-backends');
  fs.writeFileSync(path.join(home, '.claude', 'codex-cooldown.json'), JSON.stringify({ until: Date.now() + 4 * 86400000, reason: 'usage_limit', t: Date.now() }));
  // recheck を抑制する（cooldown が 5h を超えると recheck=true になり cooldown をバイパスするため）
  fs.writeFileSync(path.join(home, '.claude', 'codex-cooldown-recheck.json'), JSON.stringify({ at: Date.now() }));
  // API キーを設定しない → resolveFallbackBackends が空
  const result = run(['--force-native', '--cwd', home, '--kind', 'implement', '指示内容'], { home });
  assert.equal(result.status, 75, result.stderr);
  assert.equal(lastJson(result.stdout).reason, 'codex_cooldown');
  const deferredRow = readLedger(home).at(-1);
  assert.equal(deferredRow.status, 'deferred');
  assert.equal(deferredRow.fallbackSkipped, 'no_backends');
});

test('A: cooldown が過去なら通常どおり Codex を起動する', (t) => {
  const home = tmpHome(t, 'codex-cooldown-past');
  fs.writeFileSync(path.join(home, '.claude', 'codex-cooldown.json'), JSON.stringify({ until: Date.now() - 1000, reason: 'usage_limit', t: 1 }));
  const result = run(['--force-native', '--cwd', home, '--model', 'sol', '実装して'], { home, env: { CODEX_DO_MOCK_RESULTS: JSON.stringify([{ status: 0, output: 'done', writeFiles: { 'feature.txt': 'done' } }]) } });
  assert.equal(result.status, 0, result.stderr);
});

test('A: provider-limit-history で until が未来の glm は候補から外れ、deepseek へ差し替わる', (t) => {
  const home = tmpHome(t, 'codex-glm-history');
  fs.writeFileSync(path.join(home, '.claude', 'zai.env'), 'ZAI_API_KEY=z\n');
  fs.writeFileSync(path.join(home, '.claude', 'openrouter.env'), 'OPENROUTER_API_KEY=d\n');
  fs.writeFileSync(path.join(home, '.claude', 'codex-fallback-order.json'), JSON.stringify(['cheap-code:glm']));
  const history = path.join(home, '.claude', 'provider-limit-history.jsonl');
  fs.writeFileSync(history, `${JSON.stringify({ t: new Date().toISOString(), provider: 'glm', until: Date.now() + 3600000, reason: 'usage_limit' })}\n`);
  assert.deepEqual(resolveFallbackBackends(home, { executableAvailable: () => true }).map((b) => b.name), ['cheap-code:deepseek']);
  fs.appendFileSync(history, `${JSON.stringify({ t: new Date().toISOString(), provider: 'openrouter', until: Date.now() + 3600000, reason: 'usage_limit' })}\n`);
  assert.equal(resolveFallbackBackends(home, { executableAvailable: () => true }).some((b) => b.provider === 'deepseek' || b.provider === 'glm'), false);
});

test('B: 旧設定と旧日次上限を超える履歴があっても実行し、依頼元を記録する', (t) => {
  const home = tmpHome(t, 'codex-budget-under');
  fs.writeFileSync(path.join(home, '.claude', 'executor-budget.json'), JSON.stringify({ codex: { unattendedPerDay: 8 }, glm: { unattendedPerDay: 20 } }));
  fs.writeFileSync(path.join(home, '.claude', 'executor-usage.jsonl'), `${Array.from({ length: 9 }, () => unattendedRow()).join('\n')}\n`);
  const result = run(['--force-native', '--cwd', home, '--model', 'sol', '--origin', 'unattended', '実装して'], { home, env: { CODEX_DO_MOCK_RESULTS: JSON.stringify([{ status: 0, output: 'done', writeFiles: { 'feature.txt': 'done' } }]) } });
  assert.equal(result.status, 0, result.stderr);
  const row = readLedger(home).at(-1);
  assert.equal(row.executionOrigin, 'unattended');
  assert.ok(row.origin && row.originSource);
  assert.equal(row.provider, 'codex');
});

test('B: --budget で日次件数上限なしを表示し、Codex は起動しない', (t) => {
  const home = tmpHome(t, 'codex-budget-show');
  fs.writeFileSync(path.join(home, '.claude', 'executor-usage.jsonl'), `${[1, 2, 3].map(() => unattendedRow()).join('\n')}\n`);
  const result = run(['--budget'], { home });
  assert.equal(result.status, 0, result.stderr);
  const summary = JSON.parse(result.stdout.split('\n')[0]);
  assert.deepEqual(summary, { dailyLimit: null });
});

test('B: 不正な --origin / --kind は終了コード2', () => {
  assert.equal(run(['--origin', 'robot', '--dry-run', '実装して']).status, 2);
  assert.equal(run(['--kind', 'magic', '--dry-run', '実装して']).status, 2);
});

test('C: investigate は Codex を使わず llm-ask(gemini)の結果を返し、台帳に llm-ask として残る', (t) => {
  const home = tmpHome(t, 'codex-kind-llm');
  const result = run(['--force-native', '--cwd', home, '原因を調査してレポートにまとめて'], {
    home,
    env: { CODEX_DO_MOCK_RESULTS: JSON.stringify([{ status: 0, output: '調査結果: 原因は X' }]) },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /調査結果: 原因は X/);
  assert.match(result.stdout, /executor=llm-ask:gemini kind=investigate/);
  const row = readLedger(home).at(-1);
  assert.equal(row.provider, 'llm-ask');
  assert.equal(row.kind, 'investigate');
  const warning = '[codex-do] 注意: llm-ask 経路のためコマンドは実行していません。出力中の「実行結果」は検証されていません';
  const lines = result.stdout.trim().split(/\r?\n/);
  assert.equal(lines[0], warning);
  assert.equal(lines.at(-1), warning);
});

test('C: llm-ask は gemini → deepseek の順に失敗時フォールバックする', (t) => {
  const home = tmpHome(t, 'codex-kind-chain');
  const result = run(['--force-native', '--cwd', home, '--kind', 'summarize', 'この文書'], {
    home,
    env: { CODEX_DO_MOCK_RESULTS: JSON.stringify([{ status: 1, output: '', stderr: 'quota' }, { status: 0, output: '要約です' }]) },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /executor=llm-ask:deepseek kind=summarize/);
});

test('C: llm-ask が全滅しても Codex には落とさず失敗を返す', (t) => {
  const home = tmpHome(t, 'codex-kind-allfail');
  const bad = { status: 1, output: '', stderr: 'x' };
  // T3 Code で classify は mistral→gemini→deepseek→groq の4継続になるため、全滅を再現するには4件必要。
  const result = run(['--force-native', '--cwd', home, '--kind', 'classify', '分類して'], { home, env: { CODEX_DO_MOCK_RESULTS: JSON.stringify([bad, bad, bad, bad]) } });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /--kind implement/);
});

test('C: --kind implement / verify と、--model 明示は従来どおり Codex を使う', (t) => {
  const home = tmpHome(t, 'codex-kind-codex');
  const ok = { CODEX_DO_MOCK_RESULTS: JSON.stringify([{ status: 0, output: 'done' }]) };
  for (const extra of [['--kind', 'implement'], ['--kind', 'verify'], ['--model', 'sol']]) {
    const result = run(['--force-native', '--cwd', home, ...extra, '原因を調査して'], { home, env: ok });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /executor=codex/);
  }
});

test('C: --dry-run は kind と経路を表示する', () => {
  const result = run(['--dry-run', '--origin', 'unattended', 'この議事録を要約して']);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /kind=summarize origin=unattended route=llm-ask/);
});

test('C: 長い --prompt-file は自動判定せず implement(Codex)として扱う', () => {
  const file = writePrompt(`# 仕様\n${'調査 '.repeat(600)}\n完了条件: なし\n`);
  const result = run(['--dry-run', '--prompt-file', file]);
  assert.match(result.stdout, /kind=implement/);
});

// 2026-10-10 nishi-PC 実測: Codex CLI の上限文言は U+2019（’）付きで出る。ASCII の ' だけでは検出できず、
// クールダウンも代替バックエンドへの切替も起きずに同じ失敗を 3 回繰り返した。
test('detectQuotaLimit: U+2019 の引用符つき usage limit 文言を検出する', () => {
  const stderr = 'ERROR: You\u2019ve hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/codex/settings/usage to purchase more credits or try again at Oct 14th, 2026 9:53 PM.';
  const r = detectQuotaLimit('', stderr, 1, '');
  assert.equal(r.matched, true);
  assert.equal(r.pattern, "You've hit your usage limit");
});

test('killProcessTree は Windows でプロセス木ごと殺す（タイムアウトを実効させる）', () => {
  const calls = [];
  killProcessTree({ pid: 4242, kill: (sig) => calls.push(['kill', sig]) },
    { spawnImpl: (cmd, args) => calls.push([cmd, args]), platform: 'win32' });
  assert.deepEqual(calls, [['taskkill', ['/pid', '4242', '/T', '/F']]]);
});

// 2026-11-04 実測: sync taskkill の待ち（最大10秒）がイベントループを止め、締切後の猶予タイマーごと
// 後ろへずらして予算210秒の主経路が 226.786 秒まで伸びた。非同期 spawn で complete を待たない。
test('killProcessTree は taskkill の完了を待たない（締切後の猶予を食い潰さない）', () => {
  const calls = [];
  let unrefed = false;
  killProcessTree({ pid: 4242, kill: () => {} }, {
    platform: 'win32',
    spawnImpl: (cmd, args, options) => {
      calls.push({ cmd, args, options });
      return { unref: () => { unrefed = true; }, kill: () => {} };
    },
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.stdio, 'ignore');
  // spawnSync の timeout を渡す＝呼び出し側が完了までブロックする、という旧実装の印。
  assert.equal('timeout' in calls[0].options, false);
  assert.equal(unrefed, true, 'taskkill の子プロセスは unref して親の終了を待たせない');
});

test('killProcessTree は非 Windows で SIGKILL を送る', () => {
  const calls = [];
  killProcessTree({ pid: 4242, kill: (sig) => calls.push(['kill', sig]) },
    { spawnImpl: () => { throw new Error('windows 以外では spawn しない'); }, platform: 'linux' });
  assert.deepEqual(calls, [['kill', 'SIGKILL']]);
});

test('killProcessTree は pid が無ければ何もしない', () => {
  const calls = [];
  killProcessTree({ kill: () => calls.push('kill') },
    { spawnImpl: () => calls.push('spawn'), platform: 'win32' });
  assert.deepEqual(calls, []);
});

// WSL2 では taskkill /T /F だけでは VM 内の codex プロセスが残るため、
// killProcessTree は追加で wsl pkill と wsl --terminate を発行する。
test('killProcessTree は wslDistro 付きで taskkill + wsl pkill + wsl --terminate を発行する', () => {
  const calls = [];
  const unrefed = [];
  killProcessTree({ pid: 4242, kill: () => {} }, {
    platform: 'win32',
    wslDistro: 'Ubuntu',
    spawnImpl: (cmd, args, options) => {
      calls.push({ cmd, args });
      const result = { unref: () => { unrefed.push(cmd); }, kill: () => {} };
      return result;
    },
  });
  assert.ok(calls.some((c) => c.cmd === 'taskkill'), 'taskkill を発行する');
  assert.ok(calls.some((c) => c.cmd === 'wsl' && c.args[0] === '-d' && c.args[1] === 'Ubuntu' && c.args[2] === '--' && c.args[3] === 'pkill'), 'wsl pkill を発行する');
  assert.ok(calls.some((c) => c.cmd === 'wsl' && c.args[0] === '--terminate' && c.args[1] === 'Ubuntu'), 'wsl --terminate を発行する');
  assert.ok(unrefed.includes('taskkill'), 'taskkill は unref する');
  assert.ok(unrefed.includes('wsl'), 'wsl サブプロセスは unref する');
});

test('killProcessTree は wslDistro が無ければ taskkill だけで wsl 関連を発行しない', () => {
  const calls = [];
  killProcessTree({ pid: 4242, kill: () => {} }, {
    platform: 'win32',
    spawnImpl: (cmd, args) => { calls.push({ cmd, args }); return { unref: () => {}, kill: () => {} }; },
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, 'taskkill');
});

// 2026-12-15〜22 実測: 主経路 timer が unref だと WSL codex の timeout が budget+10〜55秒まで伸びた。
// このテストは timer.unref() が削除されたことをソースコードの静的分析で確認する。
test('main timeout timer は unref されていない（WSL での timeout 超過防止）', () => {
  const source = fs.readFileSync(tool, 'utf8');
  const lines = source.split('\n');
  const timerUnrefLines = [];
  for (let i = 0; i < lines.length; i++) {
    // timer.unref?.() または timer.unref() を探す。stallTimer / firstOutputTimer は対象外。
    if (/^[ \t]*timer\.unref\b/.test(lines[i])) {
      timerUnrefLines.push({ line: i + 1, text: lines[i].trim() });
    }
  }
  assert.equal(timerUnrefLines.length, 0,
    `main timeout timer が unref されている: ${JSON.stringify(timerUnrefLines)}`);
  // forceTimer が unref されていないことも確認（既に修正済みだが二重の安全策）。
  const forceTimerUnrefLines = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^[ \t]*forceTimer\.unref\b/.test(lines[i])) {
      forceTimerUnrefLines.push({ line: i + 1, text: lines[i].trim() });
    }
  }
  assert.equal(forceTimerUnrefLines.length, 0,
    `forceTimer が unref されている: ${JSON.stringify(forceTimerUnrefLines)}`);
});

test('WSL 不在はネイティブ既定、require-wsl は中断、allow-native は no-op', async () => {
  assert.equal(wslCodexLaunchPlan({distroFound:false,nativeAvailable:true}), 'native');
  assert.equal(wslCodexLaunchPlan({distroFound:false,nativeAvailable:true,requireWsl:true}), 'abort');
  assert.equal(wslCodexLaunchPlan({distroFound:false,allowNative:true}), 'abort');
  const {nativeSandboxMode, applyNativeSandbox, resolveNativeCodex, recordLaneMode} = await import('./codex-do.mjs');
  assert.equal(nativeSandboxMode(), 'danger-full-access');
  assert.equal(nativeSandboxMode({review:true}), 'read-only');
  assert.deepEqual(applyNativeSandbox(['exec','-s','workspace-write','-']), ['exec','-s','danger-full-access','-']);
  assert.equal(resolveNativeCodex({platform:'win32',env:{APPDATA:'C:/fixture'},existsImpl:()=>true}).prefixArgs.length,1);
  const h=fs.mkdtempSync(path.join(os.tmpdir(),'lane-mode-'));
  try {recordLaneMode('native','danger-full-access',{home:h});const m=JSON.parse(fs.readFileSync(path.join(h,'.claude/lane-mode.json'),'utf8'));assert.equal(m.codex.mode,'native');assert.ok(Date.parse(m.codex.verifiedAt));} finally {fs.rmSync(h,{recursive:true,force:true});}
});

test('buildUsageRow は timeoutSecs と chain[].budgetSecs を台帳へ残す', () => {
  const now = new Date('2026-10-22T00:00:00Z');
  const row = buildUsageRow({
    result: { status: 124, timedOut: true, outputChars: 0, stderr: '' },
    model: 'codex-cli/gpt-5.6-sol', seconds: 1800.28, provider: 'codex',
    timeoutSecs: 1800, lane: 'default_sol', promptChars: 400, origin: 'interactive', kind: 'implement', cwd: 'C:/repo', now,
  });
  assert.equal(row.timeoutSecs, 1800);
  assert.equal(row.secs, 1800.28);
  assert.equal(row.lane, 'default_sol');
  assert.equal(row.in, 100);

  const chained = buildUsageRow({
    result: { status: 124, timedOut: true, outputChars: 0, stderr: '' }, model: 'x',
    seconds: 950, timeoutSecs: 1800, now,
    chain: [{ backend: 'gemini-cli', outcome: 'timeout', secs: 950, budgetSecs: 900 }],
  });
  assert.deepEqual(chained.chain.map((a) => a.budgetSecs), [900]);
  assert.equal(chained.timeoutSecs, 1800);
});

test('buildUsageRow は timeoutSecs が無ければ行に生やさない（旧形式との互換）', () => {
  const row = buildUsageRow({ result: { status: 0, outputChars: 4 }, model: 'm', seconds: 1, now: new Date('2026-10-22T00:00:00Z') });
  assert.equal('timeoutSecs' in row, false);
  assert.equal(row.status, 'ok');
});
test('buildUsageRow は ORGIAST_JOB 相当のjobを台帳へ残す', () => {
  const row = buildUsageRow({ result: { status: 0, outputChars: 4 }, model: 'm', seconds: 1, job: 'messenger-watch:watch-dm' });
  assert.equal(row.job, 'messenger-watch:watch-dm');
});
test('buildUsageRow は hook 由来の order を via とともに台帳へ残す', () => {
  process.env.ORDER_VIA_HOOK = '1';
  try {
    const row = buildUsageRow({ result: { status: 0, outputChars: 4 }, model: 'm', seconds: 1, order: 'order-123' });
    assert.equal(row.order, 'order-123');
    assert.equal(row.via, 'hook');
  } finally {
    delete process.env.ORDER_VIA_HOOK;
  }
});

// 2026-10-23 実測: gemini が拒否を3回出して以後無音のまま600秒 timeout になった（打ち切り未発火3件）。
// chunk 到着時だけの判定では再評価されないため、周期タイマーで無音停滞も打ち切る。
function fakeGeminiEnv(body) {
  const dir = workDir();
  fs.writeFileSync(path.join(dir, 'fake-gemini.mjs'), body, 'utf8');
  if (process.platform === 'win32') {
    fs.writeFileSync(path.join(dir, 'gemini.CMD'), '@echo off\r\nnode "%~dp0fake-gemini.mjs" %*\r\n', 'utf8');
  } else {
    fs.writeFileSync(path.join(dir, 'gemini'), `#!/bin/sh\nexec node "${path.join(dir, 'fake-gemini.mjs')}" "$@"\n`, { mode: 0o755 });
  }
  const pathKey = Object.keys(process.env).find((key) => key.toUpperCase() === 'PATH') || 'PATH';
  return { PATH: `${dir}${path.delimiter}${process.env[pathKey] || ''}` };
}

function runFakeGemini(body, extraEnv = {}, timeoutSecs = 60) {
  const mockResults = [
    { status: 1, output: "You've hit your usage limit. Please try again later.", stderr: '' },
    { real: true },
    { status: 0, output: 'DeepSeek edited the files.', stderr: '' }
  ];
  // 2026-10-29: 既定のフォールバック順が「cheap-code 先頭」に変わったため、このテストが検証したい
  // 「gemini のポリシー停滞打ち切り」を gemini が最初に試される順序で再現する。
  const home = workDir();
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'codex-fallback-order.json'), JSON.stringify(['gemini-cli', 'cheap-code:deepseek']), 'utf8');
  const started = Date.now();
  const result = run(['--force-native', '--cwd', workDir(), '--timeout', String(timeoutSecs), '指示内容'], {
    home,
    env: {
      ...fakeGeminiEnv(body),
      CODEX_DO_MOCK_RESULTS: JSON.stringify(mockResults),
      GEMINI_API_KEY: 'gemini-test',
      OPENROUTER_API_KEY: 'deepseek-test',
      CODEX_DO_POLICY_STALL_MIN_ELAPSED_SECS: '1',
      CODEX_DO_POLICY_STALL_CHECK_MS: '200',
      ...extraEnv
    }
  });
  return { result, home, elapsedSecs: (Date.now() - started) / 1000 };
}

const DENY = 'Error executing tool run_shell_command: Tool execution denied by policy.\n';
const silentAfter = (stderrText, stdoutText = '') =>
  `process.stdout.write(${JSON.stringify(stdoutText)}); process.stderr.write(${JSON.stringify(stderrText)}); setInterval(() => {}, 1000);`;

// 2026-10-28 実測: 予算600秒の gemini-cli 試行が 1044 秒。親が終わった後に孫が pipe を握り続けると
// taskkill /T の木から外れ 'close' が来ず、timeout が実効しなかった。猶予後は close を待たず打ち切る。
test('timeout 後に孫プロセスが pipe を握り続けても猶予後に打ち切り次のバックエンドへ進む', () => {
  const { result, elapsedSecs } = runFakeGemini(
    // 孫の cwd は作業ディレクトリ外にする（Windows で孫が cwd を握ると after の rmSync が EPERM になる）
    `import { spawn } from 'node:child_process';\nimport os from 'node:os';\nspawn(process.execPath, ['-e', 'setTimeout(()=>{},15000)'], { stdio: 'inherit', detached: true, cwd: os.tmpdir() }).unref();\nprocess.exit(0);`,
    { CODEX_DO_GEMINI_TIMEOUT_SECS: '2', CODEX_DO_TIMEOUT_KILL_GRACE_MS: '1000' }
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /executor=fallback:cheap-code:deepseek/);
  assert.ok(elapsedSecs < 10, `孫が pipe を握ると timeout が実効せず ${elapsedSecs} 秒かかった`);
});

// 2026-11-04: timeout_waste_exceeds_cap の証拠は「予算210秒の主経路が 226.786 秒」だった。
// kill が同期だと締切+taskkill待ち+猶予まで伸びるので、台帳の試行秒数が予算+猶予に収まることを固定する。
test('timeout 行の試行秒数は予算+kill猶予に収まる（kill で締切が伸びない）', () => {
  const { result, home: ledgerHome } = runFakeGemini(
    silentAfter(''), { CODEX_DO_GEMINI_TIMEOUT_SECS: '2', CODEX_DO_TIMEOUT_KILL_GRACE_MS: '1000' }
  );
  assert.equal(result.status, 0, result.stderr);
  const ledger = fs.readFileSync(path.join(ledgerHome, '.claude', 'executor-usage.jsonl'), 'utf8')
    .split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
  const timedOut = ledger.flatMap((row) => (row.chain || []).filter((a) => a.outcome === 'timeout'));
  assert.ok(timedOut.length >= 1, 'gemini 試行が timeout として台帳に残る');
  for (const attempt of timedOut) {
    const allowed = attempt.budgetSecs + 1 + 2; // 予算 + kill猶予(1秒) + 起動/計測の揺れ(2秒)
    assert.ok(attempt.secs <= allowed,
      `${attempt.backend} が予算${attempt.budgetSecs}秒+猶予1秒を超えて ${attempt.secs} 秒記録された`);
  }
});

// 2026-12-15〜22 実測: 主経路 codex-cli/gpt-5.6-sol が timeoutSecs+10〜55秒まで伸びた。
// forceTimer を ref にすることで、kill 後に孫が pipe を握っていても予算+猶予内で打ち切る。
test('primary path timeout は予算+kill猶予+許容に収まる（forceTimer ref 版）', () => {
  const dir = workDir();
  // 非 Git の一時ディレクトリで、実機の git 等の起動時間を計測に混ぜない。
  // Windows の taskkill は実物を使い、Path / PATH の重複も避ける。
  const pathKey = Object.keys(process.env).find(key => key.toUpperCase() === 'PATH') || 'PATH';
  let testPath;
  if (process.platform === 'win32') {
    testPath = path.join(process.env.SystemRoot, 'System32');
    // resolveNativeCodex が APPDATA/npm/node_modules/@openai/codex/bin/codex.js を探すため、
    // そのパスに無出力で生き続ける fake codex を置く。
    const codexJsDir = path.join(dir, 'npm', 'node_modules', '@openai', 'codex', 'bin');
    fs.mkdirSync(codexJsDir, { recursive: true });
    fs.writeFileSync(path.join(codexJsDir, 'codex.js'), 'setInterval(() => {}, 1000);', 'utf8');
  } else {
    // Linux: resolveNativeCodex は { command: 'codex', prefixArgs: [] } を返すので、
    // PATH に無出力で生き続ける fake codex を置く。
    const binDir = path.join(dir, 'bin');
    fs.mkdirSync(binDir, { recursive: true });
    fs.writeFileSync(path.join(binDir, 'codex'), '#!/bin/sh\n/bin/sleep 10\n', { mode: 0o755 });
    testPath = binDir;
  }
  const timeoutSecs = 3;
  const graceMs = 1000;
  const home = workDir();
  const started = Date.now();
  const result = spawnSync(process.execPath, [tool, '--force-native', '--cwd', workDir(), '--timeout', String(timeoutSecs), '--no-fallback', '--lane', 'sol', '指示内容'], {
    encoding: 'utf8',
    cwd: home,
    timeout: 20000,
    env: {
      ...process.env,
      ORGIAST_HOME: home,
      APPDATA: dir,
      [pathKey]: testPath,
      CODEX_DO_NATIVE_PROBE: 'present',
      CODEX_DO_TIMEOUT_KILL_GRACE_MS: String(graceMs),
      CODEX_DO_AUTH_MODE: 'apikey',
      CODEX_DO_WSL_PROBE: 'absent',
      CODEX_DO_CHEAP_FIRST: '0',
      CODEX_DO_SKIP_CURSOR_AGENT: '1',
      CURSOR_API_KEY: '',
      CODEX_DO_NO_AUTOINSTALL: '1',
    },
  });
  const elapsed = (Date.now() - started) / 1000;
  const allowed = timeoutSecs + (graceMs / 1000) + 2; // timeout + grace(1s) + jitter(2s)
  assert.equal(result.status, 124,
    `codex が timeout しなかった: status=${result.status}, stderr=${(result.stderr || '').slice(-200)}`);
  assert.ok(elapsed < allowed,
    `timeout が ${elapsed} 秒かかり、許容 ${allowed} 秒を超えた: ${result.stderr}`);
});

test('gemini が拒否3回の後に無音で停滞しても周期判定で打ち切り次のバックエンドへ進む', () => {
  const { result, elapsedSecs } = runFakeGemini(silentAfter(DENY.repeat(3)));
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /ポリシー拒否が続き/);
  assert.match(result.stdout, /executor=fallback:cheap-code:deepseek/);
  assert.ok(elapsedSecs < 50, `無音停滞が打ち切られず ${elapsedSecs} 秒かかった`);
});

// 2026-11-02 実測: 予算300秒 = 停滞判定の閾値秒だと締切タイマーが先に発火し outcome=timeout になっていた。
test('予算が停滞判定の閾値秒以下でも、締切時に拒否3回・低出力なら blocked として次へ進む', () => {
  const { result, home } = runFakeGemini(
    silentAfter(DENY.repeat(3)),
    { CODEX_DO_GEMINI_TIMEOUT_SECS: '3', CODEX_DO_POLICY_STALL_MIN_ELAPSED_SECS: '3', CODEX_DO_POLICY_STALL_CHECK_MS: '600000' }
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /executor=fallback:cheap-code:deepseek/);
  assert.match(result.stderr, /ポリシー拒否で停滞しているため/);
  // 実 chain の台帳に残る実測値まで固定する。outcome が timeout のままだと
  // delegation-health の policy_stall_not_aborted が再発する（2026-11-02 実測の再現条件）。
  const ledger = fs.readFileSync(path.join(home, '.claude', 'executor-usage.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  const gemini = ledger.at(-1).chain.find((a) => a.backend === 'gemini-cli');
  assert.equal(gemini.outcome, 'blocked');
  assert.ok(gemini.policyDenials >= 3, `拒否回数が台帳に残る: ${gemini.policyDenials}`);
  assert.equal(gemini.outChars, 0);
  assert.ok(gemini.budgetSecs <= 3, `打ち切った試行の予算: ${gemini.budgetSecs}`);
});

test('deepseek は 402/401/403 の恒久 API エラーを即時打ち切り対象にする', () => {
  assert.equal(isBackendBillingFailure('', 'HTTP 402 Payment Required: Insufficient Balance'), true);
  assert.equal(isBackendBillingFailure('', 'HTTP status 401 Unauthorized: invalid API key'), true);
  assert.equal(isBackendBillingFailure('', 'HTTP 403 Forbidden'), true);
  assert.deepEqual(shouldAdvanceToNextBackend({ status: 3, aborted: true }), { advance: true, outcome: 'blocked' });
});

test('isBackendBillingFailure は output の生成本文（403 Forbidden）を billing と誤判定しない', () => {
  // output に「403 Forbidden を返すようにしました」のような生成本文があっても
  // stderr が空なら false を返す。HTTP ステータス行（isHttpStatusCodeLine）経由では
  // 「403」に HTTP/status/error 文脈が無いためマッチしない。
  assert.equal(isBackendBillingFailure('403 Forbidden を返すようにしました', ''), false);
  assert.equal(isBackendBillingFailure('if (!authorized) throw new Error(\'Unauthorized\')', ''), false);
  assert.equal(isBackendBillingFailure('throw new Error(\'Unauthorized\')', ''), false);
  assert.equal(isBackendBillingFailure('unauthorized access is denied and forbidden', ''), false);
  assert.equal(isBackendBillingFailure('invalid api key format must be sk-...', ''), false);
});

test('isBackendBillingFailure は stderr の課金エラーを正しく検出する', () => {
  assert.equal(isBackendBillingFailure('', 'Error: 402 Payment Required'), true);
  assert.equal(isBackendBillingFailure('', 'insufficient balance'), true);
  assert.equal(isBackendBillingFailure('', 'HTTP 401 Unauthorized'), true);
  assert.equal(isBackendBillingFailure('', '403 Forbidden: API key invalid'), true);
  assert.equal(isBackendBillingFailure('', 'invalid api key'), true);
  assert.equal(isBackendBillingFailure('', 'your prepayment credits are depleted'), true);
  assert.equal(isBackendBillingFailure('', 'payment required for this request'), true);
});

test('deepseek first-output watchdog は無出力の閾値到達時に打ち切る', () => {
  assert.equal(deepseekFirstOutputTimeoutSecs({ CODEX_DO_DEEPSEEK_FIRST_OUTPUT_TIMEOUT_SECS: '0.05' }), 0.05);
  assert.equal(shouldAbortFirstOutputStall({ elapsedSecs: 60, outputChars: 0, timeoutSecs: 60 }), true);
});

test('deepseek first-output watchdog は正常な出力があれば打ち切らない', () => {
  assert.equal(shouldAbortFirstOutputStall({ elapsedSecs: 60, outputChars: 1, timeoutSecs: 60 }), false);
  assert.equal(shouldAbortFirstOutputStall({ elapsedSecs: 59.9, outputChars: 0, timeoutSecs: 60 }), false);
});

test('isProgressStderrChars は空文字列・非文字列に 0 を返す', () => {
  assert.equal(isProgressStderrChars(''), 0);
  assert.equal(isProgressStderrChars(undefined), 0);
  assert.equal(isProgressStderrChars(null), 0);
});

test('isProgressStderrChars は既知の警告行を進捗に数えない', () => {
  const warningLines = [
    'DeprecationWarning: Some feature is deprecated',
    'ExperimentalWarning: The node:xxx module is experimental',
    'Warning: using --strict mode is not recommended',
    '(Use `node --trace-deprecation ... to show where the warning was thrown)',
    'something before [claude-code:unrecognized_model] {"model":"deepseek/deepseek-v4-flash"}',
    'Warning: xxxxx',
  ];
  for (const line of warningLines) {
    assert.equal(isProgressStderrChars(line), 0, `警告行を進捗に数えない: ${line}`);
  }
});

test('isProgressStderrChars は (node:NNNN) 形式の警告行を進捗に数えない', () => {
  const nodeWarningLines = [
    '(node:24560) [DEP0190] DeprecationWarning: Passing args to a child process with shell option true can lead to security vulnerabilities, as the arguments are not escaped, only concatenated.',
    '(node:1234) ExperimentalWarning: The Fetch API is an experimental feature.',
    '(node:99) Warning: Something',
  ];
  for (const line of nodeWarningLines) {
    assert.equal(isProgressStderrChars(line), 0, `Node 警告行を進捗に数えない: ${line}`);
  }
});

test('isProgressStderrChars は Node 警告5行すべてをまとめて 0 と判定する', () => {
  const allNodeWarnings = [
    '(node:24560) [DEP0190] DeprecationWarning: Passing args to a child process with shell option true',
    '(node:1234) ExperimentalWarning: The Fetch API is an experimental feature.',
    '(node:99) Warning: Something',
    '(Use `node --trace-deprecation ...` to show where the warning was created)',
    '[claude-code:unrecognized_model] {"model":"deepseek/deepseek-v4-flash","query_source":"sdk"}',
  ].join('\n');
  assert.equal(isProgressStderrChars(allNodeWarnings), 0);
});

test('isProgressStderrChars は Node 警告行と実出力が混在すると実出力の字数だけ返す', () => {
  const mixed = [
    '(node:24560) [DEP0190] DeprecationWarning: Passing args to a child process with shell option true',
    'real output line here',
    '(node:99) Warning: Something',
    'another real line for progress',
  ].join('\n');
  // real output line here (21 chars) + another real line for progress (30 chars) = 51
  assert.equal(isProgressStderrChars(mixed), 51);
});

test('isProgressStderrChars は複数行混在で警告行だけ除外する', () => {
  const mixed = 'DeprecationWarning: old api\nreal output line\n(Use `node --trace-deprecation ...)\nanother real line';
  // real output line (16 chars) + another real line (17 chars) = 33
  assert.equal(isProgressStderrChars(mixed), 33);
});

test('isProgressStderrChars は警告のみの複数行に 0 を返す', () => {
  const allWarnings = 'DeprecationWarning: x\n[claude-code:unrecognized_model] deepseek\nWarning: y\n(Use `node --trace-deprecation ...)';
  assert.equal(isProgressStderrChars(allWarnings), 0);
});

test('isProgressStderrChars は通常の stderr を全文字数進捗として数える', () => {
  assert.equal(isProgressStderrChars('normal error message'), 20);
  assert.equal(isProgressStderrChars('line1\nline2\n'), 10);  // newlines excluded, 5+5
});

test('isProgressStderrChars は空行のみの入力を進捗に数えない', () => {
  assert.equal(isProgressStderrChars('\n\n\r\n'), 0);
});

test('shouldAbortFirstOutputStall は stderrProgressChars が 0 で無出力なら打ち切る', () => {
  assert.equal(shouldAbortFirstOutputStall({ elapsedSecs: 60, outputChars: 0, stderrChars: 0, timeoutSecs: 60 }), true);
});

test('shouldAbortFirstOutputStall は stderrProgressChars が 1以上なら打ち切らない', () => {
  assert.equal(shouldAbortFirstOutputStall({ elapsedSecs: 60, outputChars: 0, stderrChars: 1, timeoutSecs: 60 }), false);
  assert.equal(shouldAbortFirstOutputStall({ elapsedSecs: 60, outputChars: 0, stderrChars: 50, timeoutSecs: 60 }), false);
});

test('ポリシー停滞の打ち切りは出力400字以上・拒否3回未満・無効化指定では発火しない', () => {
  const cases = [
    { name: '出力400字以上', body: silentAfter(DENY.repeat(3), 'x'.repeat(400)) },
    { name: '拒否2回', body: silentAfter(DENY.repeat(2)) },
    { name: '無効化', body: silentAfter(DENY.repeat(3)), env: { CODEX_DO_POLICY_STALL_ABORT: '0' } }
  ];
  for (const c of cases) {
    const { result } = runFakeGemini(c.body, c.env, 8);
    assert.doesNotMatch(result.stderr, /ポリシー拒否が続き/, c.name);
    assert.match(result.stderr, /秒で応答を終えなかった/, c.name);
  }
});

test('期限前の生存確認は Codex の正常終了時だけ cooldown を解除する', async () => {
  const { clearCooldownAfterRecheck } = await import('./codex-do.mjs');
  const home = workDir();
  const file = path.join(home, '.claude', 'codex-cooldown.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const saved = JSON.stringify({ until: Date.now() + 3 * 86400000 });
  fs.writeFileSync(file, saved);
  const logs = [];
  const base = { home, recheck: true, result: { status: 0, output: 'PONG', stderr: '', launched: true }, quotaMatched: false, log: message => logs.push(message) };
  for (const override of [
    { recheck: false },
    { result: { status: 1 } },
    { result: { status: null } },
    { result: { status: 0, timedOut: true } },
    { result: { status: 0, launched: false } },
    { quotaMatched: true },
    { result: { status: 0, output: "You've hit your usage limit" } },
    { result: { status: 0, stderr: 'You’ve hit your usage limit' } },
  ]) {
    assert.equal(clearCooldownAfterRecheck({ ...base, ...override }), false);
    assert.equal(fs.readFileSync(file, 'utf8'), saved);
    assert.deepEqual(logs, []);
  }
  assert.equal(clearCooldownAfterRecheck(base), true);
  assert.equal(fs.existsSync(file), false);
  assert.deepEqual(logs, ['[codex-do] cooldown を期限前の生存確認で解除']);
});


test('長期 cooldown の再確認成功で CLI が解除し、再度上限なら更新する', (t) => {
  for (const limited of [false, true]) {
    const home = tmpHome(t, 'codex-recheck-cli');
    const file = path.join(home, '.claude', 'codex-cooldown.json');
    fs.writeFileSync(file, JSON.stringify({ until: Date.now() + 3 * 86400000 }));
    const result = run(['--force-native', '--cwd', home, '--model', 'sol', '--no-fallback', 'Reply PONG'], {
      home, env: { CODEX_DO_MOCK_RESULTS: JSON.stringify([limited
        ? { status: 1, output: 'partial', stderr: "ERROR: You've hit your usage limit. Please try again later." }
        : { status: 0, output: 'PONG', stderr: "You've hit your usage limit.\ncodex\nPONG" }]) },
    });
    assert.match(result.stdout, /executor=codex/);
    assert.ok(JSON.parse(fs.readFileSync(path.join(home, '.claude', 'codex-cooldown-recheck.json'), 'utf8')).at > 0);
    if (limited) {
      assert.equal(fs.existsSync(file), true);
      assert.ok(JSON.parse(fs.readFileSync(file, 'utf8')).until < Date.now() + 6 * 3600000);
      assert.doesNotMatch(result.stderr, /cooldown を期限前の生存確認で解除/);
    } else {
      assert.equal(result.status, 0, result.stderr);
      assert.equal(fs.existsSync(file), false);
      assert.match(result.stderr, /\[codex-do\] cooldown を期限前の生存確認で解除/);
    }
  }
});

// 2026-11-01 実測: 予算210秒の codex 主経路が 226.8 秒。secs は launchCodex 全体（再試行・起動前時間を含む）を
// 計るのに execute の timer は呼び出しごとに --timeout 全量で掛かっていた。fast-fail の再試行（attempt 2）に
// 残り予算だけが渡ることで、主経路全体が予算を超えないことを偽 codex で見る。
function fakeNativeCodexEnv(body) {
  const dir = workDir();
  const script = path.join(dir, 'fake-codex.mjs');
  fs.writeFileSync(script, body.replaceAll('__DIR__', JSON.stringify(dir)), 'utf8');
  if (process.platform === 'win32') {
    const binDir = path.join(dir, 'npm', 'node_modules', '@openai', 'codex', 'bin');
    fs.mkdirSync(binDir, { recursive: true });
    fs.writeFileSync(path.join(binDir, 'codex.js'), `import ${JSON.stringify(pathToFileURL(script).href)};\n`, 'utf8');
    return { APPDATA: dir, ProgramFiles: path.join(dir, 'none') };
  }
  fs.writeFileSync(path.join(dir, 'codex'), `#!/bin/sh\nexec node "${script}" "$@"\n`, { mode: 0o755 });
  const pathKey = Object.keys(process.env).find((key) => key.toUpperCase() === 'PATH') || 'PATH';
  return { PATH: `${dir}${path.delimiter}${process.env[pathKey] || ''}` };
}

test('fast-fail 再試行の timer は主経路の残り予算だけで掛かり、全体で --timeout を超えない', () => {
  const env = fakeNativeCodexEnv(`
import fs from 'node:fs';
import path from 'node:path';
const marker = path.join(__DIR__, 'first-done');
if (!fs.existsSync(marker)) {
  fs.writeFileSync(marker, '1');
  setTimeout(() => process.exit(1), 4000);
} else {
  setInterval(() => {}, 1000);
}
`);
  const result = run(['--force-native', '--cwd', workDir(), '--no-fallback', '--timeout', '8', '指示内容'], { env });
  const timeouts = [...result.stderr.matchAll(/が (\d+(?:\.\d+)?) 秒で応答を終えなかった/g)].map((m) => Number(m[1]));
  assert.ok(timeouts.length >= 1, `timeout 発火が見えない: ${result.stderr}`);
  // 1 回目が約 4 秒使うので、2 回目の timer は 8 秒ではなく残り約 4 秒でなければならない。
  assert.ok(timeouts[0] <= 5, `再試行の timer が残り予算でなく ${timeouts[0]} 秒だった`);
});

// ── parseCodexOutput ──────────────────────────────────────────────
// delegation-health codex_empty_output 診断用: 出力の空/JSON/パースエラーを分類する。

test('parseCodexOutput: null または undefined は no_output', () => {
  const r = parseCodexOutput(null);
  assert.equal(r.status, 'no_output');
  assert.equal(r.raw, '');
});

test('parseCodexOutput: 空文字列は no_output', () => {
  const r = parseCodexOutput('');
  assert.equal(r.status, 'no_output');
  assert.equal(r.raw, '');
});

test('parseCodexOutput: 空白のみは no_output', () => {
  const r = parseCodexOutput('  \n  \t  ');
  assert.equal(r.status, 'no_output');
  assert.equal(r.raw, '  \n  \t  ');
});

test('parseCodexOutput: 空JSONオブジェクト{}は no_output', () => {
  const r = parseCodexOutput('{}');
  assert.equal(r.status, 'no_output');
  assert.equal(r.raw, '{}');
});

test('parseCodexOutput: プレーンテキスト(非JSON)は parse_error', () => {
  const r = parseCodexOutput('some random text output');
  assert.equal(r.status, 'parse_error');
  assert.equal(r.raw, 'some random text output');
});

test('parseCodexOutput: codex 形式のテキスト出力は parse_error', () => {
  const r = parseCodexOutput('--- a/foo.js\n+++ b/foo.js\n@@ -1 +1 @@\n+console.log("hello");');
  assert.equal(r.status, 'parse_error');
});

test('parseCodexOutput: 有効なJSONオブジェクトは ok と解析済みdataを返す', () => {
  const r = parseCodexOutput('{"key": "value", "num": 42}');
  assert.equal(r.status, 'ok');
  assert.equal(r.data.key, 'value');
  assert.equal(r.data.num, 42);
});

test('parseCodexOutput: 有効なJSON配列は ok を返す', () => {
  const r = parseCodexOutput('["a", "b", "c"]');
  assert.equal(r.status, 'ok');
  assert.deepEqual(r.data, ['a', 'b', 'c']);
});

test('parseCodexOutput: 入れ子JSONは ok', () => {
  const r = parseCodexOutput('{"status": "completed", "files": ["a.js", "b.js"]}');
  assert.equal(r.status, 'ok');
  assert.equal(r.data.files.length, 2);
});

test('parseCodexOutput: JSON null リテラルは no_output', () => {
  const r = parseCodexOutput('null');
  assert.equal(r.status, 'no_output');
});

test('parseCodexOutput: 閉じ括弧欠落のmalformed JSONは parse_error', () => {
  const r = parseCodexOutput('{"key": "value"');
  assert.equal(r.status, 'parse_error');
  assert.ok(r.raw.includes('key'));
});

// --- Qwen 自動導入 (auto-install) ---

test('shouldAutoInstallQwen は CODEX_DO_NO_AUTOINSTALL=1 なら false', () => {
  const home = workDir();
  assert.equal(shouldAutoInstallQwen(home, { env: { CODEX_DO_NO_AUTOINSTALL: '1' } }), false);
});

test('shouldAutoInstallQwen は lastAttemptAt が24時間以内なら false', () => {
  const home = workDir();
  const file = path.join(home, '.claude', 'qwen-autoinstall.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ lastAttemptAt: new Date(Date.now() - 1000).toISOString() }) + '\n', 'utf8');
  assert.equal(shouldAutoInstallQwen(home, { now: Date.now() }), false);
});

test('shouldAutoInstallQwen は lastAttemptAt が24時間より前なら true', () => {
  const home = workDir();
  const file = path.join(home, '.claude', 'qwen-autoinstall.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ lastAttemptAt: new Date(Date.now() - 86400000 - 1000).toISOString() }) + '\n', 'utf8');
  assert.equal(shouldAutoInstallQwen(home, { now: Date.now() }), true);
});

test('shouldAutoInstallQwen は qwen-autoinstall.json が無いとき true (初回)', () => {
  const home = workDir();
  assert.equal(shouldAutoInstallQwen(home), true);
});

test('maybeAutoInstallQwen は CODEX_DO_NO_AUTOINSTALL=1 で spawn を呼ばない', () => {
  const home = workDir();
  let spawnCalled = false;
  maybeAutoInstallQwen(home, {
    env: { CODEX_DO_NO_AUTOINSTALL: '1' },
    spawnImpl: (...args) => { spawnCalled = true; return { unref() {} }; },
  });
  assert.equal(spawnCalled, false);
});

test('maybeAutoInstallQwen は lastAttemptAt が24時間以内で spawn を呼ばない', () => {
  const home = workDir();
  const file = path.join(home, '.claude', 'qwen-autoinstall.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ lastAttemptAt: new Date().toISOString() }) + '\n', 'utf8');
  let spawnCalled = false;
  maybeAutoInstallQwen(home, {
    spawnImpl: (...args) => { spawnCalled = true; return { unref() {} }; },
    now: Date.now(),
  });
  assert.equal(spawnCalled, false);
});

test('maybeAutoInstallQwen は条件を満たせば spawn を呼び lastAttemptAt を書き込む', () => {
  const home = workDir();
  let spawnArgs = null;
  maybeAutoInstallQwen(home, {
    spawnImpl: (cmd, args, opts) => { spawnArgs = { cmd, args, ...opts }; return { unref() {} }; },
    now: Date.now(),
  });
  assert.ok(spawnArgs !== null, 'spawn が呼ばれなかった');
  const state = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'qwen-autoinstall.json'), 'utf8'));
  assert.ok(state.lastAttemptAt, 'lastAttemptAt が書き込まれていない');
});


test('cheap-first validation: actual changes succeed; invalid output fails even with changes', () => {
  const check = (output, extra = {}) => cheapFirstFailureReason({
    kind: 'implement', treeChanged: true, result: { output, stderr: '' }, ...extra,
  });
  assert.equal(check('Implemented and tested.'), '');
  assert.equal(check('変更しました。テスト成功。'), '');
  assert.equal(check('done', { treeChanged: false }), 'no_changes');
  assert.equal(check('調査結果', { kind: 'investigate', treeChanged: false }), '');
  for (const output of ['', '  \n', '\uFFFD\uFFFD', 'Ã£Ã©Ã±', 'abc\0def']) {
    assert.match(check(output), /empty_output|garbled_output/);
  }
  assert.equal(check('[claude-code:unrecognized_model] {}'), 'unrecognized_model');
  assert.equal(check('done', { result: { output: 'done', stderr: '[claude-code:unrecognized_model]' } }), 'unrecognized_model');
  // 警告行＋OK＋status 0 → 失敗ではない
  assert.equal(check('OK', { result: { output: '[claude-code:unrecognized_model] {"model":"x"}\nOK', stderr: '', status: 0 } }), '');
  // 警告行のみ＋status 0 → 'unrecognized_model'（空出力）
  assert.equal(cheapFirstFailureReason({ kind: 'implement', treeChanged: true, result: { output: '[claude-code:unrecognized_model] {}', stderr: '', status: 0 } }), 'unrecognized_model');
  // 警告行＋出力あり＋status 1 → 'unrecognized_model'
  assert.equal(check('done', { result: { output: 'done', stderr: '[claude-code:unrecognized_model]', status: 1 } }), 'unrecognized_model');
  assert.equal(check('Hook blocked: syntax error near unexpected token `('), 'hook_blocked');
  assert.equal(check('PreToolUse フックで拒否され、ツールを実行できませんでした'), 'hook_blocked');
});

test('cursor-default: Hook blocked を成功扱いせず Codex へフォールバックする', () => {
  const home = workDir();
  const result = run(['--force-native', '--cwd', home, '--kind', 'implement', '原因を調査して'], {
    home,
    env: {
      ...cursorAgentOnPathEnv(),
      CODEX_DO_ENABLE_CURSOR_AGENT: '1', CODEX_DO_SKIP_CURSOR_AGENT: '0', CURSOR_API_KEY: 'cursor-test',
      CODEX_DO_MOCK_RESULTS: JSON.stringify([
        { status: 0, output: 'Hook blocked: syntax error near unexpected token `(' },
        { status: 0, output: 'Codex completed.' },
      ]),
    },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /cursor-agent failed validation \(hook_blocked\)/);
  assert.match(result.stderr, /cursor-agent が失敗したため従来の経路へ進みます/);
  assert.match(result.stdout, /executor=codex/);
  assert.equal(readLedger(home).at(-1).provider, 'codex');
});

test('cursor-default: lane: codex は cursor-agent を起動しない', () => {
  const home = workDir();
  const result = run(['--force-native', '--cwd', home, '--kind', 'implement', 'lane: codex\n原因を調査して'], {
    home,
    env: {
      ...cursorAgentOnPathEnv(),
      CODEX_DO_ENABLE_CURSOR_AGENT: '1', CODEX_DO_SKIP_CURSOR_AGENT: '0', CURSOR_API_KEY: 'cursor-test',
      CODEX_DO_MOCK_RESULTS: JSON.stringify([{ status: 0, output: 'Codex completed.' }]),
    },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout + result.stderr, /cursor-default/);
  assert.match(result.stdout, /executor=codex/);
});

for (const output of ['', '\uFFFD\uFFFD']) {
  test('cheap-first: invalid output ' + JSON.stringify(output) + ' starts Codex', () => {
    const home = workDir();
    const result = run(['--force-native', '--cwd', home, '--kind', 'implement', 'implement feature'], {
      home, env: {
        CODEX_DO_CHEAP_FIRST: '1', GEMINI_API_KEY: '', OPENROUTER_API_KEY: 'sk-test',
        CODEX_DO_MOCK_RESULTS: JSON.stringify([
          { status: 0, output }, { status: 0, output: 'Codex completed.' },
        ]),
      },
    });
    assert.match(result.stderr, /failed validation/);
    assert.match(result.stdout, /executor=codex/);
    assert.doesNotMatch(result.stderr, /代替 AI が成功したため/);
  });
}

test('cheap-first: unrecognized_model warning + "OK" + status 0 は次レーンに進まない', () => {
  const home = workDir();
  const init = spawnSync('git', ['init', home], { encoding: 'utf8' });
  assert.equal(init.status, 0, init.stderr);
  fs.mkdirSync(path.join(home, '.claude'));
  fs.writeFileSync(path.join(home, '.claude', 'codex-fallback-order.local.json'), JSON.stringify(['gemini-cli']));
  const result = run(['--force-native', '--cwd', home, '--kind', 'implement', 'implement feature'], {
    home, env: {
      ...fakeGeminiEnv(`
        import { writeFileSync } from 'node:fs';
        writeFileSync('feature.txt', 'implemented');
        console.error('[claude-code:unrecognized_model] {"model":"test-model"}');
        console.log('OK');
      `),
      CODEX_DO_CHEAP_FIRST: '1', GEMINI_API_KEY: 'gemini-test',
      CODEX_DO_MOCK_RESULTS: JSON.stringify([{ real: true }]),
    },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /代替 AI が成功したため/);
  assert.doesNotMatch(result.stdout, /executor=codex/);
});

test('cheap-first: unrecognized_model warning + 回答あり + status 1 は失敗', () => {
  const home = workDir();
  fs.mkdirSync(path.join(home, '.claude'));
  fs.writeFileSync(path.join(home, '.claude', 'codex-fallback-order.local.json'), JSON.stringify(['cheap-code:deepseek']));
  const result = run(['--force-native', '--cwd', home, '--kind', 'implement', 'implement feature'], {
    home, env: {
      CODEX_DO_CHEAP_FIRST: '1', GEMINI_API_KEY: '', OPENROUTER_API_KEY: 'sk-test',
      CODEX_DO_MOCK_RESULTS: JSON.stringify([
        { status: 1, output: 'OK', stderr: '[claude-code:unrecognized_model] {"model":"deepseek/deepseek-v4-flash"}' },
        { status: 0, output: 'Codex completed.' },
      ]),
    },
  });
  assert.match(result.stderr, /cheap-code:deepseek はモデル非対応/);
  assert.match(result.stdout, /executor=codex/);
});

test('cheap-first enabled: investigate succeeds with zero changed files', () => {
  const home = workDir();
  const result = run(['--force-native', '--cwd', home, '--kind', 'investigate', 'investigate behavior'], {
    home, env: {
      CODEX_DO_CHEAP_FIRST: '1',
      CODEX_DO_MOCK_RESULTS: JSON.stringify([{ status: 0, output: 'Investigation complete.' }]),
    },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /executor=llm-ask:gemini/);
  assert.doesNotMatch(result.stdout, /executor=codex/);
});


test('cheap-first validation observes actual unstaged, staged and committed edits', () => {
  const cwd = workDir();
  const git = (...args) => {
    const result = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  };
  git('init');
  git('config', 'user.name', 'Codex Test');
  git('config', 'user.email', 'test@example.com');
  const file = path.join(cwd, 'feature.txt');
  fs.writeFileSync(file, 'before\n');
  git('add', 'feature.txt');
  git('commit', '-m', 'fixture');
  const before = snapshotWorkingTree(cwd);
  const validate = () => cheapFirstFailureReason({
    kind: 'implement', result: { output: 'Implemented.' },
    treeChanged: before !== snapshotWorkingTree(cwd),
  });
  assert.equal(validate(), 'no_changes');
  fs.writeFileSync(file, 'after!\n');
  assert.equal(validate(), '');
  git('add', 'feature.txt');
  assert.equal(validate(), '');
  git('commit', '-m', 'implementation');
  assert.equal(validate(), '');
});

test('resolveFallbackBackends は空配列と none を従来順に戻さず、local を共有ファイルより優先する', () => {
  withEnvKeysCleared(() => {
    const dir = makeHomeWithEnv({
      'openrouter.env': 'OPENROUTER_API_KEY=sk-or-1\n',
      'zai.env': 'ZAI_API_KEY=sk-zai-1\n',
      'gemini.env': 'GEMINI_API_KEY=sk-gemini-1\n',
      'codex-fallback-order.json': JSON.stringify(['gemini-cli', 'cheap-code:deepseek']),
    });
    fs.writeFileSync(path.join(dir, '.claude', 'codex-fallback-order.json'), '[]\n');
    assert.deepEqual(resolveFallbackBackends(dir, { executableAvailable: () => true }), []);
    fs.writeFileSync(path.join(dir, '.claude', 'codex-fallback-order.json'), '"none"\n');
    assert.deepEqual(resolveFallbackBackends(dir, { executableAvailable: () => true }), []);
    fs.writeFileSync(path.join(dir, '.claude', 'codex-fallback-order.json'), JSON.stringify(['none']));
    assert.deepEqual(resolveFallbackBackends(dir, { executableAvailable: () => true }), []);
    fs.writeFileSync(path.join(dir, '.claude', 'codex-fallback-order.json'), JSON.stringify(['gemini-cli']));
    fs.writeFileSync(path.join(dir, '.claude', 'codex-fallback-order.local.json'), JSON.stringify(['qwen', 'cheap-code:deepseek', 'cheap-code:glm', 'openrouter-free']));
    const local = resolveFallbackBackends(dir, { executableAvailable: () => true });
    assert.deepEqual(local.map((b) => b.name), ['deepseek', 'cheap-code:deepseek', 'cheap-code:glm', 'openrouter-free']);
    assert.equal(local.some((b) => b.name === 'gemini-cli'), false);
  });
});

test('openrouter-free は summarize/classify のみ、implement は openrouter-code に替える', () => {
  withEnvKeysCleared(() => {
    const dir = makeHomeWithEnv({
      'openrouter.env': 'OPENROUTER_API_KEY=sk-or-1\n',
      'codex-fallback-order.json': JSON.stringify(['openrouter-free', 'cheap-code:deepseek']),
    });
    const options = { executableAvailable: () => true, env: { CODEX_DO_SKIP_CURSOR_AGENT: '1' } };
    assert.deepEqual(resolveFallbackBackends(dir, { ...options, taskKind: 'summarize' }).map((b) => b.name), ['openrouter-free', 'cheap-code:deepseek']);
    assert.deepEqual(resolveFallbackBackends(dir, { ...options, taskKind: 'classify' }).map((b) => b.name), ['openrouter-free', 'cheap-code:deepseek']);
    const paid = resolveFallbackBackends(dir, { ...options, taskKind: 'implement', env: { ...options.env, CODEX_DO_PAID_CODE_MODEL: 'qwen/qwen3-coder-custom' } });
    assert.equal(paid[0].name, 'openrouter-code');
    assert.equal(paid[0].model, 'qwen/qwen3-coder-custom');
    assert.equal(paid.some((b) => b.name === 'openrouter-free'), false);
    const verify = resolveFallbackBackends(dir, { ...options, taskKind: 'verify' });
    assert.equal(verify[0].name, 'openrouter-code');
    assert.equal(verify[0].model, 'qwen/qwen3-coder');
  });
});

test('lanes-disabled は openrouter-free と cheap-code:* も候補から外す', () => {
  withEnvKeysCleared(() => {
    const dir = makeHomeWithEnv({
      'openrouter.env': 'OPENROUTER_API_KEY=sk-or-1\n',
      'zai.env': 'ZAI_API_KEY=sk-zai-1\n',
      'gemini.env': 'GEMINI_API_KEY=sk-gemini-1\n',
      'codex-fallback-order.json': JSON.stringify(['openrouter-free', 'cheap-code:glm', 'cheap-code:deepseek', 'gemini-cli']),
      'lanes-disabled.json': JSON.stringify({ openrouter: { until: Date.now() + 1000, reason: 'failure_rate' }, 'cheap-code:glm': { until: Date.now() + 1000, reason: 'quality_validation' } }),
    });
    const names = resolveFallbackBackends(dir, { executableAvailable: () => true, taskKind: 'summarize', env: { CODEX_DO_SKIP_CURSOR_AGENT: '1' } }).map((b) => b.name);
    assert.deepEqual(names, ['cheap-code:deepseek', 'gemini-cli']);
  });
});

test('CODEX_DO_NO_FALLBACK=1 は --no-fallback と同じく代替へ進まない', () => {
  const mockResults = [
    { status: 1, output: "You've hit your usage limit. Please try again later.", stderr: '' },
  ];
  const result = run(['--force-native', '--cwd', workDir(), '指示内容'], {
    env: { CODEX_DO_MOCK_RESULTS: JSON.stringify(mockResults), CODEX_DO_NO_FALLBACK: '1' },
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /--no-fallback is specified/);
  assert.doesNotMatch(result.stderr, /Falling back/);
});

test('openrouter-code は空差分・構文エラー・関連テスト失敗で品質不合格になる', () => {
  assert.equal(assessFallbackQuality({ backendName: 'openrouter-code', taskKind: 'implement', diffText: '', output: 'done', cwd: '/tmp' }), 'empty_diff');
  assert.equal(assessFallbackQuality({ backendName: 'openrouter-free', taskKind: 'summarize', diffText: '', output: '', cwd: '/tmp' }), 'empty_output');
  assert.equal(assessFallbackQuality({ backendName: 'cheap-code:deepseek', taskKind: 'implement', diffText: '', output: '', cwd: '/tmp' }), '');
  const spawnImpl = (cmd, args) => {
    if (cmd === 'git' && args.includes('--name-only')) return { status: 0, stdout: 'tools/a.mjs\n' };
    if (cmd === 'git') return { status: 0, stdout: '' };
    if (args[0] === '--check') return { status: 1, stdout: '' };
    return { status: 0, stdout: '' };
  };
  assert.equal(assessFallbackQuality({
    backendName: 'openrouter-free', taskKind: 'summarize', diffText: ' a.mjs | 1 +\n', output: '要約', cwd: '/work',
    spawnImpl, existsImpl: (file) => String(file).endsWith('a.mjs'),
  }), 'syntax');
  const testsFail = (cmd, args) => {
    if (cmd === 'git' && args.includes('--name-only')) return { status: 0, stdout: 'a.mjs\n' };
    if (cmd === 'git') return { status: 0, stdout: '' };
    if (args[0] === '--check') return { status: 0, stdout: '' };
    if (args[0] === '--test') return { status: 1, stdout: '' };
    return { status: 0, stdout: '' };
  };
  assert.equal(assessFallbackQuality({
    backendName: 'openrouter-code', taskKind: 'verify', diffText: ' a.mjs | 1 +\n', output: '実装', cwd: '/work',
    spawnImpl: testsFail, existsImpl: (file) => /a\.mjs$|a\.test\.mjs$/.test(String(file)),
  }), 'tests');
});

test('Gemini budget stop excludes CLI even as the only fallback, a new month restores it', async ({ mock }) => {
  const home = workDir();
  const dir = path.join(home, '.claude');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'gemini.env'), 'GEMINI_API_KEY=test-budget-key\n');
  const logs = [];
  const options = { executableAvailable: () => true, log: (line) => logs.push(line) };
  fs.writeFileSync(path.join(dir, 'codex-fallback-order.json'), JSON.stringify(['gemini-cli']));
  fs.writeFileSync(path.join(dir, 'gemini-budget.json'), JSON.stringify({ budgetJpy: 100, usdJpy: 1 }));
  const now = new Date('2026-11-18T00:00:00Z');
  mock.method(Date, 'now', () => now.getTime());
  fs.writeFileSync(path.join(dir, 'executor-usage.jsonl'), JSON.stringify({ provider: 'gemini', t: now.toISOString(), usd: 90 }) + '\n');
  const status = await runGeminiBudgetGuard({ home, now, notifyImpl: async () => ({ delivered: 'dm' }) });
  assert.equal(status.level, 'stop', JSON.stringify(status));
  fs.writeFileSync(path.join(dir, 'provider-cooldown.json'), '{}');
  assert.ok(!resolveFallbackBackends(home, options).some(b => b.name === 'gemini-cli'));
  assert.deepEqual(logs, ['[codex-do] Gemini 予算ガードが level=stop（今月 $90.00）のため gemini-cli を候補から外します']);
  mock.method(Date, 'now', () => Date.parse('2026-12-01T00:00:00+09:00'));
  assert.ok(resolveFallbackBackends(home, options).some(b => b.name === 'gemini-cli'));
});


test('Gemini 予算の warn と判定例外では CLI が候補に残る', () => {
  const home = workDir();
  const dir = path.join(home, '.claude');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'gemini.env'), 'GEMINI_API_KEY=test-budget-key\n');
  const logs = [];
  const options = { executableAvailable: () => true, log: (line) => logs.push(line) };
  const hasGemini = (readBudget) => resolveFallbackBackends(home, { ...options, readBudget })
    .some((backend) => backend.name === 'gemini-cli');
  assert.ok(hasGemini(() => ({ level: 'warn', spentUsd: 80 })));
  assert.deepEqual(logs, []);
  assert.ok(hasGemini(() => { throw new Error('設定が不正'); }));
  assert.deepEqual(logs, ['[codex-do] Gemini 予算ガードの判定に失敗したため gemini-cli は候補に残します: 設定が不正']);
});

test('Gemini キーが無いと予算を判定しない', ({ mock }) => {
  const env = { ...process.env };
  delete env.GEMINI_API_KEY;
  mock.property(process, 'env', env);
  const readBudget = mock.fn();
  const backends = resolveFallbackBackends(workDir(), { readBudget });
  assert.ok(!backends.some((backend) => backend.name === 'gemini-cli'));
  assert.equal(readBudget.mock.callCount(), 0);
});

test('Gemini CLI は cwd ごとに6時間で2回まで起動できる', () => {
  const home = workDir();
  const dir = path.join(home, '.claude');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'gemini.env'), 'GEMINI_API_KEY=test-budget-key\n');
  const logs = [];
  const cwd = home;
  const now = Date.parse('2026-11-18T00:00:00Z');
  const log = (line) => logs.push(line);
  const options = { executableAvailable: () => true, cwd, now, log };
  const hasGemini = (overrides = {}) => resolveFallbackBackends(home, { ...options, ...overrides })
    .some((backend) => backend.name === 'gemini-cli');
  assert.ok(hasGemini());
  assert.ok(reserveGeminiLaunch(home, { cwd, now, log }));
  assert.ok(hasGemini());
  assert.ok(reserveGeminiLaunch(home, { cwd, now, log }));
  assert.equal(hasGemini(), false);
  assert.match(logs[0], /同一 cwd で6時間に2回起動済み/);
  assert.equal(reserveGeminiLaunch(home, { cwd, now, log }), false);
  assert.ok(hasGemini({ cwd: dir }));

  const later = now + 6 * 60 * 60 * 1000;
  assert.ok(hasGemini({ now: later }));
  assert.ok(reserveGeminiLaunch(home, { cwd, now: later, log }));
  const history = JSON.parse(fs.readFileSync(path.join(dir, 'codex-do-gemini-launches.json'), 'utf8'));
  assert.deepEqual(history.map(({ at }) => at), [later]);
});

test('findCursorAgentCommand は PATH 上の cursor-agent を優先し、無ければ Windows の既定ディレクトリを見る', () => {
  const found = findCursorAgentCommand({ executableAvailable: (cmd) => cmd === 'cursor-agent' });
  assert.equal(found, 'cursor-agent');
  const viaAgent = findCursorAgentCommand({ executableAvailable: (cmd) => cmd === 'agent' });
  assert.equal(viaAgent, 'agent');
  const dir = path.join(os.tmpdir(), 'cursor-agent-wellknown-' + Date.now());
  const agentCmd = path.join(dir, 'cursor-agent', 'agent.cmd');
  fs.mkdirSync(path.dirname(agentCmd), { recursive: true });
  fs.writeFileSync(agentCmd, 'rem');
  try {
    const wellKnown = findCursorAgentCommand({
      executableAvailable: () => false,
      platform: 'win32',
      env: { LOCALAPPDATA: dir },
      existsImpl: (p) => p === agentCmd,
    });
    assert.equal(wellKnown, agentCmd);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('isCursorAgentLoggedIn はフラグ・CURSOR_API_KEY・認証ファイルの有無だけを見ます（値は読まない）', () => {
  assert.equal(isCursorAgentLoggedIn('/tmp', { cursorAgentLoggedIn: true }), true);
  assert.equal(isCursorAgentLoggedIn('/tmp', { cursorAgentLoggedIn: false, env: { CURSOR_API_KEY: 'x' } }), false);
  assert.equal(isCursorAgentLoggedIn('/tmp', { env: { CURSOR_API_KEY: 'x' } }), true);
  const home = path.join(os.tmpdir(), 'cursor-auth-' + Date.now());
  const auth = path.join(home, '.cursor', 'cli-config.json');
  fs.mkdirSync(path.dirname(auth), { recursive: true });
  fs.writeFileSync(auth, 'present');
  try {
    assert.equal(isCursorAgentLoggedIn(home, { env: {} }), true);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
  assert.equal(isCursorAgentLoggedIn('/no-such-cursor-home', { env: {} }), false);
});

test('resolveFallbackBackends は既定で cursor-agent を候補に入れない', () => {
  const dir = makeHomeWithEnv({ 'openrouter.env': 'OPENROUTER_API_KEY=sk-or-1\n' });
  const options = { executableAvailable: () => true, cursorAgentLoggedIn: true, env: {} };
  for (const taskKind of ['implement', 'verify', 'investigate', 'summarize', 'classify']) {
    assert.ok(!resolveFallbackBackends(dir, { ...options, taskKind }).map((b) => b.name).includes('cursor-agent'), taskKind);
  }
  assert.ok(resolveFallbackBackends(dir, { ...options, taskKind: 'implement' }).some((b) => b.name === 'openrouter-code'));
});

test('resolveFallbackBackends は明示オプトイン時だけ cursor-agent を先頭に置く', () => {
  const dir = makeHomeWithEnv({ 'openrouter.env': 'OPENROUTER_API_KEY=sk-or-1\n' });
  const options = { executableAvailable: () => true, cursorAgentLoggedIn: true, env: { CODEX_DO_ENABLE_CURSOR_AGENT: '1' } };
  for (const taskKind of ['summarize', 'classify', 'investigate']) {
    const names = resolveFallbackBackends(dir, { ...options, taskKind }).map((b) => b.name);
    assert.equal(names[0], 'cursor-agent', taskKind);
  }
});

test('resolveFallbackBackends は未ログインや CLI 無しでは cursor-agent を使わない（従来順）', () => {
  const dir = makeHomeWithEnv({ 'openrouter.env': 'OPENROUTER_API_KEY=sk-or-1\n' });
  const unsigned = resolveFallbackBackends(dir, { executableAvailable: () => true, taskKind: 'implement', env: {} }).map((b) => b.name);
  assert.ok(!unsigned.includes('cursor-agent'));
  assert.deepEqual(unsigned, ['cheap-code:deepseek', 'openrouter-code']);
  const noCli = resolveFallbackBackends(dir, {
    executableAvailable: (cmd) => cmd !== 'cursor-agent' && cmd !== 'agent',
    cursorAgentLoggedIn: true,
    taskKind: 'implement',
    env: {},
    existsImpl: () => false,
  }).map((b) => b.name);
  assert.ok(!noCli.includes('cursor-agent'));
  const summarized = resolveFallbackBackends(dir, { executableAvailable: () => true, cursorAgentLoggedIn: true, taskKind: 'summarize', env: { CODEX_DO_SKIP_CURSOR_AGENT: '1' } }).map((b) => b.name);
  assert.ok(!summarized.includes('cursor-agent'));
});

test('resolveFallbackBackends は local.json に cursor-agent があっても既定では起動候補から外す', () => {
  const dir = makeHomeWithEnv({ 'openrouter.env': 'OPENROUTER_API_KEY=sk-or-1\n' });
  const claude = path.join(dir, '.claude');
  fs.mkdirSync(claude, { recursive: true });
  const options = { executableAvailable: () => true, cursorAgentLoggedIn: true, taskKind: 'implement', env: {} };
  fs.writeFileSync(path.join(claude, 'codex-fallback-order.json'), JSON.stringify(['cheap-code:deepseek', 'openrouter-code']) + '\n');
  assert.deepEqual(resolveFallbackBackends(dir, options).map((b) => b.name), ['cheap-code:deepseek', 'openrouter-code']);
  fs.writeFileSync(path.join(claude, 'codex-fallback-order.local.json'), JSON.stringify(['cheap-code:deepseek', 'openrouter-code']) + '\n');
  assert.deepEqual(resolveFallbackBackends(dir, options).map((b) => b.name), ['cheap-code:deepseek', 'openrouter-code']);
  assert.deepEqual(resolveFallbackBackends(dir, { ...options, env: { CODEX_DO_SKIP_CURSOR_AGENT: '1' } }).map((b) => b.name), ['cheap-code:deepseek', 'openrouter-code']);
});

test('buildCursorAgentArgs は非対話の -p --force --trust と workspace を付ける', () => {
  assert.deepEqual(buildCursorAgentArgs({ workspace: 'C:/work' }), ['-p', '--force', '--trust', '--workspace', 'C:/work']);
});

test('backendSpecificTimeoutSecs は cursor-agent に実装・調べ物・要約 1800 秒、分類は 600 秒', () => {
  assert.equal(backendSpecificTimeoutSecs('cursor-agent', {}, { kind: 'implement' }), 1800);
  assert.equal(backendSpecificTimeoutSecs('cursor-agent', {}, { kind: 'verify' }), 1800);
  assert.equal(backendSpecificTimeoutSecs('cursor-agent', {}, { kind: 'investigate' }), 1800);
  assert.equal(backendSpecificTimeoutSecs('cursor-agent', {}, { kind: 'summarize' }), 1800);
  assert.equal(backendSpecificTimeoutSecs('cursor-agent', {}, { kind: 'classify' }), 600);
  assert.equal(backendSpecificTimeoutSecs('cursor-agent', {}), 600);
  assert.equal(backendSpecificTimeoutSecs('cursor-agent', { CODEX_DO_CURSOR_TIMEOUT_SECS: '2400' }, { kind: 'implement' }), 2400);
});

test('chainBackendBudgetSecs は cursor-agent implement で 900 秒キャップを使わず 1800 秒まで与える', () => {
  assert.equal(chainBackendBudgetSecs(1800, 0, {}, { backendName: 'cursor-agent', kind: 'implement' }), 1800);
  assert.equal(chainBackendBudgetSecs(1800, 200, {}, { backendName: 'cursor-agent', kind: 'implement' }), 1600);
  assert.equal(chainBackendBudgetSecs(1800, 0, {}, { backendName: 'cheap-code:deepseek', kind: 'implement' }), 180);
  assert.equal(chainBackendBudgetSecs(1800, 0, {}), 900);
});

// チェーン超過ペナルティのテスト: chainBackendBudgetSecs に excess を elapsed として追加すると予算が削られる。
test('chainBackendBudgetSecs は excessPenalty を elapsed に加算すると予算が短縮される', () => {
  // 900秒枠。ペナルティが十分大きいと remaining が backend 固有上限を下回る。
  assert.equal(chainBackendBudgetSecs(900, 250 + 0, {}, { backendName: 'gemini-cli' }), 200);   // ペナルティ0
  assert.equal(chainBackendBudgetSecs(900, 250 + 50, {}, { backendName: 'gemini-cli' }), 200);  // ペナルティ50（まだ残り 600 > 200）
  assert.equal(chainBackendBudgetSecs(900, 700 + 1, {}, { backendName: 'gemini-cli' }), 199);   // ペナルティ1（残り 199 < 200）
  assert.equal(chainBackendBudgetSecs(900, 700 + 100, {}, { backendName: 'gemini-cli' }), 100); // ペナルティ100（残り 100）
  assert.equal(chainBackendBudgetSecs(900, 700 + 200, {}, { backendName: 'gemini-cli' }), 0);   // ペナルティ200（残り <=0）
});

// chainUnitExcess が timeout-waste-judge から codex-do への import で利用可能であることを確認する
test('chainUnitExcess は runtime（cheap-first・fallback）と judge（timeout-waste-judge）で同じ関数が使われる', async () => {
  const { chainUnitExcess: fromJudge } = await import('./timeout-waste-judge.mjs');
  assert.equal(typeof fromJudge, 'function');
  // 実測パターン: 主経路 2432秒 / 予算2400秒
  const result = fromJudge({ secs: 2432, budgetSecs: 2400 });
  assert.equal(result.exceeds, true);
  assert.equal(result.excessSecs, 22);
  // 予算内の要素
  const ok = fromJudge({ secs: 195, budgetSecs: 200 });
  assert.equal(ok.exceeds, false);
});

test('isCursorAgentLoggedIn は ~/.claude/cursor.env の CURSOR_API_KEY でもログイン済みとみなす（値は出さない）', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cursor-env-login-'));
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'cursor.env'), 'CURSOR_API_KEY=test-cursor-key-not-used\n', 'utf8');
  assert.equal(isCursorAgentLoggedIn(home, { env: {} }), true);
  assert.equal(isCursorAgentLoggedIn(home + '-missing', { env: {} }), false);
});

test('findCursorAgentCommand は Windows では公式 CLI を ~/.claude/bin ラッパーより優先する', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cursor-wrapper-home-'));
  const wrapper = path.join(home, '.claude', 'bin', process.platform === 'win32' ? 'cursor-agent.cmd' : 'cursor-agent');
  fs.mkdirSync(path.dirname(wrapper), { recursive: true });
  fs.writeFileSync(wrapper, 'rem wrapper\n', 'utf8');
  const official = path.join(home, 'AppData', 'Local', 'cursor-agent', 'cursor-agent.cmd');
  if (process.platform === 'win32') {
    fs.mkdirSync(path.dirname(official), { recursive: true });
    fs.writeFileSync(official, 'rem official\n', 'utf8');
  }
  const found = findCursorAgentCommand({
    homeDir: home,
    executableAvailable: (cmd) => cmd === 'cursor-agent',
    existsImpl: (p) => p === wrapper || fs.existsSync(p),
    platform: process.platform,
    env: process.platform === 'win32' ? { LOCALAPPDATA: path.join(home, 'AppData', 'Local') } : {},
  });
  if (process.platform === 'win32') {
    assert.equal(found, official);
  } else {
    assert.equal(found, wrapper);
  }
});

test('cursorAgentChildEnv は Windows で Claude user hooks を読まない専用 home を渡す', () => {
  const made = [];
  const env = cursorAgentChildEnv(os.tmpdir(), { USERPROFILE: 'real-home', HOME: 'real-home', CURSOR_API_KEY: 'present' }, {
    mkdirImpl: (dir, options) => made.push([dir, options]),
  });
  if (process.platform === 'win32') {
    assert.match(env.USERPROFILE, /codex-do-cursor-agent-home$/);
    assert.equal(env.HOME, env.USERPROFILE);
    assert.deepEqual(made, [[env.USERPROFILE, { recursive: true }]]);
  } else {
    assert.equal(env.USERPROFILE, 'real-home');
    assert.equal(env.HOME, 'real-home');
    assert.deepEqual(made, []);
  }
  assert.equal(env.CURSOR_API_KEY, 'present');
});

test('readCodexFallbackOrder は UTF-8 BOM 付きの順序ファイルを読める', () => {
  const dir = makeHomeWithEnv({});
  const claude = path.join(dir, '.claude');
  fs.mkdirSync(claude, { recursive: true });
  fs.writeFileSync(path.join(claude, 'codex-fallback-order.json'), '\uFEFF' + JSON.stringify(['cursor-agent', 'qwen']) + '\n');
  assert.deepEqual(readCodexFallbackOrder(dir), ['cursor-agent', 'qwen']);
});

test('executor ledger labels implementation and PONG/ok probes separately', () => {
  for (const promptText of ['Reply with exactly: PONG', 'Reply with exactly: ok', 'Reply with exactly: PONG. Do not modify any files.']) {
    const row = buildUsageRow({ result: { status: 0, outputChars: 4 }, model: 'test', seconds: 1, kind: 'implement', promptText });
    assert.equal(row.category, 'health_probe'); assert.equal(row.caller, 'codex-do');
    assert.ok(row.categorySource);
  }
  assert.equal(buildUsageRow({ result: { status: 0 }, model: 'test', seconds: 1, kind: 'implement', promptText: 'Implement feature' }).category, 'implement');
});

import { recordProbeResult } from './lib/health-probe-budget.mjs';
test('Codex health probes share success without refreshing last.at, retry failure and obey the cap', () => {
  const home = workDir(), file = path.join(home, '.claude', 'health-probe-budget.json');
  const at = new Date().getTime() - 60000;
  recordProbeResult({ provider: 'codex', file, now: at, ok: true, text: 'PONG' });
  const env = { ORGIAST_LLM_CATEGORY: 'health_probe', ORGIAST_HEALTH_PROBE_CYCLE: '0', ORGIAST_HEALTH_PROBE_SHARE_MIN: '120', ORGIAST_HEALTH_PROBE_DAILY_CAP: '1', CODEX_DO_MOCK_RESULTS: JSON.stringify([{ output: 'MUST_NOT_EXECUTE' }]) };
  const args = ['--force-native', '--cwd', home, '--model', 'sol', '--no-fallback', '--kind', 'verify', 'Reply with exactly: PONG'];
  const shared = run(args, { home, env });
  assert.equal(shared.status, 0, shared.stderr);
  assert.match(shared.stdout, /PONG/);
  assert.doesNotMatch(shared.stdout, /MUST_NOT_EXECUTE/);
  assert.match(shared.stderr, /\[probe-shared\]/);
  assert.equal(JSON.parse(fs.readFileSync(file)).last.codex.at, at);
  assert.equal(fs.existsSync(path.join(home, '.claude', 'executor-usage.jsonl')), false);
  recordProbeResult({ provider: 'codex', file, now: at, ok: false, error: 'cached failure' });
  const retry = run(args, { home, env: { ...env, CODEX_DO_MOCK_RESULTS: JSON.stringify([{ output: 'RECOVERED' }]) } });
  assert.equal(retry.status, 0, retry.stderr);
  assert.match(retry.stdout, /RECOVERED/);
  assert.doesNotMatch(retry.stderr, /\[probe-shared\]/);
  const state = JSON.parse(fs.readFileSync(file));
  assert.equal(state.count, 1);
  assert.equal(state.last.codex.ok, true);
  assert.ok(state.last.codex.at > at);
  const refused = run(args, { home, env: { ...env, ORGIAST_HEALTH_PROBE_CYCLE: '1' } });
  assert.equal(refused.status, 75, refused.stderr);
  assert.match(refused.stderr, /\[probe-budget\]/);
  assert.doesNotMatch(refused.stdout, /MUST_NOT_EXECUTE/);
});

test('Codex cheap-first direct backend shares its probe and child budget exit propagates', () => {
  const home = workDir(), file = path.join(home, '.claude', 'health-probe-budget.json');
  recordProbeResult({ provider: 'gemini', file, now: new Date().getTime(), ok: true, text: 'PONG' });
  fs.writeFileSync(path.join(home, '.claude', 'codex-fallback-order.json'), JSON.stringify(['gemini-cli']));
  const shared = run(['--cwd', home, '--kind', 'implement', 'Reply with exactly: PONG'], { home, env: {
    ...geminiOnPathEnv(), ORGIAST_LLM_CATEGORY: 'health_probe', ORGIAST_HEALTH_PROBE_CYCLE: '0', ORGIAST_HEALTH_PROBE_SHARE_MIN: '120', CODEX_DO_CHEAP_FIRST: '1', GEMINI_API_KEY: 'test-only', CODEX_DO_MOCK_RESULTS: JSON.stringify([{ output: 'MUST_NOT_EXECUTE' }]),
  } });
  assert.equal(shared.status, 0, shared.stderr);
  assert.match(shared.stderr, /\[probe-shared\] gemini/);
  assert.doesNotMatch(shared.stdout, /MUST_NOT_EXECUTE/);
  assert.equal(fs.existsSync(path.join(home, '.claude', 'executor-usage.jsonl')), false);

  const childHome = workDir();
  fs.mkdirSync(path.join(childHome, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(childHome, '.claude', 'codex-fallback-order.json'), JSON.stringify(['cheap-code:glm']));
  const refused = run(['--cwd', childHome, '--kind', 'implement', 'Reply with exactly: PONG'], { home: childHome, env: {
    ORGIAST_LLM_CATEGORY: 'health_probe', CODEX_DO_CHEAP_FIRST: '1', ZAI_API_KEY: 'test-only', CODEX_DO_MOCK_RESULTS: JSON.stringify([{ status: 75, stderr: '[probe-budget] capped' }]),
  } });
  assert.equal(refused.status, 75, refused.stderr);
  assert.equal(fs.existsSync(path.join(childHome, '.claude', 'executor-usage.jsonl')), false);
});

test('failed Codex health probe is attempted once and its real failure stays in the ledger', () => {
  const home = workDir();
  const result = run(['--force-native', '--cwd', home, '--model', 'sol', '--no-fallback', '--kind', 'verify', 'Reply with exactly: PONG'], { home, env: {
    ORGIAST_LLM_CATEGORY: 'health_probe', ORGIAST_HEALTH_PROBE_CYCLE: '0', ORGIAST_HEALTH_PROBE_DAILY_CAP: '100',
    CODEX_DO_MOCK_RESULTS: JSON.stringify([{ status: 1, stderr: 'mock probe failure' }, { status: 0, output: 'MUST_NOT_RETRY' }]),
  } });
  assert.equal(result.status, 1, result.stderr);
  assert.doesNotMatch(result.stdout, /MUST_NOT_RETRY/);
  const budget = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'health-probe-budget.json')));
  assert.equal(budget.count, 1);
  assert.equal(budget.shared, 0);
  assert.equal(budget.last.codex.ok, false);
  const rows = fs.readFileSync(path.join(home, '.claude', 'executor-usage.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].category, 'health_probe');
  assert.equal(rows[0].status, 'error');
});

test('縮小ガードは明記された .git と配下を除外し .gitignore は保護する', () => {
  const cwd = workDir();
  const marker = path.join(cwd, '.git');
  const ignore = path.join(cwd, '.gitignore');
  const config = path.join(cwd, 'nested', '.git', 'config');
  fs.mkdirSync(path.dirname(config), { recursive: true });
  for (const file of [marker, ignore, config]) fs.writeFileSync(file, 'original');
  assert.deepEqual(findShrinkGuardFiles(`".git" "${marker}" "${config}" ~/nested/.git/config .gitignore`, { cwd, home: cwd }), [ignore]);
});

test('縮小ガードは読み取り拒否のファイルに書かず、後続の消失ファイルを復元する', () => {
  const cwd = workDir();
  const snapshots = ['locked', 'missing'].map(name => ({
    file: path.join(cwd, name), content: Buffer.from('original'), bytes: 8, lines: 1,
  }));
  const writes = [];
  const results = restoreShrunkFiles(snapshots, {
    readFileImpl(file) {
      if (file === snapshots[0].file) throw Object.assign(new Error(), { code: 'EPERM' });
      return fs.readFileSync(file);
    },
    writeFileImpl(file, content) {
      writes.push(file);
      fs.writeFileSync(file, content);
    },
  });
  assert.deepEqual(writes, [snapshots[1].file]);
  assert.equal(results[0].skipped, 'unreadable');
  assert.deepEqual(fs.readFileSync(snapshots[1].file), snapshots[1].content);
});

test('CLI は復元できないファイルごとに一度だけ警告し、作業の終了コードを保つ', () => {
  const home = workDir();
  const preload = path.join(home, 'deny.cjs');
  fs.writeFileSync(preload, `
    const fs = require('node:fs');
    const path = require('node:path');
    const read = fs.readFileSync;
    const write = fs.writeFileSync;
    const locked = path.resolve('locked.txt');
    const blocked = path.resolve('blocked.txt');
    const deny = () => { throw Object.assign(new Error(), { code: 'EPERM' }); };
    let edited = false;
    fs.readFileSync = (file, ...args) => edited && file === locked ? deny() : read(file, ...args);
    fs.writeFileSync = (file, ...args) => {
      if (file === blocked && edited) deny();
      write(file, ...args);
      if (file === blocked) edited = true;
    };
  `);
  for (const status of [0, 1]) {
    for (const name of ['locked.txt', 'blocked.txt']) fs.writeFileSync(path.join(home, name), 'original');
    const result = run(['--cwd', home, '--lane', 'astra', '--no-fallback', 'locked.txt と blocked.txt を更新'], {
      home,
      env: {
        NODE_OPTIONS: `--require="${preload.replaceAll('\\', '/')}"`,
        CODEX_DO_MOCK_RESULTS: JSON.stringify([{ status, output: 'done', writeFiles: { 'blocked.txt': 'x' } }]),
      },
    });
    assert.equal(result.status, status, result.stderr);
    const warnings = result.stderr.split(/\r?\n/).filter(line => line.includes('shrink_guard_skipped:'));
    assert.equal(warnings.length, 2, result.stderr);
    assert.match(result.stderr, /locked\.txt \(unreadable: EPERM\)/);
    assert.match(result.stderr, /blocked\.txt \(unwriteable: EPERM\)/);
    assert.doesNotMatch(result.stderr, /shrink_guard_restored:/);
  }
});
