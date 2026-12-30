import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scanRescueBranches, isNoisePath, isNoiseBranch } from './rescue-review-scan.mjs';

// import.meta.url からスクリプトのディレクトリを求める。
// 手組みの file:// 剥がしは POSIX で先頭スラッシュまで削れて path.resolve が cwd 相対になり、
// パスが二重化して MODULE_NOT_FOUND になる(Windows では C:/ が残るため再現しない)。
function dirOf(metaUrl) {
  return path.dirname(fileURLToPath(metaUrl));
}

// 回帰ガード: 求めたスクリプトパスは絶対パスで実在し、cwd を変えても変わらない。
// 旧実装は POSIX で cwd を前置して二重化した(Linux CI でのみ再現)。
test('dirOf の解決結果は絶対パスで実在し cwd に依存しない', t => {
  const before = dirOf(import.meta.url);
  assert.ok(path.isAbsolute(before), `not absolute: ${before}`);
  assert.ok(fs.existsSync(path.join(before, 'rescue-review-scan.mjs')));
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  process.chdir(os.tmpdir());
  assert.equal(dirOf(import.meta.url), before);
});

// 実 git を叩く既定実装と同じシグネチャ (dir, args) の関数。
function realGit(dir, args, stdio) {
  return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: stdio ?? ['ignore', 'pipe', 'pipe'] });
}

function fixture(t, { featureBranch = false, squashedMerge = false, cherryPickedFirst = false, ignoredArtifact = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rescue-review-scan-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const repo = path.join(root, 'repo');
  fs.mkdirSync(repo);
  const gitRun = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'] });
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  gitRun('init', '-b', 'main');
  gitRun('config', 'user.name', 'Test');
  gitRun('config', 'user.email', 'test@example.invalid');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'base');
  gitRun('add', '.');
  gitRun('commit', '-m', 'base');

  if (ignoredArtifact) {
    fs.writeFileSync(path.join(repo, '.gitignore'), '.stall-sweeper/\n');
    gitRun('add', '.gitignore');
    gitRun('commit', '-m', 'ignore runtime artifacts');
    gitRun('checkout', '-b', 'rescue/ignored', 'main');
    fs.mkdirSync(path.join(repo, '.stall-sweeper'));
    fs.writeFileSync(path.join(repo, '.stall-sweeper', 'probe.evidence.md'), 'runtime evidence\n');
    gitRun('add', '-f', '.stall-sweeper/probe.evidence.md');
    gitRun('commit', '-m', 'rescue ignored artifact');
    gitRun('checkout', 'main');
  }

  // rescue/u1: a.txt を x に変更
  gitRun('checkout', '-b', 'rescue/u1', 'main');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'x');
  gitRun('add', '.');
  gitRun('commit', '-m', 'u1 change');
  gitRun('checkout', 'main');

  // rescue/u2: u1 と同一変更(内容が同じなのでパッチが一致し duplicate になる)
  gitRun('checkout', '-b', 'rescue/u2', 'main');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'x');
  gitRun('add', '.');
  gitRun('commit', '-m', 'u2 same change');
  gitRun('checkout', 'main');

  // rescue/cov: main と同一位置(変更コミット無し)
  gitRun('branch', 'rescue/cov', 'main');

  // rescue/u3: b.txt を新規追加
  gitRun('checkout', '-b', 'rescue/u3', 'main');
  fs.writeFileSync(path.join(repo, 'b.txt'), 'new');
  gitRun('add', '.');
  gitRun('commit', '-m', 'u3 add b');
  gitRun('checkout', 'main');

  // feat/f1: u3 と同一変更(別名の枝に保全されている = covered-by-branch の材料)
  if (featureBranch) {
    gitRun('checkout', '-b', 'feat/f1', 'main');
    fs.writeFileSync(path.join(repo, 'b.txt'), 'new');
    gitRun('add', '.');
    gitRun('commit', '-m', 'f1 same as u3');
    gitRun('checkout', 'main');
  }

  if (squashedMerge) {
    gitRun('checkout', '-b', 'rescue/squashed', 'main');
    fs.writeFileSync(path.join(repo, 'a.txt'), 'squashed');
    gitRun('add', '.');
    gitRun('commit', '-m', 'squashed change');
    gitRun('checkout', 'main');
    gitRun('merge', '--squash', 'rescue/squashed');
    gitRun('commit', '-m', 'squash merged');
  }
  if (cherryPickedFirst) {
    gitRun('checkout', '-b', 'rescue/partial', 'main');
    fs.writeFileSync(path.join(repo, 'a.txt'), 'p1');
    gitRun('add', '.');
    gitRun('commit', '-m', 'partial first');
    const first = git('rev-parse', 'HEAD').trim();
    fs.writeFileSync(path.join(repo, 'c.txt'), 'p2');
    gitRun('add', '.');
    gitRun('commit', '-m', 'partial second');
    gitRun('checkout', 'main');
    gitRun('cherry-pick', first);
  }

  return { root, repo, git };
}

const byBranch = list => Object.fromEntries(list.map(b => [b.branch, b]));

test('枝を切った後に squash-merge された枝は covered(already-upstream) になる', t => {
  const { repo } = fixture(t, { squashedMerge: true });
  assert.notEqual(realGit(repo, ['diff', 'main...rescue/squashed']), '');
  const m = byBranch(scanRescueBranches({ repo, main: 'main' }));
  assert.equal(m['rescue/squashed'].status, 'covered');
  assert.equal(m['rescue/squashed'].reason, 'already-upstream');
  assert.equal(m['rescue/cov'].reason, 'no-commits');
  assert.equal(m['rescue/u1'].status, 'unique');
  assert.equal(m['rescue/u2'].status, 'duplicate');
  assert.equal(m['rescue/u3'].status, 'unique');
  assert.equal(m['rescue/cov'].status, 'covered');
  assert.equal(m['rescue/squashed'].files, 1);
  assert.match(m['rescue/squashed'].fingerprint, /^[0-9a-f]{64}$/);
});

test('一部だけ取り込み済みの枝は unique のままになる', t => {
  const { repo } = fixture(t, { cherryPickedFirst: true });
  assert.match(realGit(repo, ['cherry', 'main', 'rescue/partial']), /^\+ /m);
  const m = byBranch(scanRescueBranches({ repo, main: 'main' }));
  assert.equal(m['rescue/partial'].status, 'unique');
});

test('cherry の失敗や空出力は既存の分類にフォールバックする', t => {
  const { repo } = fixture(t);
  for (const fail of [true, false]) {
    const git = (dir, args) => {
      if (args[0] === 'cherry') {
        if (fail) throw new Error('cherry failed');
        return '';
      }
      return realGit(dir, args);
    };
    const m = byBranch(scanRescueBranches({ repo, main: 'main', git }));
    assert.equal(m['rescue/u1'].status, 'unique');
    assert.equal(m['rescue/u2'].status, 'duplicate');
    assert.equal(m['rescue/u3'].status, 'unique');
    assert.equal(m['rescue/cov'].status, 'covered');
    assert.equal(Object.hasOwn(m['rescue/u1'], 'reason'), false);
  }
});

test('unique / duplicate / covered を分類し、元の変更だけを unique に残す', t => {
  const f = fixture(t);
  const m = byBranch(scanRescueBranches({ repo: f.repo, main: 'main' }));

  assert.equal(m['rescue/u1'].status, 'unique');
  assert.equal(m['rescue/u2'].status, 'duplicate');
  assert.equal(m['rescue/u2'].duplicateOf, 'rescue/u1');
  assert.equal(m['rescue/cov'].status, 'covered');
  assert.equal(m['rescue/u3'].status, 'unique');

  // 変更行数の集計
  assert.equal(m['rescue/u1'].files, 1);
  assert.equal(m['rescue/u1'].added, 1);
  assert.equal(m['rescue/u1'].deleted, 1);
  assert.equal(m['rescue/u3'].files, 1);
  assert.equal(m['rescue/u3'].added, 1);
  assert.equal(m['rescue/u3'].deleted, 0);

  // fingerprint は 16進64文字で、同一変更は一致する
  assert.match(m['rescue/u1'].fingerprint, /^[0-9a-f]{64}$/);
  assert.equal(m['rescue/u1'].fingerprint, m['rescue/u2'].fingerprint);
});

test('injected git の numstat 3列目を result.names に返す', () => {
  const git = (_dir, args) => {
    if (args[0] === 'for-each-ref') return args[2] === 'refs/heads/rescue/' ? 'rescue/names\n' : '';
    if (args[0] === 'diff' && args[1] === '--numstat') return '2\t1\ttools/a.mjs\n-\t-\tassets/image.bin\n';
    if (args[0] === 'diff') return 'diff --git a/tools/a.mjs b/tools/a.mjs\n+++ b/tools/a.mjs\n@@ -1 +1,2 @@\n-old\n+new\n+line\n';
    if (args[0] === 'cherry') return '+ abcdef1\n';
    if (args[0] === 'show') throw new Error('not present in main');
    throw new Error(`unexpected git args: ${args.join(' ')}`);
  };
  const [result] = scanRescueBranches({ repo: '/repo', main: 'main', compareRefs: [], ignoreCheck: false, git });
  assert.deepEqual(result.names, ['tools/a.mjs', 'assets/image.bin']);
});

test('戻り値はブランチ名昇順', t => {
  const f = fixture(t);
  const names = scanRescueBranches({ repo: f.repo, main: 'main' }).map(b => b.branch);
  assert.deepEqual(names, ['rescue/cov', 'rescue/u1', 'rescue/u2', 'rescue/u3']);
  assert.deepEqual(names, [...names].sort());
});

test('branches を渡すと指定した rescue ブランチだけを走査する', t => {
  const f = fixture(t);
  const names = scanRescueBranches({ repo: f.repo, main: 'main', branches: ['rescue/u3'] }).map(b => b.branch);
  assert.deepEqual(names, ['rescue/u3']);
});

test('branches の origin/ 付き名前はローカル rescue ブランチに一致する', t => {
  const f = fixture(t);
  const names = scanRescueBranches({ repo: f.repo, main: 'main', branches: ['origin/rescue/u1'] }).map(b => b.branch);
  assert.deepEqual(names, ['rescue/u1']);
});

test('branches 未指定なら従来どおり全 rescue ブランチを走査する', t => {
  const f = fixture(t);
  const names = scanRescueBranches({ repo: f.repo, main: 'main' }).map(b => b.branch);
  assert.deepEqual(names, ['rescue/cov', 'rescue/u1', 'rescue/u2', 'rescue/u3']);
});

test('git 失敗は該当枝だけ status=error にし、例外を外に出さない', t => {
  const f = fixture(t);
  const stub = (dir, args) => {
    if (args.includes('main...rescue/u2')) throw new Error('boom: synthetic git failure');
    return realGit(dir, args);
  };
  let result;
  assert.doesNotThrow(() => {
    result = scanRescueBranches({ repo: f.repo, main: 'main', git: stub });
  });
  const m = byBranch(result);
  assert.equal(m['rescue/u2'].status, 'error');
  assert.match(m['rescue/u2'].error, /boom/);
  assert.equal(m['rescue/u1'].status, 'unique');
  assert.equal(m['rescue/u3'].status, 'unique');
});

test('CLI --json は summary を正しく出す', t => {
  const f = fixture(t);
  const script = path.join(dirOf(import.meta.url), 'rescue-review-scan.mjs');
  const out = execFileSync(process.execPath, [script, '--repo', f.repo, '--main', 'main', '--json'], { encoding: 'utf8' });
  const parsed = JSON.parse(out);
  assert.equal(parsed.summary.unique, 2);
  assert.equal(parsed.summary.duplicate, 1);
  assert.equal(parsed.summary.covered, 1);
  assert.equal(parsed.summary.coveredByBranch, 0);
  assert.equal(parsed.summary.error, 0);
  assert.equal(parsed.summary.total, 4);
  assert.equal(parsed.branches.length, 4);
});

test('CLI 既定出力はサマリ行を先頭に出す', t => {
  const f = fixture(t);
  const script = path.join(dirOf(import.meta.url), 'rescue-review-scan.mjs');
  const out = execFileSync(process.execPath, [script, '--repo', f.repo, '--main', 'main'], { encoding: 'utf8' });
  const lines = out.trim().split('\n');
  assert.equal(lines[0], 'unique: 2 / duplicate: 1 / covered: 1 / covered-by-branch: 0 / covered-in-main: 0 / error: 0 / ignored-only: 0');
  assert.equal(lines.length, 5);
});

// 2026-10-25 の事故: `--todo` を付けずに生出力の "unique" だけを読み、
// 生成物(handoff-audit-knowledge.json)だけを変えた枝を「PR 化が必要」と誤起票した。
// 生出力でもレビュー対象外だと分かるように印を付ける。
test('unique でも全ファイルがノイズなら既定出力にレビュー対象外の印を付ける', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rescue-review-scan-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const repo = path.join(root, 'repo');
  fs.mkdirSync(repo);
  const gitRun = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'] });
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  gitRun('init', '-b', 'main');
  gitRun('config', 'user.name', 'Test');
  gitRun('config', 'user.email', 'test@example.invalid');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'base');
  gitRun('add', '.');
  gitRun('commit', '-m', 'base');

  // ノイズのみ: tools/handoff-audit-knowledge.json
  gitRun('checkout', '-b', 'rescue/knowledge-only', 'main');
  fs.mkdirSync(path.join(repo, 'tools'));
  fs.writeFileSync(path.join(repo, 'tools', 'handoff-audit-knowledge.json'), '[]\n');
  gitRun('add', '.');
  gitRun('commit', '-m', 'knowledge only');
  gitRun('checkout', 'main');

  // ノイズ + 通常ファイル: 印を付けてはいけない
  gitRun('checkout', '-b', 'rescue/mixed', 'main');
  fs.mkdirSync(path.join(repo, 'tools'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'tools', 'handoff-audit-knowledge.json'), '[1]\n');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'changed');
  gitRun('add', '.');
  gitRun('commit', '-m', 'mixed');
  gitRun('checkout', 'main');

  const script = path.join(dirOf(import.meta.url), 'rescue-review-scan.mjs');
  const out = execFileSync(process.execPath, [script, '--repo', repo, '--main', 'main'], { encoding: 'utf8' });
  const lines = out.trim().split('\n');
  const knowledgeLine = lines.find(l => l.includes('rescue/knowledge-only'));
  const mixedLine = lines.find(l => l.includes('rescue/mixed'));
  assert.match(knowledgeLine, /^unique\t/);
  assert.match(knowledgeLine, /\(no review target: all 1 file\(s\) are generated\/ignored\)$/);
  assert.match(mixedLine, /^unique\t/);
  assert.doesNotMatch(mixedLine, /no review target/);
});

test('別名の枝(feat/*)に同一変更があれば covered-by-branch に落とし unique を減らす', t => {
  const f = fixture(t, { featureBranch: true });
  const m = byBranch(scanRescueBranches({ repo: f.repo, main: 'main' }));

  assert.equal(m['rescue/u3'].status, 'covered-by-branch');
  assert.equal(m['rescue/u3'].coveredBy, 'feat/f1');
  // 別名の枝に保全済みなので unique は u1 だけになる
  assert.equal(m['rescue/u1'].status, 'unique');
  assert.equal(m['rescue/u2'].status, 'duplicate');
  assert.equal(m['rescue/cov'].status, 'covered');
});

test('compareRefs を空にすると照合せず unique に戻る', t => {
  const f = fixture(t, { featureBranch: true });
  const m = byBranch(scanRescueBranches({ repo: f.repo, main: 'main', compareRefs: [] }));
  assert.equal(m['rescue/u3'].status, 'unique');
});

// 実測: origin の sync-orgiast-main-* は origin/main との差分が約 90MB あり、
// spawnSync の既定 maxBuffer(1MB)だと ENOBUFS で error に落ちていた。
test('1MB を超える差分でも ENOBUFS で error にならず分類できる', t => {
  const f = fixture(t);
  f.git('checkout', '-b', 'rescue/large', 'main');
  fs.writeFileSync(path.join(f.repo, 'large.txt'), 'x'.repeat(2 * 1024 * 1024));
  f.git('add', '.');
  f.git('commit', '-m', 'large change');
  f.git('checkout', 'main');

  const m = byBranch(scanRescueBranches({ repo: f.repo, main: 'main' }));
  assert.equal(m['rescue/large'].status, 'unique');
  assert.equal(m['rescue/large'].files, 1);
});

test('照合先の git 失敗は握りつぶし、rescue 側の分類を壊さない', t => {
  const f = fixture(t, { featureBranch: true });
  const stub = (dir, args) => {
    if (args.length === 2 && args[0] === 'diff' && args[1] === 'main...feat/f1') {
      throw new Error('boom: synthetic compare-ref failure');
    }
    return realGit(dir, args);
  };
  const m = byBranch(scanRescueBranches({ repo: f.repo, main: 'main', git: stub }));
  assert.equal(m['rescue/u1'].status, 'unique');
  assert.equal(m['rescue/u2'].status, 'duplicate');
  assert.equal(m['rescue/cov'].status, 'covered');
  // 照合側が失敗した枝は covered-by-branch にならず unique のまま残る
  assert.equal(m['rescue/u3'].status, 'unique');
});

test('CLI --no-compare-refs は照合を切り、サマリに covered-by-branch を出す', t => {
  const f = fixture(t, { featureBranch: true });
  const script = path.join(dirOf(import.meta.url), 'rescue-review-scan.mjs');
  const withRefs = JSON.parse(execFileSync(process.execPath, [script, '--repo', f.repo, '--main', 'main', '--json'], { encoding: 'utf8' }));
  assert.equal(withRefs.summary.coveredByBranch, 1);
  assert.equal(withRefs.summary.unique, 1);
  const without = execFileSync(process.execPath, [script, '--repo', f.repo, '--main', 'main', '--no-compare-refs'], { encoding: 'utf8' });
  assert.equal(without.trim().split('\n')[0], 'unique: 2 / duplicate: 1 / covered: 1 / covered-by-branch: 0 / covered-in-main: 0 / error: 0 / ignored-only: 0');
});

test('gitignore 済みの実行時成果物だけの枝は ignored-only になる', t => {
  const f = fixture(t, { ignoredArtifact: true });
  const b = byBranch(scanRescueBranches({ repo: f.repo, main: 'main' }))['rescue/ignored'];
  assert.equal(b.status, 'ignored-only');
  assert.deepEqual(b.ignoredFiles, ['.stall-sweeper/probe.evidence.md']);
});

test('ignoreCheck=false なら ignored-only 判定を切って unique に戻る', t => {
  const f = fixture(t, { ignoredArtifact: true });
  const b = byBranch(scanRescueBranches({ repo: f.repo, main: 'main', ignoreCheck: false }))['rescue/ignored'];
  assert.equal(b.status, 'unique');
});

test('実行時成果物と通常ファイルが混在する枝は unique のまま', t => {
  const f = fixture(t, { ignoredArtifact: true });
  f.git('checkout', '-b', 'rescue/mixed', 'main');
  fs.mkdirSync(path.join(f.repo, '.stall-sweeper'));
  fs.writeFileSync(path.join(f.repo, '.stall-sweeper', 'x.md'), 'runtime\n');
  fs.writeFileSync(path.join(f.repo, 'b.txt'), 'normal\n');
  f.git('add', 'b.txt');
  f.git('add', '-f', '.stall-sweeper/x.md');
  f.git('commit', '-m', 'mixed rescue');
  f.git('checkout', 'main');
  const b = byBranch(scanRescueBranches({ repo: f.repo, main: 'main' }))['rescue/mixed'];
  assert.equal(b.status, 'unique');
});

test('CLI は ignored-only を JSON と既定サマリに出す', t => {
  const f = fixture(t, { ignoredArtifact: true });
  const script = path.join(dirOf(import.meta.url), 'rescue-review-scan.mjs');
  const args = [script, '--repo', f.repo, '--main', 'main'];
  const json = JSON.parse(execFileSync(process.execPath, [...args, '--json'], { encoding: 'utf8' }));
  assert.equal(json.summary.ignoredOnly, 1);
  const out = execFileSync(process.execPath, args, { encoding: 'utf8' });
  assert.match(out.trim().split('\n')[0], /ignored-only: 1/);
});

// 同じ共通祖先から rescue のドラフトと main の改訂版を別々に作る。
function supersededFixture(t, { novel = false, retainDeleted = false, missingFile = false } = {}) {
  const f = fixture(t);
  const write = text => fs.writeFileSync(path.join(f.repo, 'mode.js'), text);
  const commit = message => { f.git('add', '.'); f.git('commit', '-m', message); };
  write('legacyMode();\n');
  commit('legacy mode');
  f.git('checkout', '-b', 'rescue/draft');
  const shared = ['function nativeSandboxMode() {', 'const mode = "native";', 'record(mode);', 'return mode;', '}'];
  write(shared.join('\n') + '\n');
  commit('draft mode');
  f.git('checkout', 'main');
  if (missingFile) f.git('rm', 'mode.js');
  else write((retainDeleted ? 'legacyMode();\n' : '') + (novel ? 'unrelatedFeature();\n' : shared.join('\n') + '\nrecordLaneMode();\n'));
  commit('revised main mode');
  return f;
}

test('main が同じ箇所を改訂済みなら covered-in-main に分類する', t => {
  const f = supersededFixture(t);
  assert.notEqual(f.git('diff', 'main...rescue/draft'), '');
  const b = byBranch(scanRescueBranches({ repo: f.repo, main: 'main' }))['rescue/draft'];
  assert.equal(b.status, 'covered-in-main');
  assert.equal(b.coveredInMain.addedRatio, 1);
  assert.equal(b.coveredInMain.deletedStillInMainRatio, 0);
  const script = path.join(dirOf(import.meta.url), 'rescue-review-scan.mjs');
  const args = [script, '--repo', f.repo, '--main', 'main'];
  const out = execFileSync(process.execPath, args, { encoding: 'utf8' });
  assert.match(out, /covered-in-main: 1/);
  assert.ok(out.includes('covered-in-main\trescue/draft\t1\t5+/1-\t(added 5/5 in main, deleted 0/1 still in main)'));
  const json = JSON.parse(execFileSync(process.execPath, [...args, '--json'], { encoding: 'utf8' }));
  assert.equal(json.summary.coveredInMain, 1);
});

test('covered-in-main の対象だけなら比較 ref 一覧を取得しない', t => {
  const f = supersededFixture(t);
  const commands = [];
  const git = (dir, args) => {
    commands.push(args);
    return realGit(dir, args);
  };
  const results = scanRescueBranches({ repo: f.repo, main: 'main', branches: ['rescue/draft'], git });
  assert.equal(results[0].status, 'covered-in-main');
  assert.equal(commands.filter(args => args[0] === 'for-each-ref').length, 1, 'rescue ブランチ一覧以外の for-each-ref は呼ばない');
  assert.equal(commands.some(args => args[0] === 'for-each-ref' && args[2] !== 'refs/heads/rescue/'), false);
});

test('追加行が main に存在しない新規機能は unique のまま', t => {
  const f = supersededFixture(t, { novel: true });
  const b = byBranch(scanRescueBranches({ repo: f.repo, main: 'main' }))['rescue/draft'];
  assert.equal(b.status, 'unique');
  assert.equal(b.coveredInMain, undefined);
});

test('追加行が main にあっても削除行が残存すれば unique のまま', t => {
  const f = supersededFixture(t, { retainDeleted: true });
  const b = byBranch(scanRescueBranches({ repo: f.repo, main: 'main' }))['rescue/draft'];
  assert.equal(b.status, 'unique');
});

test('変更ファイルが main に存在しなければ unique に残す', t => {
  const f = supersededFixture(t, { missingFile: true });
  const b = byBranch(scanRescueBranches({ repo: f.repo, main: 'main' }))['rescue/draft'];
  assert.equal(b.status, 'unique');
});

function exactCoverageFixture(t, { differs = false } = {}) {
  const f = fixture(t);
  const target = path.join(f.repo, 'exact.js');
  fs.writeFileSync(target, 'keep();\nshared();\nshared();\n');
  f.git('add', 'exact.js');
  f.git('commit', '-m', 'exact base');
  f.git('checkout', '-b', 'rescue/exact');
  fs.writeFileSync(target, 'keep();\nshared();\n');
  f.git('add', 'exact.js');
  f.git('commit', '-m', 'remove one shared line');
  f.git('checkout', 'main');
  fs.writeFileSync(target, differs ? 'keep();\nmainOnly();\nshared();\n' : 'keep();\nshared();\n');
  fs.writeFileSync(path.join(f.repo, 'main-only.txt'), 'make the main patch-id distinct\n');
  f.git('add', '.');
  f.git('commit', '-m', 'independent main revision');
  return f;
}

test('触ったファイルが main と完全一致なら共通の削除行が残っていても exact covered-in-main になる', t => {
  const f = exactCoverageFixture(t);
  assert.equal(f.git('diff', '--name-only', 'main', 'rescue/exact', '--', 'exact.js').trim(), '');
  const b = byBranch(scanRescueBranches({ repo: f.repo, main: 'main' }))['rescue/exact'];
  assert.equal(b.status, 'covered-in-main');
  assert.deepEqual(b.coveredInMain, { exact: true });
});

test('触ったファイルが main と違えば exact covered-in-main にはしない', t => {
  const f = exactCoverageFixture(t, { differs: true });
  const b = byBranch(scanRescueBranches({ repo: f.repo, main: 'main' }))['rescue/exact'];
  assert.equal(b.status, 'unique');
  assert.equal(b.coveredInMain, undefined);
});

test('厳密判定の git diff は main と branch の二点比較を使う', t => {
  const f = exactCoverageFixture(t);
  const commands = [];
  const git = (dir, args) => {
    commands.push(args);
    return realGit(dir, args);
  };
  const [result] = scanRescueBranches({ repo: f.repo, main: 'main', branches: ['rescue/exact'], git });
  assert.equal(result.coveredInMain.exact, true);
  const exactDiff = commands.find(args => args[0] === 'diff' && args[1] === '--name-only' && args.includes('--'));
  assert.deepEqual(exactDiff.slice(0, 5), ['diff', '--name-only', 'main', 'rescue/exact', '--']);
  assert.equal(exactDiff.some(arg => arg === 'main...rescue/exact'), false);
});

test('isNoisePath は fleet 指令・実行時成果物・.tmp- をノイズと判定する', () => {
  for (const p of [
    'fleet-directives.json',
    'fleet-command.json',
    'tools/handoff-audit-knowledge.json',
    'logs/20261021.log',
    'runs/x/out.txt',
    '.work/notes.md',
    '.stall-sweeper/probe.evidence.md',
    '.codex-prompts/prompt-1.md',
    'tools/.tmp-abc123/output.txt',
    './logs/nested/deep.log',
    '.work/win\\style.md',
    '.tmp-not-a-dir/file.txt',
  ]) {
    assert.equal(isNoisePath(p), true, `expected noise: ${p}`);
  }
  for (const p of [
    'tools/rescue-review-scan.mjs',
    'tools/rescue-review-scan.test.mjs',
    'fleet-directives.json.bak',
    'tools/fleet-directives.json',
    'fleet-command.json.example',
    'logs.md',
    'runs.txt',
    'src/logs/handler.ts',
    'tools/handoff-audit-knowledge.json.bak',
    '',
    null,
  ]) {
    assert.equal(isNoisePath(p), false, `expected non-noise: ${p}`);
  }
});

test('isNoiseBranch は rescue/sync-* 系だけをノイズと判定する', () => {
  for (const name of ['rescue/sync-orgiast-main-20261021', 'rescues/sync-x', 'origin/rescue/sync-orgiast-main-1']) {
    assert.equal(isNoiseBranch(name), true, `expected noise branch: ${name}`);
  }
  for (const name of ['rescue/auto-session-20261021-101010', 'rescue/syncx', 'rescue/syncorg', 'rescue/u1', 'feature/sync-x', '']) {
    assert.equal(isNoiseBranch(name), false, `expected non-noise branch: ${name}`);
  }
});

// --todo 用: 同期枝と「全ファイルがノイズ」の枝を足したフィクスチャ。
function todoFixture(t) {
  const f = fixture(t);
  // 枝名が同期枝 → ファイルは通常でも除外
  f.git('checkout', '-b', 'rescue/sync-orgiast-main-20261021', 'main');
  fs.writeFileSync(path.join(f.repo, 'sync.txt'), 'synced\n');
  f.git('add', '.');
  f.git('commit', '-m', 'sync branch change');
  f.git('checkout', 'main');

  // 全ファイルがノイズ → 除外
  f.git('checkout', '-b', 'rescue/noisy', 'main');
  fs.writeFileSync(path.join(f.repo, 'fleet-directives.json'), '{}\n');
  fs.mkdirSync(path.join(f.repo, 'logs'), { recursive: true });
  fs.writeFileSync(path.join(f.repo, 'logs', 'run.log'), 'noise\n');
  f.git('add', '-f', '.');
  f.git('commit', '-m', 'noise only rescue');
  f.git('checkout', 'main');

  // ノイズ + 通常ファイル混在 → 残す
  f.git('checkout', '-b', 'rescue/mixednoise', 'main');
  fs.writeFileSync(path.join(f.repo, 'fleet-command.json'), '{}\n');
  fs.writeFileSync(path.join(f.repo, 'd.txt'), 'real\n');
  f.git('add', '.');
  f.git('commit', '-m', 'mixed noise rescue');
  f.git('checkout', 'main');
  return f;
}

test('CLI --todo は同期枝とノイズのみの枝を除外してレビュー TODO を出す', t => {
  const f = todoFixture(t);
  const script = path.join(dirOf(import.meta.url), 'rescue-review-scan.mjs');
  const out = execFileSync(process.execPath, [script, '--repo', f.repo, '--main', 'main', '--todo'], { encoding: 'utf8' });
  const lines = out.trim().split('\n');
  // unique は u1/u3/sync/noisy/mixednoise の5本 → 実対象は u1/u3/mixednoise の3本
  assert.equal(lines[0], '## rescue レビュー TODO (unique 5 → 実対象 3)');
  assert.deepEqual(lines.slice(1).map(l => /^\- \[ \] (\S+) —/.exec(l)[1]), ['rescue/mixednoise', 'rescue/u1', 'rescue/u3']);
  assert.ok(!out.includes('rescue/sync-orgiast-main-20261021'));
  assert.ok(!out.includes('rescue/noisy'));
  assert.match(out, /^- \[ \] rescue\/u1 — 1 files 1\+\/1- \(a\.txt\)$/m);
  assert.match(out, /^- \[ \] rescue\/mixednoise — 2 files 2\+\/0- \(d\.txt, fleet-command\.json\)$/m);
});

test('CLI --todo は実対象が無ければ (なし) を出す', t => {
  const f = fixture(t);
  const script = path.join(dirOf(import.meta.url), 'rescue-review-scan.mjs');
  // u1/u3 は unique のままなので、unique 0 にはならない → ノイズだけの枝を1本足して残りを除外できないことを確認
  const out = execFileSync(process.execPath, [script, '--repo', f.repo, '--main', 'main', '--todo'], { encoding: 'utf8' });
  assert.equal(out.trim().split('\n')[0], '## rescue レビュー TODO (unique 2 → 実対象 2)');

  // 全 unique がノイズ相当になる枝だけのリポジトリ
  const g = fs.mkdtempSync(path.join(os.tmpdir(), 'rescue-review-scan-todo-'));
  t.after(() => fs.rmSync(g, { recursive: true, force: true }));
  const gitRun = (...args) => execFileSync('git', ['-C', g, ...args], { encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'] });
  const git = (...args) => execFileSync('git', ['-C', g, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  gitRun('init', '-b', 'main');
  gitRun('config', 'user.name', 'Test');
  gitRun('config', 'user.email', 'test@example.invalid');
  fs.writeFileSync(path.join(g, 'a.txt'), 'base');
  gitRun('add', '.');
  gitRun('commit', '-m', 'base');
  gitRun('checkout', '-b', 'rescue/onlynoise', 'main');
  fs.mkdirSync(path.join(g, '.work'));
  fs.writeFileSync(path.join(g, '.work', 'scratch.md'), 'x\n');
  gitRun('add', '-f', '.');
  gitRun('commit', '-m', 'only noise');
  gitRun('checkout', 'main');
  const empty = execFileSync(process.execPath, [script, '--repo', g, '--main', 'main', '--todo'], { encoding: 'utf8' });
  assert.deepEqual(empty.trim().split('\n'), ['## rescue レビュー TODO (unique 1 → 実対象 0)', '- (なし)']);
});

test('CLI --todo と --json 併用時は --json が優先される', t => {
  const f = todoFixture(t);
  const script = path.join(dirOf(import.meta.url), 'rescue-review-scan.mjs');
  const out = execFileSync(process.execPath, [script, '--repo', f.repo, '--main', 'main', '--todo', '--json'], { encoding: 'utf8' });
  const parsed = JSON.parse(out);
  assert.equal(parsed.summary.unique, 5);
  assert.ok(!out.includes('## rescue レビュー TODO'));
});
