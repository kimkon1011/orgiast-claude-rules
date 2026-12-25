#!/usr/bin/env node
// C: ドライブ空き容量が不足したときの自動対処（削除 → 圧縮 → 集計 → 通知）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';
import { freeBytes, GiB, LOW_DISK, RELIEF_DISK } from './lib/disk-space.mjs';
import {
  safePath, readHistory, folderSize, reliableAppend, ensureReserve,
  register, level, readSentState, writeSentState, shouldNotify, markSent, noteLevel, realEffect,
} from './c-drive-guard.mjs';

const HOUR = 3600000;
const MINUTE = 60000;
const DAY = 24 * HOUR;
const TIMEOUT = 25 * MINUTE;
const scriptFile = fileURLToPath(import.meta.url);
const COMPRESS_SKIP_EXT = new Set(['.pack', '.zip', '.png', '.jpg', '.jpeg', '.mp4', '.gz', '.7z', '.pdf', '.webp']);
const COMPRESS_MIN_SIZE = 8 * 1024;

// --- Lock（wx で原子的に取得。持ち主が死んでいるか2時間超なら奪う） ---

function parseLock(lockFile) {
  try {
    const parts = fs.readFileSync(lockFile, 'utf8').trim().split('\n');
    const pid = parseInt(parts[0], 10);
    const time = parseInt(parts[1], 10);
    if (!pid || !time) return null;
    return { pid, time };
  } catch {
    return null;
  }
}

function pidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

function acquireReliefLock(lockFile, now) {
  try {
    const existing = parseLock(lockFile);
    if (existing && now - existing.time < 2 * HOUR && pidAlive(existing.pid)) {
      return false; // 生きている持ち主がいる
    }
    // 奪う（死んでいる・2時間超）
    try { fs.rmSync(lockFile, { force: true }); } catch { /* ignore */ }
    const fd = fs.openSync(lockFile, 'wx');
    fs.writeSync(fd, `${process.pid}\n${now}`);
    fs.closeSync(fd);
    return true;
  } catch {
    return false; // 'wx' で既に存在すれば EEXIST → 取れない
  }
}

function releaseReliefLock(lockFile) {
  try { fs.rmSync(lockFile, { force: true }); } catch { /* best effort */ }
}

// --- 共通ツリー走査 ---

function isRealPath(p) {
  try {
    return path.resolve(fs.realpathSync(p)) === path.resolve(p);
  } catch {
    return false;
  }
}

function hasLinkInPath(dir) {
  let current = path.parse(dir).root;
  for (const part of path.resolve(dir).slice(current.length).split(path.sep)) {
    if (!part) continue;
    current = path.join(current, part);
    try {
      if (fs.lstatSync(current).isSymbolicLink()) return true;
    } catch {
      return true;
    }
  }
  return false;
}

// {newest, size, hasGit, complete}。リンクは辿らない。読めない項目があれば complete=false。
export function treeInfo(dir) {
  let st;
  try {
    st = fs.lstatSync(dir);
  } catch {
    return { newest: 0, size: 0, hasGit: false, complete: false };
  }
  if (st.isSymbolicLink()) return { newest: 0, size: 0, hasGit: false, complete: false };
  if (st.isFile()) return { newest: st.mtimeMs, size: st.size, hasGit: false, complete: true };
  let newest = 0, size = 0, hasGit = false, complete = true;
  const pending = [dir];
  while (pending.length) {
    const cur = pending.pop();
    let names;
    try {
      names = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      complete = false;
      continue;
    }
    for (const entry of names) {
      const full = path.join(cur, entry.name);
      try {
        const s = fs.lstatSync(full);
        if (s.isSymbolicLink()) continue; // リンクは辿らない
        if (s.isDirectory()) {
          if (entry.name === '.git') hasGit = true;
          newest = Math.max(newest, s.mtimeMs);
          pending.push(full);
        } else if (s.isFile()) {
          newest = Math.max(newest, s.mtimeMs);
          size += s.size;
        }
      } catch {
        complete = false;
      }
    }
  }
  return { newest, size, hasGit, complete };
}

// --- 圧縮 ---

function collectFiles(dir) {
  const files = [];
  const pending = [dir];
  while (pending.length) {
    const cur = pending.pop();
    let names;
    try { names = fs.readdirSync(cur, { withFileTypes: true }); } catch { continue; }
    for (const e of names) {
      const full = path.join(cur, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) pending.push(full);
      else files.push(full);
    }
  }
  return files;
}

function compressible(f) {
  const ext = path.extname(f).toLowerCase();
  if (COMPRESS_SKIP_EXT.has(ext)) return false;
  try {
    const st = fs.statSync(f);
    return st.isFile() && !st.isSymbolicLink() && st.size >= COMPRESS_MIN_SIZE;
  } catch {
    return false;
  }
}

function getCompressionTargets(home, compressedState, now) {
  const dirs = [];
  const clones = path.join(home, 'pr-clones');
  if (fs.existsSync(clones)) {
    let repos;
    try { repos = fs.readdirSync(clones, { withFileTypes: true }); } catch { repos = null; }
    if (repos) for (const r of repos) {
      if (!r.isDirectory() || r.name === '_work') continue;
      const repoDir = path.join(clones, r.name);
      let prs;
      try { prs = fs.readdirSync(repoDir, { withFileTypes: true }); } catch { continue; }
      for (const p of prs) {
        if (!p.isDirectory() || !/^\d+$/.test(p.name)) continue;
        dirs.push(path.join(repoDir, p.name));
      }
    }
  }
  const reports = path.join(home, 'gb-reports');
  if (fs.existsSync(reports)) {
    let entries;
    try { entries = fs.readdirSync(reports, { withFileTypes: true }); } catch { entries = null; }
    if (entries) for (const e of entries) if (e.isDirectory()) dirs.push(path.join(reports, e.name));
  }
  const cutoff = now - 7 * DAY;
  const result = [];
  for (const dir of dirs) {
    if (!safePath(dir)) continue;
    const info = treeInfo(dir);
    if (info.newest >= cutoff) continue;
    if (compressedState[dir] === info.newest) continue;
    result.push({ dir, newest: info.newest });
  }
  result.sort((a, b) => a.newest - b.newest);
  return result;
}

// 再帰で全ファイルを集めて compact。中断したら completed=false。
async function compressDirectory(dir, deps, now, startTime) {
  const files = collectFiles(dir).filter(compressible);
  let done = 0;
  let completed = true;
  let batch = [];
  let len = 0;
  const abort = () =>
    deps.readFree() < 5 * GiB || Date.now() - startTime >= TIMEOUT || deps.readFree() >= RELIEF_DISK;

  for (const f of files) {
    if (abort()) { completed = false; break; }
    batch.push(f);
    len += f.length + 1;
    if (len >= 20000) {
      if (await deps.compact(batch)) done += batch.length;
      batch = [];
      len = 0;
    }
  }
  if (batch.length) {
    if (abort()) completed = false;
    else if (await deps.compact(batch)) done += batch.length;
  }
  return { completed, done };
}

// --- 削除候補 ---

function readStandingDelete(home) {
  const file = path.join(home, '.claude', 'c-drive-guard', 'standing-delete.json');
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed.enabled === true;
  } catch {
    return false;
  }
}

async function buildPrCandidates(home, deps, now) {
  const root = path.join(home, 'pr-clones');
  if (!fs.existsSync(root)) return [];
  const candidates = [];
  let repos;
  try { repos = fs.readdirSync(root, { withFileTypes: true }); } catch { return []; }
  for (const repoEntry of repos) {
    if (!repoEntry.isDirectory()) continue;
    const m = /^([^-].*?)--(.+)$/.exec(repoEntry.name);
    if (!m) continue;
    const owner = m[1];
    const repo = m[2];
    const ghRepo = `${owner}/${repo}`;
    const repoPath = path.join(root, repoEntry.name);
    let prs;
    try { prs = fs.readdirSync(repoPath, { withFileTypes: true }); } catch { continue; }
    for (const prEntry of prs) {
      if (!prEntry.isDirectory() || !/^\d+$/.test(prEntry.name)) continue;
      const prDir = path.join(repoPath, prEntry.name);
      const prNum = parseInt(prEntry.name, 10);
      if (!safePath(prDir) || !isRealPath(prDir) || hasLinkInPath(prDir)) continue;
      const verified = await verifyPr({ owner, repo, prNum, dir: prDir }, deps, now);
      if (!verified) continue;
      candidates.push({ kind: 'pr', owner, repo, prNum, dir: prDir, size: verified.size, reason: 'merged-or-closed' });
    }
  }
  return candidates;
}

// 軽い照会（PR の状態）を先に行い、開いている PR のフォルダは走査しない。
async function verifyPr(c, deps, now) {
  if (!safePath(c.dir) || !isRealPath(c.dir) || hasLinkInPath(c.dir)) return false;
  let prState, headRefOid;
  try {
    const raw = deps.gh(['pr', 'view', String(c.prNum), '--repo', `${c.owner}/${c.repo}`, '--json', 'state,headRefOid']);
    const parsed = JSON.parse(raw);
    prState = parsed.state;
    headRefOid = parsed.headRefOid;
  } catch {
    return false;
  }
  if (prState !== 'MERGED' && prState !== 'CLOSED') return false;
  let localHead;
  try {
    localHead = deps.git(['rev-parse', 'HEAD'], { cwd: c.dir }).trim();
  } catch {
    return false;
  }
  if (!/^[0-9a-f]{40}$/.test(localHead)) return false;
  // PR の最終版より古い HEAD でも、GitHub にあるコミットなら失われない。無いものは残す。
  if (localHead !== headRefOid) {
    try {
      if (JSON.parse(deps.gh(['api', `repos/${c.owner}/${c.repo}/commits/${localHead}`, '--jq', '{sha}'])).sha !== localHead) return false;
    } catch {
      return false;
    }
  }
  const info = treeInfo(c.dir);
  return info.complete && now - info.newest >= DAY ? info : false;
}

function buildTempCandidates(deps, now) {
  const tempDir = deps.tempDir();
  if (!safePath(tempDir) || !isRealPath(tempDir)) return [];
  let entries;
  try { entries = fs.readdirSync(tempDir, { withFileTypes: true }); } catch { return []; }
  const cutoff = now - 7 * DAY;
  const out = [];
  for (const e of entries) {
    const full = path.join(tempDir, e.name);
    if (!safePath(full) || !isRealPath(full) || hasLinkInPath(full)) continue;
    const info = treeInfo(full);
    if (!info.complete || info.hasGit) continue;
    if (info.newest >= cutoff) continue;
    out.push({ kind: 'temp', dir: full, size: info.size, reason: 'temp-old' });
  }
  return out;
}

function verifyTemp(c, deps, now) {
  if (!safePath(c.dir) || !isRealPath(c.dir) || hasLinkInPath(c.dir)) return false;
  const info = treeInfo(c.dir);
  if (!info.complete || info.hasGit) return false;
  return now - info.newest >= 7 * DAY;
}

async function executeDeletion(candidates, deps, now) {
  const deleted = [];
  for (const c of candidates) {
    if (deps.readFree() >= RELIEF_DISK) break;
    const ok = c.kind === 'pr' ? await verifyPr(c, deps, now) : verifyTemp(c, deps, now);
    if (!ok) { deleted.push({ ...c, status: 'skipped-recheck' }); continue; }
    try {
      deps.remove(c.dir);
      deleted.push({ ...c, status: 'deleted' });
    } catch (e) {
      deleted.push({ ...c, status: `error: ${e.message}` });
    }
  }
  return deleted;
}

// --- 集計 ---

function scanFolders(home, tempDir) {
  const names = ['pr-clones', 'claude-backups', '.claude', 'gb-reports', 'wt',
    'AppData/Local/wsl', 'AppData/Local/Google/DriveFS'];
  const sizes = {};
  for (const name of names) sizes['~/' + name] = folderSize(path.join(home, name));
  sizes['%TEMP%'] = folderSize(tempDir);
  return sizes;
}

function appendSizes(dir, sizes) {
  const file = path.join(dir, 'sizes.jsonl');
  const rows = [];
  if (fs.existsSync(file)) {
    try {
      for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).slice(-99)) rows.push(line);
    } catch { /* ignore */ }
  }
  rows.push(JSON.stringify({ time: Date.now(), sizes }));
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, rows.join('\n') + '\n', { mode: 0o600 });
  fs.renameSync(tmp, file);
}

// --- ログ ---

function logRelief(dir, reserveFile, data) {
  try {
    reliableAppend(path.join(dir, 'relief.jsonl'), JSON.stringify(data) + '\n', reserveFile);
  } catch { /* best effort */ }
}

function readCandidates(file) {
  try {
    const c = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (c && typeof c.time === 'number' && Array.isArray(c.pr) && Array.isArray(c.temp)) return c;
  } catch { /* ignore */ }
  return null;
}

function writeCandidates(file, c) {
  try {
    const tmp = file + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(c), { mode: 0o600 });
    fs.renameSync(tmp, file);
  } catch { /* ignore */ }
}

// --- 既定の実効果（試験では deps で差し替える） ---

function defaultGh() {
  return (args) => {
    realEffect('gh');
    return execFileSync('gh', args, { encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 32 * 1024 });
  };
}

function defaultGit() {
  return (args, opts) => {
    realEffect('git');
    return execFileSync('git', args, { encoding: 'utf8', windowsHide: true, timeout: 15000, ...opts });
  };
}

function defaultCompact() {
  return (files) => {
    realEffect('compact');
    return new Promise((resolve) => {
      execFile('compact.exe', ['/c', '/a', '/i', '/q', '/exe:lzx', ...files], {
        windowsHide: true, timeout: 120000, stdio: 'ignore',
      }, (err) => resolve(!err));
    });
  };
}

function defaultRemove() {
  return (target) => {
    realEffect('remove');
    const t = process.platform === 'win32' && !target.startsWith('\\\\?\\')
      ? '\\\\?\\' + path.resolve(target) : target;
    fs.rmSync(t, { recursive: true, force: true, maxRetries: 3 });
  };
}

// --- 本体 ---

export async function runRelief({ home = os.homedir(), dryRun = false, deps = {} } = {}) {
  const dir = path.join(home, '.claude', 'c-drive-guard');
  const lockFile = path.join(dir, 'relief.lock');
  const scanLockFile = path.join(dir, 'scan.lock');
  const compressedStateFile = path.join(dir, 'compressed.json');
  const standingDeleteFile = path.join(dir, 'standing-delete.json');
  const sentFile = path.join(dir, 'sent-state.json');
  const candidatesFile = path.join(dir, 'candidates.json');
  const reserveFile = path.join(home, '.claude', 'c-drive-guard', 'reserve.bin');

  const now = deps.now ?? Date.now();
  const readFree = deps.readFree || (() => freeBytes(process.platform === 'win32' ? 'C:\\' : home));
  const gh = deps.gh || defaultGh();
  const git = deps.git || defaultGit();
  const compact = deps.compact || defaultCompact();
  const notify = deps.notify || register;
  const remove = deps.remove || defaultRemove();
  const tempDir = deps.tempDir || (() => process.env.TEMP || os.tmpdir());

  if (dryRun) {
    const prCandidates = await buildPrCandidates(home, { ...deps, gh, git, tempDir }, now);
    const tempCandidates = buildTempCandidates({ ...deps, tempDir }, now);
    const compressionTargets = getCompressionTargets(home, {}, now);
    return {
      dryRun: true, free: readFree(),
      prCandidates, tempCandidates, compressionTargets: compressionTargets.length,
    };
  }

  // standing-delete.json が無ければ最初に作る（既存には書かない）
  if (!fs.existsSync(standingDeleteFile)) {
    try {
      fs.mkdirSync(path.dirname(standingDeleteFile), { recursive: true });
      fs.writeFileSync(standingDeleteFile, JSON.stringify({ enabled: false }), { mode: 0o600 });
    } catch { /* ignore */ }
  }

  // 空振り連打防止（critorcal か standing-delete 更新時は実行）
  const idleCheck = (() => {
    const rows = readHistory(path.join(dir, 'relief.jsonl'));
    const done = rows.filter(r => r.status === 'done').at(-1);
    if (!done) return { skip: false };
    const freed = (done.freeAfter || 0) - (done.freeBefore || 0);
    let standingMtime = 0;
    try { standingMtime = fs.statSync(standingDeleteFile).mtimeMs; } catch { /* ignore */ }
    if (now - (done.time || 0) < HOUR && freed < 0.5 * GiB && readFree() >= 5 * GiB && standingMtime <= (done.time || 0)) {
      return { skip: true };
    }
    return { skip: false };
  })();
  if (idleCheck.skip) return { skipped: 'recent-done' };

  // ロック
  if (!acquireReliefLock(lockFile, now)) {
    logRelief(dir, reserveFile, { time: now, status: 'locked', message: '別プロセスが実行中' });
    return { skipped: 'locked' };
  }

  const startTime = Date.now();
  const freeBefore = readFree();
  ensureReserve(reserveFile);
  logRelief(dir, reserveFile, { time: now, status: 'running', freeBefore });

  const fullDeps = { gh, git, compact, remove, tempDir, readFree };

  try {
    try { os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* best effort */ }

    let compressedState = {};
    try { compressedState = JSON.parse(fs.readFileSync(compressedStateFile, 'utf8')); } catch { /* ignore */ }

    const deleteEnabled = readStandingDelete(home);

    // --- 候補一覧（許可オフは6時間に1回だけ・許可オンは毎回） ---
    let prCandidates = [], tempCandidates = [];
    if (deleteEnabled) {
      prCandidates = await buildPrCandidates(home, fullDeps, now);
      tempCandidates = buildTempCandidates(fullDeps, now);
    } else {
      const cached = readCandidates(candidatesFile);
      if (cached && now - cached.time < 6 * HOUR) {
        prCandidates = cached.pr;
        tempCandidates = cached.temp;
      } else {
        prCandidates = await buildPrCandidates(home, fullDeps, now);
        tempCandidates = buildTempCandidates(fullDeps, now);
        writeCandidates(candidatesFile, { time: now, pr: prCandidates, temp: tempCandidates });
      }
    }

    // --- 削除（許可オン時のみ・RELIEF_DISK 未満の間だけ） ---
    const allCandidates = [...prCandidates, ...tempCandidates];
    const deleted = deleteEnabled && readFree() < RELIEF_DISK
      ? await executeDeletion(allCandidates, fullDeps, now)
      : allCandidates.map(c => ({ ...c, status: 'skipped-permission' }));

    // --- 圧縮 ---
    let compressedFolders = 0;
    let compressedFiles = 0;
    let compressionInterrupted = false;
    const compressionTargets = getCompressionTargets(home, compressedState, now);
    for (const target of compressionTargets) {
      if (readFree() < 5 * GiB || Date.now() - startTime >= TIMEOUT || readFree() >= RELIEF_DISK) { compressionInterrupted = true; break; }
      const res = await compressDirectory(target.dir, fullDeps, now, startTime);
      if (res.completed) {
        if (res.done > 0) { compressedFolders++; compressedFiles += res.done; }
        compressedState[target.dir] = target.newest;
      } else {
        compressionInterrupted = true;
      }
    }
    const tmpState = compressedStateFile + '.' + process.pid + '.tmp';
    try { fs.writeFileSync(tmpState, JSON.stringify(compressedState), { mode: 0o600 }); fs.renameSync(tmpState, compressedStateFile); } catch { /* ignore */ }

    // --- 集計（直近から24時間以上たっているときだけ・scan.lock が取れれば実行） ---
    const sizesRows = readHistory(path.join(dir, 'sizes.jsonl'));
    const lastScan = sizesRows.filter(r => r.sizes).at(-1)?.time || 0;
    let sizes = sizesRows.filter(r => r.sizes).at(-1)?.sizes || null;
    if (!sizes || now - lastScan > DAY) {
      if (acquireReliefLock(scanLockFile, now)) {
        try {
          sizes = scanFolders(home, tempDir());
          appendSizes(dir, sizes);
        } catch { /* best effort */ } finally {
          releaseReliefLock(scanLockFile);
        }
      }
    }

    // --- 通知 ---
    const freeAfter = readFree();
    let sentNotify = null;
    if (freeAfter < LOW_DISK) {
      const st = readSentState(sentFile);
      noteLevel(st, level(freeAfter));
      if (shouldNotify(st, level(freeAfter), now)) {
        const delCount = deleted.filter(d => d.status === 'deleted').length;
        const delTotal = deleted.filter(d => d.status === 'deleted').reduce((s, d) => s + (d.size || 0), 0);
        const candTotal = allCandidates.reduce((s, c) => s + (c.size || 0), 0);
        const timedOut = Date.now() - startTime >= TIMEOUT;
        const body = [
          `【Cドライブ・${freeAfter < 5 * GiB ? '緊急' : '注意'}】空き ${(freeAfter / GiB).toFixed(2)} GB（対処前 ${(freeBefore / GiB).toFixed(2)} GB）`,
          '',
          '対処内容:',
          compressedFiles > 0 ? `  圧縮: ${compressedFolders} フォルダ / ${compressedFiles} ファイル` : '  圧縮: なし',
          delCount > 0 ? `  削除: ${delCount} 件（合計 ${(delTotal / GiB).toFixed(2)} GB）` : '  削除: なし',
          deleteEnabled ? '' : '  削除候補: 許可がオフのため消していません',
          '',
          `削除候補: ${allCandidates.length} 件（合計 ${(candTotal / GiB).toFixed(2)} GB）${deleteEnabled ? '' : '・許可オフのため未削除'}`,
          timedOut ? '※ 制限時間に達したため中断しました' : compressionInterrupted ? '※ 空き容量のため圧縮を中断しました' : '',
          '',
          'フォルダ容量:',
          ...Object.entries(sizes || {}).map(([k, v]) => `  ${k} ${v == null ? '測定不可' : (v / GiB).toFixed(2)} GB`),
        ].filter(line => line !== '').join('\n');

        try {
          if (notify(body, dir)) {
            markSent(st, level(freeAfter), now);
            delete st.pendingSince;
            writeSentState(sentFile, st);
            sentNotify = now;
          }
        } catch { /* best effort */ }
      } else {
        writeSentState(sentFile, st);
      }
    }

    logRelief(dir, reserveFile, {
      time: now, status: 'done', startTime, endTime: Date.now(),
      freeBefore, freeAfter, sentNotify,
      compressedFiles, compressedFolders,
      deleted: deleted.filter(d => d.status === 'deleted').map(d => ({ dir: d.dir, size: d.size })),
      deleteFailed: deleted.filter(d => !['deleted', 'skipped-permission'].includes(d.status)).map(d => ({ dir: d.dir, status: d.status })),
      deleteCandidates: allCandidates.map(c => ({ dir: c.dir, size: c.size, status: 'candidate' })),
    });

    return { freeBefore, freeAfter, compressedFiles, deleted: deleted.filter(d => d.status === 'deleted').length, sentNotify };
  } catch (err) {
    logRelief(dir, reserveFile, { time: now, status: 'error', reason: err.message, freeBefore });
    return { error: err.message };
  } finally {
    releaseReliefLock(lockFile);
  }
}

// --scan-only: scan.lock を取り集計だけ行う（取れなければロック済みとして終わる）
export function runScanOnly({ home = os.homedir(), deps = {} } = {}) {
  const dir = path.join(home, '.claude', 'c-drive-guard');
  const tempDir = deps.tempDir || (() => process.env.TEMP || os.tmpdir());
  const now = deps.now ?? Date.now();
  const scanLockFile = path.join(dir, 'scan.lock');
  fs.mkdirSync(dir, { recursive: true });
  if (!acquireReliefLock(scanLockFile, now)) {
    return { skipped: 'locked' };
  }
  try {
    const sizes = scanFolders(home, tempDir());
    appendSizes(dir, sizes);
    return sizes;
  } finally {
    releaseReliefLock(scanLockFile);
  }
}

if (isEntry(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.includes('--dry-run')) {
    runRelief({ dryRun: true }).then(r => console.log(JSON.stringify(r, null, 2)));
  } else if (args.includes('--scan-only')) {
    console.log(JSON.stringify(runScanOnly(), null, 2));
  } else {
    runRelief().then(r => console.log(JSON.stringify(r))).catch(e => { console.error(e.message); process.exitCode = 1; });
  }
}