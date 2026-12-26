#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync as defaultSpawnSync } from 'node:child_process';
import { isEntry } from './is-entry.mjs';
import { publishSeatPr } from './pr-land.mjs';
import { readFromDrive, writeToDrive, resolveToken } from './lib/fleet-directives-drive.mjs';

/** 10分以上古い index.lock は残骸扱い（稼働中の git は秒単位で解放する）。 */
export const STALE_INDEX_LOCK_MS = 10 * 60 * 1000;

/**
 * 専用クローンへの排他アクセスを確保する（同一PCで同時に fleet-directive-send --push が
 * 起動しないようにする）。ロックファイル ~/.claude/fleet-directives.lock を使う。
 * 所有者プロセスが死んでいる場合は回収する。
 * @returns {Function|null} release() 関数、取得できなければ null
 */
export function acquireDirectiveLock(home = os.homedir(), {
  lockFile: customLockFile, pid = process.pid, kill = process.kill,
} = {}) {
  const file = customLockFile || path.join(home, '.claude', 'fleet-directives.lock');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const fd = fs.openSync(file, 'wx', 0o600);
      try { fs.writeFileSync(fd, String(pid)); } finally { fs.closeSync(fd); }
      return () => { try { fs.unlinkSync(file); } catch (e) { if (e.code !== 'ENOENT') throw e; } };
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const raw = (() => { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } })();
      const owner = Number(raw);
      if (!(owner > 0)) return null;
      try { kill(owner, 0); return null; } catch (err) { if (err.code !== 'ESRCH') throw err; }
      try { fs.unlinkSync(file); } catch (err) { if (err.code === 'ENOENT') continue; throw err; }
    }
  }
  return null;
}

export function directiveId(kind, date = new Date(), randomInt = (max) => crypto.randomInt(max)) {
  const stamp = date.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  return `${kind}-${stamp}-${String(randomInt(10_000)).padStart(4, '0')}`;
}

export function directiveBranchName(hostname, date) {
  return `fleet-directives/${hostname.replace(/[^A-Za-z0-9._-]/g, '-')}-${date.toISOString().replace(/\D/g, '').slice(0, 14)}`;
}

function valueAfter(argv, name) {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : undefined;
}

export function pruneDirectives(directives, now = Date.now()) {
  return directives.filter((item) => !item.processed && !item.processedAt && (!item.expiresAt || Date.parse(item.expiresAt) >= now));
}

function directivePrClient(repo, spawnSync) {
  const gh = args => {
    const result = spawnSync('gh', args, {
      cwd: repo, stdio: ['ignore', 'pipe', 'pipe'], shell: false, windowsHide: true,
      encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024,
    });
    if (result.error || result.status !== 0) {
      throw new Error(String(result.stderr || result.error?.message || result.stdout || 'gh failed').trim());
    }
    return result.stdout || '';
  };
  let repository;
  const name = () => repository ||= JSON.parse(gh(['repo', 'view', '--json', 'nameWithOwner'])).nameWithOwner;
  return {
    listOpenPrs: () => {
      const [owner, repoName] = name().split('/');
      const query = `query($owner:String!, $name:String!, $endCursor:String) {
        repository(owner:$owner, name:$name) {
          pullRequests(states:OPEN, baseRefName:"main", first:100, after:$endCursor) {
            nodes { number headRefName headRefOid mergeStateStatus }
            pageInfo { hasNextPage endCursor }
          }
        }
      }`;
      const pages = JSON.parse(gh(['api', 'graphql', '--paginate', '--slurp',
        '-f', `owner=${owner}`, '-f', `name=${repoName}`, '-f', `query=${query}`]));
      return pages.flatMap(page => page.data.repository.pullRequests.nodes);
    },
    readPrDirectives: pr => {
      const ref = pr ? (pr.headRefOid || pr.headRefName) : 'main';
      const file = JSON.parse(gh(['api', '--method', 'GET',
        `repos/${name()}/contents/fleet-directives.json`, '-f', `ref=${ref}`]));
      if (file.encoding !== 'base64' || typeof file.content !== 'string') throw new Error('指令ファイルを取得できません');
      return JSON.parse(Buffer.from(file.content, 'base64').toString('utf8').replace(/^\uFEFF/, ''));
    },
    // --delete-branch は付けない。元の指令は旧ブランチにも残す。
    closePr: (pr, comment) => gh(['pr', 'close', String(pr.number), '--repo', name(), '--comment', comment]),
  };
}

function directiveList(value) {
  const directives = Array.isArray(value) ? value : value?.directives;
  if (!Array.isArray(directives) || directives.some(item => !item || typeof item.id !== 'string' || !item.id)) {
    throw new Error('指令一覧の形式が不正です');
  }
  return directives;
}

/**
 * readPrDirectives(pr, repo) は配列または { directives } を返す。pr=null は main。
 * closePr(pr, comment, repo) は同期処理で、失敗時は例外を投げる。
 * carryOver の旧PRは finalizeCarried(published) を新PR作成成功後に呼ぶまで閉じない。
 * dryRun は読み取りのみ。plan に予定、closed* には実際に閉じたPR番号を返す。
 */
export function sweepDirectivePrs({
  repo, now = Date.now(), listOpenPrs, readPrDirectives, closePr,
  spawnSync = defaultSpawnSync, dryRun = false, mainDirectives,
} = {}) {
  const client = directivePrClient(repo, spawnSync);
  listOpenPrs ||= client.listOpenPrs;
  readPrDirectives ||= client.readPrDirectives;
  closePr ||= client.closePr;
  const timestamp = typeof now === 'function' ? now() : Number(now);
  const result = { closedExpired: [], closedMerged: [], carryOver: [], closedCarried: [], warnings: [], plan: [] };
  const pending = [], carriedIds = new Set();
  const warn = (context, error) => result.warnings.push(`fleet-directive-send: warn: ${context}: ${String(error.message || error).replace(/[\r\n]+/g, ' ')}`);
  const close = (pr, reason, comment) => {
    try {
      closePr(pr, comment, repo);
      result[reason].push(pr.number);
    } catch (error) { warn(`PR #${pr.number}`, error); }
  };
  result.finalizeCarried = published => {
    if (dryRun || !Number.isInteger(published?.number) || published.number <= 0) return;
    for (const pr of pending) {
      if (pr.number !== published.number && !result.closedCarried.includes(pr.number)) {
        close(pr, 'closedCarried', `#${published.number} に取り込み。有効な指令を新しいPRへまとめました。`);
      }
    }
  };
  let prs, mainIds;
  try {
    prs = listOpenPrs(repo).filter(pr => pr.headRefName?.startsWith('fleet-directives/') && (!pr.baseRefName || pr.baseRefName === 'main'));
    if (!prs.length) return result;
    mainIds = new Set(directiveList(mainDirectives ?? readPrDirectives(null, repo)).map(item => item.id));
  } catch (error) { warn('sweep', error); return result; }
  for (const pr of prs) {
    try {
      const added = directiveList(readPrDirectives(pr, repo)).filter(item => !mainIds.has(item.id));
      let reason, comment;
      if (!added.length) {
        reason = 'closedMerged';
        comment = 'このPRの指令IDはすべて main に取り込み済みのためクローズします。';
      } else if (added.every(item => item.expiresAt && Date.parse(item.expiresAt) < timestamp)) {
        reason = 'closedExpired';
        comment = 'このPRが追加する指令はすべて期限切れのためクローズします。';
      } else if (pr.mergeStateStatus === 'DIRTY') {
        const active = pruneDirectives(added, timestamp);
        if (active.length) {
          pending.push(pr);
          result.plan.push({ number: pr.number, action: 'carry', ids: active.map(item => item.id) });
          for (const item of active) {
            if (!carriedIds.has(item.id)) { carriedIds.add(item.id); result.carryOver.push(item); }
          }
        }
      }
      if (reason) {
        result.plan.push({ number: pr.number, action: reason, comment });
        if (!dryRun) close(pr, reason, comment);
      }
    } catch (error) { warn(`PR #${pr.number}`, error); }
  }
  return result;
}

function normalizeRepoPath(dir) {
  return path.resolve(dir).replace(/\\/g, '/').toLowerCase();
}

/**
 * そのリポジトリを cwd/引数に含む git プロセスがあるか。
 * Windows は tasklist の CommandLine が取れないため PowerShell CIM を使う。
 */
export function gitProcessTouchesRepo(repoDir, { spawnSync = defaultSpawnSync } = {}) {
  const needle = normalizeRepoPath(repoDir);
  if (process.platform === 'win32') {
    const result = spawnSync(
      'powershell.exe',
      ['-NoProfile', '-Command',
        "Get-CimInstance Win32_Process -Filter \"name='git.exe'\" | Select-Object -ExpandProperty CommandLine"],
      { encoding: 'utf8', windowsHide: true, timeout: 15_000 },
    );
    const out = `${result.stdout || ''}`;
    return out.replace(/\\/g, '/').toLowerCase().includes(needle);
  }
  const result = spawnSync('ps', ['-eo', 'args='], { encoding: 'utf8', windowsHide: true, timeout: 15_000 });
  const out = `${result.stdout || ''}`;
  return out.toLowerCase().includes(needle);
}

/**
 * commit/push 前に古い index.lock を削除せず `.stale-<epoch>` へリネームする。
 * 10分未満、またはそのリポを触る git が動いているときは触らない。
 */
export function clearStaleIndexLock(repoDir, {
  now = Date.now,
  maxAgeMs = STALE_INDEX_LOCK_MS,
  log = (msg) => console.error(msg),
  hasGitProcess = gitProcessTouchesRepo,
  spawnSync = defaultSpawnSync,
  renameSync = fs.renameSync,
  statSync = fs.statSync,
} = {}) {
  const lock = path.join(repoDir, '.git', 'index.lock');
  let stat;
  try { stat = statSync(lock); }
  catch { return false; }
  const ageMs = now() - stat.mtimeMs;
  if (ageMs < maxAgeMs) return false;
  if (hasGitProcess(repoDir, { spawnSync })) return false;
  const epoch = now();
  const stale = `${lock}.stale-${epoch}`;
  try {
    renameSync(lock, stale);
    log(`fleet-directive-send: renamed stale index.lock -> ${path.basename(stale)} (age ${Math.round(ageMs / 60000)}m)`);
    return true;
  } catch {
    return false;
  }
}

function git(dir, args, spawnSync = defaultSpawnSync) {
  const result = spawnSync('git', args, {
    cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], shell: false, windowsHide: true, encoding: 'utf8', timeout: 120_000,
  });
  if (result.error || result.status !== 0) {
    const error = new Error(String(result.stderr || result.error?.message || result.stdout || 'git failed').trim().split(/\r?\n/)[0]);
    error.nonFastForward = /non-fast-forward|fetch first|stale info/i.test(`${result.stderr || ''} ${result.stdout || ''}`);
    throw error;
  }
  return (result.stdout || '').trim();
}

export function resolvePushRepo({
  repo, home = os.homedir(), spawnSync = defaultSpawnSync, cloneUrl, forceDedicated = false,
  clearStaleLock = clearStaleIndexLock, now = Date.now, log, hasGitProcess,
} = {}) {
  const reclaim = (target) => clearStaleLock(target, { spawnSync, now, log, hasGitProcess });
  try {
    if (!forceDedicated && git(repo, ['symbolic-ref', '--short', '-q', 'HEAD'], spawnSync) === 'main'
      && git(repo, ['rev-parse', '--is-inside-work-tree'], spawnSync) === 'true') {
      reclaim(repo);
      return { dir: repo, dedicated: false };
    }
  } catch { /* detached HEAD or a non-git directory */ }
  const dir = path.join(home, '.claude', 'fleet-directives-repo');
  try {
    if (!fs.existsSync(dir)) {
      if (!cloneUrl) {
        try { cloneUrl = git(repo, ['remote', 'get-url', 'origin'], spawnSync); } catch { /* use default */ }
      }
      fs.mkdirSync(path.dirname(dir), { recursive: true });
      git(path.dirname(dir), ['clone', '--branch', 'main', '--single-branch', cloneUrl || 'https://github.com/kimkon1011/orgiast-claude-rules.git', dir], spawnSync);
    } else {
      // Residual index.lock from a killed git blocks fetch/checkout/push.
      reclaim(dir);
      // This clone is exclusively for directive delivery. Never use it for other work:
      // abandoned local commits and files are deliberately discarded on each send.
      git(dir, ['fetch', 'origin', 'main'], spawnSync);
      git(dir, ['checkout', '-f', '-B', 'main', 'origin/main'], spawnSync);
      git(dir, ['reset', '--hard', 'origin/main'], spawnSync);
      git(dir, ['clean', '-fd'], spawnSync);
    }
  } catch (error) {
    try {
      if (fs.existsSync(dir)) {
        reclaim(dir);
        git(dir, ['checkout', '-f', '-B', 'main', 'origin/main'], spawnSync);
        git(dir, ['reset', '--hard', 'origin/main'], spawnSync);
        git(dir, ['clean', '-fd'], spawnSync);
      }
    } catch (cleanupError) {
      error.message += ` (cleanup failed: ${cleanupError.message})`;
    }
    throw new Error(`fleet-directive-send: push failed: ${error.message}`);
  }
  return { dir, dedicated: true };
}

export async function main(argv = process.argv.slice(2), options = {}) {
  const repo = options.repo || path.resolve(import.meta.dirname, '..');
  const sweepOnly = argv.includes('--sweep');
  const dryRun = argv.includes('--dry-run');
  const push = argv.includes('--push') || sweepOnly;
  const legacyGithub = argv.includes('--legacy-github');
  const spawnSync = options.spawnSync || defaultSpawnSync;
  const now = (options.now || Date.now)();
  const pruneOnly = argv.includes('--prune') && !valueAfter(argv, '--kind');
  const sweep = (dir, mainDirectives) => sweepDirectivePrs({
    repo: dir, now, dryRun, mainDirectives, spawnSync,
    listOpenPrs: options.listOpenPrs, readPrDirectives: options.readPrDirectives, closePr: options.closePr,
  });
  const reportSweep = result => {
    for (const warning of result.warnings) (options.log || console.error)(warning);
    return result;
  };
  if (sweepOnly && valueAfter(argv, '--kind')) throw new Error('--sweep は新規指令なしで単独実行してください');
  // A dry run must not create a lock/clone/branch or rewrite even a local directive file.
  if (dryRun) {
    if (!sweepOnly) throw new Error('--dry-run は --sweep と併用してください');
    const result = reportSweep(sweep(repo));
    console.log(JSON.stringify(result, null, 2));
    return result;
  }
  const writeDirective = (dir, directive, carryOver = []) => {
    const file = path.join(dir, 'fleet-directives.json');
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    const seen = new Set();
    // Keep main's version of an ID, including processed entries, before pruning.
    parsed.directives = pruneDirectives([
      ...(Array.isArray(parsed.directives) ? parsed.directives : []), ...carryOver, ...(directive ? [directive] : []),
    ].filter(item => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    }), now);
    fs.writeFileSync(file, `${JSON.stringify(parsed, null, 2)}\n`);
  };
  if (pruneOnly && !push) {
    writeDirective(repo);
    return { pruned: true };
  }
  const kind = valueAfter(argv, '--kind');
  // --targets はカンマ（,）または全角読点（、）区切りで複数指定可
  const targets = valueAfter(argv, '--targets') ?? 'all';
  const why = valueAfter(argv, '--why');
  if (!pruneOnly && !sweepOnly && !why) throw new Error('--why は必須です（遠隔指示の理由を指定してください）');
  if (!pruneOnly && !sweepOnly && !['status', 'prompt', 'enable-auto-session', 'run'].includes(kind)) throw new Error('--kind は status / prompt / enable-auto-session / run のいずれかです');
  const task = valueAfter(argv, '--task');
  if (kind === 'run' && !['fleet-sheet-report', 'cost-self-heal', 'sync-now'].includes(task)) throw new Error('run の --task は fleet-sheet-report / cost-self-heal / sync-now のいずれかです');
  const bodyFile = valueAfter(argv, '--body-file');
  if (kind === 'prompt' && !bodyFile) throw new Error('prompt は --body-file で本文ファイルを指定してください');
  const createdAt = new Date(now);
  const directive = { id: directiveId(kind, createdAt, options.randomInt), kind, targets, why };
  if (kind === 'run') directive.task = task;
  if (bodyFile) directive.body = fs.readFileSync(path.resolve(bodyFile), 'utf8').replace(/^\uFEFF/, '');
  const cwd = valueAfter(argv, '--cwd');
  if (cwd) directive.cwd = cwd;
  directive.createdBy = valueAfter(argv, '--created-by') || process.env.USER || process.env.USERNAME || 'unknown';
  directive.createdAt = createdAt.toISOString();
  const expiresHours = Number(valueAfter(argv, '--expires-hours'));
  if (Number.isFinite(expiresHours) && expiresHours > 0) directive.expiresAt = new Date(createdAt.getTime() + expiresHours * 3_600_000).toISOString();
  const timeoutSeconds = Number(valueAfter(argv, '--timeout-seconds'));
  if (Number.isFinite(timeoutSeconds) && timeoutSeconds > 0) directive.timeoutSeconds = timeoutSeconds;
  if (!push) {
    writeDirective(repo, directive);
  } else if (legacyGithub) {
    const home = options.home ?? os.homedir();
    const publishPr = options.publishPr ?? publishSeatPr;
    const branch = directiveBranchName(options.hostname ?? os.hostname(), createdAt);
    const title = sweepOnly ? 'fleet: carry over conflicted directives' : pruneOnly ? 'fleet: prune directives' : `fleet: add directive ${directive.id}`;
    const acquireLock = options.acquireLock === undefined ? acquireDirectiveLock : options.acquireLock;
    const releaseDirectiveLock = acquireLock ? acquireLock(home, { pid: process.pid, kill: process.kill }) : null;
    try {
    const { dir } = resolvePushRepo({
      repo, home, cloneUrl: options.cloneUrl, spawnSync, forceDedicated: true,
      clearStaleLock: options.clearStaleLock, now: options.now, log: options.log,
      hasGitProcess: options.hasGitProcess,
    });
    // commit/push 直前にもう一度（resolve 後に残留した lock を拾う）
    (options.clearStaleLock || clearStaleIndexLock)(dir, {
      spawnSync, now: options.now || Date.now, log: options.log,
      hasGitProcess: options.hasGitProcess,
    });
    const runGit = args => git(dir, args, spawnSync);
    try {
      runGit(['fetch', 'origin', 'main']);
      const mainDirectives = JSON.parse(runGit(['show', 'origin/main:fleet-directives.json']).replace(/^\uFEFF/, ''));
      const swept = sweep(dir, mainDirectives);
      if (sweepOnly && !swept.carryOver.length) {
        console.log(JSON.stringify(reportSweep(swept), null, 2));
        return swept;
      }
      runGit(['checkout', '-f', '-B', branch, 'origin/main']);
      writeDirective(dir, pruneOnly || sweepOnly ? undefined : directive, swept.carryOver);
      runGit(['add', 'fleet-directives.json']);
      runGit(['-c', 'user.name=Fleet Directive', '-c', 'user.email=fleet-directive@localhost',
        'commit', '--only', '-m', title, '--', 'fleet-directives.json']);
      let published;
      const body = [sweepOnly ? '競合したPRの有効な指令を取り込み直します。' : pruneOnly
        ? '期限切れ・処理済みの指令を整理します。' : `指令ID: ${directive.id}\n種類: ${kind}\n対象: ${targets}\n理由: ${why}`];
      if (swept.carryOver.length) body.push(`取り込んだ指令ID:\n${swept.carryOver.map(item => `- ${item.id}`).join('\n')}`);
      try {
        published = publishPr({ cwd: dir, home, branch, base: 'main', title,
          body: body.join('\n\n') });
      } catch (error) {
        throw new Error(`protected-branch: PR 着地に失敗: ${error.message}`);
      }
      if (!published) throw new Error('protected-branch: main へ直接 push できないため PR 着地が必要ですが publishSeatPr が null を返しました (kim 操作席ではない)');
      swept.finalizeCarried(published);
      reportSweep(swept);
      runGit(['checkout', '-f', '-B', 'main', 'origin/main']);
      runGit(['branch', '-D', branch]);
      if (sweepOnly) {
        const result = { ...swept, branch, pr: published.url };
        console.log(JSON.stringify(result, null, 2));
        return result;
      }
      const hasSweepResults = swept.plan.length || swept.warnings.length;
      if (pruneOnly) return { pruned: true, branch, pr: published.url, ...(hasSweepResults ? { sweep: swept } : {}) };
      directive.branch = branch;
      directive.pr = published.url;
      if (hasSweepResults) directive.sweep = swept;
    } catch (error) {
      const cleanupErrors = [];
      for (const args of [['checkout', '-f', '-B', 'main', 'origin/main'], ['reset', '--hard', 'origin/main'], ['clean', '-fd'], ['branch', '-D', branch]]) {
        try { runGit(args); } catch (cleanupError) { cleanupErrors.push(cleanupError.message); }
      }
      if (cleanupErrors.length) error.message += ` (cleanup failed: ${cleanupErrors.join('; ')})`;
      throw new Error(`fleet-directive-send: push failed: ${error.message}`.replace(/[\r\n]+/g, ' '));
    }
    } finally {
      if (releaseDirectiveLock) releaseDirectiveLock();
    }
  } else {
    // Drive 書き込み（既定）: Drive から既存を読み、マージして書き戻す
    const home = options.home ?? os.homedir();
    const fetchImpl = options.fetch || globalThis.fetch;
    const getDriveToken = options.getDriveToken;
    const driveApiFn = options.driveApi;
    const driveMaxRetries = options.driveMaxRetries;
    const repoDir = repo;
    const readDrive = options.readFromDrive || readFromDrive;
    const writeDrive = options.writeToDrive || writeToDrive;
    try {
      const existing = await readDrive({ home, repoDir, fetchImpl, getToken: getDriveToken, apiFn: driveApiFn });
      const seen = new Set();
      const merged = pruneDirectives([
        ...(Array.isArray(existing.data.directives) ? existing.data.directives : []),
        ...(sweepOnly || pruneOnly ? [] : [directive]),
      ].filter(item => {
        if (seen.has(item.id)) return false;
        seen.add(item.id);
        return true;
      }), now);
      const payload = { ...existing.data, directives: merged };
      const writeResult = await writeDrive(payload, {
        home, repoDir, token: existing.fileId ? undefined : undefined,
        fileId: existing.fileId, etag: existing.etag, apiFn: driveApiFn, fetchImpl,
        maxRetries: driveMaxRetries, getToken: getDriveToken,
      });
      const result = { id: directive.id, fileId: writeResult.fileId, etag: writeResult.etag };
      if (directive.id) console.log(directive.id);
      return result;
    } catch (error) {
      throw new Error(`fleet-directive-send: Drive 書き込み失敗: ${error.message}`);
    }
  }
  if (pruneOnly) return { pruned: true };
  console.log(directive.id);
  return directive;
}

/**
 * ローカルに書き込まれた指令を Drive へ同期する（非同期）。
 * main() の後で呼び出す想定。--drive --push のときに CLI から呼ばれる。
 *
 * @param {object} options
 * @param {string} [options.home]
 * @param {Function} [options.getDriveToken]
 * @param {Function} [options.driveApiFn]
 * @param {Function} [options.fetchImpl]
 * @param {number} [options.driveMaxRetries]
 * @returns {Promise<{fileId: string, etag: string|null}>}
 */
export async function syncToDrive({
  home = os.homedir(),
  getDriveToken,
  driveApiFn,
  fetchImpl,
  driveMaxRetries,
  repo: repoDir,
} = {}) {
  const repo = repoDir || path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
  const token = await resolveToken({ getToken: getDriveToken, fetchImpl });
  const existing = await readFromDrive({ home, repoDir: repo, token, apiFn: driveApiFn, fetchImpl });
  const local = JSON.parse(fs.readFileSync(path.join(repo, 'fleet-directives.json'), 'utf8').replace(/^\uFEFF/, ''));
  return writeToDrive(local, { home, repoDir: repo, token, fileId: existing.fileId, etag: existing.etag, apiFn: driveApiFn, fetchImpl, maxRetries: driveMaxRetries });
}

if (isEntry(import.meta.url)) {
  const argv = process.argv.slice(2);
  try {
    await main(argv);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
