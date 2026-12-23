#!/usr/bin/env node
import { usageCategory } from './llm-category.mjs';
import { publishSeatPr } from './pr-land.mjs';
import { isKimOperated } from './lib/kim-operated.mjs';
import { repositoryTarget } from './lib/seat-github.mjs';
import fs from 'node:fs';
import os from 'node:os';
import { enqueueTodos } from './handoff-audit-nightly.mjs';
import { writeHandoff } from './next-session-rotate.mjs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { isEntry } from './is-entry.mjs';
import { parseHandoff, selectTodoLanes } from './auto-session.mjs';
import { buildClaudeHeadlessArgs, parseAutoSessionEnvText } from './auto-session-executor.mjs';
import { resolveClaudeExecutableFromDisk, sanitizeClaudeSupervisorEnv } from './claude-exe.mjs';
import { notifyKim } from './notify-kim.mjs';
import { parseRetryAfter } from './claude-plan-usage.mjs';
import { decideSweep, inspectSweep, readClaudeWindows, readCodexWindows, shouldStopTick, jsonlFiles, sameReset, resetToleranceMinutes } from './lib/quota-windows.mjs';
import { discoverWsl, passiveWslHomes, wslPath, interactiveCodex, nativeCommand } from './lib/quota-sweep-host.mjs';
import { syncWslCodexAuth } from './lib/codex-wsl-auth-sync.mjs';
import { runBounded } from './lib/quota-sweep-process.mjs';
import { evaluateClaudeSeatGuard, formatClaudeSeatGuardSkip } from './lib/claude-seat-guard.mjs';
import { shouldSkipForPace } from './lib/pace-gate.mjs';

export const DEFAULT_GOAL = 'このリポで node --test tools/*.test.mjs を実行し、失敗しているテスト・壊れた import・node --check で落ちるファイルを直す。全部緑なら docs/ 内のリンク切れ（相対パスの実在）を直す。受け入れ基準: node --test tools/*.test.mjs が緑、変更は git commit -F msg -- <paths> で小さくコミット';
export const MAX_TICKS = 8;
const terminal = new Set(['exhausted', 'final', 'ceiling', 'deadline', 'no-goal']);
const read = file => { try { return fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return ''; throw e; } };
const json = (file, fallback = {}) => { const text = read(file); return text ? JSON.parse(text) : fallback; };
const ATOMIC_RETRY_MS = [50, 150, 400];
const ATOMIC_RETRYABLE = new Set(['EPERM', 'EACCES', 'EBUSY']);
const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
/** Windows で rename が EPERM/EACCES/EBUSY になる対策: 50/150/400ms リトライ → writeFileSync フォールバック。tmp は必ず後始末。 */
export function atomic(file, value) {
  const tmp = `${file}.${process.pid}.tmp`;
  const body = JSON.stringify(value, null, 2) + '\n';
  let lastError;
  for (let i = 0; i <= ATOMIC_RETRY_MS.length; i++) {
    try {
      fs.writeFileSync(tmp, body);
      fs.renameSync(tmp, file);
      return;
    } catch (error) {
      lastError = error;
      if (!ATOMIC_RETRYABLE.has(error?.code)) {
        try { fs.unlinkSync(tmp); } catch { /* ignore */ }
        throw error;
      }
      if (i < ATOMIC_RETRY_MS.length) sleepSync(ATOMIC_RETRY_MS[i]);
    }
  }
  try {
    fs.writeFileSync(file, body);
    console.error(`atomic: rename failed (${lastError?.code || lastError?.message}); fell back to writeFileSync: ${file}`);
  } finally {
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
  }
}

export function selectGoal({ goals = '', handoff = '' } = {}) {
  const actionable = value => value && !/^(?:なし|無し|none|完了|済|done)(?:\s*[（(][^）)]*[）)])?\s*[。.]?$/i.test(value.trim()) && !/^\s*(?:\[x\]|~~)/i.test(value);
  const explicit = [...goals.matchAll(/^\s*- \[ \]\s+(.+)$/gm)].map(m => m[1].trim()).find(actionable);
  if (explicit) return { goal: explicit, goalSource: 'quota-sweep-goals.md' };
  const todos = parseHandoff(handoff).todos.filter(actionable);
  const first = selectTodoLanes(todos, { count: 1, slaCount: 0 }).selected[0];
  return { goal: first || null, goalSource: 'next-session.md' };
}

export function tickPrompt(slug) {
  return `[headless:quota-sweep]\nFollow .loop/${slug}.md for exactly one iteration; update .loop/${slug}-state.md; commit with \`git commit -F <msg> -- <paths>\`; report FINAL only when every criterion is proved, otherwise ITERATING.\n日本語で証跡と残件を記録。FINAL は独立した行で返す。別ループやバックグラウンド子プロセスは禁止。push/PR/merge は行わない。.loop/ はローカル状態なのでコミット対象から除外する。`;
}
export function normalizeLandedChecks(text) {
  return text.replace(/\bgit[ \t]+merge-base[ \t]+--is-ancestor[ \t]+([^\s`;&|]+)[ \t]+origin\/main(?![\w/.-])/g, 'node tools/commit-landed.mjs $1');
}
function normalizeLandedContract(file) {
  if (!fs.existsSync(file)) return;
  const text = read(file), normalized = normalizeLandedChecks(text);
  if (text !== normalized) fs.writeFileSync(file, normalized);
}
export function contractPrompt(provider, slug, goal) {
  return `[headless:quota-sweep]\n${provider === 'claude' ? '/makeloop' : '$makeloop:makeloop'} ${goal}\n質問せず保守的な前提を明記して進める。runtime=manual（1メッセージ1イテレーション）、kind=closed、累積上限 ${MAX_TICKS} イテレーション、検証ゲート node --test tools/*.test.mjs、slug=${slug}、ループを開始しない、日本語。.loop/${slug}.md と状態・INDEX を保存する。commit の取込判定は \`node tools/commit-landed.mjs <sha>\` を使う（squash マージのため is-ancestor は偽になる）。`;
}
// A reset window is a budget boundary, not evidence that a broken job recovered.
// Rebuild from the ledger so an upgrade also stops existing failure loops.
export function sweepFailureStop(rows, provider, { since = 0, threshold = 3 } = {}) {
  let failures = 0, last = null;
  for (const row of rows) {
    if (row.provider !== provider || Date.parse(row.ts) <= since) continue;
    const outcome = row.stopOutcome || row.outcome;
    if (['final', 'no-goal'].includes(outcome)) { failures = 0; last = null; }
    else if (['failed', 'exhausted', 'deadline', 'ceiling'].includes(outcome)) { failures++; last = row; }
    // Deferrals neither spend a job attempt nor prove recovery.
  }
  return failures >= threshold ? { failures, reason: last?.reason || last?.failureKey || last?.outcome, lastAt: last?.ts } : null;
}

export async function enforceFailureStops({ home, state, providers, save, notify = notifyKim, log = () => {}, now = Date.now }) {
  const rows = read(path.join(home, '.claude', 'quota-sweep.jsonl')).split(/\r?\n/).flatMap(line => {
    try { return [JSON.parse(line)]; } catch { return []; }
  });
  state.failureStops ??= {};
  for (const provider of providers) {
    let stop = state.failureStops[provider];
    if (!stop) {
      const failure = sweepFailureStop(rows, provider, { since: state.failureResumedAt?.[provider] || 0 });
      if (!failure) continue;
      stop = state.failureStops[provider] = { ...failure, stoppedAt: new Date(now()).toISOString() };
      save();
    }
    if (!stop.notificationAttemptedAt) {
      // Persist before delivery, including failure: scheduled invocations must
      // never spam notifications or spend model tokens while awaiting repair.
      stop.notificationAttemptedAt = new Date(now()).toISOString(); save();
      try {
        const result = await notify(`quota-sweep ${provider}: ${stop.failures}回連続未完了で停止。理由: ${stop.reason}。自動では再開しません。Claude が復旧内容を確認し、再開の可否を判断します。`, { home });
        stop.notificationResult = result ?? null;
      } catch (error) { stop.notificationError = error.message; log(`failure-stop notification failed: ${error.message}`); }
      save();
    }
  }
  return providers.filter(provider => !state.failureStops[provider]);
}

export function canRunWindow(state, decision) {
  const prior = state.lastRun?.[decision.provider]?.[decision.resetsAt];
  return !prior || (!terminal.has(prior.stopOutcome || prior.outcome) && (prior.attempts || 1) < 2);
}
// SDK/IDE からの単発呼び出し（ヘルスチェック等）は対話利用ではない。2026-10-24T16:11:33Z の
// failed(interactive-active) は cwd=C:\WINDOWS\system32 で "OK とだけ返してください" を実行した
// sdk-cli の記録を、プロンプト接頭辞だけの判定で対話と誤認して起きた。
const PROGRAMMATIC_ENTRYPOINTS = new Set(['sdk-cli', 'sdk-ide']);
export function interactiveClaude({ home, now = Date.now() }) {
  return jsonlFiles(path.join(home, '.claude', 'projects')).some(file => {
    try {
      if (now - fs.statSync(file).mtimeMs > 10 * 60_000) return false;
      const rows = [];
      for (const line of read(file).split(/\r?\n/)) { try { rows.push(JSON.parse(line)); } catch { /* skip */ } }
      const entrypoint = rows.map(row => row.entrypoint || row.entryPoint).find(Boolean);
      if (PROGRAMMATIC_ENTRYPOINTS.has(entrypoint)) return false;
      for (const row of rows) {
        if (row.type !== 'user' || row.isMeta) continue;
        const c = row.message?.content;
        const text = typeof c === 'string' ? c : Array.isArray(c) ? c.filter(b => b.type === 'text').map(b => b.text).join('\n') : '';
        if (!text) continue;
        return !text.startsWith('[headless:');
      }
      return true; // A recent unreadable/incomplete transcript is not evidence of idle use.
    } catch { return true; }
  });
}
export function makeLedger({ decision, startedAt, endedAt, usedAfter = null, ticks = 0, outcome, goal, goalSource, branch = null, prUrl = null, reason = null, failureKey = null, stopOutcome = outcome, deliveryError = null }) {
  return { ts: new Date(endedAt).toISOString(), provider: decision.provider, window: decision.window, resetsAt: decision.resetsAt,
    usedBefore: decision.usedPercent, usedAfter, ticks, outcome, goal, goalSource, branch, prUrl, reason, failureKey, stopOutcome, deliveryError, durationSec: Math.max(0, (endedAt - startedAt) / 1000) };
}
export function parseOutput(stdout) {
  let message = '', input = 0, output = 0;
  try {
    const row = JSON.parse(stdout);
    if (typeof row.result === 'string') {
      message = row.result; input += row.usage?.input_tokens || 0; output += row.usage?.output_tokens || 0;
    }
  } catch { /* Codex JSONL */ }
  for (const line of stdout.split(/\r?\n/)) {
    try {
      const row = JSON.parse(line);
      if (row.type === 'item.completed' && row.item?.type === 'agent_message') message = row.item.text;
      if (row.type === 'turn.completed') { input += row.usage?.input_tokens || 0; output += row.usage?.output_tokens || 0; }
    } catch { /* Only final structured messages are completion signals. */ }
  }
  return { final: /^FINAL\s*$/m.test(message), input, output, message };
}

export function acquireLock(file, { alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; } } } = {}) {
  const token = { pid: process.pid, startedAt: new Date().toISOString() };
  const create = () => fs.writeFileSync(file, JSON.stringify(token), { flag: 'wx' });
  try { create(); } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    let old; try { old = json(file); } catch { return null; }
    if (!Number.isInteger(old.pid) || old.pid <= 0 || alive(old.pid)) return null;
    // Serialize stale reclamation; never steal an unknown owner.
    const claim = `${file}.reclaim`;
    try { fs.writeFileSync(claim, '', { flag: 'wx' }); } catch { return null; }
    try {
      if (read(file) !== JSON.stringify(old)) return null;
      fs.unlinkSync(file); create();
    } finally { fs.unlinkSync(claim); }
  }
  return () => { try { if (read(file) === JSON.stringify(token)) fs.unlinkSync(file); } catch {} };
}

export function parseArgs(argv) {
  const o = { provider: 'all', leadMinutes: 90, minRemainingPercent: 15, home: process.env.ORGIAST_HOME || os.homedir() };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (['--dry-run', '--json', '--status'].includes(arg)) o[arg.slice(2)] = true;
    else if (['--provider', '--lead-min', '--min-remaining', '--home', '--resume'].includes(arg)) {
      const value = argv[++i]; if (!value || value.startsWith('--')) throw new Error(`Missing ${arg}`);
      if (arg === '--provider') o.provider = value;
      if (arg === '--resume') { if (!['claude', 'codex'].includes(value)) throw new Error('Invalid resume provider'); o.resume = value; }
      if (arg === '--home') o.home = path.resolve(value);
      if (arg === '--lead-min') o.leadMinutes = Number(value);
      if (arg === '--min-remaining') o.minRemainingPercent = Number(value);
    } else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!['claude', 'codex', 'all'].includes(o.provider) || !Number.isFinite(o.leadMinutes) || o.leadMinutes <= 0 || !Number.isFinite(o.minRemainingPercent) || o.minRemainingPercent < 0 || o.minRemainingPercent > 100) throw new Error('Invalid sweep options');
  return o;
}

// .filter() は新しい配列を返すので、windows() が配列に付けたプロバイダ別の読み取り理由
// （all.reasons）が落ちる。利用窓が 0 件だったときに「なぜ 0 件か」を台帳へ残すため引き継ぐ。
export function filterWindowsForCurrentAuth(all, state) {
  const filtered = all.filter(w => w.provider !== 'codex' || !state.codexAuthChangedAt || w.observedAt > state.codexAuthChangedAt);
  if (all?.reasons) filtered.reasons = all.reasons;
  if (all?.retryAfterMs) filtered.retryAfterMs = all.retryAfterMs;
  return filtered;
}

// 2026-10-25 実測: oauth/usage は約5秒に5回で 429 + `Retry-After: 300` を返す。claude-plan-usage は
// reason=HTTP 429 しか返さないので Retry-After が失われ、47秒の再試行は必ず窓内で再び 429 になり、
// 窓内の再試行自体も呼出回数を増やしていた。fetch を包んで Retry-After を記録し、窓内は API を
// 叩かず残り秒数を retryAfterMs で返す。成功した読み取りだけを短時間再利用する（失敗はキャッシュしない）。
export function claudeWindowReader({ home, fetchImpl, now = Date.now, ttlMs = 15_000, read = readClaudeWindows } = {}) {
  let cache = null, cachedAt = 0, blockedUntil = 0;
  const base = fetchImpl ?? ((url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(15_000) }));
  const wrapped = async (url, init) => {
    const response = await base(url, init);
    const retryHeader = response?.headers?.get?.('retry-after');
    const seconds = parseRetryAfter(retryHeader, now());
    if (response?.status === 429 && seconds != null && seconds > 0) blockedUntil = now() + seconds * 1000;
    return response;
  };
  return async () => {
    const at = now();
    if (cache && at - cachedAt < ttlMs) return cache;
    if (at < blockedUntil) return Object.assign([], { reason: 'HTTP 429', retryAfterMs: blockedUntil - at });
    const claude = await read({ home, fetchImpl: wrapped });
    if (claude.length) { cache = claude; cachedAt = at; }
    else if (claude.retryAfterSeconds != null) blockedUntil = Math.max(blockedUntil, at + claude.retryAfterSeconds * 1000);
    if (blockedUntil > now()) claude.retryAfterMs = blockedUntil - now();
    return claude;
  };
}

const RETRY_AFTER_CAP_MS = 10 * 60_000;

// oauth/usage の一時障害だけを再試行対象にする。429(レート制限)・408・5xx・ネットワーク断は
// 数十秒で回復しうるが、401/403（トークン失効）や形式不一致は読み直しても直らない。
// 2026-10-23T07:10Z/07:25Z の window-info 失敗は、直前に読めていた窓が1回の読み取り失敗で
// ticks=0 failed になり、delegation-health にレーン全滅と誤判定された。
export function isTransientWindowReadError(reason) {
  return /^(?:network:|HTTP (?:408|429|5\d{2})\b)/i.test(String(reason ?? '').trim());
}

const defaultSleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// index.lock がこれ以上古ければ残骸とみなして削除する。しきい値は既存の
// tools/dirty-worktree-guard.mjs（DEFAULT_STALE_INDEX_LOCK_MS = 5 分）と同じ慣行に揃える。
// 若い lock（稼働中の git の競合）は絶対に触らない。dirty-worktree-guard は worktree ルートの
// `.git/index.lock` しか見ないが、quota-sweep の対象は linked worktree（`.git` がファイルで
// gitdir は `親/.git/worktrees/<名>/` 配下）のため、エラー文に含まれる実パスから特定する。
const STALE_INDEX_LOCK_MS = 5 * 60 * 1000;

// エラー文に含まれる index.lock のパスを取り出す。取り出せない/判別不能なら null（削除しない）。
// 相対パスは cwd 基準で解決する（git のエラーはそれを実行した cwd 基準で相対表記されうる）。
export function indexLockPath(text, { cwd = process.cwd() } = {}) {
  const m = String(text ?? '').match(/Unable to create '([^']*index\.lock)': File exists\./);
  if (!m) return null;
  return path.isAbsolute(m[1]) ? m[1] : path.resolve(cwd, m[1]);
}

// 生成から STALE_INDEX_LOCK_MS 以上経過した index.lock だけを削除し true を返す。
// ・パスを特定できない/既に消えている/読めない → false（従来どおり触らない）
// ・若い lock（稼働中の git が握っている可能性）→ false（競合は数秒で解消しうるので再試行に任せる）
export function tryRemoveStaleIndexLock(text, { cwd = process.cwd(), now = Date.now, stat = fs.statSync, unlink = fs.unlinkSync, staleMs = STALE_INDEX_LOCK_MS } = {}) {
  const file = indexLockPath(text, { cwd });
  if (!file) return false;
  let mtimeMs;
  try { mtimeMs = stat(file).mtimeMs; } catch { return false; }
  if (now() - mtimeMs < staleMs) return false;
  try { unlink(file); return true; } catch { return false; }
}

export function commandRunner(spawnImpl = spawnSync, log = () => {}) {
  return (exe, args, cwd, options = {}) => {
    const network = exe === 'git' && ['fetch', 'push'].includes(args[0]);
    const timeout = options.timeout ?? (exe === 'git' ? (network ? 300_000 : 120_000) : 60_000);
    for (let attempt = 0; ; attempt++) {
      const r = spawnImpl(exe, args, { cwd, encoding: 'utf8', windowsHide: true, timeout, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
      if (!r.error && r.status === 0) return String(r.stdout || '').trim();
      const error = new Error(`${exe} ${args[0]}: ${r.error?.message || String(r.stderr || '').slice(-1000)} (exit ${r.status}, timeout ${timeout}ms)`);
      error.failureKey = `${exe}-${args[0]}-${r.error?.code || r.status}`;
      // 共用 worktree の index.lock 競合（launcher の reset shared repo 等と並走）は数秒で
      // 解消しうる。2026-10-27 に git-checkout-128 が2連続して handoff を起票した実績があるため、
      // network と同様に1回だけ再試行する。若い lock は削除しない（稼働中の git を壊さない）。
      const lockText = String(r.stderr || '') + ' ' + String(r.error?.message || '');
      const lockContention = /Unable to create '[^']*index\.lock': File exists\.|Another git process seems to be running/.test(lockText);
      if ((!network && !lockContention) || attempt === 1) throw error;
      // 2026-11-04 実測: commit 中に殺された run が index.lock を残し、以降の run が codex 2 回 +
      // handoff-audit 1 回の計 3 連続 git-checkout-128 で失敗した。stale lock は再試行しても消えない
      // ため、生成から 5 分以上経った残骸だけ削除してから再試行する（若い競合は従来どおり待つ）。
      // 削除しても失敗すれば従来どおり failed として記録され、handoff 起票は壊さない。
      if (lockContention) tryRemoveStaleIndexLock(lockText, { cwd });
      log(`${error.message}; retry 1/1${lockContention ? ' (lock contention)' : ''}`);
    }
  };
}

const pointerFile = tree => path.join(tree, '.git');
const accessDenied = error => error && (error.code === 'EPERM' || error.code === 'EACCES');

// 2026-11-04 実測: shared repo の .git/HEAD が41バイトすべて NUL になり、prepareTree の
// 最初の git fetch が「not a git repository」exit 128 で2回連続失敗した。共有 repo は main の
// checkout として管理しているため、main ref が実在すると確認できる場合だけ壊れた HEAD を復元する。
// local main が無い clone では origin/main の確認済み commit へ detached HEAD として復元する。
// ref の裏付けがない状態では推測で書き換えず、従来どおり失敗させる。
export function repairSharedHead(shared, { readFile = fs.readFileSync, writeFile = fs.writeFileSync } = {}) {
  const gitDir = path.join(shared, '.git'), headFile = path.join(gitDir, 'HEAD');
  const head = String(readFile(headFile, 'utf8'));
  if (/^(?:ref: refs\/[^\0\r\n]+|[0-9a-f]{40,64})\s*$/i.test(head)) return false;
  const looseMain = path.join(gitDir, 'refs', 'heads', 'main');
  let main = '';
  try { main = String(readFile(looseMain, 'utf8')).trim(); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  let packed = '';
  if (!/^[0-9a-f]{40,64}$/i.test(main)) {
    try { packed = String(readFile(path.join(gitDir, 'packed-refs'), 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    main = packed.match(/^([0-9a-f]{40,64}) refs\/heads\/main$/im)?.[1] || '';
  }
  if (main) writeFile(headFile, 'ref: refs/heads/main\n');
  else {
    const originMain = packed.match(/^([0-9a-f]{40,64}) refs\/remotes\/origin\/main$/im)?.[1] || '';
    if (!originMain) throw new Error('Shared repository HEAD is invalid and no verified main ref is available');
    writeFile(headFile, `${originMain}\n`);
  }
  return true;
}

// 2026-10-21 実測: worktree の `.git` がウイルス対策/索引サービスに掴まれると fs の open が
// EPERM になり、prepareTree が毎回ここで落ちて quota-sweep:codex が12時間ぶん6連続 failed
// (ticks=0) になった。EPERM は読み取り属性や一時ロックで起きるので、chmod で解除して再試行する。
export function readWorktreePointer(file, { readFile = fs.readFileSync, chmod = fs.chmodSync, attempts = 3 } = {}) {
  for (let attempt = 1; ; attempt++) {
    try { return String(readFile(file)).match(/^gitdir: (.+)\s*$/)?.[1] ?? null; }
    catch (error) {
      if (!accessDenied(error) || attempt >= attempts) throw error;
      try { chmod(file, 0o666); } catch { /* best effort */ }
    }
  }
}

export function writeWorktreePointer(file, value, { writeFile = fs.writeFileSync, chmod = fs.chmodSync, attempts = 3, rename = fs.renameSync, remove = fs.rmSync } = {}) {
  for (let attempt = 1; ; attempt++) {
    try { writeFile(file, value); return; }
    catch (error) {
      if (!accessDenied(error)) throw error;
      if (attempt >= attempts) {
        const tmp = `${file}.${process.pid}.tmp`;
        try { writeFile(tmp, value, { flag: 'wx' }); rename(tmp, file); return; }
        finally { remove(tmp, { force: true }); }
      }
      try { chmod(file, 0o666); } catch { /* best effort */ }
    }
  }
}

export function preserveDirtyTree({ tree, run, log = () => {}, now = Date.now, home = process.env.ORGIAST_HOME || os.homedir() }) {
  const stamp = new Date(now()).toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  let branch = run('git', ['branch', '--show-current'], tree);
  if (!branch) {
    branch = `quota-sweep/rescue-${stamp}`;
    run('git', ['switch', '-c', branch], tree);
  }
  // 除外 pathspec を付けると git 2.55 (Windows) は「.loop は .gitignore で無視されている」と
  // exit 1 で拒否し、救済 commit が作られない（2026-10-24T14:18Z/14:34Z の final dirty-tree
  // preservation failed）。.loop/ は .gitignore 済みなので `-A .` だけで十分に除外される。
  run('git', ['add', '-A', '--', '.'], tree);
  run('git', ['-c', 'user.name=quota-sweep', '-c', 'user.email=quota-sweep@localhost', 'commit', '--no-verify', '-m', `chore(quota-sweep): preserve uncommitted work ${stamp}`], tree);
  let pushed = true, warning = null;
  try {
    if (isKimOperated(home)) {
      const target = repositoryTarget((file, args) => run(file, args, tree));
      if (!target.push) throw new Error('node tools/access-doctor.mjs --fix');
      run('git', ['push', target.url, `HEAD:refs/heads/${branch}`], tree);
    } else run('git', ['push', '-u', 'origin', branch], tree);
  }
  catch (error) {
    pushed = false;
    warning = `preserved locally but push failed: ${error.message}`;
    log(`quota-sweep: ${warning}`);
  }
  return { branch, pushed, warning };
}

export function prepareTree({ home, provider, run, previous, needRelativePointer = false, io = {}, log = () => {} }) {
  const shared = path.join(home, '.claude', 'nightly-repo'), tree = path.join(home, '.claude', 'quota-sweep-repo');
  if (repairSharedHead(shared, io)) log('quota-sweep: repaired invalid shared repository HEAD to refs/heads/main');
  run('git', ['fetch', 'origin', 'main', '--quiet'], shared);
  if (!fs.existsSync(tree)) run('git', ['worktree', 'add', '--detach', tree, 'origin/main'], shared);
  // Relative worktree pointer is usable by both Windows git and WSL git.
  let pointer;
  try { pointer = readWorktreePointer(pointerFile(tree), io); } catch (e) { pointer = null; }
  if (!pointer) {
    // 2026-11-29: quota-sweep-repo がスタンドアロン clone または壊れた worktree の場合、
    // 削除して shared repo から worktree を作り直す。これにより3件連続 failed の再発を防止する。
    log(`quota-sweep: ${tree} is not a valid worktree; removing and recreating`);
    try { fs.rmSync(tree, { recursive: true, force: true }); } catch {}
    run('git', ['worktree', 'add', '--detach', tree, 'origin/main'], shared);
    pointer = readWorktreePointer(pointerFile(tree), io);
    if (!pointer) throw new Error('Worktree recreated but still has no gitdir pointer');
  }
  let pointerWarning = null;
  if (path.isAbsolute(pointer)) {
    const relative = `gitdir: ${path.relative(tree, pointer).replaceAll('\\', '/')}\n`;
    try { writeWorktreePointer(pointerFile(tree), relative, io); }
    catch (error) {
      // 相対化は WSL の git が読むときだけ必須。Windows ネイティブの git は絶対パスでも解決できるので、
      // EPERM で書けない場合はレーンを落とさず続行する（2026-10-21 の全滅はこの書き込みだった）。
      if (!accessDenied(error) || needRelativePointer) throw error;
      pointerWarning = `worktree pointer stays absolute (${error.code}); native git resolves it`;
      log(`quota-sweep: ${pointerWarning}`);
    }
  }
  if (previous?.branch && previous.outcome !== 'final') {
    if (run('git', ['branch', '--show-current'], tree) !== previous.branch) {
      // codex と claude は同じ worktree を共有する。同一窓の再開前に他レーンが別ブランチへ切り替えていても、
      // 前回ブランチがローカルに残っていれば dirty を救済してから戻る（2026-10-24T10:02Z claude が5秒で failed）。
      if (!run('git', ['branch', '--list', previous.branch], tree)) throw new Error('Interrupted branch changed; preserve worktree for recovery');
      if (run('git', ['status', '--porcelain', '--', '.', ':!.loop'], tree)) {
        preserveDirtyTree({ tree, run, log, home });
        if (run('git', ['status', '--porcelain', '--', '.', ':!.loop'], tree)) throw new Error('Interrupted branch changed; preserve worktree for recovery');
      }
      run('git', ['switch', previous.branch], tree);
      log(`quota-sweep: resumed ${previous.branch} (tree was on another branch)`);
    }
    return { tree, branch: previous.branch, base: previous.base, ...(pointerWarning ? { pointerWarning } : {}) };
  }
  let dirty = run('git', ['status', '--porcelain', '--', '.', ':!.loop'], tree);
  if (dirty) {
    const preserved = preserveDirtyTree({ tree, run, log, home });
    dirty = run('git', ['status', '--porcelain', '--', '.', ':!.loop'], tree);
    if (dirty) throw new Error('Uncommitted prior work preserved in quota-sweep-repo; reconcile before starting a new branch');
    log(`quota-sweep: preserved uncommitted work on ${preserved.branch}${preserved.pushed ? '' : ' (local only)'}`);
  }
  // .loop/ は gitignore 済みだが、過去の preserveDirtyTree で追跡されたファイルが残り、
  // ローカル変更があると git checkout --detach origin/main が失敗する（git-checkout-1 連続失敗）。
  // 追跡ファイルのインデックスと作業ツリーの両方をHEADに戻してから進める
  // （git checkout HEAD -- <path> は index + worktree 両方を HEAD に合わせる）。
  const loopDirty = run('git', ['status', '--porcelain', '--', '.loop/'], tree);
  if (loopDirty) {
    run('git', ['checkout', 'HEAD', '--', '.loop/'], tree);
    log('quota-sweep: reset tracked .loop/ files to committed state before checkout');
  }
  run('git', ['checkout', '--detach', 'origin/main'], tree);
  const branch = `quota-sweep/${new Date().toISOString().replace(/[-:]/g, '').slice(0, 13).replace('T', '-')}-${provider}-${Date.now().toString(36)}`;
  run('git', ['switch', '-c', branch], tree);
  return { tree, branch, base: run('git', ['rev-parse', 'HEAD'], tree), ...(pointerWarning ? { pointerWarning } : {}) };
}

export function queueRepeatedFailure(home, state, row) {
  state.failureStreaks ??= {};
  const prior = state.failureStreaks[row.provider];
  const count = row.failureKey ? (prior?.key === row.failureKey ? prior.count + 1 : 1) : 0;
  state.failureStreaks[row.provider] = { key: row.failureKey, count };
  if (count < 2) return;
  const file = path.join(home, '.claude', 'next-session.md');
  const before = read(file);
  const after = enqueueTodos(before, [{ pattern: `quota-sweep ${row.provider}: ${row.failureKey} の連続失敗`,
    route: `tools/quota-sweep.mjs の ${row.failureKey} を quota-sweep.jsonl とログで調査し、回帰テスト付きで修正してPRを作成する` }]);
  if (after !== before) writeHandoff(file, after);
}

// deferred は失敗ではない（failureStreaks を汚さず detector にレーン全滅と誤判定させない）が、
// これが続くと窓が読めないままレーンが一度も走らない状態が静かに続く。delegation-health は
// quota-sweep の status が failed 以外を失敗として扱わないため、jsonl を人が見るまで気付けない。
// 失敗検知とは別のカウンタで数え、閾値で次回セッションのTODOに渡す。
export function queueRepeatedDeferral(home, state, row) {
  state.deferredStreaks ??= {};
  // 対話セッションへ譲った deferred は「窓が読めない」連続とは別物。数えると 3 回で
  // 「利用窓が読めない原因を特定」という的外れな TODO が出る。カウンタにも載せない。
  if (row.stopOutcome === 'deferred' && /対話セッション/.test(row.reason || '')) return;
  const count = row.stopOutcome === 'deferred' ? (state.deferredStreaks[row.provider]?.count || 0) + 1 : 0;
  state.deferredStreaks[row.provider] = { count };
  if (count < 3) return;
  const file = path.join(home, '.claude', 'next-session.md');
  const before = read(file);
  const after = enqueueTodos(before, [{ pattern: `quota-sweep ${row.provider}: deferred が ${count} 回連続`,
    route: `quota-sweep.jsonl の deferred 行（${row.reason || '理由なし'}）を確認し、利用窓が読めない原因を特定して回帰テスト付きで修正しPRを作成する` }]);
  if (after !== before) writeHandoff(file, after);
}

async function createPullRequestViaApi({ run, tree, branch, log, spawnImpl = spawnSync, fetchImpl = fetch }) {
  // Fallback when gh CLI is not available: use git credential fill + GitHub REST API.
  const fill = spawnImpl('git', ['credential', 'fill'], { cwd: tree, encoding: 'utf8', windowsHide: true, timeout: 15_000, input: 'protocol=https\nhost=github.com\n\n' });
  if (fill.error || fill.status !== 0) throw new Error(`credential fill failed: ${fill.error?.message || `exit ${fill.status}`}`);
  const token = String(fill.stdout || '').match(/password=(.+)/)?.[1];
  if (!token) throw new Error('No password in credential fill output');

  const remoteUrl = run('git', ['remote', 'get-url', 'origin'], tree);
  const match = remoteUrl.match(/github\.com[/:](.+?)\/(.+?)\.git$/);
  if (!match) throw new Error(`Cannot parse remote URL: ${remoteUrl}`);
  const [, owner, repoName] = match;

  // First, check if PR already exists.
  const listUrl = `https://api.github.com/repos/${owner}/${repoName}/pulls?head=${encodeURIComponent(branch)}&state=all`;
  const listRes = await fetchImpl(listUrl, { headers: { 'Authorization': `Bearer ${token}`, 'Accept': 'application/vnd.github.v3+json' }, signal: AbortSignal.timeout(15_000) });
  if (listRes.ok) {
    const existing = await listRes.json();
    if (existing.length > 0 && existing[0].html_url) {
      log(`quota-sweep: found existing PR via API: ${existing[0].html_url}`);
      return existing[0].html_url;
    }
  }

  const title = `quota-sweep: ${branch.replace(/^quota-sweep\//, '')}`;
  const createRes = await fetchImpl(`https://api.github.com/repos/${owner}/${repoName}/pulls`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json', 'Accept': 'application/vnd.github.v3+json' },
    body: JSON.stringify({ title, head: branch, base: 'main' }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!createRes.ok) {
    const body = await createRes.text();
    throw new Error(`GitHub API PR create failed: ${createRes.status} ${body.slice(0, 500)}`);
  }
  const pr = await createRes.json();
  const prUrl = pr.html_url;

  return prUrl;
}

export async function createPullRequest({ run, tree, branch, log, spawnImpl, fetchImpl, home = process.env.ORGIAST_HOME || os.homedir() }) {
  const published = publishSeatPr({ cwd: tree, home, branch, fill: true, out: log, run: (file, args, options) => run(file, args, tree, options) });
  if (published) return published.url;
  const args = ['pr', 'create', '--base', 'main', '--head', branch, '--fill'];
  try {
    return run('gh', args, tree);
  } catch (error) {
    // gh not installed or not authenticated: fall back to GitHub REST API via credential fill.
    // exit 4 = gh CLI is present but not logged in (2026-12-10 実測: codex worktree で gh auth 未設定).
    if (/ENOENT/.test(error.message) || /\(exit 4[,\s)]/.test(error.message)) {
      log(`quota-sweep: gh not found or not authenticated; falling back to GitHub API: ${error.message}`);
      try {
        return await createPullRequestViaApi({ run, tree, branch, log, spawnImpl, fetchImpl });
      } catch (apiError) {
        log(`quota-sweep: GitHub API fallback also failed: ${apiError.message}`);
        throw apiError;
      }
    }
    const prUrl = run('gh', ['pr', 'list', '--head', branch, '--state', 'all', '--json', 'url', '--jq', '.[0].url // empty'], tree);
    if (prUrl) {
      log(`quota-sweep: PR create response failed; existing PR recovered: ${error.message}`);
      return prUrl;
    }
    log(`quota-sweep: PR create failed; retrying without duplicate PR: ${error.message}`);
    return run('gh', args, tree);
  }
}

export async function runSweep(decision, context) {
  const { home, state, save, windows: refresh, active, log, env, now = Date.now, spawnImpl = spawnSync, runChild = runBounded, notify = notifyKim } = context;
  const run = context.command ?? commandRunner(spawnImpl, log), provider = decision.provider;
  if (provider === 'claude') {
    const guardVerdict = context.guardVerdict ?? await (context.evaluateGuard ?? evaluateClaudeSeatGuard)({ home, env, caller: 'quota-sweep' });
    if (guardVerdict.blocked) {
      const message = formatClaudeSeatGuardSkip(guardVerdict);
      log(message);
      return { skipped: true, reason: message };
    }
  }
  const startedAt = now(), slug = `quota-sweep-${provider}`;
  const selection = selectGoal({ goals: read(path.join(home, '.claude', 'quota-sweep-goals.md')), handoff: read(path.join(home, '.claude', 'next-session.md')) });
  state.lastRun ??= {}; state.lastRun[provider] ??= {};
  const previous = state.lastRun[provider][decision.resetsAt];
  const record = { ...previous, ...selection, attempts: (previous?.attempts || 0) + 1, outcome: 'running', deliveryError: null, startedAt, ticks: previous?.ticks || 0 };
  state.lastRun[provider][decision.resetsAt] = record; save();
  let reason = null, failureKey = null;
  const stopWith = (outcome, key, detail) => { reason = detail; failureKey = outcome === 'failed' ? key : null; log(`${provider}: ${key}: ${detail}`); return outcome; };
  let outcome = 'failed', usedBefore = decision.usedPercent, usedAfter = null, inputTokens = 0, outputTokens = 0, tree, branch = record.branch, prUrl = record.prUrl;
  log(`${provider} goal (${selection.goalSource}): ${selection.goal}`);
  const checkConditions = async () => {
    if (now() >= decision.deadline) return stopWith('deadline', 'deadline', '利用窓の終了時刻に到達');
    if (tree && run('git', ['branch', '--show-current'], tree) !== branch) {
      record.branchChanged = true; log('Worktree branch changed externally; stop and preserve it'); return stopWith('failed', 'branch-changed', '作業ブランチが外部で変更された');
    }
    let all = await refresh(), own = all.filter(w => w.provider === provider), why = all?.reasons?.[provider];
    // 一時的な読み取り失敗は間隔を空けて読み直す。2秒1回だけだと 429 が続く間に ticks 消化後の
    // 確認で failed になり、2026-10-24T03:54Z に再発した。それでも読めなければ failed ではなく
    // deferred（非終端・次回再試行）で止め、detector に「レーン全滅」と誤判定させない。
    const delays = context.windowReadRetryDelaysMs ?? [2000, 15_000, 30_000];
    // Retry-After が分かる 429 は、その秒数が過ぎるまで読み直しても必ず 429 なので待ち時間を延ばす。
    // 上限を超える場合は待たずに deferred（次回 tick）へ回す。
    for (let i = 0; !own.length && isTransientWindowReadError(why) && i < delays.length; i++) {
      const retryAfter = all?.retryAfterMs ?? 0;
      if (retryAfter > RETRY_AFTER_CAP_MS) break;
      log(`${provider}: window read failed (${why}); retry ${i + 1}/${delays.length}${retryAfter ? ` (Retry-After ${Math.ceil(retryAfter / 1000)}s)` : ''}`);
      await (context.sleep ?? defaultSleep)(Math.max(delays[i], retryAfter));
      all = await refresh(); own = all.filter(w => w.provider === provider); why = all?.reasons?.[provider];
    }
    if (!own.length && isTransientWindowReadError(why)) return stopWith('deferred', 'window-unreadable', `利用窓を読めない一時障害のため次回へ延期: ${why}`);
    usedAfter = own.find(w => w.window === decision.window)?.usedPercent ?? null;
    if ((provider === 'claude' && !['5h', '7d'].every(k => own.some(w => w.window === k))) || !own.length || own.some(w => !Number.isFinite(w.resetsAt) && w.usedPercent !== 0 && !w.exhausted)) return stopWith('failed', 'window-info', `利用窓情報が不足または不正: ${JSON.stringify(own)}${why ? ` (${why})` : ''}`);
    if (own.some(w => w.exhausted)) return stopWith('exhausted', 'quota-exhausted', '利用枠を使い切った');
    if (shouldStopTick({ windows: all, provider })) return stopWith('ceiling', 'usage-ceiling', '利用率が停止上限に達した');
    // 2026-11-25 実測: Codex の推定 resets_at は同じ窓でも数分動く。窓長に応じて同一性を判定する。
    if (own.some(w => Number.isFinite(w.resetsAt) && w.resetsAt - 3 * 60_000 <= now()) || !own.some(w => sameReset(w.resetsAt, decision.resetsAt, resetToleranceMinutes(w)))) return stopWith('deadline', 'reset-window', 'リセット直前または利用窓が切り替わった');
    // 対話セッションの使用中は「レーンの故障」ではなく「今は使えないだけ」。failed にすると
    // delegation-health が 3 件で lane_outage_unrepaired(high) を起票する（2026-10-24T09:38Z 実測）。
    // 非終端の deferred にして次回 tick へ回し、3 連続なら queueRepeatedDeferral が TODO 化する。
    if (await active(provider)) return stopWith('deferred', 'interactive-active', '対話セッションの使用中のため次回へ延期');
    return null;
  };
  const check = async () => {
    try { return await checkConditions(); }
    catch (error) { return stopWith('failed', error.failureKey || error.code || 'monitor-error', error.message); }
  };
  try {
    if (!selection.goal) { outcome = 'no-goal'; reason = '実行対象の未完了目標なし'; return; }
    let stop = await check();
    if (!stop) {
      const initial = await refresh();
      const eligibleWindows = decideSweep({ windows: initial, now: now(), leadMinutes: context.leadMinutes ?? 90, minRemainingPercent: context.minRemainingPercent ?? 15 });
      const eligible = eligibleWindows.find(d => d.provider === provider && sameReset(d.resetsAt, decision.resetsAt, resetToleranceMinutes(d)));
      if (!eligible) stop = stopWith('exhausted', 'no-eligible-window', '再取得した利用窓が残枠・開始時刻の条件を満たさない'); else usedBefore = eligible.usedPercent;
    }
    if (stop) { outcome = stop; return; }
    const prepared = (context.prepareTree ?? prepareTree)({ home, provider, run, previous, needRelativePointer: provider === 'codex' && Boolean(context.wsl), log, io: context.treeIo });
    ({ tree, branch } = prepared); Object.assign(record, prepared); save();
    // OpenRouter 等の非 Claude モデル名（deepseek/... など）は plan 枠を消費せず unrecognized_model で child-1 連続失敗になるため採用しない。
    const requestedModel = env.ORGIAST_QUOTA_SWEEP_MODEL;
    const model = requestedModel && !requestedModel.includes('/') ? requestedModel : 'sonnet';
    if (/opus|fable/i.test(model)) throw new Error('Supervisor model is not permitted for quota sweep');
    let executable, baseArgs, wsl;
    if (provider === 'claude') {
      executable = context.claudeExe ?? (await resolveClaudeExecutableFromDisk({ ...process, env: { ...process.env, HOME: home, USERPROFILE: home, ORGIAST_HOME: home } })).executable;
      if (!executable) throw new Error('Claude executable unavailable');
      baseArgs = buildClaudeHeadlessArgs({ repoCwd: tree, historyCwd: tree, model });
    } else {
      wsl = context.wsl ?? discoverWsl({ spawnImpl });

      executable = wsl ? 'wsl' : 'codex';
      baseArgs = ['exec', '--approve-for-me', '-c', 'model_provider=openai', '-c', 'forced_login_method=chatgpt', '--json', '-C', wsl ? wslPath(tree) : tree, '-'];
    }
    const childEnv = { ...sanitizeClaudeSupervisorEnv(env), ORGIAST_HOME: home, CLAUDE_HEADLESS: '1', ORGIAST_HEADLESS_JOB: `quota-sweep:${provider}` };
    // No API-key billing fallback. Both hosts must use their existing plan authentication.
    for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'OPENAI_API_KEY', 'CODEX_API_KEY']) delete childEnv[k];
    // 他レーン（autopilot の deepseek 等）の経路・モデル指定が親 env から漏れても plan 認証の Claude で動かす。
    if (provider === 'claude') for (const k of Object.keys(childEnv)) if (/^ANTHROPIC_(BASE_URL|MODEL|.*_MODEL)$/i.test(k) || k === 'CLAUDE_CODE_MAX_CONTEXT_TOKENS') delete childEnv[k];
    const launch = async (prompt, timeoutMs) => {
      reason = null; failureKey = null;
      const stopAt = Math.min(decision.deadline, now() + timeoutMs);
      if (stopAt <= now()) return { timedOut: true, code: null, stdout: '' };
      const seconds = Math.floor((stopAt - now()) / 1000);
      if (seconds <= 0) return { timedOut: true, code: null, stdout: '' };
      const args = wsl ? ['-d', wsl.distro, '--cd', wslPath(tree), '--', 'timeout', '--signal=KILL', `${seconds}s`, 'env', '-u', 'OPENAI_API_KEY', '-u', 'CODEX_API_KEY', 'codex', ...baseArgs] : baseArgs;
      const invocation = provider === 'codex' && !wsl && process.platform === 'win32'
        ? nativeCommand(executable, args) : { executable, args };
      const result = await runChild(invocation.executable, invocation.args, { cwd: tree, input: prompt, env: childEnv, deadline: stopAt, timeoutMs, monitor: check });
      const parsed = parseOutput(result.stdout || ''); inputTokens += parsed.input; outputTokens += parsed.output;
      if (result.code !== 0 || result.timedOut || result.stopReason) {
        reason = reason || `${provider} child exit=${result.code} stop=${result.stopReason || (result.timedOut ? 'timeout' : 'exit')}: ${String(result.stderr || parsed.message || '詳細出力なし').slice(-1000)}`;
        failureKey ||= `child-${result.stopReason || (result.timedOut ? 'timeout' : result.code)}`;
      }
      log(`${provider} child exit=${result.code} stop=${result.stopReason || ''}${reason ? ` reason=${reason}` : ''}`);
      return { ...result, final: parsed.final };
    };
    const loopDir = path.join(tree, '.loop'); fs.mkdirSync(loopDir, { recursive: true });
    const contract = path.join(loopDir, `${slug}.md`), budgetFile = path.join(loopDir, `${slug}-budget.json`);
    let budget = json(budgetFile, { goal: selection.goal, ticks: 0 });
    // A quota reset replenishes tokens, not the contract's cumulative attempt budget.
    if (budget.goal !== selection.goal) {
      const archive = path.join(loopDir, `archive-${slug}-${now()}`); fs.mkdirSync(archive);
      for (const name of [`${slug}.md`, `${slug}-state.md`, `${slug}-budget.json`]) if (fs.existsSync(path.join(loopDir, name))) fs.renameSync(path.join(loopDir, name), path.join(archive, name));
      budget = { goal: selection.goal, ticks: 0 };
    }
    budget.ticks = Math.max(budget.ticks, record.ticks); record.ticks = budget.ticks; save();
    budget.resetsAt = decision.resetsAt; atomic(budgetFile, budget);
    normalizeLandedContract(contract);
    if (budget.ticks >= MAX_TICKS || budget.final) { outcome = 'no-goal'; return; }
    if (!fs.existsSync(contract)) {
      stop = await check(); if (stop) { outcome = stop; return; }
      const generated = await launch(contractPrompt(provider, slug, selection.goal), 15 * 60_000);
      normalizeLandedContract(contract);
      if ((generated.stopReason && generated.stopReason !== 'deadline') || now() >= decision.deadline) { outcome = generated.stopReason || 'deadline'; return; }
      if (!fs.existsSync(contract)) {
        const template = read(new URL('./quota-sweep-contract.tmpl.md', import.meta.url));
        const values = { GOAL: selection.goal, SLUG: slug, GATE: 'node --test tools/*.test.mjs', MAX_ITERATIONS: String(MAX_TICKS), DATE: new Date(now()).toISOString() };
        fs.writeFileSync(contract, normalizeLandedChecks(template.replace(/{{(GOAL|SLUG|GATE|MAX_ITERATIONS|DATE)}}/g, (_, k) => values[k])));
        log(`${provider}: built-in contract fallback`);
      }
    }
    const stateFile = path.join(loopDir, `${slug}-state.md`);
    if (!fs.existsSync(stateFile)) fs.writeFileSync(stateFile, `# ${slug}\n未検証 / 累積試行: 0\n次: VERIFY\n`);
    const index = path.join(loopDir, 'INDEX.md');
    if (!read(index).includes(`(${slug}.md)`)) fs.appendFileSync(index, `- [${slug}](${slug}.md) — closed / manual\n`);
    let errors = 0;
    while (budget.ticks < MAX_TICKS) {
      stop = await check(); if (stop) { outcome = stop; break; }
      // Reserve before spawn, so interrupted attempts cannot be replayed for free.
      budget.ticks++; atomic(budgetFile, budget); record.ticks++; save();
      const result = await launch(tickPrompt(slug), 45 * 60_000);
      if (result.stopReason || result.timedOut || now() >= decision.deadline) {
        outcome = result.stopReason === 'deadline' ? (now() >= decision.deadline ? 'deadline' : 'failed') : result.stopReason || (now() >= decision.deadline ? 'deadline' : 'failed'); break;
      }
      if (result.code === 0 && result.final) { budget.final = true; atomic(budgetFile, budget); outcome = 'final'; reason = null; failureKey = null; break; }
      errors = result.code === 0 ? 0 : errors + 1;
      if (errors >= 2) { outcome = 'failed'; break; }
      outcome = 'exhausted'; // cumulative iteration budget exhausted, not verified success
    }
  } catch (error) { reason = error.message; failureKey = error.failureKey || `${error.code || error.name}:${error.message.replaceAll(home, '~')}`; log(`${provider} failed: ${reason}`); outcome = 'failed'; }
  finally {
    if (tree && branch) {
      try {
        // Another session may have switched branches; only preserve this run's work.
        const currentBranch = run('git', ['branch', '--show-current'], tree);
        if (currentBranch === branch && run('git', ['status', '--porcelain', '--', '.', ':!.loop'], tree)) {
          const preserved = preserveDirtyTree({ tree, run, log, now, home });
          log(`quota-sweep: preserved final uncommitted work on ${preserved.branch}${preserved.pushed ? '' : ' (local only)'}`);
        }
      } catch (error) { log(`quota-sweep: final dirty-tree preservation failed: ${error.message}`); }
    }
    if (tree && branch) {
      try {
        if (run('git', ['branch', '--show-current'], tree) !== branch) throw new Error('Worktree branch changed externally; no push attempted');
        if (Number(run('git', ['rev-list', '--count', `${record.base}..HEAD`], tree)) > 0) {
          if (!isKimOperated(home)) run('git', ['push', '-u', 'origin', branch], tree);
          try {
            prUrl = run('gh', ['pr', 'list', '--head', branch, '--state', 'all', '--json', 'url', '--jq', '.[0].url // empty'], tree);
          } catch (ghError) {
            if (!/ENOENT/.test(ghError.message) && !/\(exit 4[,\s)]/.test(ghError.message)) throw ghError;
          }
          if (!prUrl || isKimOperated(home)) prUrl = await createPullRequest({ run, tree, branch, log, spawnImpl, fetchImpl: context.fetchImpl, home });
        }
      } catch (error) { log(`PR delivery failed: ${error.message}`); record.deliveryError = error.message; reason = [reason, `PR delivery: ${error.message}`].filter(Boolean).join('; '); failureKey = error.failureKey || 'pr-delivery'; outcome = 'failed'; }
    }
    try { const after = await refresh(); usedAfter = after.find(w => w.provider === provider && w.window === decision.window)?.usedPercent ?? usedAfter; } catch { /* unknown */ }
    const stopOutcome = outcome;
    if (prUrl && !['final', 'no-goal'].includes(outcome)) outcome = 'partial';
    reason ||= { failed: '停止理由を取得できなかった', deadline: '利用窓または子プロセスの制限時間に到達', ceiling: '利用率の上限に到達', exhausted: '利用枠または累積試行上限に到達', 'no-goal': '実行対象の未完了目標なし' }[stopOutcome] || null;
    if (stopOutcome === 'failed') failureKey ||= 'unknown-failure';
    else failureKey = null;
    const row = makeLedger({ decision: { ...decision, usedPercent: usedBefore }, startedAt, endedAt: now(), usedAfter, ticks: record.ticks, outcome, ...selection, branch, prUrl, reason, failureKey, stopOutcome, deliveryError: record.deliveryError || null });
    try { queueRepeatedFailure(home, state, row); queueRepeatedDeferral(home, state, row); }
    catch (error) { log(`修復タスク起票失敗: ${error.message}`); row.remediationError = error.message; }
    Object.assign(record, row); save();
    fs.appendFileSync(path.join(home, '.claude', 'quota-sweep.jsonl'), JSON.stringify(row) + '\n');
    // 停止理由と failureKey は executor-usage 側にも残す。quota-sweep.jsonl だけに置いていたため、
    // executor-usage しか読まない delegation-health では全滅行が no_output と表示され、原因
    // （EPERM・窓情報不足・対話検出）が見えなかった（2026-10-21 の codex 6連続 failed が該当）。
    const usageRow = { t: row.ts, ...usageCategory({ category: 'implement', caller: 'quota-sweep' }), provider: `quota-sweep:${provider}`, model: provider === 'claude' ? env.ORGIAST_QUOTA_SWEEP_MODEL || 'sonnet' : 'codex', in: inputTokens, out: outputTokens, tokens: inputTokens + outputTokens, secs: row.durationSec, status: outcome, attempt: record.attempts, failover: false };
    if (reason) usageRow.reason = reason;
    if (failureKey) usageRow.failureKey = failureKey;
    fs.appendFileSync(path.join(home, '.claude', 'executor-usage.jsonl'), JSON.stringify(usageRow) + '\n');
    log(`${provider}: ${outcome}, ticks=${record.ticks}, reason=${reason || '完了'}`);
    await enforceFailureStops({ home, state, providers: [provider], save, notify, log, now });
    const oneLine = value => String(value).replace(/[\r\n]+/g, ' ').slice(0, 250);
    try { if (outcome !== 'no-goal' && !state.failureStops?.[provider]) await notify([`${provider}/${decision.window}`, `${usedBefore}% → ${usedAfter ?? '?'}%`, `tick: ${record.ticks}`, oneLine(selection.goal), prUrl || '変更なし', outcome === 'partial' ? '成果あり・未完了' : outcome, reason ? `理由: ${oneLine(reason)}` : '検証完了'].join('\n'), { home }); }
    catch (error) { log(`DM failed: ${error.message}`); }
  }
}

export async function main(argv = process.argv.slice(2), io = {}) {
  const options = parseArgs(argv), { home } = options, dir = path.join(home, '.claude');
  const now = io.now ?? Date.now, spawnImpl = io.spawnImpl ?? spawnSync;
  const print = io.print ?? console.log;
  const emit = report => { print(options.json ? JSON.stringify(report, null, 2) : report.reason || JSON.stringify(report)); return report; };
  const stateFile = path.join(dir, 'quota-sweep-state.json');
  if (options.status) return emit({ state: json(stateFile), ledger: read(path.join(dir, 'quota-sweep.jsonl')).trim().split('\n').filter(Boolean).slice(-10).map(line => JSON.parse(line)) });
  const env = { ...process.env, ...parseAutoSessionEnvText(read(path.join(dir, 'auto-session.env'))) };
  if (env.ORGIAST_QUOTA_SWEEP === '0') return emit({ skipped: true, reason: 'ORGIAST_QUOTA_SWEEP=0' });
  const requestedHomes = io.wslHome ?? (argv.includes('--home') ? [] : passiveWslHomes());
  const wslHomes = Array.isArray(requestedHomes) ? [...requestedHomes] : [requestedHomes];
  // 1回のスイープは decision 用・開始前 check 用・再取得用と同じ oauth/usage を数十秒に3回叩く。
  // 2026-10-23T07:10Z の window-info 失敗はその直後に起きた。読み取りの再利用と 429 の
  // Retry-After 尊重は claudeWindowReader に集約する。
  const readClaude = claudeWindowReader({ home, fetchImpl: io.fetchImpl, now, ttlMs: io.claudeReadTtlMs });
  const windows = io.readWindows ?? (async () => {
    const claude = await readClaude();
    const codex = readCodexWindows({ home, wslHome: wslHomes, now: now() });
    const all = [...claude, ...codex]; all.reasons = { claude: claude.reason, codex: codex.reason };
    if (claude.retryAfterMs) all.retryAfterMs = claude.retryAfterMs;
    return all;
  });
  // A dry-run only reads files/API; no locks, processes, notifications or state mutations.
  if (options['dry-run']) {
    const observed = await windows();
    return emit({ windows: observed, reasons: observed.reasons, decision: decideSweep({ windows: observed, now: now(), ...options }).filter(d => options.provider === 'all' || d.provider === options.provider) });
  }
  if ((io.platform ?? process.platform) !== 'win32') return emit({ skipped: true, reason: 'Scheduled sweep requires Windows; use --dry-run for observations' });
  fs.mkdirSync(dir, { recursive: true });
  const log = text => { fs.appendFileSync(path.join(dir, 'quota-sweep.log'), `${new Date(now()).toISOString()} ${text}\n`); if (!options.json) print(text); };
  const release = acquireLock(path.join(dir, 'quota-sweep.lock'));
  if (!release) { log('skip: lock held'); return emit({ skipped: true, reason: 'lock held' }); }
  try {
    const state = json(stateFile, { lastRun: {} });
    if (options.resume) {
      delete state.failureStops?.[options.resume];
      state.failureResumedAt ??= {};
      state.failureResumedAt[options.resume] = now();
      atomic(stateFile, state);
      return emit({ resumed: options.resume, reason: 'Failure stop acknowledged; next scheduled run will observe eligibility' });
    }
    const providers = options.provider === 'all' ? ['claude', 'codex'] : [options.provider];
    const allowed = await enforceFailureStops({ home, state, providers, save: () => atomic(stateFile, state), notify: io.notify ?? notifyKim, log, now });
    if (!allowed.length) return emit({ skipped: true, reason: 'quota-sweep failure stop; repair and explicitly --resume <provider>', stops: state.failureStops });
    const wsl = Object.hasOwn(io, 'wsl') ? io.wsl : argv.includes('--home') ? null : discoverWsl({ spawnImpl });
    if (wsl?.home && !wslHomes.includes(wsl.home)) wslHomes.push(wsl.home);
    const active = io.active ?? (async provider => {
      if (provider === 'claude') return interactiveClaude({ home, now: now() });
      const r = wsl ? spawnImpl('wsl', ['-d', wsl.distro, '--', 'ps', '-eo', 'args='], { encoding: 'utf8', windowsHide: true, timeout: 10_000 })
        : spawnImpl('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "Get-CimInstance Win32_Process | Where-Object {$_.Name -match '^codex(?:\\.exe)?$'} | ForEach-Object {$_.CommandLine}"], { encoding: 'utf8', windowsHide: true, timeout: 10_000 });
      return r.status !== 0 || interactiveCodex(r.stdout);
    });
    if (wsl && options.provider !== 'claude') {
      const auth = syncWslCodexAuth({ homeDir: home, spawnImpl, log });
      if (auth.action === 'synced') {
        state.codexAuthChangedAt = now(); atomic(stateFile, state);
        log('Codex account changed; new authenticated session log required');
      }
    }
    const currentWindows = async () => filterWindowsForCurrentAuth(await windows(), state);
    const observed = await currentWindows();
    const decisions = decideSweep({ windows: observed, now: now(), ...options }).filter(d => allowed.includes(d.provider) && canRunWindow(state, d));
    if (!decisions.length) {
      // 読み取り自体が失敗していた場合、これまでは「窓が無い」とだけ出て原因が残らなかった。
      const readIssues = Object.entries(observed.reasons ?? {}).filter(([, r]) => r).map(([p, r]) => `${p}: ${r}`);
      const skipped = inspectSweep({ windows: observed, now: now(), ...options }).skipped.map(s => `${s.provider}: ${s.reason}`);
      const detail = [...new Set([...readIssues, ...skipped])];
      log(`skip: no eligible reset window${detail.length ? ` (${detail.join('; ')})` : ''}`);
    }
    for (const decision of decisions) {
      if (await active(decision.provider)) { log(`skip: interactive ${decision.provider}`); continue; }
      // claude-pace が ahead/stopped のとき無人の追加起動だけ止める（対話セッションは触らない）
      if (decision.provider === 'claude') {
        const paceGate = (io.shouldSkipForPace ?? shouldSkipForPace)({ home, job: 'quota-sweep', detail: `${decision.provider}:${decision.window}` });
        if (paceGate.skip) { log(`skip: claude-pace hold (${paceGate.why})`); continue; }
      }
      await runSweep(decision, { ...io, leadMinutes: options.leadMinutes, minRemainingPercent: options.minRemainingPercent, home, state, save: () => atomic(stateFile, state), windows: currentWindows, active, log, env, now, spawnImpl, wsl });
    }
    return emit({ decision: decisions, state });
  } finally { release(); }
}
if (isEntry(import.meta.url)) main().catch(error => { console.error(error.message); process.exitCode = 1; });
