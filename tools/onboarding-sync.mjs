#!/usr/bin/env node
// GitHub 配布正本を CLAUDE.md の専用ブロックへ同期する。hookを壊さないため失敗は握る。
// rules-canon.mjs は syncRepository の後で動的 import する（repo更新後に新しい版を使うため）。
import crypto from 'node:crypto';
import fs from 'node:fs';
import { entryWriter } from './claude-entry-build.mjs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { parseEnvText, readEnvValue, upsertEnvValue } from './env-kv.mjs';
import { repairEnvBom } from './env-repair.mjs';
import { isEntry } from './is-entry.mjs';
import { buildKeyserveAlert, shouldAlert } from './keyserve-alert.mjs';
import { keyserveAuthHeaders, requireKeyservePcId, isEnrollToken } from './keyserve-auth.mjs';
import { installSharedMemories } from './memory-share.mjs';
import { installKnowledge } from './knowledge-pack.mjs';
import { resolveConvergenceRepo } from './fleet-convergence.mjs';
import { gitBlobSha } from './version-drift.mjs';
import { isKimOperated } from './lib/kim-operated.mjs';
import { fetchRulesFile, fetchRulesZip } from './lib/rules-repo-fetch.mjs';
import { dedupePreferences } from './claude-md-dedupe.mjs';

const args = process.argv.slice(2);
const force = args.includes('--force');
const dryRun = args.includes('--dry-run');
const keysOnly = args.includes('--keys-only');
const rulesOnly = args.includes('--rules-only');
const targetArg = args.find((x) => x.startsWith('--target='));
const home = process.env.ORGIAST_HOME || os.homedir();
const target = targetArg ? targetArg.slice(9) : path.join(home, '.claude', 'CLAUDE.md');
const statePath = path.join(home, '.claude', '.onboarding-sync-state.json');
const repoStatePath = path.join(home, '.claude', '.repo-sync-state.json');
const fallbackStatePath = path.join(home, '.claude', 'onboarding-sync-fallback.json');
const keysStatePath = path.join(home, '.claude', '.keys-sync-state.json');
const legacyKeysStatePath = path.join(home, '.claude', 'onboarding-sync-keys.json');
const repoPath = process.env.ORGIAST_REPO || path.join(home, 'orgiast-claude-rules');
const logPath = path.join(home, '.claude', 'hooks', 'onboarding-sync.log');
const rawUrl = process.env.ORGIAST_ONBOARDING_URL || 'https://raw.githubusercontent.com/kimkon1011/orgiast-claude-rules/main/ONBOARDING.md';
const keyserveUrl = process.env.ORGIAST_KEYSERVE_URL || 'https://orgiast-keyserve.vercel.app/api/keys';
const beginPrefix = '<!-- BEGIN: オージャスト共通ルール';
const endMarker = '<!-- END: オージャスト共通ルール -->';
const indexLead = '全文は ~/.claude/orgiast-onboarding.md。自動ロードされないため、判断に迷ったら Read ツールで該当節を読むこと';
export const PRESERVE_LOCAL_KEYS = new Set(['REPORTER_LABEL', 'REPORTER_HOST']);
export const KEYS_GUARD_MS = 20 * 60 * 60 * 1000;
export const KEYS_ALERT_STALE_MS = 48 * 60 * 60 * 1000;

export function executionPlan(argv = []) {
  const onlyKeys = argv.includes('--keys-only');
  const onlyRules = argv.includes('--rules-only');
  return {
    syncRepository: !onlyKeys && !onlyRules,
    provisionKeys: !onlyRules,
    syncRules: !onlyKeys,
  };
}

export function readHead(tgtRepo) {
  try {
    return execFileSync('git', ['-C', tgtRepo, 'rev-parse', 'HEAD'], { windowsHide: true, encoding: 'utf8', timeout: 60000 }).trim();
  } catch { return ''; }
}

export function shouldRunKeys(previous, now = new Date(), forced = false) {
  if (forced) return true;
  if (!previous?.lastRunAt) return true;
  const elapsed = now - new Date(previous.lastRunAt);
  return !Number.isFinite(elapsed) || elapsed >= KEYS_GUARD_MS;
}

export function keySyncIsStale(previous, now = new Date(), staleMs = KEYS_ALERT_STALE_MS) {
  const last = previous?.last ?? previous?.lastRunAt;
  if (!last) return true;
  const timestamp = new Date(last);
  return !Number.isFinite(timestamp.getTime()) || now - timestamp >= staleMs;
}

export function missingDeclaredKeys(files, exists) {
  if (!files || typeof files !== 'object' || Array.isArray(files)) return [];
  return Object.keys(files)
    .filter((name) => /^[A-Za-z0-9._-]+$/.test(name) && !name.includes('..') && !exists(name))
    .sort();
}

// keyserve の配布ファイルのうち、~/.claude 以外の場所でツールが読むものを追記マージで写す。
// 既存の他キー（例: GEMINI_CLI_TRUST_WORKSPACE）は残す。値はログに出さない。
export const KEY_FILE_MIRRORS = Object.freeze({ 'gemini.env': ['.gemini', '.env'] });
export function mirrorKeyFiles(home, files, log = () => {}) {
  const mirrored = [];
  for (const [name, rel] of Object.entries(KEY_FILE_MIRRORS)) {
    const contents = files && typeof files[name] === 'string' ? files[name].replace(/^\uFEFF/, '') : '';
    if (!contents.trim()) continue;
    try {
      const destination = path.join(home, ...rel);
      const existing = fs.existsSync(destination) ? fs.readFileSync(destination, 'utf8') : '';
      const updated = existing ? mergeEnvFile(existing, contents) : contents;
      if (updated === existing) continue;
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.writeFileSync(destination, updated, { encoding: 'utf8', mode: 0o600 });
      mirrored.push(rel.join("/"));
      log(`mirrored: ${name} -> ~/${rel.join("/")}`);
    } catch (e) { log(`key mirror failed (${name}): ${e.message}`); }
  }
  return mirrored;
}

export function mergeEnvFile(existingText, incomingText, preserveKeys = PRESERVE_LOCAL_KEYS) {
  const existing = String(existingText ?? '');
  const incoming = String(incomingText ?? '').replace(/^\uFEFF/, '');
  const incomingValues = parseEnvText(incoming);
  const existingValues = parseEnvText(existing);
  const preserved = preserveKeys instanceof Set ? preserveKeys : new Set(preserveKeys);
  const newline = existing.includes('\r\n') ? '\r\n' : '\n';
  const lines = existing.split(/\r?\n/);
  const handled = new Set();

  const updatedLines = lines.map((line) => {
    const match = line.match(/^(\s*(?:export\s+)?)([A-Za-z_][A-Za-z0-9_]*)(\s*=\s*)(.*)$/);
    if (!match || !Object.prototype.hasOwnProperty.call(incomingValues, match[2])) return line;
    const key = match[2];
    handled.add(key);
    if (preserved.has(key) || existingValues[key] === incomingValues[key]) return line;
    return `${match[1]}${key}${match[3]}${incomingValues[key]}`;
  });

  const additions = Object.keys(incomingValues)
    .filter((key) => !handled.has(key) && !preserved.has(key))
    .map((key) => `${key}=${incomingValues[key]}`);
  if (!additions.length) return updatedLines.join(newline);
  if (updatedLines.length === 1 && updatedLines[0] === '') return additions.join(newline);
  if (updatedLines.at(-1) === '') updatedLines.splice(updatedLines.length - 1, 0, ...additions);
  else updatedLines.push(...additions);
  return updatedLines.join(newline);
}

function log(message) {
  if (dryRun) return;
  try {
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    let old = fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '';
    if (old.length > 10240) old = old.slice(-8192);
    const stamp = new Date().toLocaleString('sv-SE', { hour12: false }).replace(',', '');
    fs.writeFileSync(logPath, `${old.replace(/[\r\n]+$/, '')}${old ? '\n' : ''}${stamp}\t${message}`, 'utf8');
  } catch {}
}
function state() { try { return JSON.parse(fs.readFileSync(statePath, 'utf8')); } catch { return null; } }
function repoState() { try { return JSON.parse(fs.readFileSync(repoStatePath, 'utf8')); } catch { return null; } }
export function shouldRunRepositorySync(previous, now = new Date()) {
  const last = previous?.last ? new Date(previous.last) : null;
  if (!last || !Number.isFinite(last.getTime())) return true;
  const localDay = (date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
  return localDay(last) !== localDay(now);
}
function keysState() {
  for (const file of [keysStatePath, legacyKeysStatePath]) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  }
  return null;
}
function saveRepoState(now) {
  if (dryRun) return;
  try { fs.mkdirSync(path.dirname(repoStatePath), { recursive: true }); fs.writeFileSync(repoStatePath, `${JSON.stringify({ last: now.toISOString() }, null, 2)}\n`, 'utf8'); } catch {}
}
function copyTree(source, destination) {
  fs.mkdirSync(destination, { recursive: true });
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const from = path.join(source, entry.name); const to = path.join(destination, entry.name);
    if (entry.isDirectory()) copyTree(from, to); else if (entry.isFile()) fs.copyFileSync(from, to);
  }
}
function oneLine(error) {
  return String(error?.message || error || '不明').split(/\r?\n/)[0];
}
function parsePorcelainZ(output) {
  const entries = String(output).split('\0');
  const changed = new Set();
  const untracked = new Set();
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry) continue;
    const status = entry.slice(0, 2);
    const rel = entry.slice(3).replaceAll('\\', '/');
    changed.add(rel);
    if (status === '??') untracked.add(rel);
    // rename/copy の次の NUL 要素は旧パス。新旧どちらも上書き対象から外す。
    if (/[RC]/.test(status) && entries[i + 1]) changed.add(entries[++i].replaceAll('\\', '/'));
  }
  return { changed, untracked };
}
function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}
function readFallbackState(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed && parsed.files && typeof parsed.files === 'object' && !Array.isArray(parsed.files) ? parsed : null;
  } catch { return null; }
}
function saveFallbackState(file, files, now = new Date()) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ files, updatedAt: now.toISOString() }, null, 2)}\n`, 'utf8');
}
function copyTreeExcluding(source, destination, excluded, hashes, relative = '') {
  let copied = false;
  fs.mkdirSync(destination, { recursive: true });
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const rel = path.posix.join(relative, entry.name);
    const from = path.join(source, entry.name); const to = path.join(destination, entry.name);
    if (entry.isDirectory()) copied = copyTreeExcluding(from, to, excluded, hashes, rel) || copied;
    else if (entry.isFile() && !excluded.has(rel)) {
      const same = fs.existsSync(to) && fs.readFileSync(from).equals(fs.readFileSync(to));
      if (!same) { fs.copyFileSync(from, to); copied = true; }
      hashes[rel] = sha256File(to);
    }
  }
  return copied;
}
export const DEFAULT_DISTRIBUTION = { dirs: ['tools', 'rules-extracted', 'skills', 'agents', 'packages', 'protocols'], files: [] };
// 配布定義: ダウンロードした最新 zip → ローカル repo → 組み込み既定の順で読む（壊れていれば次へ）。
export function loadDistribution(...roots) {
  for (const root of roots) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(root, 'tools', 'distribution-manifest.json'), 'utf8'));
      const ok = (list) => Array.isArray(list) && list.every((x) => typeof x === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(x));
      if (parsed?.version === 1 && ok(parsed.dirs) && parsed.dirs.length && ok(parsed.files ?? [])) return { dirs: parsed.dirs, files: parsed.files ?? [] };
    } catch {}
  }
  return DEFAULT_DISTRIBUTION;
}
function copyFileExcluding(source, destination, excluded, hashes, rel) {
  if (excluded.has(rel)) return false;
  const same = fs.existsSync(destination) && fs.readFileSync(source).equals(fs.readFileSync(destination));
  if (!same) { fs.mkdirSync(path.dirname(destination), { recursive: true }); fs.copyFileSync(source, destination); }
  hashes[rel] = sha256File(destination);
  return !same;
}
function extractZip(buffer, destination) {
  const eocd = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error('zip central directory がありません');
  const entries = buffer.readUInt16LE(eocd + 10);
  let cursor = buffer.readUInt32LE(eocd + 16);
  for (let i = 0; i < entries; i++) {
    if (buffer.readUInt32LE(cursor) !== 0x02014b50) throw new Error('zip entry が不正です');
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8').replaceAll('\\', '/');
    cursor += 46 + nameLength + extraLength + commentLength;
    // GitHub zip 内でも traversal を拒否し、展開先の外へ絶対に書かない。
    if (name.startsWith('/') || name.split('/').includes('..')) throw new Error(`危険な zip path: ${name}`);
    const output = path.join(destination, ...name.split('/'));
    if (name.endsWith('/')) { fs.mkdirSync(output, { recursive: true }); continue; }
    if (buffer.readUInt32LE(localOffset) !== 0x04034b50) throw new Error('zip local entry が不正です');
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = buffer.subarray(dataStart, dataStart + compressedSize);
    const contents = method === 0 ? compressed : method === 8 ? inflateRawSync(compressed) : null;
    if (!contents) throw new Error(`未対応の zip compression method: ${method}`);
    fs.mkdirSync(path.dirname(output), { recursive: true }); fs.writeFileSync(output, contents);
  }
}
// ONBOARDING の本文を取ってくる。**raw.githubusercontent は当てにならない**:
// マージ直後、node(undici) からは `x-cache: HIT` で古い版が返り、`Cache-Control: no-cache` も
// クエリでのキャッシュ回避も効かなかった（2026-09-03 実測: raw 107,857バイト / 実際は 108,989バイト。
// curl は別エッジに当たって新しい版を取れたので「curl で確認したから配布できている」も成り立たない）。
// Contents API は同時刻に新しい版を返した。未認証でも 60req/h/IP あり、15分間引きなら1台4回/hで収まる。
// レート制限や障害では raw へ落とす（古い版でも「取れない」より良い。取得元はログに出す）。
async function fetchOnboarding() {
  if (!process.env.ORGIAST_ONBOARDING_URL) {
    const result = await fetchRulesFile('ONBOARDING.md', { repoPath: false, publicApi: true });
    if (result.ok) return { bytes: Buffer.from(result.content, 'utf8'), source: result.source };
    log('fetch failed (api / raw)');
    return null;
  }
  try {
    const response = await fetch(rawUrl, { cache: 'no-store', headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length) throw new Error('empty body');
    return { bytes, source: 'raw' };
  } catch (error) {
    log(`fetch failed (raw: ${oneLine(error)})`);
    return null;
  }
}
async function downloadZipRoot() {
  const zipBytes = await fetchRulesZip();
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'orgiast-repo-sync-'));
  try {
    const expanded = path.join(temp, 'expanded'); fs.mkdirSync(expanded);
    extractZip(zipBytes, expanded);
    // zipball のディレクトリ名にはコミット SHA が付く。
    const roots = fs.readdirSync(expanded, { withFileTypes: true }).filter(entry => entry.isDirectory());
    if (roots.length !== 1) throw new Error('invalid repo zip root');
    return { root: path.join(expanded, roots[0].name), cleanup: () => fs.rmSync(temp, { recursive: true, force: true }) };
  } catch (error) { fs.rmSync(temp, { recursive: true, force: true }); throw error; }
}
// ls-files --stage と ls-tree の NUL 区切り出力から通常ファイルだけを照合する。
function fileBlobs(output) {
  const blobs = new Map();
  for (const record of output.split('\0')) {
    const match = /^100(?:644|755) (?:blob )?([0-9a-f]+)(?: 0)?\t(.*)$/s.exec(record);
    if (match) blobs.set(match[2], match[1]);
  }
  return blobs;
}
function addMatchingFiles(repo, run, zipFiles) {
  const status = run(['status', '--porcelain=v1', '-z', '--untracked-files=all']);
  const { changed, untracked } = parsePorcelainZ(status);
  const paths = [...changed].filter(rel => {
    if (zipFiles && (!Object.hasOwn(zipFiles, rel) || untracked.has(rel))) return false;
    // --stdin-paths は行単位。リンクや削除も対象にしない。
    return !/[\r\n\uFFFD]/.test(rel) && fs.lstatSync(path.join(repo, rel), { throwIfNoEntry: false })?.isFile();
  });
  if (!paths.length) return { count: 0, staged: new Map() };
  const index = fileBlobs(run(['ls-files', '--stage', '-z']));
  const main = zipFiles ? new Map() : fileBlobs(run(['ls-tree', '-rz', 'origin/main']));
  const hashes = run(['hash-object', '--stdin-paths'], {
    input: paths.map(rel => './' + rel + '\n').join(''),
  }).trim().split(/\s+/);
  if (hashes.length !== paths.length) throw new Error('git hash-object の件数が不一致');
  const matching = [];
  const staged = new Map();
  paths.forEach((rel, i) => {
    if (!untracked.has(rel) && index.get(rel) === hashes[i]) matching.push(rel);
    else if (main.get(rel) === hashes[i]) {
      matching.push(rel);
      staged.set(rel, hashes[i]);
    }
  });
  if (matching.length) run(['--literal-pathspecs', '-c', 'core.filemode=false', 'add', '--pathspec-from-file=-', '--pathspec-file-nul'],
    { input: matching.join('\0') + '\0' });
  return { count: matching.length, staged };
}

export async function updateRepositoryFiles(targetRepo, options = {}) {
  const git = options.git || ((gitArgs, execOptions = {}) => execFileSync('git', gitArgs, { ...execOptions, windowsHide: true }));
  const run = (args, opts = {}) => String(git(['-C', targetRepo, ...args], {
    encoding: 'utf8', stdio: 'pipe', timeout: 60000, maxBuffer: 32 * 1024 * 1024, ...opts,
  }));
  const getZipRoot = options.getZipRoot || downloadZipRoot;
  const emit = options.emit || console.log;
  const stateFile = options.fallbackStatePath || fallbackStatePath;
  const hasGit = fs.existsSync(path.join(targetRepo, '.git'));
  const authArgs = [];
  if (hasGit && (options.hasGh ?? !options.git)) {
    try {
      if (!options.hasGh) execFileSync('gh', ['--version'], { windowsHide: true, stdio: 'ignore', timeout: 5000 });
      authArgs.push('-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential');
    } catch { /* gh 未導入時は Git の既定設定を使う */ }
  }
  let pullReason = '';
  let behind = null;
  if (hasGit) {
    try {
      git([...authArgs, '-C', targetRepo, 'pull', '--ff-only'], { stdio: 'pipe', timeout: 60000 });
      try {
        // pull は現在ブランチの upstream を進めるだけなので、配布正本 origin/main との差を直接検証する。
        git([...authArgs, '-C', targetRepo, 'fetch', 'origin', 'main'], { stdio: 'pipe', timeout: 60000 });
        const count = git(['-C', targetRepo, 'rev-list', '--count', 'HEAD..origin/main'], { encoding: 'utf8', timeout: 60000 });
        behind = Number.parseInt(String(count).trim(), 10);
        if (!Number.isFinite(behind)) throw new Error(`behind 件数が不正です: ${String(count).trim()}`);
        if (behind === 0) {
          emit('[onboarding-sync] tools を更新しました (git pull / main 到達確認済み)');
          return { ok: true, method: 'pull', behind, excluded: [] };
        }
        pullReason = `git pull は通ったが main へ未到達(${behind}コミット遅れ)`;
        emit(`[onboarding-sync] ${pullReason}。zip で更新します`);
      } catch (error) {
        pullReason = `git pull 後の main 到達確認に失敗: ${oneLine(error)}`;
        emit(`[onboarding-sync] ${pullReason}。zip で更新します`);
      }
    } catch (error) {
      pullReason = oneLine(error);
      try {
        if (run(['branch', '--show-current']).trim() === 'main') {
          run([...authArgs, 'fetch', 'origin', '+main:refs/remotes/origin/main']);
          run(['diff', '--cached', '--quiet', 'HEAD', '--']);
          const { count, staged } = addMatchingFiles(targetRepo, run);
          try {
            run(['merge', '--ff-only', 'origin/main'], { timeout: 120000 });
          } catch (mergeError) {
            // 次回の復旧を妨げないよう、自分がステージしたままの差分だけを戻す。
            if (staged.size) {
              const current = fileBlobs(run(['ls-files', '--stage', '-z']));
              const undo = [...staged.keys()].filter(rel => current.get(rel) === staged.get(rel));
              if (undo.length) run(['--literal-pathspecs', 'restore', '--staged', '--pathspec-from-file=-', '--pathspec-file-nul'],
                { input: undo.join('\0') + '\0' });
            }
            throw mergeError;
          }
          if (run(['rev-list', '--count', 'HEAD..origin/main']).trim() === '0') {
            emit('[onboarding-sync] git pull 失敗後に ' + count + '件を復旧 (main 到達確認済み)');
            return { ok: true, method: 'pull', behind: 0, excluded: [] };
          }
        }
      } catch (recoveryError) {
        emit('[onboarding-sync] git 復旧を見送り zip で更新します: ' + oneLine(recoveryError));
      }
    }
  }

  let excluded = new Set();
  let selfOutput = new Set();
  let oldDistribution = new Set();
  let untrackedOutput = new Set();
  const historyBlobCache = new Map();
  const matchesMainHistory = (rel, current) => {
    // HEAD との差ではなく main の過去版との一致で、zip が以前書いた配布物かを判定する。
    // git の失敗や浅い履歴では一致扱いにせず、安全側で人の作業として保護する。
    try {
      const commits = String(git(
        ['-C', targetRepo, 'rev-list', '-n', '50', 'origin/main', '--', rel],
        { encoding: 'utf8', timeout: 60000 },
      )).trim().split(/\s+/).filter(Boolean);
      const content = fs.readFileSync(current);
      const localShas = new Set([gitBlobSha(content)]);
      if (!content.includes(0)) localShas.add(gitBlobSha(Buffer.from(content.toString('binary').replaceAll('\r\n', '\n'), 'binary')));
      for (const commit of commits) {
        const key = `${commit}\0${rel}`;
        let blob = historyBlobCache.get(key);
        if (blob === undefined) {
          blob = String(git(['-C', targetRepo, 'rev-parse', `${commit}:${rel}`], { encoding: 'utf8', timeout: 60000 })).trim();
          historyBlobCache.set(key, blob);
        }
        if (localShas.has(blob)) return true;
      }
    } catch {}
    return false;
  };
  if (hasGit) {
    // .git はあるが remote が未設定の写しでも、正本から origin/main を取得して
    // matchesMainHistory が過去版を照合できるようにする。失敗は無視（保護側に倒す）。
    const repoUrl = 'https://github.com/kimkon1011/orgiast-claude-rules.git';
    try {
      git([...authArgs, '-C', targetRepo, 'fetch', repoUrl, '+main:refs/remotes/origin/main'],
          { stdio: 'pipe', timeout: 60000 });
    } catch { /* non-fatal: matchesMainHistory が origin/main 不在で保護側に倒す */ }
    try {
      // pull 失敗時だけ作業中ファイルを列挙し、zip がローカル作業を消さないよう個別に除外する。
      const status = git(['-C', targetRepo, 'status', '--porcelain=v1', '-z', '--untracked-files=all'], { encoding: 'utf8', timeout: 60000 });
      const { changed, untracked } = parsePorcelainZ(status);
      untrackedOutput = untracked;
      const previous = readFallbackState(stateFile);
      // zip が前回書いたファイルまで人の編集と誤認すると、2回目以降の同期がその版で凍結する。
      // 現在値が記録ハッシュと一致するものだけ自己出力として更新し、それ以外は人の作業として保護する。
      for (const rel of changed) {
        const current = path.join(targetRepo, ...rel.split('/'));
        if (previous?.files?.[rel] && fs.existsSync(current) && sha256File(current) === previous.files[rel]) selfOutput.add(rel);
        else if (!fs.existsSync(current)) excluded.add(rel);
        else {
          // 未追跡でも main 過去版と一致すれば git から復元可能で、人の独自作業ではない。
          // 保護すると hashes に載らず永久凍結するため、追跡済みと同じ履歴照合で更新する。
          if (matchesMainHistory(rel, current)) oldDistribution.add(rel);
          else excluded.add(rel);
        }
      }
    } catch (error) {
      const reason = `git status を取得できません: ${oneLine(error)}`;
      emit(`[onboarding-sync] ⚠ tools を更新できませんでした (理由: ${reason})。このPCは配布が届いていません`);
      return { ok: false, method: 'none', reason, behind, excluded: [] };
    }
  }

  let archive;
  try {
    archive = await getZipRoot();
    let changed = false;
    const hashes = {};
    // 配布対象は tools/distribution-manifest.json が単一定義（packages 等の漏れをテストで検出する）。
    const distribution = loadDistribution(archive.root, targetRepo);
    for (const name of distribution.dirs) {
      const source = path.join(archive.root, name);
      if (fs.existsSync(source)) changed = copyTreeExcluding(source, path.join(targetRepo, name), excluded, hashes, name) || changed;
    }
    for (const name of distribution.files) {
      const source = path.join(archive.root, name);
      if (fs.existsSync(source) && fs.statSync(source).isFile()) changed = copyFileExcluding(source, path.join(targetRepo, name), excluded, hashes, name) || changed;
    }
    if (hasGit) {
      try { addMatchingFiles(targetRepo, run, hashes); }
      catch (error) { emit('[onboarding-sync] zip 後の改行差分を解消できません: ' + oneLine(error)); }
    }
    saveFallbackState(stateFile, hashes, options.now || new Date());
    const names = [...excluded].filter((rel) => !untrackedOutput.has(rel)).sort();
    const reason = pullReason || '.git がありません';
    emit(`[onboarding-sync] zip で更新しました (理由: ${reason}) / 人の変更を保護: ${names.length}件 / 前回の自分の出力なので更新: ${selfOutput.size}件`);
    emit(`[onboarding-sync] 旧配布版と一致したため更新 ${oldDistribution.size}件`);
    if (names.length) {
      const representatives = names.slice(0, 3);
      const remaining = names.length - representatives.length;
      const summary = [...representatives, ...(remaining ? [`他${remaining}件`] : [])].join(' / ');
      emit(`[onboarding-sync] 保護のため未更新 ${names.length}件（${summary}）→ 該当セッションが commit するまで配布が届きません`);
    }
    return { ok: true, method: 'zip', reason, behind, excluded: [...excluded].sort(), changed };
  } catch (error) {
    const reason = oneLine(error);
    emit(`[onboarding-sync] ⚠ tools を更新できませんでした (理由: ${reason})。このPCは配布が届いていません`);
    return { ok: false, method: 'none', reason, behind, excluded: [...excluded] };
  } finally { archive?.cleanup?.(); }
}
export function deploySkills(sourceRepo, targetHome, options = {}) {
  const updated = new Set();
  try {
    const source = path.join(sourceRepo, 'skills');
    if (!fs.existsSync(source)) return [];
    const iso = (options.now || new Date()).toISOString();
    const stamp = `${iso.slice(0, 10).replace(/-/g, '')}-${iso.slice(11, 19).replace(/:/g, '')}`;
    const copyChanged = (fromDir, toDir, skill) => {
      fs.mkdirSync(toDir, { recursive: true });
      for (const entry of fs.readdirSync(fromDir, { withFileTypes: true })) {
        const from = path.join(fromDir, entry.name), to = path.join(toDir, entry.name);
        if (entry.isDirectory()) copyChanged(from, to, skill);
        else if (entry.isFile()) {
          const same = fs.existsSync(to) && fs.readFileSync(from).equals(fs.readFileSync(to));
          if (same) continue;
          if (fs.existsSync(to)) fs.copyFileSync(to, `${to}.bak.${stamp}`);
          fs.copyFileSync(from, to); updated.add(skill);
        }
      }
    };
    for (const entry of fs.readdirSync(source, { withFileTypes: true })) if (entry.isDirectory()) copyChanged(path.join(source, entry.name), path.join(targetHome, '.claude', 'skills', entry.name), entry.name);
    if (updated.size && !options.quiet) console.log(`[onboarding-sync] skills updated: ${[...updated].join(', ')}`);
    return [...updated];
  } catch (e) { if (options.onError) options.onError(e); return []; }
}
export function deployAgents(sourceRepo, targetHome, options = {}) {
  const updated = [];
  try {
    const iso = (options.now || new Date()).toISOString();
    const stamp = `${iso.slice(0, 10).replace(/-/g, '')}-${iso.slice(11, 19).replace(/:/g, '')}`;
    const targetDir = path.join(targetHome, '.claude', 'agents');
    for (const name of ['Explore.md']) {
      const from = path.join(sourceRepo, 'agents', name);
      if (!fs.existsSync(from)) continue;
      const to = path.join(targetDir, name);
      const content = fs.readFileSync(from);
      const exists = fs.existsSync(to);
      if (exists && content.equals(fs.readFileSync(to))) continue;
      fs.mkdirSync(targetDir, { recursive: true });
      const pending = `${to}.tmp.${crypto.randomUUID()}`;
      try {
        fs.writeFileSync(pending, content, { flag: 'wx' });
        if (exists) {
          const backup = `${to}.bak.${stamp}`;
          try {
            fs.copyFileSync(to, backup, fs.constants.COPYFILE_EXCL);
          } catch (error) {
            if (error.code !== 'EEXIST') throw error;
            fs.copyFileSync(to, `${backup}.${crypto.randomUUID()}`, fs.constants.COPYFILE_EXCL);
          }
        }
        fs.renameSync(pending, to);
      } finally {
        fs.rmSync(pending, { force: true });
      }
      updated.push(name);
    }
    if (updated.length && !options.quiet) console.log(`[onboarding-sync] agents updated: ${updated.join(', ')}`);
    return updated;
  } catch (e) { if (options.onError) options.onError(e); return updated; }
}
// syncRepository が用意し、main の finally（CLAUDE.md 更新後）で実行する hook 登録。
let deferredHookRegistration = null;
/** result を if/else 外で保持し、excluded ログが ReferenceError にならないようにする（回帰用に export）。 */
export async function applyRepositoryUpdate(repoPath, {
  update = updateRepositoryFiles,
  head = readHead,
  existsSync = fs.existsSync,
  log: logFn = log,
} = {}) {
  let changed = false;
  let result;
  if (existsSync(path.join(repoPath, '.git'))) {
    const before = head(repoPath);
    result = await update(repoPath);
    const after = head(repoPath);
    if (before && after) {
      changed = result.ok && (result.method === 'zip' ? result.changed : before !== after);
    } else {
      changed = result.ok && result.changed !== false;
    }
  } else {
    result = await update(repoPath);
    changed = result.ok && result.changed;
  }
  if (result?.excluded?.length) logFn("protected human changes: " + result.excluded.length + "件 " + result.excluded.slice(0, 10).join(", ") + (result.excluded.length > 10 ? " ...他" + (result.excluded.length - 10) + "件" : ""));
  return { changed, result };
}
async function syncRepository(now) {
  try {
    if (!fs.existsSync(repoPath)) return;
    const previous = repoState();
    // 経過24時間だと、前日の実行が03:29、当日のSessionStartが03:04のように少し早まるだけで
    // その日を丸ごと無言スキップする。ローカル日付ごとの1回にして日次ジョブの時刻揺れを許容する。
    if (!force && !shouldRunRepositorySync(previous, now)) return;
    if (dryRun) { console.log(`[dry-run] リポ日次更新対象: ${repoPath} (書き込み・取得なし)`); return; }
    saveRepoState(now);
    // バックアップはリポ外(~/.claude/repo-backups)に置く: リポ内だと git status を汚し、毎日積み上がる
    const backupRoot = path.join(home, '.claude', 'repo-backups');
    const backup = path.join(backupRoot, `tools.bak-${now.toISOString().slice(0, 10)}`);
    if (fs.existsSync(path.join(repoPath, 'tools')) && !fs.existsSync(backup)) copyTree(path.join(repoPath, 'tools'), backup);
    // 直近3世代だけ残す(古いものから削除)
    try {
      const olds = fs.readdirSync(backupRoot).filter((n) => n.startsWith('tools.bak-')).sort();
      for (const old of olds.slice(0, Math.max(0, olds.length - 3))) fs.rmSync(path.join(backupRoot, old), { recursive: true, force: true });
    } catch {}
    let changed = false;
    // 取得の失敗(未追跡ファイル衝突/ネット断/認証切れ)で skill 配布と hook 登録まで巻き添えにしない。
    // ここを1つの try に入れていたため、pull が1回失敗した PC は配布が静かに止まっていた(実測 2026-08-19)。
    try {
      ({ changed } = await applyRepositoryUpdate(repoPath));
    } catch (e) { console.log(`[onboarding-sync] リポ取得に失敗（skill配布とhook登録は続行）: ${e.message.split('\n')[0]}`); log(`repo fetch failed(continue): ${e.message}`); }
    if (changed) { console.log('[onboarding-sync] updated repository tools/rules/skills'); log('updated repository tools/rules/skills'); }
    const skills = deploySkills(repoPath, home, { now, onError: (e) => log(`skill deployment failed: ${e.message}`) });
    if (skills.length) log(`skills updated: ${skills.join(', ')}`);
    const agents = deployAgents(repoPath, home, { now, onError: (e) => log(`agent deployment failed: ${e.message}`) });
    if (agents.length) log(`agents updated: ${agents.join(', ')}`);
    try {
      const memory = await installSharedMemories({ home, repoRoot: repoPath, emit: (line) => log(line) });
      log(`memory-share install: generatedAt=${memory.generatedAt} installed=${memory.installed} updated=${memory.updated} removed=${memory.removed} unchanged=${memory.unchanged} (dir=${memory.dir})`);
    } catch (e) { log(`memory-share install failed(continue): ${e.message}`); }
    // 新しく配布された hook を全PCへ自動登録する(add-only・差分が無ければ何も書かない)。
    // ただし実行は CLAUDE.md 更新の後（main 末尾の finally）。converge は 2〜3 分かかるため、ここで同期実行すると
    // CLAUDE.md が書かれる前に検証（clean-install の setup --verify / 次セッション）が走り rules:claude-md が NG になる
    // （2026-10-18 CI 実測。main では converge が即失敗していたため偶然通っていた）。
    const registrar = path.join(repoPath, 'tools', 'setup.mjs');
    if (fs.existsSync(registrar)) {
      deferredHookRegistration = () => {
        const out = execFileSync(process.execPath, [registrar, '--converge', '--home', home], { windowsHide: true, encoding: 'utf8', timeout: 180000, env: { ...process.env, ORGIAST_HOME: home } }).trim();
        // skip がログに届かないと hook 未登録の無言 skip が復活するため、追加と同様に転送する。
        if (out.includes('追加') || out.includes('[skip]') || /\bNG\b|失敗/.test(out)) { console.log(`[onboarding-sync] ${out.trim()}`); log(out.replace(/\s+/g, ' ')); }
      };
    }
  } catch (e) { log(`repo sync failed: ${e.message}`); }
}
function saveKeysState(now) {
  try {
    fs.mkdirSync(path.dirname(keysStatePath), { recursive: true });
    fs.writeFileSync(keysStatePath, `${JSON.stringify({ last: now.toISOString(), lastRunAt: now.toISOString() }, null, 2)}\n`, 'utf8');
  } catch {}
}
function saveKeysAlertState(previous, now) {
  try {
    fs.mkdirSync(path.dirname(keysStatePath), { recursive: true });
    fs.writeFileSync(keysStatePath, `${JSON.stringify({ ...(previous || {}), lastAlert: now.toISOString() }, null, 2)}\n`, 'utf8');
  } catch {}
}
async function alertKeyserveFailure(previous, now, status) {
  const keyserveEnvExists = fs.existsSync(path.join(home, '.claude', 'keyserve.env'));
  const rotationHint = status === 401 && keyserveEnvExists
    ? ' (この PC は既存 keyserve.env の秘密で認証を試みています。サーバ側で秘密がローテーションされた可能性があります)'
    : '';
  const visible = `[onboarding-sync] keyserve から鍵が受け取れていません (HTTP status: ${status ?? '不明'})${rotationHint}`;
  console.log(visible);
  if (dryRun || !shouldAlert(previous, now)) return;
  const reporterEnv = path.join(home, '.claude', 'cost-reporter.env');
  const webhook = readEnvValue(reporterEnv, 'DISCORD_COST_WEBHOOK');
  if (!webhook) return;
  const content = buildKeyserveAlert({
    label: readEnvValue(reporterEnv, 'REPORTER_LABEL'),
    hostname: os.hostname(),
    status,
    command: 'node ~/orgiast-claude-rules/tools/onboarding-sync.mjs --force',
  });
  try {
    const response = await fetch(webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'orgiast-keyserve-alert/1.0' },
      body: JSON.stringify({ content }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return;
    saveKeysAlertState(previous, now);
  } catch {}
}
export async function provisionKeys(now, options = {}) {
  if (dryRun) return;
  const previous = keysState();
  const attemptFile = path.join(home, '.claude', '.key-enroll-attempt.json');
  let lastAttempt; try { lastAttempt = JSON.parse(fs.readFileSync(attemptFile, 'utf8')).at; } catch {}
  const primary = readEnvValue(path.join(home, '.claude', 'keyserve.env'), 'ORGIAST_KEYSERVE_SECRET');
  if (!primary && !options.force && !force && Date.parse(lastAttempt) > now.getTime() - 86400000) return;
  if (!shouldRunKeys(previous, now, options.force || force)) {
    if (keySyncIsStale(previous, now)) await alertKeyserveFailure(previous, now);
    return;
  }
  if (!primary) {
    fs.mkdirSync(path.dirname(attemptFile), { recursive: true });
    fs.writeFileSync(attemptFile, JSON.stringify({ at: now.toISOString() }), { mode: 0o600 });
  }
  let secret = process.env.ORGIAST_KEYSERVE_SECRET || '';
  if (!secret) secret = readEnvValue(path.join(home, '.claude', 'keyserve.env'), 'ORGIAST_KEYSERVE_SECRET');
  const enrollPath = path.join(home, '.claude', 'enroll.env');
  const keyserveEnvPath = path.join(home, '.claude', 'keyserve.env');
  const previousSecretPath = path.join(home, '.claude', 'keyserve-prev.env');
  const misplacedEnroll = isEnrollToken(secret);
  if (misplacedEnroll) console.error('[onboarding-sync] enroll トークンは enroll.env の ORGIAST_ENROLL_TOKEN に置いてください。今回は enroll 経路で処理します。');
  const enrollToken = misplacedEnroll ? secret : (!secret ? readEnvValue(enrollPath, 'ORGIAST_ENROLL_TOKEN') : '');
  if (enrollToken) secret = enrollToken;
  let enrollHttpStatus = null;
  const saveEnrollResult = (result) => {
    if (!enrollToken) return;
    try { fs.writeFileSync(path.join(home, '.claude', '.enroll-result.json'), JSON.stringify({ authVia: 'enroll', ...result }), { mode: 0o600 }); } catch {}
  };
  if (!secret) {
    secret = readEnvValue(path.join(home, '.claude', 'cost-reporter.env'), 'DISCORD_COST_WEBHOOK');
    if (secret) log('legacy secret を使用中（keyserve.env 未受領）');
  }
  if (!secret) {
    if (!options.quiet) await alertKeyserveFailure(previous, now);
    return;
  }
  try {
    const enrollPc = enrollToken ? readEnvValue(enrollPath, 'ORGIAST_KEYSERVE_PC') : '';
    const pcId = requireKeyservePcId(home, { ...process.env,
      ORGIAST_KEYSERVE_PC: process.env.ORGIAST_KEYSERVE_PC || enrollPc });
    const requestKeys = (requestSecret) => fetch(keyserveUrl, {
      method: 'POST',
      headers: { ...keyserveAuthHeaders(requestSecret, Date.now(), pcId), ...(enrollToken ? { 'x-orgiast-enroll': enrollToken } : {}) },
      signal: AbortSignal.timeout(options.timeoutMs || 15000),
    });
    let response = await requestKeys(secret);
    enrollHttpStatus = response.status;
    if (!enrollToken && !options.singleAttempt && response.status === 401 && fs.existsSync(previousSecretPath)) {
      const previousSecret = readEnvValue(previousSecretPath, 'ORGIAST_KEYSERVE_SECRET');
      if (previousSecret) {
        response = await requestKeys(previousSecret);
        if (response.ok) {
          fs.writeFileSync(keyserveEnvPath, `ORGIAST_KEYSERVE_SECRET=${previousSecret}\n`, { encoding: 'utf8', mode: 0o600 });
          fs.chmodSync(keyserveEnvPath, 0o600);
          fs.unlinkSync(previousSecretPath);
          saveKeysState(now);
          return;
        }
      }
    }
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`);
      error.status = response.status;
      if (enrollToken) {
        // The token is opaque. Only the server can diagnose expiry.
        const detail = await response.json().catch(() => null);
        const code = detail?.code ?? detail?.error?.code ?? detail?.error?.message ?? detail?.error ?? detail?.message ?? '';
        error.enrollKind = /expired|expiry|期限切れ/i.test(String(code)) ? 'expired' : 'http';
      }
      throw error;
    }
    // A successful request with the current PC identity proves the installed key works.
    // Remove an older fallback before processing a possible newly rotated key below.
    if (!enrollToken && pcId) {
      try { fs.unlinkSync(previousSecretPath); } catch {}
    }
    const payload = await response.json();
    if (!payload || typeof payload.files !== 'object' || payload.files === null || Array.isArray(payload.files)) throw new Error('invalid response');
    const provisioned = [];
    const refreshed = [];
    let enrollWriteFailed = false;
    for (const [name, contents] of Object.entries(payload.files)) {
      if (!/^[A-Za-z0-9._-]+$/.test(name) || name.includes('..') || typeof contents !== 'string') continue;
      try {
        const destination = path.join(home, '.claude', name);
        const cleanedContents = contents.replace(/^\uFEFF/, '');
        if (fs.existsSync(destination)) {
          const existing = fs.readFileSync(destination, 'utf8');
          const updated = mergeEnvFile(existing, cleanedContents);
          if (updated === existing) continue;
          if (name === 'keyserve.env') {
            const oldSecret = readEnvValue(destination, 'ORGIAST_KEYSERVE_SECRET');
            const newSecret = parseEnvText(cleanedContents).ORGIAST_KEYSERVE_SECRET || '';
            if (oldSecret && !isEnrollToken(oldSecret) && newSecret && oldSecret !== newSecret) {
              fs.writeFileSync(previousSecretPath, `ORGIAST_KEYSERVE_SECRET=${oldSecret}\n`, { encoding: 'utf8', mode: 0o600 });
              fs.chmodSync(previousSecretPath, 0o600);
            }
          }
          fs.writeFileSync(destination, updated, { encoding: 'utf8', mode: 0o600 });
          fs.chmodSync(destination, 0o600);
          refreshed.push(name);
          log(`refreshed: ${name}`);
          continue;
        }
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        fs.writeFileSync(destination, cleanedContents, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
        provisioned.push(name);
        log(`provisioned: ${name}`);
      } catch (e) { enrollWriteFailed = true; log(`key write failed (${name}): ${e.message}`); }
    }
    mirrorKeyFiles(home, payload.files, log);
    const missing = missingDeclaredKeys(payload.files, (name) => fs.existsSync(path.join(home, '.claude', name)));
    if (missing.length) console.error(`[onboarding-sync] 未取得の鍵: ${missing.join(', ')}`);
    else saveKeysState(now);
    repairEnvBom({ home });
    const primaryWritten = [...provisioned, ...refreshed].includes('keyserve.env')
      && Boolean(readEnvValue(path.join(home, '.claude', 'keyserve.env'), 'ORGIAST_KEYSERVE_SECRET'));
    if (enrollToken && primaryWritten && !missing.length && !enrollWriteFailed) {
      // Keep the successful identity after enroll.env is removed, even if the server
      // returns only the secret or cost-reporter.env has a different label.
      const primaryText = fs.readFileSync(keyserveEnvPath, 'utf8');
      fs.writeFileSync(keyserveEnvPath, upsertEnvValue(primaryText, 'ORGIAST_KEYSERVE_PC', pcId), { mode: 0o600 });
    }
    if (primaryWritten && !missing.length && !enrollWriteFailed) {
      try { fs.unlinkSync(enrollPath); } catch {}
    }
    saveEnrollResult({ status: response.status, kind: primaryWritten && !missing.length && !enrollWriteFailed ? 'ok' : 'write' });
    if (!options.quiet && provisioned.length) console.log(`[onboarding-sync] provisioned: ${provisioned.join(', ')}`);
    if (!options.quiet && refreshed.length) console.log(`[onboarding-sync] refreshed: ${refreshed.join(', ')}`);
  } catch (e) {
    if (e.code === 'KEYSERVE_PC_UNRESOLVED') {
      console.error(`[onboarding-sync] ${e.message}`);
      e.enrollKind = 'pc-id';
    }
    saveEnrollResult({ status: e.status ?? enrollHttpStatus, kind: e.enrollKind ?? (e instanceof SyntaxError || e.message === 'invalid response' ? 'invalid-response' : 'network') });
    log(`key provisioning failed: ${enrollToken ? 'enroll request failed (see .enroll-result.json)' : e.message}`);
    if (!options.quiet) await alertKeyserveFailure(previous, now, e.status);
  }
}
function save(hash, now) {
  if (dryRun) return;
  try { fs.mkdirSync(path.dirname(statePath), { recursive: true }); fs.writeFileSync(statePath, `${JSON.stringify({ lastCheck: now.toISOString(), hash }, null, 2)}\n`, 'utf8'); } catch {}
}
// Only optional navigation (headings/previews) consumes this budget. Mandatory
// rules are distributed in full and have a separate size guard in the tests.
export const INDEX_BUDGET_BYTES = 8000;
export const INDEX_PROTECTED = [
  /副作用・影響は報告で終わらせず、その場で直す/,
  /effortLevel.*medium/,
  /planIncluded.*監督.*全用途禁止/,
  /setup --converge.*allow/,
];

export function isMandatoryIndexLine(line) {
  return /^\*{0,2}\s*(?:🔴|🛑|⚙️|🔁)/u.test(line)
    || INDEX_PROTECTED.some(pattern => pattern.test(line));
}

export function measureIndexBytes(index) {
  const totalBytes = Buffer.byteLength(index);
  const optionalBytes = Buffer.byteLength(index.split('\n').filter(line => !isMandatoryIndexLine(line)).join('\n'));
  // Charge separators removed with mandatory lines to the mandatory allocation,
  // so the two allocations sum exactly to the distributed UTF-8 size.
  return { optionalBytes, mandatoryBytes: totalBytes - optionalBytes, totalBytes };
}

const indexRuleStart = /^\*{0,2}\s*(?:🔴|🛑|⚙️|🔁)/u;
const numberedIndexHeading = /^\*\*(\d+(?:\.\d+)+)\s+.+\*\*$/;
const stripIndexDate = line => line.replace(/（(?:kim\s+)?\d{4}-\d{2}-\d{2}[^）]*）/g, '');

function indexPreview(line) {
  const clean = stripIndexDate(line);
  for (const match of clean.matchAll(/。(?:\*\*)?/gu)) {
    const sentence = clean.slice(0, match.index + match[0].length);
    if (hasBalancedIndexMarkup(sentence)) return sentence;
  }
  if (!/[、，,:：]$/u.test(clean) && hasBalancedIndexMarkup(clean)) return clean;
  return null;
}

function hasBalancedIndexMarkup(line) {
  return (line.match(/\*\*/g) ?? []).length % 2 === 0
    && (line.match(/`/g) ?? []).length % 2 === 0;
}

export function makeIndex(body) {
  let fence = null;
  const lines = body.replace(/\r\n/g, '\n').split('\n').filter(line => {
    const marker = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = null;
      return false;
    }
    if (!marker) return true;
    fence = marker[1];
    return false;
  });
  const kept = [indexLead];
  const conclusions = new Map();
  let previousNonempty = '';
  let currentSection;
  let embeddedRuleBlock = false;
  const includedSubheadings = new Set();
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^<!-- BEGIN: /.test(line)) embeddedRuleBlock = true;
    if (embeddedRuleBlock) {
      if (/^<!-- END: /.test(line)) embeddedRuleBlock = false;
      continue;
    }
    const subheading = line.match(numberedIndexHeading);
    if (subheading && indexRuleStart.test(previousNonempty) && subheading[1] !== currentSection) {
      const title = stripIndexDate(line);
      if (!includedSubheadings.has(title)) {
        includedSubheadings.add(title);
        kept.push(title);
      }
    }
    if (line.trim()) previousNonempty = line;
    if (/^#{1,3}(?:\s|$)/.test(line)) {
      currentSection = line.match(/^###\s+(\d+(?:\.\d+)+)(?=\s|$)/)?.[1];
      const broadOnboardingHeading = /^# オージャスト Claude Code 共通ルール/.test(line) || /^##(?:\s|$)/.test(line);
      if (!broadOnboardingHeading) kept.push(stripIndexDate(line));
      for (let j = i + 1; /^###\s/.test(line) && j < lines.length; j++) {
        const candidate = lines[j].trim();
        if (!candidate) continue;
        if (candidate.startsWith('<!--') || numberedIndexHeading.test(candidate)) continue;
        if (candidate.startsWith('#') || indexRuleStart.test(candidate)) break;
        const mandatory = isMandatoryIndexLine(candidate);
        const conclusion = mandatory ? candidate : indexPreview(candidate);
        if (!conclusion) continue;
        if (!mandatory && !/\*\*|`|\[|\]/.test(conclusion)) conclusions.set(kept.length, [...conclusion]);
        kept.push(conclusion);
        break;
      }
    }
    // 絶対ルール・上限規定の行は全文のまま残す。原文は `**🛑 上限…` のように強調記号が先に来るので
    // 先頭の `*` を許容する(ここを `**🔴` だけにすると 🛑/⚙️/🔁 の4行が索引から落ちる)。
    // 通常は行末の由来を全文へ委ねる。判断軸は ONBOARDING と配布先で同じ一文を参照する要件のため原文を保つ。
    if (indexRuleStart.test(line) && kept.at(-1) !== line) {
      kept.push(line.includes('判断軸はオージャストの長期的利益の最大化')
        ? line
        : line.replace(/（(?:kim\s+)?\d{4}-\d{2}-\d{2}[^）]*）(?=。?\*\*$)/u, ''));
    }
  }
  const original = kept.join('\n');
  if (measureIndexBytes(original).optionalBytes <= INDEX_BUDGET_BYTES || !conclusions.size) return original;
  // 文書内の位置ではなく結論の長さ順に、必要な件数だけ短縮する。
  for (const [i, chars] of [...conclusions].sort((a, b) => b[1].length - a[1].length)) {
    const comma = chars.indexOf('、');
    const shortened = chars.slice(0, comma >= 0 ? comma : 20).join('') + '…';
    if (Buffer.byteLength(shortened) >= Buffer.byteLength(kept[i])) continue;
    kept[i] = shortened;
    const result = kept.join('\n');
    if (measureIndexBytes(result).optionalBytes <= INDEX_BUDGET_BYTES) return result;
  }
  // 読点までの短縮だけでは、新しい規約が数件入ると予算を超える。
  // 見出し・絶対ルールを維持したまま通常の結論だけをさらに短縮する。
  for (const [i, chars] of [...conclusions].sort((a, b) => b[1].length - a[1].length)) {
    const shortened = chars.slice(0, 12).join('') + '…';
    if (Buffer.byteLength(shortened) >= Buffer.byteLength(kept[i])) continue;
    kept[i] = shortened;
    const result = kept.join('\n');
    if (measureIndexBytes(result).optionalBytes <= INDEX_BUDGET_BYTES) return result;
  }
  // Preserve the existing all-or-nothing fallback for optional navigation that
  // cannot fit (e.g. an oversized heading). Mandatory size never affects it.
  return original;
}
export async function syncMission({ repoDir = repoPath, targetHome = home, isDryRun = dryRun } = {}) {
  const missionSource = path.join(repoDir, 'docs', 'mission.md');
  const missionTarget = path.join(targetHome, '.claude', 'orgiast-mission.md');
  let content = null;
  if (fs.existsSync(missionSource)) {
    try { content = fs.readFileSync(missionSource, 'utf8'); } catch {}
  }
  if (!content) {
    try {
      const result = await fetchRulesFile('docs/mission.md', { repoPath: false });
      if (result.ok) content = result.content;
    } catch {}
  }
  if (!content) return false;
  const current = fs.existsSync(missionTarget) ? fs.readFileSync(missionTarget, 'utf8') : null;
  if (current === content) return false;
  if (!isDryRun) {
    fs.mkdirSync(path.dirname(missionTarget), { recursive: true });
    fs.writeFileSync(missionTarget, content, 'utf8');
  }
  return true;
}

// 2026-11-26 kim 厳命: 絶対ルール節（ONBOARDING §1 の「### 🛑 絶対ルール」）を全AIの指示ファイルの**最上部**へ置く。
// 共通ルールブロックは PC 固有の記述の下にあるため、別ブロックとしてファイル先頭に固定する。
export const ABSOLUTE_BEGIN = '<!-- BEGIN: 絶対ルール (自動同期・編集しても上書きされる) -->';
export const ABSOLUTE_END = '<!-- END: 絶対ルール -->';
export function extractAbsoluteRules(body) {
  const lines = String(body || '').replace(/\r/g, '').split('\n');
  const start = lines.findIndex(l => /^#{2,3} 🛑 絶対ルール/.test(l));
  if (start < 0) return '';
  let embeddedRuleBlock = false;
  let end = -1;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^<!-- BEGIN: /.test(lines[i])) embeddedRuleBlock = true;
    if (!embeddedRuleBlock && /^#{1,3} /.test(lines[i])) { end = i; break; }
    if (/^<!-- END: /.test(lines[i])) embeddedRuleBlock = false;
  }
  if (end < 0) end = lines.length;
  // 索引向けの1行要約（「全文はCLAUDE.md最上部」）は最上部ブロック自身には要らないので除く。
  return lines.slice(start, end).filter(l => !/全文はCLAUDE\.md最上部/.test(l)).join('\n').replace(/\n{3,}/g, '\n\n').replace(/^#{2,3} /, '# ').trim();
}

// 共通ルールブロックに ONBOARDING 全文を入れて CLAUDE.md を肥大化させない上限。
// 2026-11-27 実害: SessionStart の ps1 が索引ではなく全文を書き、019 で約42KB→336KBになった。
export const COMMON_INDEX_MAX_BYTES = 80 * 1024;
export const CLAUDE_GROWTH_MAX_BYTES = 100 * 1024;
export function applyOnboardingDocuments(currentClaude, onboardingBody, todayLabel) {
  const absoluteRules = extractAbsoluteRules(onboardingBody);
  const index = makeIndex(onboardingBody);
  const indexBytes = Buffer.byteLength(index);
  if (indexBytes > COMMON_INDEX_MAX_BYTES) {
    throw new Error('onboarding index too large (' + indexBytes + ' bytes); refusing to write the full ONBOARDING into CLAUDE.md');
  }
  const built = build(currentClaude ?? '', index, todayLabel);
  const updated = placeAbsoluteBlock(built.updated, absoluteRules);
  if (absoluteRules && !updated.includes('<!-- BEGIN: 絶対ルール') ) {
    throw new Error('absolute rules were extracted but not placed at the top of CLAUDE.md');
  }
  if (absoluteRules && !updated.includes(absoluteRules.slice(0, Math.min(80, absoluteRules.length)))) {
    throw new Error('absolute rules text missing from the updated CLAUDE.md');
  }
  const before = Buffer.byteLength(String(currentClaude ?? ''));
  const after = Buffer.byteLength(updated);
  if (currentClaude && after - before > CLAUDE_GROWTH_MAX_BYTES) {
    throw new Error('CLAUDE.md would grow by ' + (after - before) + ' bytes; aborting to prevent full-ONBOARDING bloat');
  }
  return { updated, absoluteRules, index, action: built.action };
}

export function placeAbsoluteBlock(current, rules) {
  let text = String(current ?? '');
  const b = text.indexOf(ABSOLUTE_BEGIN), e = b >= 0 ? text.indexOf(ABSOLUTE_END, b) : -1;
  if (b >= 0 && e >= 0) text = text.slice(0, b) + text.slice(e + ABSOLUTE_END.length).replace(/^\r?\n+/, '');
  text = text.replace(/^\uFEFF/, '').replace(/^\s+/, '');
  if (!rules) return text;
  return `${ABSOLUTE_BEGIN}\n${rules}\n${ABSOLUTE_END}\n\n${text}`;
}
// Codex(AGENTS.md)・Gemini CLI(GEMINI.md) を使う PC（設定フォルダがある PC）にも同じ絶対ルールを最上部へ。
export const AGENT_INSTRUCTION_MIRRORS = Object.freeze([['.codex', 'AGENTS.md'], ['.gemini', 'GEMINI.md']]);
export function mirrorAbsoluteRules(targetHome, rules, { preview = false, log = () => {} } = {}) {
  const changed = [];
  if (!rules) return changed;
  for (const [dir, file] of AGENT_INSTRUCTION_MIRRORS) {
    const folder = path.join(targetHome, dir);
    if (!fs.existsSync(folder)) continue;
    const file_ = path.join(folder, file);
    const current = fs.existsSync(file_) ? fs.readFileSync(file_, 'utf8') : '';
    const updated = placeAbsoluteBlock(current, rules);
    if (updated === current) continue;
    changed.push(file_);
    if (preview) continue;
    if (current) fs.copyFileSync(file_, `${file_}.bak-absolute-rules`);
    fs.writeFileSync(file_, updated, 'utf8');
    log(`absolute rules -> ${file_}`);
  }
  return changed;
}

export function build(current, body, label) {
  const followup = fs.readFileSync(new URL('./claude-md-followup.md', import.meta.url), 'utf8').trim();
  current = dedupePreferences(current, body);
  const block = `${beginPrefix} (自動同期 ${label}) -->\n- 基本理念・判断基準（毎セッション読み込み・迷ったらここに戻る）: @~/.claude/orgiast-mission.md\n${body}\n${followup}\n- 全社共有の知見（kim 本人が操作する生存席の memory を毎日自動配布・読み取り専用）: @~/.claude/shared-memory/MEMORY.md ／ 詳細は同ディレクトリの index/*.md と各ファイルを Read で辿る\n- 制作・営業・見積・案件の着手前: ~/.claude/knowledge/production-sales/00_INDEX.md を読み、必要な節だけ Grep。全文を丸読みしない。\n${endMarker}`;
  if (current === null) return { updated: block, action: '新規作成' };
  // 行全体が開始マーカー形式そのものである場合だけ対象にする(部分一致は自己言及文書に誤爆する)。
  // ラベル部分の形式は縛らない: 日付形式を固定すると、別形式で導入されたPCで置換に失敗し
  // 「末尾へ追記」に落ちてブロックが二重になる。
  const isBegin = (line) => line.startsWith(beginPrefix) && line.endsWith('-->');
  const matches = [...current.matchAll(/^.*$/gm)];
  const begin = matches.find((match) => isBegin(match[0].replace(/\r$/, '').trim()));
  if (begin) {
    const afterBegin = begin.index + begin[0].length + (current[begin.index + begin[0].length] === '\n' ? 1 : 0);
    const end = matches.find((match) => match.index >= afterBegin && match[0].replace(/\r$/, '') === endMarker);
    if (end) {
      const afterEnd = end.index + end[0].length;
      return { updated: current.slice(0, begin.index) + block + current.slice(afterEnd), action: '既存ブロックを置換' };
    }
  }
  return { updated: `${current.replace(/[\r\n]+$/, '')}\n\n${block}`, action: 'マーカーなし/不完全のため末尾へ追記' };
}

// Separate daily guard: a failed download is retried next session, not hidden by repo state.
export async function syncKnowledge({ targetHome = home, forced = force, preview = dryRun,
  receiver = args.includes('--knowledge-receiver'), now = new Date(), install = installKnowledge,
  emit = console.log } = {}) {
  if (preview) { emit('[dry-run] knowledge-pack: no download/write'); return; }
  const stateFile = path.join(targetHome, '.claude', '.knowledge-sync-state.json');
  let previous;
  try { previous = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch {}
  if (!forced && previous?.last && fs.existsSync(path.join(targetHome, '.claude', 'knowledge', 'production-sales', '00_INDEX.md')) && now - new Date(previous.last) < 24 * 60 * 60 * 1000) return;
  try {
    const result = await install({ home: targetHome, ...(receiver ? { source: false } : {}), emit });
    fs.mkdirSync(path.dirname(stateFile), { recursive: true });
    fs.writeFileSync(stateFile, JSON.stringify({ last: now.toISOString() }) + '\n');
    return result;
  } catch (e) {
    const message = `[onboarding-sync] knowledge-pack failed: ${oneLine(e)}`;
    emit(message); log(message);
    // Session hooks remain usable; the standalone verification route fails visibly.
    if (args.includes('--knowledge-only')) throw e;
  }
}

export function runSeatInvitations({ targetHome = home, targetRepo = repoPath, preview = dryRun,
  onlyKeys = keysOnly, exec = execFileSync, emit = console.log } = {}) {
  if (preview || onlyKeys || !isKimOperated(targetHome)) return false;
  const seatRepo = resolveConvergenceRepo({ home: targetHome, repo: targetRepo });
  const inviteTool = path.join(seatRepo || targetRepo, 'tools/gh-accept-invites.mjs');
  if (!fs.existsSync(inviteTool)) return false;
  emit(exec(process.execPath, [inviteTool, '--daily'], {
    windowsHide: true, timeout: 60000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ORGIAST_HOME: targetHome },
  }).trim());
  return true;
}

async function main() { try {
  const now = new Date();
  if (args.includes('--knowledge-only')) { await syncKnowledge({ now }); return; }
  const plan = executionPlan(args);
  const canonicalRepo = process.env.ORGIAST_REPO || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  if (!keysOnly && fs.existsSync(path.join(canonicalRepo, 'RULES-MASTER.md'))) {
    if (plan.syncRepository) await syncRepository(now);
    if (plan.provisionKeys) await provisionKeys(now);
    const sourcesFile = args.find(x => x.startsWith('--sources-file='))?.slice(15);
    const pc = args.find(x => x.startsWith('--pc='))?.slice(5);
    const only = sourcesFile ? JSON.parse(fs.readFileSync(sourcesFile, 'utf8')) : undefined;
    const { convergeRuleNotices } = await import(pathToFileURL(path.join(canonicalRepo, 'tools', 'rules-canon.mjs')).href + `?t=${Date.now()}`);
    console.log('[onboarding-sync] ' + JSON.stringify(convergeRuleNotices({ home, repo: canonicalRepo, preview: dryRun, only, pc })));
    return;
  }
  if (rulesOnly) {
    const fetched = await fetchOnboarding();
    if (!fetched) return;
    const { bytes: bodyBytes, source } = fetched;
    if (!bodyBytes?.length) { log('fetch returned empty body, skip'); return; }
    const hash = crypto.createHash('sha256').update(bodyBytes).digest('hex');
    const body = bodyBytes.toString('utf8');
    const writer = entryWriter(target, canonicalRepo);
    const current = writer?.source ?? (fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '');
    const result = applyOnboardingDocuments(current, body, now.toISOString().slice(0, 10));
    const rulesPath = path.join(home, '.claude', 'orgiast-onboarding.md');
    if (!dryRun) {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.mkdirSync(path.dirname(rulesPath), { recursive: true });
      fs.writeFileSync(rulesPath, bodyBytes);
      if (writer) writer.save(result.updated);
      else {
        if (current) fs.copyFileSync(target, target + '.bak.' + now.toISOString().slice(0, 10) + '-onboarding-index');
        fs.writeFileSync(target, result.updated, 'utf8');
      }
      try { mirrorAbsoluteRules(home, result.absoluteRules, { log }); } catch (e) { log('absolute rules mirror failed: ' + e.message); }
      save(hash, now);
      console.log('[onboarding-sync] updated CLAUDE.md (hash ' + hash.slice(0, 8) + ' / from ' + source + ' / rules-only)');
      log('updated (hash ' + hash.slice(0, 8) + ' / from ' + source + ' / rules-only)');
    }
    return;
  }
  // 既存の全PC SessionStart 経路。同期の間引き・失敗より前に日次招待承諾を実行する。
  try { runSeatInvitations(); }
  catch { log('招待: 日次確認を完了できません。node tools/gh-accept-invites.mjs で再試行'); }
  if (keysOnly) {
    await provisionKeys(now, { quiet: true });
    return;
  }
  // rules/ 配下は paths: が無いと全リクエストで自動ロードされる(実測 23,288 tok/req)。
  // 日次ガードより前に自己修復する。削除ではなく移動にするのは、次の同期までの間
  // 全文がローカルから消える窓を作らないため。
  const oldRulesPath = path.join(home, '.claude', 'rules', 'orgiast-onboarding.md');
  const rulesPath = path.join(home, '.claude', 'orgiast-onboarding.md');
  if (!dryRun && fs.existsSync(oldRulesPath)) {
    try {
      if (fs.existsSync(rulesPath)) fs.rmSync(oldRulesPath, { force: true });
      else { fs.mkdirSync(path.dirname(rulesPath), { recursive: true }); fs.renameSync(oldRulesPath, rulesPath); }
    } catch {}
  }
  try { await syncMission(); } catch (e) { log(`mission sync failed: ${oneLine(e)}`); }
  if (plan.syncRepository) await syncRepository(now);
  if (plan.provisionKeys) await provisionKeys(now);
  await syncKnowledge({ now });
  const oldState = state();
  // 間引きは「分」で持つ。20時間だと、片方のPCがルールへ書いた結論がもう片方へ最大20時間届かず、
  // その間 repo 側(tools/rules/skills)の更新ログだけ出るので**同期は成功したように見える**
  // (2026-09-02 実害: 直したはずの ONBOARDING が別PCで古いまま読まれ、同じ調査をやり直した)。
  // 全文は 90KB 程度なので、セッション開始ごとに取り直しても実質コストは無い。
  const minIntervalMin = Number(process.env.ORGIAST_ONBOARDING_MIN_INTERVAL_MIN ?? 15);
  const sinceMs = oldState?.lastCheck ? now - new Date(oldState.lastCheck) : Infinity;
  if (!force && !dryRun && Number.isFinite(minIntervalMin) && minIntervalMin > 0 && sinceMs < minIntervalMin * 60 * 1000) {
    // 黙って return しない。スキップしたことを必ず残す（残さないと「古い版のまま」が見えない）。
    console.log(`[onboarding-sync] ONBOARDING の取得をスキップ (前回 ${Math.round(sinceMs / 60000)} 分前 / 間引き ${minIntervalMin} 分 / 強制するなら --force)`);
    return;
  }
  const fetched = await fetchOnboarding();
  if (!fetched) return;
  const { bytes: bodyBytes, source } = fetched;
  if (!bodyBytes?.length) { log('fetch returned empty body, skip'); return; }
  const hash = crypto.createHash('sha256').update(bodyBytes).digest('hex');
  const body = bodyBytes.toString('utf8');
  const writer = entryWriter(target, canonicalRepo);
  const current = writer?.source ?? (fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null);
  const result = applyOnboardingDocuments(current ?? '', body, now.toISOString().slice(0, 10));
  const absoluteRules = result.absoluteRules;
  try { mirrorAbsoluteRules(home, absoluteRules, { preview: dryRun, log }); } catch (e) { log(`absolute rules mirror failed: ${e.message}`); }
  const rulesCurrent = fs.existsSync(rulesPath) ? fs.readFileSync(rulesPath) : null;
  if (!dryRun && current === result.updated && rulesCurrent?.equals(bodyBytes)) {
    // 元本文が同じでも、憲法や案内文だけが更新されることがある。
    writer?.save();
    save(hash, now);
    return;
  }
  if (dryRun) {
    console.log(`[dry-run] 対象: ${target}`);
    console.log(`[dry-run] 変更: ${result.action}`);
    console.log(`[dry-run] hash: ${hash.slice(0, 8)} / 書き込み・バックアップ・state更新なし`);
  } else {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.mkdirSync(path.dirname(rulesPath), { recursive: true });
    fs.writeFileSync(rulesPath, bodyBytes);
    if (writer) writer.save(result.updated);
    else {
      if (current !== null) fs.copyFileSync(target, `${target}.bak.${now.toISOString().slice(0, 10)}-onboarding-index`);
      fs.writeFileSync(target, result.updated, 'utf8');
    }
    save(hash, now);
    console.log(`[onboarding-sync] updated CLAUDE.md (hash ${hash.slice(0, 8)} / from ${source})`);
    log(`updated (hash ${hash.slice(0, 8)} / from ${source})`);
  }
} catch (e) { log(`unexpected error: ${e.message}`); console.error(e.message); process.exitCode = 1; }
finally {
  // hook 登録（setup --converge）は CLAUDE.md を書き終えてから。早期 return した場合も必ず実行する。
  if (deferredHookRegistration && !rulesOnly) {
    try { deferredHookRegistration(); } catch (e) { log(`hook registration failed: ${e.message}`); }
    deferredHookRegistration = null;
  }
  if (!dryRun && !keysOnly && !rulesOnly) {
    try {
      const syncRepo = resolveConvergenceRepo({ home, repo: repoPath });
      const report = path.join(syncRepo || repoPath, 'tools/fleet-convergence-report.mjs');
      if (fs.existsSync(report)) execFileSync(process.execPath, [report], { windowsHide: true, timeout: 90000,
        stdio: 'pipe', env: { ...process.env, ORGIAST_HOME: home, ORGIAST_REPO: syncRepo || '' } });
    } catch { log('convergence report failed (transport or receipt unavailable)'); }
  }
} }

if (isEntry(import.meta.url)) await main();
