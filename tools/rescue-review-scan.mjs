// rescue/* ブランチのうち「本当に人間のレビューが必要なもの」だけを列挙する読み取り専用スキャナ。
// main に取り込み済み(covered)・他枝と同一変更(duplicate)を除外し、unique だけを残す。
// git cherry で、枝を切った後に main へ取り込まれた変更も covered と判定する。
// ネットワークアクセスなし・ファイル書き込みなし(git の読み取りのみ)。
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// spawnSync の既定 maxBuffer(1MB)を超える差分でも ENOBUFS で分類を落とさないための上限。
// 実測: origin の sync-orgiast-main-* は origin/main との three-dot 差分が約 90MB。
// 枝は順次処理するのでピークは1枝分に収まる。
const MAX_GIT_STDOUT_BYTES = 256 * 1024 * 1024;

// git の既定実装。dir で git を実行し stdout を返す。失敗時は例外を投げる。
function defaultGit(dir, args) {
  const result = spawnSync('git', ['-C', dir, ...args], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    maxBuffer: MAX_GIT_STDOUT_BYTES,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const firstLine = (result.stderr || result.stdout || '').trim().split('\n')[0];
    throw new Error(firstLine || `git ${args.join(' ')} failed (status ${result.status})`);
  }
  return result.stdout;
}

// 人間のレビュー対象にならない「ノイズ」パス。fleet 指令ファイル・実行時成果物など、
// rescue に巻き込まれても中身を読む価値がないものを列挙する。
const NOISE_FILES = new Set(['fleet-directives.json', 'fleet-command.json', 'tools/handoff-audit-knowledge.json']);
const NOISE_DIR_PREFIXES = ['.stall-sweeper/', '.work/', 'runs/', 'logs/', '.codex-prompts/'];

export function isNoisePath(p) {
  if (typeof p !== 'string') return false;
  const normalized = p.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (!normalized) return false;
  if (NOISE_FILES.has(normalized)) return true;
  if (normalized.split('/').some(segment => segment.startsWith('.tmp-'))) return true;
  return NOISE_DIR_PREFIXES.some(prefix => normalized.startsWith(prefix));
}

// rescue/sync-* 系(自動同期枝。枝名 typo の rescue/syncs-* も拾う)はレビュー対象外。
export function isNoiseBranch(name) {
  return typeof name === 'string' && /(^|\/)rescue[s]?\/sync-/.test(name);
}

function fingerprintOf(patch) {
  return crypto.createHash('sha256').update(patch).digest('hex');
}

// --numstat 出力から files/added/deleted を集計。binary 行("-" "-")は files にのみ数える。
function sumNumstat(text) {
  let files = 0;
  let added = 0;
  let deleted = 0;
  const names = [];
  for (const line of String(text).split(/\r?\n/)) {
    if (!line.trim()) continue;
    files += 1;
    const [a, d, name] = line.split('\t');
    if (/^\d+$/.test(a)) added += Number(a);
    if (/^\d+$/.test(d)) deleted += Number(d);
    if (name !== undefined) names.push(name);
  }
  return { files, added, deleted, names };
}

// 差分の全ファイルが main 側の .gitignore 対象なら、その一覧を返す。
// check-ignore は一致なしを exit 1 で返すため、失敗時は判定不能として null にする。
function ignoredOnlyFiles({ git, dir, main, branch }) {
  let names;
  let ignored;
  try {
    names = git(dir, ['diff', '--name-only', `${main}...${branch}`])
      .split(/\r?\n/)
      .map(name => name.trim())
      .filter(Boolean);
    if (names.length === 0) return null;
    ignored = new Set(git(dir, ['check-ignore', '--', ...names])
      .split(/\r?\n/)
      .map(name => name.trim())
      .filter(Boolean));
  } catch {
    return null;
  }
  return names.every(name => ignored.has(name)) ? { names } : null;
}

// rescue ブランチ名を昇順で列挙する。
function listBranches(git, repo, includeRemote) {
  const patterns = ['refs/heads/rescue/'];
  if (includeRemote) patterns.push('refs/remotes/origin/rescue/');
  const seen = new Set();
  const names = [];
  for (const pattern of patterns) {
    const out = git(repo, ['for-each-ref', '--format=%(refname:short)', pattern]);
    for (const line of String(out).split('\n')) {
      const name = line.trim();
      if (!name || seen.has(name)) continue;
      seen.add(name);
      names.push(name);
    }
  }
  return names.sort();
}

// rescue 枝かどうか(ローカル名 rescue/x と origin/rescue/x の両方を拾う)。
function isRescueName(name) {
  return /(^|\/)rescue\//.test(name);
}

// 照合先(非 rescue)の ref 名を昇順で列挙する。main 自身は差分が空になるので実質除外される。
function listCompareRefs(git, repo, patterns) {
  const seen = new Set();
  const names = [];
  for (const pattern of patterns) {
    const out = git(repo, ['for-each-ref', '--format=%(refname:short)', pattern]);
    for (const line of String(out).split('\n')) {
      const name = line.trim();
      if (!name || seen.has(name) || isRescueName(name)) continue;
      seen.add(name);
      names.push(name);
    }
  }
  return names.sort();
}

// 照合先 ref の three-dot 差分を指紋化し「指紋 → 先頭 ref」の対応を作る。
// 空差分(main の祖先など)は載せない。1 本の diff 失敗はその ref を飛ばすだけに留める。
function fingerprintMapForRefs({ git, dir, main, refs }) {
  const map = new Map();
  for (const ref of refs) {
    let patch;
    try {
      patch = git(dir, ['diff', `${main}...${ref}`]);
    } catch {
      continue;
    }
    if (patch === '') continue;
    const fingerprint = fingerprintOf(patch);
    if (!map.has(fingerprint)) map.set(fingerprint, ref);
  }
  return map;
}

// パッチを再利用し、全変更ファイルの追加・削除行を main と逐語比較する。
function coverageInMain({ git, dir, main, patch, files }) {
  const changes = [];
  let current;
  let inHunk = false;
  for (const line of patch.split('\n')) {
    if (line.startsWith('diff --git ')) {
      current = null;
      inHunk = false;
    } else if (!inHunk && line.startsWith('+++ b/')) {
      current = { file: line.slice(6), added: [], deleted: [] };
      changes.push(current);
    } else if (line.startsWith('@@ ')) {
      inHunk = true;
    } else if (inHunk && current && (line[0] === '+' || line[0] === '-')) {
      const text = line.slice(1).trim();
      if (text) current[line[0] === '+' ? 'added' : 'deleted'].push(text);
    }
  }
  // 削除ファイルや binary 等、全ファイルを照合できなければ判定しない。
  if (changes.length !== files) return null;
  let addedLines = 0;
  let addedInMain = 0;
  let deletedLines = 0;
  let deletedStillInMain = 0;
  for (const change of changes) {
    let lines;
    try {
      lines = new Set(git(dir, ['show', `${main}:${change.file}`]).split('\n').map(line => line.trim()));
    } catch {
      return null;
    }
    addedLines += change.added.length;
    addedInMain += change.added.filter(line => lines.has(line)).length;
    deletedLines += change.deleted.length;
    deletedStillInMain += change.deleted.filter(line => lines.has(line)).length;
  }
  if (!addedLines) return null;
  const addedRatio = addedInMain / addedLines;
  const deletedStillInMainRatio = deletedLines ? deletedStillInMain / deletedLines : 0;
  return addedRatio >= 0.8 && deletedStillInMainRatio <= 0.2
    ? { addedRatio, deletedStillInMainRatio, addedLines, addedInMain, deletedLines, deletedStillInMain }
    : null;
}

// branch が触った全パスについて、現在の main と branch の内容が完全一致するかを
// two-dot 相当の二点比較で確認する。判定不能時は従来の行単位判定へフォールバックする。
function exactlyCoveredByMain({ git, dir, main, branch, names }) {
  if (!Array.isArray(names) || names.length === 0) return false;
  try {
    return git(dir, ['diff', '--name-only', main, branch, '--', ...names]).trim() === '';
  } catch {
    return false;
  }
}

export function scanRescueBranches({
  repo,
  main = 'origin/main',
  includeRemote = false,
  branches,
  compareRefs = ['refs/heads/', 'refs/remotes/origin/'],
  ignoreCheck = true,
  git = defaultGit,
} = {}) {
  const dir = repo || '.';
  // 重複判定はブランチ名昇順で「先に出現した方」を正とする。
  let listedBranches = listBranches(git, dir, includeRemote);
  if (Array.isArray(branches) && branches.length > 0) {
    const allowed = new Set(branches.flatMap(branch => [branch, branch.startsWith('origin/') ? branch.slice(7) : branch]));
    listedBranches = listedBranches.filter(branch => allowed.has(branch) || allowed.has(branch.startsWith('origin/') ? branch.slice(7) : branch));
  }
  // 別名の枝(feat/*, fix/* 等)に同一の変更が保全されている rescue 枝は、人間が独立に
  // レビューすべき対象ではないので covered-by-branch に落とす。
  let coveredByFingerprintCache = null;
  function getCoveredByFingerprint() {
    if (coveredByFingerprintCache) return coveredByFingerprintCache;
    if (!compareRefs || compareRefs.length === 0) {
      coveredByFingerprintCache = new Map();
      return coveredByFingerprintCache;
    }
    try {
      coveredByFingerprintCache = fingerprintMapForRefs({ git, dir, main, refs: listCompareRefs(git, dir, compareRefs) });
    } catch {
      coveredByFingerprintCache = new Map();
    }
    return coveredByFingerprintCache;
  }
  const firstByFingerprint = new Map();
  const results = [];
  for (const branch of listedBranches) {
    let patch;
    let numstat;
    try {
      // three-dot で branch 自身の変更のみを取る。
      patch = git(dir, ['diff', `${main}...${branch}`]);
      numstat = git(dir, ['diff', '--numstat', `${main}...${branch}`]);
    } catch (err) {
      const message = String(err && err.message ? err.message : err).split('\n')[0];
      results.push({ branch, files: 0, added: 0, deleted: 0, fingerprint: null, status: 'error', error: message });
      continue;
    }
    const { files, added, deleted, names } = sumNumstat(numstat);
    const fingerprint = fingerprintOf(patch);
    if (patch === '') {
      results.push({ branch, files, added, deleted, names, fingerprint, status: 'covered', reason: 'no-commits' });
      continue;
    }
    let alreadyUpstream = false;
    try {
      const lines = git(dir, ['cherry', main, branch]).split(/\r?\n/).filter(line => line.trim() !== '');
      alreadyUpstream = lines.length > 0 && lines.every(line => line.startsWith('- '));
    } catch {
      // 判定不能なら既存の分類にフォールバックし、レビュー対象を残す。
    }
    if (alreadyUpstream) {
      results.push({ branch, files, added, deleted, names, fingerprint, status: 'covered', reason: 'already-upstream' });
      continue;
    }
    if (ignoreCheck) {
      const ignored = ignoredOnlyFiles({ git, dir, main, branch });
      if (ignored) {
        results.push({ branch, files, added, deleted, names, fingerprint, status: 'ignored-only', ignoredFiles: ignored.names });
        continue;
      }
    }
    if (firstByFingerprint.has(fingerprint)) {
      results.push({ branch, files, added, deleted, names, fingerprint, status: 'duplicate', duplicateOf: firstByFingerprint.get(fingerprint) });
      continue;
    }
    firstByFingerprint.set(fingerprint, branch);
    if (exactlyCoveredByMain({ git, dir, main, branch, names })) {
      results.push({ branch, files, added, deleted, names, fingerprint, status: 'covered-in-main', coveredInMain: { exact: true } });
      continue;
    }
    const coveredInMain = coverageInMain({ git, dir, main, patch, files });
    if (coveredInMain) {
      results.push({ branch, files, added, deleted, names, fingerprint, status: 'covered-in-main', coveredInMain });
      continue;
    }
    const coveredBy = getCoveredByFingerprint().get(fingerprint);
    if (coveredBy) {
      results.push({ branch, files, added, deleted, names, fingerprint, status: 'covered-by-branch', coveredBy });
    } else {
      results.push({ branch, files, added, deleted, names, fingerprint, status: 'unique' });
    }
  }
  results.sort((a, b) => (a.branch < b.branch ? -1 : a.branch > b.branch ? 1 : 0));
  return results;
}

function summarize(branches) {
  const summary = { unique: 0, duplicate: 0, covered: 0, coveredByBranch: 0, coveredInMain: 0, error: 0, ignoredOnly: 0, total: branches.length };
  for (const b of branches) {
    if (b.status === 'covered-in-main') summary.coveredInMain += 1;
    else if (b.status === 'covered-by-branch') summary.coveredByBranch += 1;
    else if (b.status === 'ignored-only') summary.ignoredOnly += 1;
    else if (Object.prototype.hasOwnProperty.call(summary, b.status)) summary[b.status] += 1;
  }
  return summary;
}

// --todo 用: 枝の three-dot 差分の変更ファイル一覧。失敗時は null(判定不能)。
function changedFiles({ git, dir, main, branch }) {
  try {
    return git(dir, ['diff', '--name-only', `${main}...${branch}`])
      .split(/\r?\n/)
      .map(name => name.trim())
      .filter(Boolean);
  } catch {
    return null;
  }
}

function formatTodoLine({ branch, names }) {
  const head = `- [ ] ${branch.branch} — ${branch.files} files ${branch.added}+/${branch.deleted}-`;
  if (names.length === 0) return head;
  const shown = names.slice(0, 3).join(', ');
  const trailer = names.length > 3 ? `, …` : '';
  return `${head} (${shown}${trailer})`;
}

// unique のうち、同期枝と「全ファイルがノイズ」の枝を落としたレビュー TODO を組み立てる。
// ファイル一覧が取れなかった枝はレビューを落とさない側(残す)に倒す。
export function todoLines({ branches, git, dir, main }) {
  const unique = branches.filter(b => b.status === 'unique');
  const targets = [];
  for (const b of unique) {
    if (isNoiseBranch(b.branch)) continue;
    const names = changedFiles({ git, dir, main, branch: b.branch });
    if (names && names.length > 0 && names.every(isNoisePath)) continue;
    targets.push({ branch: b, names: names || [] });
  }
  const lines = [`## rescue レビュー TODO (unique ${unique.length} → 実対象 ${targets.length})`];
  if (targets.length === 0) lines.push('- (なし)');
  for (const target of targets) lines.push(formatTodoLine(target));
  return lines;
}

function parseArgs(argv) {
  const opts = {
    repo: '.',
    main: 'origin/main',
    includeRemote: false,
    json: false,
    todo: false,
    compareRefs: ['refs/heads/', 'refs/remotes/origin/'],
    ignoreCheck: true,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--repo') opts.repo = argv[i + 1];
    else if (a === '--main') opts.main = argv[i + 1];
    else if (a === '--include-remote') opts.includeRemote = true;
    else if (a === '--compare-refs') opts.compareRefs.push(argv[i + 1]);
    else if (a === '--no-compare-refs') opts.compareRefs = [];
    else if (a === '--no-ignore-check') opts.ignoreCheck = false;
    else if (a === '--json') opts.json = true;
    else if (a === '--todo') opts.todo = true;
  }
  return opts;
}

function formatLine(b) {
  const base = `${b.status}\t${b.branch}\t${b.files}\t${b.added}+/${b.deleted}-`;
  if (b.status === 'duplicate' && b.duplicateOf) return `${base}\t(duplicate of ${b.duplicateOf})`;
  if (b.status === 'covered-by-branch' && b.coveredBy) return `${base}\t(covered by ${b.coveredBy})`;
  if (b.status === 'ignored-only') return `${base}\t(all ${b.ignoredFiles.length} file(s) gitignored)`;
  if (b.status === 'covered-in-main') {
    const c = b.coveredInMain;
    return `${base}\t(added ${c.addedInMain}/${c.addedLines} in main, deleted ${c.deletedStillInMain}/${c.deletedLines} still in main)`;
  }
  if (b.status === 'error' && b.error) return `${base}\t(${b.error})`;
  // unique でも全ファイルがノイズ(生成物・実行時成果物)なら --todo ではレビュー対象から外れる。
  // 生出力だけを見て「unique だから PR 化が必要」と誤読する事故(2026-10-25)を防ぐため、印を付ける。
  if (b.status === 'unique' && Array.isArray(b.names) && b.names.length > 0 && b.names.every(isNoisePath)) {
    return `${base}\t(no review target: all ${b.names.length} file(s) are generated/ignored)`;
  }
  return base;
}

function run(argv, { git = defaultGit } = {}) {
  const opts = parseArgs(argv);
  let branches;
  try {
    branches = scanRescueBranches({
      repo: opts.repo,
      main: opts.main,
      includeRemote: opts.includeRemote,
      compareRefs: opts.compareRefs,
      ignoreCheck: opts.ignoreCheck,
      git,
    });
  } catch (err) {
    process.stderr.write(`rescue-review-scan: ${err && err.message ? err.message : err}\n`);
    return;
  }
  const summary = summarize(branches);
  // --json 併用時は --json を優先する。
  if (opts.json) {
    process.stdout.write(`${JSON.stringify({ repo: opts.repo, main: opts.main, summary, branches }, null, 2)}\n`);
    return;
  }
  if (opts.todo) {
    const lines = todoLines({ branches, git, dir: opts.repo || '.', main: opts.main });
    process.stdout.write(`${lines.join('\n')}\n`);
    return;
  }
  const lines = [
    `unique: ${summary.unique} / duplicate: ${summary.duplicate} / covered: ${summary.covered} / covered-by-branch: ${summary.coveredByBranch} / covered-in-main: ${summary.coveredInMain} / error: ${summary.error} / ignored-only: ${summary.ignoredOnly}`,
  ];
  for (const b of branches) lines.push(formatLine(b));
  process.stdout.write(`${lines.join('\n')}\n`);
}

// CLI 直接実行時のみ run する。
// 手組みの file:// 剥がしは POSIX で先頭スラッシュまで削れて path.resolve が cwd 相対になり、
// 常に「メインモジュールでない」と誤判定して無言で何も出力しなくなる。
function isMainModule() {
  if (!process.argv[1]) return false;
  const invoked = path.resolve(process.argv[1]);
  const self = fileURLToPath(import.meta.url);
  return process.platform === 'win32'
    ? self.toLowerCase() === invoked.toLowerCase()
    : self === invoked;
}

if (isMainModule()) {
  run(process.argv.slice(2));
  process.exitCode = 0;
}
