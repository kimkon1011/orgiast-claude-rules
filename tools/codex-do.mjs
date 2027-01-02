#!/usr/bin/env node
// Windows は WSL 不在ならネイティブ(danger-full-access)を既定とする。--require-wsl で WSL を強制。
// 通常実装は Sol、長時間・高難度・auto の失敗時は Astra（既定 effort high）。
// --lane sol|astra|auto / --model astra|sol|<slug> / --effort で指定する。
// 先頭40行の <!-- lane: astra --> でも指定可。Astra 上限時は Sol へ退避する。
import { cachedProbe, rememberProbe } from './lib/llm-model-health.mjs';
import { enforceDailyCap } from './lib/llm-daily-cap.mjs';
import { DECISION_GOAL } from './lib/decision-goal.mjs';
import { decideProbe, recordProbeResult, reportProbeDecision } from './lib/health-probe-budget.mjs';
import { usageCategory, isHealthPrompt } from './llm-category.mjs';
import { disabledLanes } from './lib/lane-disabled.mjs';
import { resolveNativeCodex } from './lib/codex-native.mjs';
export { resolveNativeCodex } from './lib/codex-native.mjs';
import { hasModelWarning, isLaneIncompatible, modelWarningRemainder } from './lib/lane-incompatible.mjs';
export { isLaneIncompatible } from './lib/lane-incompatible.mjs';
import { GATEWAY_MODELS, OPENROUTER_BASE } from './provider-routing.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';
import { chainUnitExcess } from './timeout-waste-judge.mjs';
import { executorExitStatus } from './executor-status.mjs';
import { verifyExternalWork } from './codex-work-evidence.mjs';
import { parseCodexResetUntil, providerCooldownMs, writeCodexCooldown } from './codex-cooldown.mjs';
import { classifyTaskKind, CODEX_KINDS, TASK_KINDS } from './lib/task-kind.mjs';
import { isCursorLongTimeoutKind, shouldPreferCursorAgent } from './lib/cursor-default-lane.mjs';
import { isCursorUsageHalted } from './lib/cursor-usage-pace.mjs';
import { syncWslCodexAuth } from './lib/codex-wsl-auth-sync.mjs';
import { EX_TEMPFAIL, claudeFile, decideCodexGate, deferredPayload, isUsageLimitText, parseUsageLimitUntil, providerLimitedUntil, writeCodexCooldownFile } from './lib/executor-gate.mjs';
import { applyCandidateHealth, coolingBackendNames, deprioritizeRecentFailures, deprioritizeUnreliableBackends, fallbackBackendFailureDomain, readFallbackBackendHistory, recordFallbackBackendOutcome, skipCoolingBackends } from './fallback-backend-health.mjs';
export { fallbackBackendFailureDomain };
import { readGeminiBudgetStatus } from './gemini-budget-guard.mjs';
import { acquireLock } from './lib/progress-file-lock.mjs';
import { scanDiffForClaudeApi } from './app-llm-cost-gate.mjs';

// Windows の shell 経由起動では引数がクォートされないため、この値に空白を入れると
// -p の値が割れて Gemini が使い方(ヘルプ)を出して終わる。空白を入れないこと。
export const GEMINI_PROMPT_FLAG = 'Execute_the_implementation_instructions_provided_on_stdin.';
const GEMINI_CWD_GUARD = '\n作業ディレクトリ(cwd)の中だけで作業する。新しいworktreeや作業ディレクトリをcwdの外に作らない。\n';

const ASTRA = 'gpt-6-astra';
const SOL = 'gpt-5.6-sol';
// T3 Code 3階層ルーティング: Mistral 5(安い)→Neon(計画)→Astra(検証)
const MISTRAL = 'mistralai/mistral-medium-3-5';
const NEON = 'gemini-2.5-pro';
export const CHEAP_LANE_PROTECTED_FILES = ['next-session.md', 'MEMORY.md', 'CLAUDE.md'];

export function mentionsProtectedFile(text, protectedFiles = CHEAP_LANE_PROTECTED_FILES) {
  const source = String(text ?? '').toLowerCase();
  return protectedFiles.some((name) => source.includes(String(name).toLowerCase()));
}

export function hasExplicitShrinkIntent(text) {
  return /削除|全文(?:置換|書き換え)|truncate|切り詰め|縮小|大幅に短く/i.test(String(text ?? ''));
}

function expandMentionedPath(raw, { home }) {
  const value = String(raw || '').replace(/^["'`]|["'`,;:)]$/g, '');
  if (!value) return '';
  if (value === '~') return home;
  if (/^~[\\/]/.test(value)) return path.resolve(home, value.slice(2));
  if (/^[A-Za-z]:[\\/]/.test(value) || path.posix.isAbsolute(value)) return path.resolve(value);
  return '';
}

export function findShrinkGuardFiles(instruction, { cwd, home = os.homedir(), existsImpl = fs.existsSync, statImpl = fs.statSync, readdirImpl = fs.readdirSync } = {}) {
  const text = String(instruction ?? '');
  const candidates = new Set();
  for (const match of text.matchAll(/["'`]([^"'`]+)["'`]/g)) {
    const resolved = expandMentionedPath(match[1], { home });
    if (resolved) candidates.add(resolved);
  }
  for (const match of text.matchAll(/(?:~[\\/]|[A-Za-z]:[\\/]|\/(?!\/))[^\s"'`<>|]+/g)) {
    const resolved = expandMentionedPath(match[0], { home });
    if (resolved) candidates.add(resolved);
  }
  try {
    const textLower = text.toLowerCase();
    for (const entry of readdirImpl(cwd, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const nameLower = entry.name.toLowerCase();
      // 名前全体で照合：前後にファイル名文字（英数字 _ - .）が無い位置で出現するときだけ一致
      const escaped = nameLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const wholeName = new RegExp(`(?:^|[^a-z0-9_.-])${escaped}(?:[^a-z0-9_.-]|$)`);
      if (wholeName.test(textLower)) candidates.add(path.join(cwd, entry.name));
    }
  } catch {}
  return [...candidates].filter((file) => {
    try {
      // パスの途中に .git を含むものは対象から外す
      if (/(?:^|[\\/])\.git(?:[\\/]|$)/i.test(file)) return false;
      return existsImpl(file) && statImpl(file).isFile();
    } catch { return false; }
  });
}

// 指示書が巨大ファイル（バックアップ zip 等）のパスに触れていると、ここで丸ごと読んで
// toString した瞬間に ERR_STRING_TOO_LONG で codex-do ごと落ちる。shrink guard が守りたいのは
// ソース・設定が縮むことなので、閾値を超えたファイルはスナップショットの対象外にする。
const SHRINK_GUARD_MAX_BYTES = 8 * 1024 * 1024;

const lineCount = (buffer) => {
  if (buffer.length === 0) return 0;
  // 編集後に上限を超えても、文字列化せず LF を数える（CRLF も1改行）。
  let lines = 1;
  for (let i = 0; i < buffer.length; i++) {
    if (buffer[i] === 0x0a) lines++;
  }
  return lines;
};

export function snapshotShrinkGuardFiles(instruction, options = {}) {
  const { statImpl = fs.statSync, readFileImpl = fs.readFileSync } = options;
  return findShrinkGuardFiles(instruction, options).flatMap((file) => {
    let size;
    try { size = statImpl(file).size; } catch { return []; }
    if (size > SHRINK_GUARD_MAX_BYTES) return [];
    let content;
    try { content = readFileImpl(file); } catch { return []; }
    return [{ file, content, bytes: content.length, lines: lineCount(content) }];
  });
}

export function restoreShrunkFiles(snapshots, { allowShrink = false, readFileImpl = fs.readFileSync, writeFileImpl = fs.writeFileSync } = {}) {
  if (allowShrink) return [];
  const outcomes = [];
  for (const before of snapshots || []) {
    let after;
    try { after = readFileImpl(before.file); } catch (e) {
      if (e.code === 'ENOENT') {
        after = Buffer.alloc(0);
      } else {
        outcomes.push({ file: before.file, skipped: 'unreadable', code: e.code });
        continue;
      }
    }
    const afterBytes = after.length;
    const afterLines = lineCount(after);
    if (!(before.bytes > 0 && afterBytes < before.bytes * 0.6) && !(before.lines > 0 && afterLines < before.lines * 0.6)) continue;
    try { writeFileImpl(before.file, before.content); } catch (e) {
      outcomes.push({ file: before.file, skipped: 'unwriteable', code: e.code });
      continue;
    }
    outcomes.push({ file: before.file, beforeLines: before.lines, afterLines, beforeBytes: before.bytes, afterBytes });
  }
  return outcomes;
}

// argv の --help だけでなく、指示本文（--prompt-file や前後空白付き argv）が
// ヘルプ要求だけのときもエージェントを起動しない（2026-11-27 実害: cursor-agent が起動）。
export function isHelpInstruction(text) {
  const trimmed = String(text ?? '').trim();
  return trimmed === '--help' || trimmed === '-h';
}

export function normalizeCodexModel(model) {
  if (model === 'astra') return ASTRA;
  if (model === 'sol') return SOL;
  if (model === 'mistral' || model === 'cheap') return MISTRAL;
  if (model === 'neon') return NEON;
  return model;
}

export function validateCwd(rawArg, {
  processCwd = process.cwd(),
  resolveImpl = path.resolve,
  existsImpl = fs.existsSync,
  statImpl = fs.statSync,
  platform = process.platform,
} = {}) {
  const rawCwd = rawArg || processCwd;
  const cwd = resolveImpl(rawCwd);
  try {
    if (existsImpl(cwd) && statImpl(cwd).isDirectory()) return { cwd, ok: true };
  } catch {}
  const mangled = platform === 'win32' && /^[A-Za-z]:(?![\\/])/.test(rawCwd);
  return { cwd, ok: false, reason: mangled ? 'cwd_mangled' : 'cwd_not_found' };
}

// gpt-5.6-sol / gpt-6-astra は API キー認証の環境向けの独自モデル名で、ChatGPT アカウント
// 認証では invalid_request_error(400) で必ず拒否される(2026-09-21 実測: genbateam.toho@gmail.com
// のChatGPTプランで両方とも "not supported when using Codex with a ChatGPT account"。既定の
// codex 標準モデル(gpt-5.6-terra)は同じアカウントで正常動作する)。auth.json の中身だけで
// 判定する純粋関数。
export function detectChatGptAuth(authJsonText) {
  if (!authJsonText) return null;
  let parsed;
  try { parsed = JSON.parse(authJsonText); } catch { return null; }
  if (!parsed || typeof parsed !== 'object') return null;
  // auth_mode が明示されている場合、それが最優先。Codex は ChatGPT アカウントの auth.json に
  // "auth_mode": "chatgpt" を書き、API キー環境では "auth_mode": "apikey" を書くことがある。
  // OPENAI_API_KEY が null 以外で設定されていても auth_mode が chatgpt なら ChatGPT 認証。
  if (parsed.auth_mode === 'chatgpt') return true;
  if (parsed.auth_mode === 'apikey') return false;
  if (parsed.OPENAI_API_KEY || parsed.api_key) return false;
  if (parsed.tokens && (parsed.tokens.id_token || parsed.tokens.access_token)) return true;
  return null;
}

// Codex/cheap-code の出力を解析し、空出力/JSONパース失敗/正常JSONを分類する。
// delegation-health の codex_empty_output 診断で使う。
export function parseCodexOutput(output) {
  const raw = String(output ?? '');
  if (!raw.trim()) return { status: 'no_output', raw };
  try {
    const parsed = JSON.parse(raw);
    if (parsed === undefined || parsed === null) return { status: 'no_output', raw };
    if (typeof parsed === 'object' && !Array.isArray(parsed) && Object.keys(parsed).length === 0) return { status: 'no_output', raw };
    return { status: 'ok', data: parsed, raw };
  } catch {
    return { status: 'parse_error', raw };
  }
}

// 実機の auth.json を覗く側。CODEX_DO_WSL_PROBE と同じ流儀で CODEX_DO_AUTH_MODE
// (chatgpt|apikey|unknown) から注入できるようにし、実機 WSL の無い CI では probe しない。
// WSL 不在の PC ではネイティブ起動に落ちるため Windows 側 auth.json をフォールバックとして
// 読む。2026-12-23 実測: WSL 不在の HP で auto_neon が ChatGPT アカウントのネイティブ codex
// に 400 で拒否された（probe が null を返し続けていた）。
export function probeChatGptAuth({ forceNative = false, env = process.env, spawnImpl = spawnSync, readFileImpl, homeDir, platform = process.platform } = {}) {
  const override = env.CODEX_DO_AUTH_MODE;
  if (override === 'chatgpt') return true;
  if (override === 'apikey') return false;
  if (override === 'unknown') return null;
  const read = readFileImpl || fs.readFileSync;
  const home = homeDir || os.homedir();
  const readNativeAuth = () => {
    try { return detectChatGptAuth(read(path.join(home, '.codex', 'auth.json'), 'utf8')); }
    catch { return null; }
  };
  try {
    if (platform === 'win32' && !forceNative) {
      // launchCodex の WSL 起動確認と同じ WSL_PROBE_TIMEOUT_MS を使う。短い固定値だと
      // WSL VM が Stopped から起きる時のコールドスタートに間に合わず、実際は ChatGPT
      // 認証なのに毎回 null(判定不能)に落ちて sol/astra が試され続ける(2026-09-21 実測:
      // 3000ms 固定にしていた版は初回だけ間に合わず誤フォールバックした)。
      // WSL2 のディストリのみ auth.json 読み取り対象とする（WSL1 は bubblewrap 非対応で
      // codex 自体が動かないため、auth.json を読んでも意味がない）。
      // WSL 側の探査が失敗した場合は Windows 側 auth.json をフォールバックとして読む
      // （WSL 不在の PC ではネイティブ起動に落ちるため、Windows 側が実効アカウント）。
      const listed = spawnImpl('wsl', ['-l', '-v'], { windowsHide: true, encoding: 'utf16le', timeout: WSL_PROBE_TIMEOUT_MS });
      if (listed.status !== 0) return readNativeAuth();
      const parsed = parseWslDistros(listed.stdout);
      const distro = parsed.wsl2.find((x) => x.toLowerCase() === 'ubuntu') || parsed.wsl2[0];
      if (!distro) return readNativeAuth();
      const probe = spawnImpl('wsl', ['-d', distro, '--', 'bash', '-lc', 'cat "$HOME/.codex/auth.json" 2>/dev/null'], { windowsHide: true, encoding: 'utf8', timeout: WSL_PROBE_TIMEOUT_MS });
      if (probe.status !== 0) return readNativeAuth();
      const wslResult = detectChatGptAuth(probe.stdout);
      // WSL 側が true（ChatGPT 確定）ならそれでよい。false/null のときは Windows 側 auth.json を
      // 優先する（WSL 側の API キー認証より、Windows ネイティブの実効アカウントが正本）。
      if (wslResult === true) return true;
      return readNativeAuth() ?? wslResult;
    }
    return readNativeAuth();
  } catch { return null; }
}

// I/O を持たない判定。クールダウン残時間・ChatGPT認証有無は呼び出し側で読み取って注入する。
// T3 Code 3階層ルーティング:
//   cheap(Mistral 5) → 抽出・分類・初稿(volume安価)
//   neon(Gemini 2.5 Pro) → 計画・大規模読み
//   sol(GPT-5.6) → 標準実装
//   astra(GPT-6.3) → アーキレビュー・デバッグ
export function decideCodexLane({ lane = 'auto', model, promptText = '', timeoutSecs = 1800, review = false, astraCooldownMs = 0, chatgptAuth } = {}) {
  let slug = SOL, reason = 'default_sol';
  if (model) { slug = normalizeCodexModel(model); reason = 'explicit_model'; }
  else if (lane !== 'auto') {
    if (lane === 'astra') { slug = ASTRA; reason = 'lane_astra'; }
    else if (lane === 'cheap') { slug = MISTRAL; reason = 'lane_cheap'; }
    else if (lane === 'neon') { slug = NEON; reason = 'lane_neon'; }
    else { slug = SOL; reason = `lane_${lane}`; }
  }
  else {
    const header = String(promptText).split(/\r?\n/).slice(0, 40).join('\n');
    const marker = header.match(/<!--\s*lane:\s*(astra|sol|cheap|neon)\s*-->|^Lane:\s*(astra|sol|cheap|neon)\s*$/im);
    if (marker) {
      const selected = marker[1] || marker[2];
      if (selected.toLowerCase() === 'astra') { slug = ASTRA; reason = 'header_astra'; }
      else if (selected.toLowerCase() === 'cheap') { slug = MISTRAL; reason = 'header_cheap'; }
      else if (selected.toLowerCase() === 'neon') { slug = NEON; reason = 'header_neon'; }
      else { slug = SOL; reason = 'header_sol'; }
    }
    else if (review) reason = 'review_sol';
    else if (timeoutSecs >= 2700) { slug = ASTRA; reason = 'long_timeout'; }
    else {
      const complexKeywords = /マイグレーション|migration|E2E|Playwright|リファクタ|refactor|横断|全ファイル|複数リポ|調査して実装|根本原因/gi;
      if (new Set((String(promptText).match(complexKeywords) || []).map((word) => word.toLowerCase())).size >= 2) {
        slug = ASTRA; reason = 'complex_task';
      } else {
        // T3 Code auto-routing: 分類/抽出/要約は cheap(Mistral)、計画/調査は neon(Gemini)
        const cheapPattern = /分類|抽出|要約|タグ|ラベル|仕分け|パース|parse|extract|classif|summari/i;
        const neonPattern = /計画|設計|アーキテクチャ|全体像|調査|リサーチ|比較|分析|analyz|research|architecture|overview|plan/i;
        const body = String(promptText).slice(0, 500);
        if (cheapPattern.test(body)) { slug = MISTRAL; reason = 'auto_cheap'; }
        else if (neonPattern.test(body)) { slug = NEON; reason = 'auto_neon'; }
      }
    }
  }
  if (slug === ASTRA && !model && astraCooldownMs > 0) { slug = SOL; reason = `astra_cooldown:${reason}`; }
  const effort = slug === ASTRA ? 'high' : undefined;
  // 明示指定(--model)は尊重し、auto 判定で選んだ結果だけを既定モデルへ倒す
  // (--lane sol/astra の明示指定も、切り分け目的で意図的に選んでいる可能性があるため尊重する)。
  if ((chatgptAuth === true || chatgptAuth === null) && !model && lane === 'auto') return { slug: undefined, effort, reason: `chatgpt_auth_default:${reason}` };
  return { slug, effort, reason };
}

// makeloop plugin is distributed for quota-sweep; for delegated tasks it hijacks the run into "contract only" (2026-10-23).
// -c splits keys on dots, so a quoted "makeloop@makeloop" key is not addressable; override the table as TOML.
export const DISABLE_MAKELOOP = ['-c', 'plugins={"makeloop@makeloop"={enabled=false}}'];

// X-0046: Codex の不要機能を --disable で除外し、システムプロンプトの肥大化を防いでトークンを節約する。
// ➀ブラウザ操作（browser_use）➁画面操作（computer_use）➂画像生成（image_generation）
// ➃画像表示（view_image）➄音声（in_app_dictation）➅アプリ内ブラウザ（in_app_browser）
// ➆sleep_tool（ブース自動化やイベント資料生成のコード実装には不要）。
// shell_tool, plugins, code_mode, incremental_tools 等の実装に必要な機能は維持する。
// このリストは codex features list から抽出した stable かつ不要なもの。
export const DISABLE_UNUSED_FEATURES = [
  '--disable', 'browser_use',
  '--disable', 'browser_use_external',
  '--disable', 'browser_use_full_cdp_access',
  '--disable', 'computer_use',
  '--disable', 'image_generation',
  '--disable', 'in_app_browser',
  '--disable', 'in_app_dictation',
  '--disable', 'sleep_tool',
  '--disable', 'view_image',
];

export function buildCodexExecArgs({ slug, effort, review = false } = {}) {
  return ['exec', ...(slug ? ['-m', slug] : []), ...(effort ? ['-c', `model_reasoning_effort="${effort}"`] : []), ...DISABLE_MAKELOOP, ...DISABLE_UNUSED_FEATURES, '-s', review ? 'read-only' : 'workspace-write', '-'];
}

// Windows ネイティブの codex は `-s workspace-write` を渡しても必ず read-only に倒れ、
// 実ファイルが1行も書かれない（openai/codex#35428）。2026-10-12 に codex-cli 0.162.1 で実測:
// workspace-write→ `sandbox: read-only` で exec_command が "blocked by policy"、
// danger-full-access→ 同一プロンプトで編集が保存された。よってネイティブ経路では
// review(読み取り専用)以外を danger-full-access に置き換える。
export function nativeSandboxMode({ review = false } = {}) {
  return review ? 'read-only' : 'danger-full-access';
}

export function applyNativeSandbox(args, { review = false } = {}) {
  const index = args.indexOf('-s');
  if (index < 0 || index + 1 >= args.length) return [...args];
  const next = [...args];
  next[index + 1] = nativeSandboxMode({ review });
  return next;
}

// ネイティブ Windows codex が解決できるか(JS 実体の存在、または --version 成功)。
// これが true なら WSL ディストリが無くても codex レーンを成立させられる。
export function nativeCodexAvailable({ spawnImpl = spawnSync, timeoutMs = WSL_PROBE_TIMEOUT_MS, platform = process.platform } = {}) {
  if (platform !== 'win32') return false;
  const { command, prefixArgs } = resolveNativeCodex({ platform });
  if (prefixArgs.length) return true;
  try {
    const probe = spawnImpl(command, [...prefixArgs, '--version'], { windowsHide: true, encoding: 'utf8', timeout: timeoutMs });
    return probe?.status === 0;
  } catch { return false; }
}

// `.git` の「存在」ではなく「git がリポジトリとして認識できる実体か」を見る。
// 空の .git ディレクトリ(HEAD が無い)は existsSync では true になるが、git 側は
// "not a git repository" を返す。この食い違いがあると codex-do は --skip-git-repo-check を
// 付けずに codex を起動し、codex が起動直後に exit 1 / 出力ゼロで死ぬ。
// 2026-09-23 実測: auto-session の起動ディレクトリ C:\Users\uers\Downloads\CLAUDE.md配布 は
// .git/info だけを持つ空殻で、毎晩 codex_empty_output として再掲されていた(真因)。
export function isGitDir(dotGit, io = {}) {
  const stat = io.stat || fs.statSync, readFile = io.readFile || fs.readFileSync, exists = io.exists || fs.existsSync;
  try {
    if (stat(dotGit).isDirectory()) return exists(path.join(dotGit, 'HEAD'));
    // worktree / submodule の .git は `gitdir: <path>` を書いたファイル。指す先が無ければ git は認識しない。
    const match = /^gitdir:\s*(.+?)\s*$/m.exec(String(readFile(dotGit, 'utf8')));
    if (!match) return false;
    return exists(path.join(path.resolve(path.dirname(dotGit), match[1]), 'HEAD'));
  } catch { return false; }
}

export function isInsideGitRepo(cwd, io = {}) {
  let current = path.resolve(cwd);
  while (true) {
    if (isGitDir(path.join(current, '.git'), io)) return true;
    const parent = path.dirname(current);
    if (parent === current) return false;
    current = parent;
  }
}

export function wslCodexArgs({ distro, cwd, codexArgs, inGitRepo }) {
  const args = [...codexArgs];
  if (inGitRepo === false) args.splice(-1, 0, '--skip-git-repo-check');
  return ['-d', distro, '--cd', cwd, '--', 'codex', ...args];
}

export function needsWorktreeRepair(gitFileContent) {
  return /^gitdir:\s*[A-Za-z]:/i.test(String(gitFileContent ?? '').trim());
}

// Codex CLI の上限メッセージは「You’ve」のように U+2019 の引用符で出る（2026-10-10 nishi-PC 実測、3 回再現）。
// ASCII の ' で書いた正規表現に当たらず、クールダウンも代替バックエンドへの切替も起きなかったので、判定前に正規化する。
export function normalizeQuotes(text) {
  return String(text || '').replace(/[\u2018\u2019\u02BC]/g, "'").replace(/[\u201C\u201D]/g, '"');
}
export function detectQuotaLimit(stdout, stderr, exitStatus = null, promptText = '') {
  void exitStatus;
  const stdoutText = normalizeQuotes(stdout);
  const prompt = normalizeQuotes(promptText);
  // 出力の空/パース状態を分類。codex_empty_output 診断で使う。
  void parseCodexOutput(stdoutText);
  const sources = [
    { text: stdoutText, offset: 0 },
    { text: normalizeQuotes(stderr), offset: stdoutText.length + 1 },
  ];
  const prefixed = /^\s*(?:\[[^\]]*\]\s*)?(?:ERROR|Error|error|WARN(?:ING)?)\s*[:\-]?\s*(You(?:['’]ve| have) hit your usage limit|Usage limit (?:reached|exceeded)|Rate limit (?:reached|exceeded)|Too many requests|Upgrade to Pro)/;
  // ChatGPT 認証の codex は You’ve(U+2019) を出す（2026-10-10 nishi-PC 3回再現: 半角 ' だけだと上限を検出できず cooldown も代替切替も起きなかった）。
  const raw = /^(You['’]ve hit your usage limit|Too many requests)/i;
  // コロン隣接の 429 は grep -h / sed などが出力した行番号とみなす。
  const status429 = /^\s*(?:\[[^\]]*\]\s*)?(?:ERROR|Error|error|WARN(?:ING)?)?\s*[:\-]?\s*(?:HTTP\s*)?429(?!:)\b/i;
  const ignoredPrefix = /^(?:✔|✓|✖|×|ok\s|not ok\s|#)/i;
  const codeLike = /(?:;|\{|\}|=>|\breturn\s|assert|regex|\/i)/i;

  for (const source of sources) {
    let position = 0;
    for (const line of source.text.split(/\r?\n/)) {
      const trimmed = line.trim();
      let match = line.match(prefixed);
      let pattern;
      if (match) {
        const message = match[1];
        pattern = /you/i.test(message) ? "You've hit your usage limit"
          : /usage/i.test(message) ? 'usage limit'
          : /rate/i.test(message) ? 'rate limit'
          : /too many/i.test(message) ? 'too many requests'
          : 'Upgrade to Pro';
      } else if ((match = trimmed.match(raw))) {
        pattern = /usage/i.test(match[1]) ? "You've hit your usage limit" : 'too many requests';
      } else if (status429.test(line) && /(?:too many requests|rate|limit|quota)/i.test(line)) {
        match = line.match(/(?:HTTP\s*)?429\b/i);
        pattern = '429';
      }
      if (match && !prompt.includes(trimmed) && !ignoredPrefix.test(trimmed) && !codeLike.test(trimmed)) {
        return {
          matched: true,
          pattern,
          index: source.offset + position + Math.max(0, line.indexOf(match[0])),
          snippet: trimmed,
        };
      }
      position += line.length + 1;
    }
  }
  return { matched: false };
}

// 出力ゼロの原因を分類する。ステータスコードと stderr の既知文言から理由を返す。
// 返り値: 'auth_expired' | 'usage_limit' | 'launch_failed' | 'empty_output'
// delegation-health の emptyOutputReason（provider:codex 向け）とは異なり、cheap-code/
// fallback の出力(exit status + stderr のみ、launched 情報無し)から最小の語彙で分類する。
export function classifyEmptyOutput(output, stderr, exitStatus) {
  const combined = normalizeQuotes(`${output || ''}\n${stderr || ''}`);
  const status = Number(exitStatus);
  // 終了コード 0 かつ出力空 → 純粋な empty_output
  if (Number.isFinite(status) && status === 0 && !String(output || '').trim()) return 'empty_output';
  // WSL 起動失敗（Codex が WSL ディストリを見つけられないなど）→ launch_failed
  if (/(?:WSL ディストリが見つかりません|failed to connect to websocket|ENOENT|command not found|wsl.*not found)/i.test(combined)) return 'launch_failed';
  // 認証失効 → auth_expired
  if (/(?:401\s+Unauthorized|Missing bearer or basic auth|Not logged in|Please run.*codex login|invalid_api_key|Failed to refresh token|log out and sign in|or basic authentication in header)/i.test(combined)) return 'auth_expired';
  // 利用上限到達 → usage_limit
  if (/(?:You(?:[''']ve| have) hit your usage limit|Usage limit (?:reached|exceeded)|your usage limit.*Upgrade to Pro|Upgrade to Pro \(https:\/\/chatgpt\.com|429.*rate.*limit|Rate limit (?:reached|exceeded))/i.test(combined)) return 'usage_limit';
  // モデル認証不整合（ChatGPT アカウントで sol/astra）→ auth_expired ではなく起動失敗に近いが、
  // 「認証構成の誤り」として auth_expired に含める（delegation-health の model_auth_mismatch 相当）。
  if (/is not supported when using codex with a chatgpt account/i.test(combined)) return 'auth_expired';
  return 'empty_output';
}

// Codex の認証失敗。再試行しても直らないので、出力ゼロ再試行を飛ばして代替バックエンドへ回す。
// 2026-10-17 実測: codex CLI 更新後に未ログインのまま `401 Unauthorized` /
// `Missing bearer or basic authentication` で exit 1 になり、フォールバック条件
// (usage limit / launch 不可 / Astra 昇格失敗)のどれにも当たらず委譲が死んでいた。
export function detectCodexAuthFailure(output, stderr, promptText = '') {
  const text = normalizeQuotes(`${output || ''}\n${stderr || ''}`);
  const prompt = normalizeQuotes(promptText);
  const patterns = [
    /401\s+Unauthorized/i,
    /Missing bearer or basic authentication/i,
    /Not logged in/i,
    /Please run\s+`?codex login`?/i,
    /invalid_api_key/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    // 指示文に同じ文言が含まれる場合は、それをエコーしただけの可能性があるので除外する。
    if (match && !prompt.includes(match[0])) return true;
  }
  return false;
}

// exit 0 は Codex が正常完了した証拠なので、出力内に読んだテストや指示由来の認証文言が
// 含まれていても認証失敗として代替バックエンドへ回さない。タイムアウトも認証失敗とは分ける。
export function isCodexAuthFailure(result, promptText = '') {
  if (!result || result.timedOut === true || Number(result.status) === 0) return false;
  return detectCodexAuthFailure(result.output, result.stderr, promptText);
}

// .claude/.codex は codex-do 自身が台帳やクールダウンを書く場所なので作業の変更とみなさない
const SNAPSHOT_EXCLUDE = new Set(['.git', 'node_modules', '.next', 'dist', '.claude', '.codex']);

// ファイルシステム上の mtime/size ハッシュを取得する。git の管理外（.gitignore 配下など）の
// 変更も検出するため、git diff だけでは不十分なケースで使う（2026-11-16 実測:
// keiri-hub/scratch/ が .gitignore 配下で git 差分0件のため、Codex の修正が空diff扱いに
// なった）。非 git リポジトリでも同じロジックでスナップショットを取る。
function captureFsHash(cwd) {
  try {
    const lines = [];
    let count = 0;

    function walk(dir) {
      if (count >= 5000) return;
      let entries;
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (SNAPSHOT_EXCLUDE.has(entry.name)) continue;
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(fullPath);
          if (count >= 5000) return;
        } else if (entry.isFile()) {
          count++;
          if (count > 5000) return;
          let rel = path.relative(cwd, fullPath).replace(/\\/g, '/');
          try {
            const stat = fs.statSync(fullPath);
            lines.push(`${rel}:${stat.size}:${stat.mtimeMs}`);
          } catch {
            lines.push(`${rel}:unknown:unknown`);
          }
        }
      }
    }

    walk(cwd);
    lines.sort();
    return lines.join('\n');
  } catch (err) {
    return '';
  }
}

export function snapshotWorkingTree(cwd, spawnImpl = spawnSync) {
  try {
    const gitCheck = spawnImpl('git', ['-C', cwd, 'rev-parse', '--is-inside-work-tree'], { windowsHide: true, encoding: 'utf8' });
    if (gitCheck && gitCheck.status === 0) {
      const diff = spawnImpl('git', ['-C', cwd, 'diff', 'HEAD', '--no-ext-diff', '--no-textconv'], { windowsHide: true, encoding: 'utf8' }).stdout || '';
      const status = spawnImpl('git', ['-C', cwd, 'status', '--porcelain'], { windowsHide: true, encoding: 'utf8' }).stdout || '';
      const head = spawnImpl('git', ['-C', cwd, 'rev-parse', 'HEAD'], { windowsHide: true, encoding: 'utf8' }).stdout || '';
      // filesystem mtime/size ハッシュを追加。git 管理外（.gitignore 配下）の変更も検出する。
      // git diff/status だけでは .gitignore 配下のファイル作成・変更が差分0件になるため
      // （2026-11-16 実測: keiri-hub/scratch/）、ハッシュも一緒に含める。
      const fsHash = captureFsHash(cwd);
      return `${head}\n${diff}\n${status}\n---fs-hash---\n${fsHash}`;
    }
  } catch (err) {
    // Fall through
  }

  return captureFsHash(cwd);
}

// 指示文が編集を求めているかを kind と文面の両方で判定する。
// kind=verify/investigate/classify/summarize は読み取り専用の依頼なので、文面に「修正」等が
// 入っていても編集を要求していない。文面だけで判定すると「〜を修正したか検証して」が wantedEdit に
// なり、空diff→codex の不要な astra 昇格→gemini fallback まで走って failure として台帳に残る
// (2026-10-19 実測: fallback の直近3件中2件が kind:verify の空diff)。kind を優先する。
const EDIT_HINT = /実装|作って|修正|直して|追加して|リファクタ|refactor|fix|implement/i;
// 読み取り専用の明示がある指示は、本文に「修正」等の EDIT_HINT 語があっても編集要求とみなさない。
// 実害 2026-11-25: 「コード変更は禁止」「修正が入る予定の箇所を列挙」が wantedEdit=true になり
// 空diff→安いレーン連鎖になった。
const READ_ONLY_HINT = /読み取り調査|読み取り専用|読み取りのみ|コード変更.{0,10}禁止|コードを変更しない|変更禁止|ファイルを変更しない|編集禁止|read[\s-]?only|do not modify|don'?t modify|no code changes/i;
export function wantsEdit(kind, instruction, review = false) {
  if (kind !== 'implement' || review) return false;
  const text = String(instruction || '');
  if (READ_ONLY_HINT.test(text)) return false;
  return EDIT_HINT.test(text);
}

// cheap-first: 「安いAIを先に使う」モードが有効か判定する。
// kind='implement'、かつ指示本文に `lane: codex`（大文字小文字無視）が書かれていない、
// かつ環境変数 CODEX_DO_CHEAP_FIRST が '0' でない（既定は有効）。
// review や非 implement では常に false。
export function isCheapFirstEnabled({ kind, instruction, review = false, env = process.env } = {}) {
  if (kind !== 'implement') return false;
  if (detectCheapFirstUnsuitable(instruction)) return false;
  if (review) return false;
  if (/lane:\s*codex/i.test(String(instruction || ''))) return false;
  if (String(env.CODEX_DO_CHEAP_FIRST ?? '') === '0') return false;
  return true;
}

// デザイン、PR 着地・公開反映、運用ルール文は安いAIでの誤変更リスクが高いため Codex 本体へ送る。
export function detectCheapFirstUnsuitable(text) {
  const value = String(text ?? '');
  return /デザイン|チラシ|フライヤー|(?<!引数)パース|スライド|企画書|レイアウト|画像|バナー|ロゴ/.test(value)
    || /\b(?:design|flyer|banner|layout|slide|mockup)\b/i.test(value)
    || /\b(?:pr-land|pr-merge)\.mjs\b/i.test(value)
    || /\bgh\s+pr\s+merge\b/i.test(value)
    || /--automerge\b/i.test(value)
    || /着地|マージして/.test(value)
    || /\bvercel\s+deploy\b/i.test(value)
    || /\bclasp\s+(?:push|deploy)\b/i.test(value)
    || /\b(?:ONBOARDING\.md|CLAUDE\.md|INCIDENT-TYPES\.md|orgiast-mission\.md)\b/i.test(value)
    || /(?:^|[\\/])(?:protocols|knowledge|rules)[\\/]/i.test(value);
}

// 副作用はファイル差分では検証できない。指示中の操作名を保守的に検出する。
// 指示文に「テスト失敗なら中止」のような中止条件が含まれているか検出する。
// Codex が条件どおりに中止した結果を empty_diff 扱いにしてフォールバックさせないために使う。
// 2026-11-21 実害: deepseek が禁止事項を破って PR #2510 を作った。
export function hasAbortCondition(instruction) {
  const text = String(instruction || '');
  return /中止条件|abort\s+(?:if|on|when)|テスト失敗.*中止|中止.*テスト失敗|test.*fail.*abort|abort.*test/i.test(text);
}

// Codex の出力が、指示文の中止条件に従った意図的な中止を示しているかを判定する。
// 指示文に中止条件があり、かつ出力にテスト失敗＋中止の文言がある場合のみ true。
export function isIntentionalAbort(output, instruction) {
  if (!hasAbortCondition(instruction)) return false;
  const text = String(output || '');
  return /テスト失敗.*(?:中止|停止|abort)|(?:abort|cancel|stop).*test.*fail|tests?\s+failed.*(?:abort|停止|cancel|stop)/i.test(text)
    || /中止.*(?:テスト失敗|test fail)|テスト.*失敗.*(?:ため|ので).*(?:中止|停止)/i.test(text);
}

export function detectSideEffectRisk(text) {
  const value = String(text ?? '');
  const patterns = [
    /\bkim-inbox\.mjs\b[^\r\n]*(?:--add|--answer|--seen)\b/gi,
    /\burgent-blocker\.mjs\b[^\r\n]*(?:--add|--resolve)\b/gi,
    /\bfleet-mail\.mjs\b[^\r\n]*(?:--send|--reply)\b/gi,
    /\bgmail-draft\.mjs\b[\s\S]{0,200}?--send\b/gi,
    /\bseisaku-mail\.mjs\b[^\r\n]*(?:--send|\bsend\b)/gi,
    /\bnotify-kim\b[^\r\n]*/gi,
    /\bdiscord\b[^\r\n]*(?:--send|\bsend\b|\bpost\b)/gi,
    /\bwebhook\b[^\r\n]*(?:--send|\bsend\b|\bpost\b|\btrigger\b)/gi,
    /\bsend_(?:message|dm)\b/gi,
    /\bdelete-draft\b/gi,
    /\bgh\s+pr\s+(?:create|merge)\b/gi,
    /\bgh\s+issue\s+create\b/gi,
    /\bpr-(?:land|merge)\.mjs\b/gi,
    /\bgit\s+push\b/gi,
    /\bnpm\s+publish\b/gi,
    /\bvercel\b[^\r\n]*--prod\b/gi,
  ];
  const matches = [];
  for (const pattern of patterns) {
    for (const match of value.matchAll(pattern)) matches.push(match[0].trim());
  }
  const curlPost = /\bcurl\b[^\r\n]*(?:(?:-X\s*|--request(?:\s+|=))["']?POST\b)[^\r\n]*/gi;
  for (const match of value.matchAll(curlPost)) {
    const urls = [...match[0].matchAll(/https?:\/\/[^\s"'`]+/gi)].map((item) => item[0]);
    if (urls.some((url) => {
      try { return !['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname.toLowerCase()); }
      catch { return true; }
    })) matches.push(match[0].trim());
  }
  return { detected: matches.length > 0, matches: [...new Set(matches)] };
}

export function detectIrreversibleSideEffect(text) {
  return detectSideEffectRisk(text).detected;
}

// 全再実行経路で共有する I/O のない判定。失敗・タイムアウトでも2人目に渡さない。
export function decideExecutionPolicy({ instruction = '', noFallback = false, allowFallback = false, sideEffects = false } = {}) {
  const detection = detectSideEffectRisk(instruction);
  const irreversible = !allowFallback && (sideEffects || detection.detected);
  return {
    irreversible,
    sideEffectReasons: sideEffects && !detection.detected ? ['--side-effects'] : detection.matches,
    noFallback: noFallback || irreversible,
    cheapFirstAllowed: !irreversible,
    maxAttempts: irreversible ? 1 : 2,
    allowModelRetry: !irreversible,
    requireTreeChanges: !irreversible,
  };
}

// A zero exit code alone does not prove that an implementation was delivered.
export function cheapFirstFailureReason({ kind, result, treeChanged, irreversible = false }) {
  const combined = `${result.output || ''}\n${result.stderr || ''}`;
  // Cursor Agent imports Claude Code hooks from ~/.claude/settings.json. On Windows it can
  // run their PowerShell-prefixed command through bash, reject every tool, then still exit 0.
  if (/\bHook blocked\b|\bpretooluse\b[^\r\n]*(?:blocked|denied|refused)|(?:blocked|denied|refused)[^\r\n]*\bpretooluse\b|PreToolUse\s*フック[^\r\n]*(?:拒否|ブロック)/i.test(combined)) {
    return 'hook_blocked';
  }
  if (isLaneIncompatible(result.output, result.stderr, result.status)) return 'unrecognized_model';
  const warned = hasModelWarning(combined);
  const output = warned ? modelWarningRemainder(result.output, result.stderr) : String(result.output || '');
  if (/unrecognized_model/i.test(warned ? output : combined)) return 'unrecognized_model';
  if (!output.trim()) {
    // 出力ゼロの原因をステータスコードと stderr から分類する。
    // 分類しないと auth_failed / usage_limit / launch_failed が全て
    // empty_output に埋もれて delegation-health の診断精度が下がる。
    const classified = classifyEmptyOutput(result.output, result.stderr, result.status);
    if (classified !== 'empty_output') return classified;
    return 'empty_output';
  }
  // Replacement characters, invalid controls and common UTF-8-as-Latin-1 sequences.
  if (/[\uFFFD\u0000-\u0008\u000B\u000C\u000E-\u001F]/u.test(output)
    || /(?:Ã.|Â.|â[\u0080-\u00BF€]|ðŸ){2,}/u.test(output)) return 'garbled_output';
  if (!irreversible && kind === 'implement' && !treeChanged) return 'no_changes';
  return '';
}

// openrouter-free / openrouter-code の成功は、空差分・構文・関連テストを見て次候補へ落とす。
export function assessFallbackQuality({ backendName, taskKind, diffText = '', output = '', cwd, spawnImpl = spawnSync, existsImpl = fs.existsSync } = {}) {
  if (backendName !== 'openrouter-free' && backendName !== 'openrouter-code') return '';
  const expectsEdit = backendName === 'openrouter-code' || taskKind === 'implement' || taskKind === 'verify';
  if (expectsEdit && !String(diffText || '').trim()) return 'empty_diff';
  if (!expectsEdit && !String(output || '').trim() && !String(diffText || '').trim()) return 'empty_output';
  if (!cwd) return '';
  const listed = spawnImpl('git', ['-C', cwd, 'diff', '--name-only', 'HEAD'], { encoding: 'utf8', windowsHide: true });
  const untracked = spawnImpl('git', ['-C', cwd, 'ls-files', '--others', '--exclude-standard'], { encoding: 'utf8', windowsHide: true });
  const files = `${listed?.stdout || ''}\n${untracked?.stdout || ''}`.split(/\r?\n/).map((line) => line.trim()).filter((file) => /\.(?:mjs|cjs|js)$/.test(file));
  for (const file of files) {
    const abs = path.resolve(cwd, file);
    if (!existsImpl(abs)) continue;
    const syntax = spawnImpl(process.execPath, ['--check', abs], { encoding: 'utf8', windowsHide: true });
    if (syntax?.status) return 'syntax';
    const stem = file.replace(/\.(?:mjs|cjs|js)$/, '');
    for (const rel of [`${stem}.test.mjs`, `${stem}.test.js`]) {
      const testAbs = path.resolve(cwd, rel);
      if (!existsImpl(testAbs)) continue;
      const tests = spawnImpl(process.execPath, ['--test', testAbs], { encoding: 'utf8', windowsHide: true, timeout: 120000 });
      if (tests?.status) return 'tests';
    }
  }
  return '';
}

export function shouldFlagEmptyFallbackDiff({ executorName, wantedEdit, timedOut, diffText, treeChanged }) {
  if (treeChanged === true) {
    return false;
  }
  // diffText は spawnSync の stdout。spawn に失敗すると null が来るので String() で畳む
  // (ここで例外を投げると「無音の故障」を検知する側が落ちて本末転倒になる)
  return executorName === 'fallback' && wantedEdit && !timedOut && !String(diffText || '').trim();
}

// 指示本文は execute() が stdin へ流す。argv には短いマーカーだけ渡す（長文を argv に載せると
// Windows の shell:true で壊れる。§1.17）
// shell:true の Windows では引数がエスケープされず連結されるので、
// どの引数にも空白を含めない（含めると qwen が位置引数と誤認して即死する。2026-09-03 実測）
// -y は qwen の全ツール自動承認(YOLO)。2026-10-12 実測で `--exclude-tools run_shell_command` を
// 併用すると run_shell_command ごと消え、代替実行者が「編集はできるがテストも git も一切
// 実行できない」状態になる(未検証の編集だけ残して 80 呼び出しで停止。2026-10-10 実害)。
// Codex クールダウン中の代替は実装レーンなので、シェルは塞がない。
export function buildQwenArgs({ model = GATEWAY_MODELS.deepseek, timeoutSecs = 1800, maxToolCalls = 80, marker = 'Follow-the-instructions-provided-on-stdin.' } = {}) {
  return [
    '--auth-type', 'openai',
    '-m', model,
    '-y',
    '--bare',
    '--max-wall-time', String(timeoutSecs),
    '--max-tool-calls', String(maxToolCalls),
    '-p', marker
  ];
}

// --approval-mode は yolo（全ツール自動承認）。auto_edit は編集ツールのみ自動承認で、
// シェル実行ツールは非対話では承認できず使えない。2026-10-12 実測: auto_edit だと
// 「I do not have access to a shell or terminal tool in this environment」と回答し、
// echo 1つ実行できない（qwen の --exclude-tools と同じ実害。代替実行者はテスト・git を回す必要がある）。
export function buildGeminiArgs({ model = 'gemini-3.6-flash', marker = 'Follow-the-instructions-provided-on-stdin.', policyFile } = {}) {
  const args = ['-m', model, '--approval-mode', 'yolo', '--skip-trust'];
  if (policyFile) args.push('--policy', policyFile);
  args.push('-p', marker);
  return args;
}

export function buildGeminiEnv(baseEnv, apiKey) {
  return {
    ...baseEnv,
    GEMINI_API_KEY: apiKey,
    GEMINI_CLI_TRUST_WORKSPACE: 'true'
  };
}

const GEMINI_WORKER_POLICY_TOML = `[[policies]]
tool = "run_shell_command"
commandPrefix = "git"
priority = 900

[[policies]]
tool = "run_shell_command"
commandPrefix = "node"
priority = 900

[[policies]]
tool = "run_shell_command"
commandPrefix = "npm"
priority = 900

[[policies]]
tool = "run_shell_command"
commandPrefix = "npx"
priority = 900

[[policies]]
tool = "run_shell_command"
commandPrefix = "echo"
priority = 900
`;

export function prepareGeminiWorkerPolicy(home) {
  const dir = path.join(home, '.claude');
  const file = path.join(dir, 'gemini-worker-policy.toml');
  try {
    const existing = fs.readFileSync(file, 'utf8');
    if (existing === GEMINI_WORKER_POLICY_TOML) return file;
  } catch { /* 無い・読めないので書き直す */ }
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, GEMINI_WORKER_POLICY_TOML, 'utf8');
  return file;
}

// フォールバックの1バックエンドに掛けていい上限秒数。
// 全体 --timeout より長くはできない。既定900秒、環境変数で上書き可。
// 2026-10-15: 既定を 600→900 へ引き上げた。executor-usage.jsonl の実測で
//   - 成功runは 129〜524 秒に分布（507/518/524 の成功が 600 cap の直下）
//   - タイムアウトした6件のうち4件は out=69〜197 トークンを出しており「遅いが生産的」
//   - つまり 600 は「深seek が必要とする時間」より短く、全体枠に余裕があるのに
//     600 で打ち切って時間を捨てていた（delegation-health:fallback_chain_timeout）。
// 全体 --timeout が 900 未満のセッションでは従来どおり --timeout が上限になるため
// （この関数は min(timeoutSeconds, wanted) を返す）、既定の引き上げは総予算を超えない。
export function fallbackBackendTimeoutSecs(timeoutSeconds, env = process.env) {
  const raw = Number(env.CODEX_DO_FALLBACK_BACKEND_TIMEOUT_SECS);
  const wanted = Number.isFinite(raw) && raw > 0 ? raw : 900;
  return Math.max(60, Math.min(timeoutSeconds, wanted));
}

// 2026-11-09 再調整: executor-usage.jsonl 実測（3623件の成功）で gemini-cli の
// p99 は 241 秒、99% の成功が 200 秒以内に完了する。200 秒に引き下げても
// 成功の 0.9%（34/3623件）しか切らず、timeout 1回あたりの廃棄を 50 秒削減する。
// 2026-11-11 再調整: chain 実測（223件の chain 試行中成功46件/p95=524秒）より
// cheap-code:deepseek を 500→400 秒に引き下げ。100秒/件の廃棄削減。
// 2026-11-28 再調整: delegation-health 実測 2件/361秒の廃棄に基づき 400→200 秒に引き下げ。
// gemini-cli と同じ 200 秒上限に統一。chain 上限を 600 秒から 400 秒に収める。
export function backendSpecificTimeoutSecs(backendName, env = process.env, { kind } = {}) {
  if (backendName === 'gemini-cli') {
    const raw = Number(env.CODEX_DO_GEMINI_TIMEOUT_SECS);
    if (Number.isFinite(raw) && raw > 0) return raw;
    return kind === 'implement' ? 180 : 200;
  }
  // cheap-code:deepseek と qwen 直結の deepseek は同じ upstream（OpenRouter の deepseek model）なので同一扱い。
  if (backendName === 'cheap-code:deepseek' || backendName === 'deepseek') {
    const raw = Number(env.CODEX_DO_DEEPSEEK_TIMEOUT_SECS);
    if (Number.isFinite(raw) && raw > 0) return raw;
    return kind === 'implement' ? 180 : 200;
  }
  // 2026-11-29: delegation-health 実測 4件/3229秒の廃棄に基づき、既定 900 秒(全体枠)から
  // 200 秒に引き下げ。gemini-cli/deepseek と同じ 200 秒上限に統一。
  if (backendName === 'cheap-code:glm') {
    const raw = Number(env.CODEX_DO_GLM_TIMEOUT_SECS);
    if (Number.isFinite(raw) && raw > 0) return raw;
    return kind === 'implement' ? 180 : 200;
  }
  // 2026-11-28 実測: openrouter-code の成功4件は35〜124秒だった一方、固有上限が無く
  // 既定900秒を継承した transport timeout 1件が900秒を廃棄した。実装・検証専用の
  // backend なので180秒で打ち切る。未設定 backend の既定900秒は変更しない。
  if (backendName === 'openrouter-code') {
    const raw = Number(env.CODEX_DO_OPENROUTER_CODE_TIMEOUT_SECS);
    if (Number.isFinite(raw) && raw > 0) return raw;
    return 180;
  }
  if (backendName === 'cursor-agent') {
    const raw = Number(env.CODEX_DO_CURSOR_TIMEOUT_SECS);
    if (Number.isFinite(raw) && raw > 0) return raw;
    // 2026-11-20 実測: cursor-agent の成功実装は 80〜943 秒。連鎖上限の既定 900 秒だと
    // 長い成功が timeout 扱いになり、6時間冷却で定額枠が使われなくなる。
    return isCursorLongTimeoutKind(kind) ? 1800 : 600;
  }
  return null;
}

// 連鎖内でも同ドメインの二重 timeout を避ける（冷却は fallback-backend-health 側でドメイン共有）。
export function shouldSkipFallbackBackendAfterTimeout(backendName, chain = []) {
  const domain = fallbackBackendFailureDomain(backendName);
  return Boolean(domain) && chain.some((attempt) => attempt?.outcome === 'timeout'
    && fallbackBackendFailureDomain(attempt.backend) === domain);
}

// 冷却中(直近6時間に timeout/blocked)の backend を keepAtLeastOne でチェーンへ戻したときだけ使う
// 「探り」の予算。全 backend が冷却中だと候補ゼロを避けるため元の配列がそのまま復活するが、
// 同じ上限（gemini-cli 300秒 + deepseek 600秒）を再び与えると同じ 900 秒を毎回捨てる。
// 2026-11-02 実測: 10:00/10:03/10:05 に gemini-cli が3連続 timeout し、12:23 には
// gemini-cli 300秒 + cheap-code:deepseek 600秒 が両方 timeout（900秒を丸ごと廃棄）。
// 末尾以外は短い探り予算で次へ進む。末尾には通常予算を与え、短すぎる試行が
// timeout を再記録し続けて冷却から復帰できなくなる循環を防ぐ。
export const COOLING_PROBE_TIMEOUT_SECS = 120;

// 2026-11-15 実測（DESKTOP-2D0R4LI）: cheap-first 経路では冷却中 backend に短い探り予算(120秒)を
// 与えたうえで timeout をそのまま fallback-backend-history に記録していた。実装依頼は120秒で
// 終わらないため探りは必ず timeout になり、その記録で冷却が延長され続ける（24h で
// deepseek/gemini-cli/cheap-code:deepseek の timeout 82件・ok 0件、通常予算の試行に戻れない）。
// 結果として全代替レーンが「使えない」扱いになり Claude 本体が作業を肩代わりしていた。
// 冷却による短縮予算での timeout は本番の失敗ではないので記録しない（null を返す）。
// 冷却は最後の通常予算 timeout から6時間で自然に解け、通常予算での試行に戻る。
export function fallbackOutcomeToRecord(outcome, { cooling = false, budgetSecs, normalSecs } = {}) {
  if (!['ok', 'timeout', 'cli_missing', 'blocked', 'incompatible'].includes(outcome)) return null;
  if (outcome === 'timeout' && cooling && Number.isFinite(Number(budgetSecs)) && Number.isFinite(Number(normalSecs)) && Number(budgetSecs) < Number(normalSecs)) return null;
  return outcome;
}

// 1試行に実際に与える秒数。冷却中でなければ従来どおり
// min(連鎖の残り予算, backend 固有の上限)。冷却中でも末尾の試行は通常予算を使う。
export function effectiveBackendTimeoutSecs(backendName, { chainBudget, cooling = false, env = process.env, isLastBackend = false, kind } = {}) {
  const base = Math.min(Number(chainBudget), backendSpecificTimeoutSecs(backendName, env, { kind }) ?? Infinity);
  if (!Number.isFinite(base)) return base;
  if (!cooling || isLastBackend) return base;
  return Math.max(60, Math.min(base, COOLING_PROBE_TIMEOUT_SECS));
}

// タイムアウト時にプロセス木ごと殺す。Windows で shell:true のとき直接の子は cmd.exe なので、
// child.kill() は cmd.exe だけを終わらせ、孫(gemini 等)が残る。孫が stdout パイプを握ったままだと
// 'close' が発火せず、タイムアウトが実効しない
// (2026-10-14 実測: 上限 600 秒の gemini-cli 試行が 4953 秒動き、1 回でチェーン全体 6153 秒を捨てた)。
//
// 🔴 2026-11-04 修正: taskkill を spawnSync で待つとイベントループが最大10秒止まり、締切後の猶予
// タイマーがその分だけ後ろへずれる（＝予算を超えて秒数を捨てる）。実測 2026-11-01T16:18Z の
// 主経路 codex-cli/gpt-5.6-sol は --timeout 210 秒に対し 226.786 秒＝締切+16.8 秒まで伸びた
// （sync taskkill の待ち 10 秒 + 猶予 5 秒 + 起動分）。非同期 spawn にして即座に戻す。
export function killProcessTree(child, { spawnImpl = spawn, platform = process.platform, killTimeoutMs = 10_000, wslDistro } = {}) {
  if (!child || !child.pid) return;
  if (platform === 'win32') {
    try {
      const killer = spawnImpl('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      // taskkill 自体がハングしても子プロセスを残さない。呼び出し側は待たない。
      const timeout = Number(killTimeoutMs);
      if (killer && typeof killer.kill === 'function' && Number.isFinite(timeout) && timeout > 0) {
        const killerTimer = setTimeout(() => { try { killer.kill('SIGKILL'); } catch { /* 既に終了している */ } }, timeout);
        killerTimer.unref?.();
      }
      killer?.unref?.();
    } catch { /* 既に終了している */ }
    // WSL2 では taskkill /T /F で wsl.exe を殺しても VM 内の codex プロセスは残る
    // （wsl.exe は端末フロントエンドに過ぎず、VM は vmx プロセスが管理する）。
    // pipe が壊れて 'close' が来ないまま予算超過になるのを防ぐため、
    // WSL ディストリ内の codex を直接殺し、最終手段で VM 全体を強制終了する。
    if (wslDistro) {
      try {
        // まず WSL 内の codex プロセスを直接殺す
        const wslKill = spawnImpl('wsl', ['-d', wslDistro, '--', 'pkill', '-9', '-f', 'codex'], { stdio: 'ignore', windowsHide: true });
        if (wslKill && typeof wslKill.kill === 'function') {
          const wslTimer = setTimeout(() => { try { wslKill.kill('SIGKILL'); } catch {} }, killTimeoutMs);
          wslTimer.unref?.();
        }
        wslKill?.unref?.();
        // 最終手段: WSL ディストリ全体を強制終了（wsl --terminate で VM をシャットダウンする）
        const terminate = spawnImpl('wsl', ['--terminate', wslDistro], { stdio: 'ignore', windowsHide: true });
        terminate?.unref?.();
      } catch { /* WSL が無い・既に終了している */ }
    }
    return;
  }
  try { child.kill('SIGKILL'); } catch { /* 既に終了している */ }
}

// フォールバック連鎖の残り予算。1バックエンドの上限(既定900秒)をそのまま次のバックエンドにも
// 与えると、--timeout 600 で2バックエンドなら最大1200秒＝指定した全体枠の2倍を消費しうる。
// 先に走った分を差し引き、残りが無ければ 0 を返して打ち切る（低成果のタイムアウトで
// 時間を捨て続けるのを止める。2026-10-15）。
export function chainBackendBudgetSecs(timeoutSeconds, elapsedSecs, env = process.env, { backendName, kind } = {}) {
  const remaining = Math.floor(Number(timeoutSeconds) - Number(elapsedSecs));
  if (!Number.isFinite(remaining) || remaining <= 0) return 0;
  const specific = backendName ? backendSpecificTimeoutSecs(backendName, env, { kind }) : null;
  return Math.min(specific ?? fallbackBackendTimeoutSecs(timeoutSeconds, env), remaining);
}

export function buildQwenEnv(baseEnv, apiKey, { model = GATEWAY_MODELS.deepseek, baseUrl = OPENROUTER_BASE } = {}) {
  const env = { ...baseEnv };
  env.OPENAI_API_KEY = apiKey;
  env.OPENAI_BASE_URL = baseUrl;
  env.OPENAI_MODEL = model;
  env.QWEN_CODE_SUPPRESS_YOLO_WARNING = '1';
  delete env.GEMINI_API_KEY;
  delete env.GOOGLE_API_KEY;
  return env;
}

export function loadEnvKey(homeDir, fileName, varName) {
  if (process.env[varName]) return process.env[varName];
  const envFile = path.join(homeDir, '.claude', fileName);
  let content;
  try {
    content = fs.readFileSync(envFile, 'utf8');
  } catch {
    return null;
  }
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(new RegExp(`^(?:export\\s+)?${varName}\\s*=\\s*(.*)$`));
    if (!match) continue;
    let value = match[1].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    return value;
  }
  return null;
}

export function loadDeepseekKey(homeDir) {
  return loadEnvKey(homeDir, 'openrouter.env', 'OPENROUTER_API_KEY');
}

export function loadGeminiKey(homeDir) {
  const key = loadEnvKey(homeDir, 'gemini.env', 'GEMINI_API_KEY');
  if (key) return key;
  const envFile = path.join(homeDir, '.gemini', '.env');
  let content;
  try {
    content = fs.readFileSync(envFile, 'utf8');
  } catch {
    return null;
  }
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^(?:export\s+)?GEMINI_API_KEY\s*=\s*(.*)$/);
    if (!match) continue;
    let value = match[1].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    return value;
  }
  return null;
}

// 2026-09-03 実測: Gemini Flash 5/5、DeepSeek 5/5、OpenRouter free 1/5。
// 順位の根拠は resolveFallbackBackends のコメント（2026-10-29 更新）を参照。
// 2026-10-29 から既定が「cheap-code → gemini-cli(最終手段)」になったため、
// CODEX_DO_PREFER_FREE の読取は廃止した（後方互換: 環境変数を設定しても順序は変わらない）。
export function codexFallbackOrderFile(homeDir) {
  return path.join(homeDir, '.claude', 'codex-fallback-order.json');
}

// ~/.claude/codex-fallback-order.json で fallback 順を上書きできる
// (cost-improve-loop の codex_saturated 対処が書く。無ければ従来順)。
// 使える名前: "cursor-agent" / "cheap-code:glm" / "cheap-code:deepseek" / "qwen" / "gemini-cli" / "openrouter-free" / "openrouter-code"。
// [] または "none" は「フォールバックしない」で、従来順には戻さない。local.json があればそちらを優先する。
function readFallbackOrderFile(file) {
  if (!fs.existsSync(file)) return undefined;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    if (parsed === 'none') return [];
    if (!Array.isArray(parsed)) return [];
    const entries = parsed.map((x) => String(x).trim()).filter(Boolean);
    if (entries.length === 1 && entries[0].toLowerCase() === 'none') return [];
    return entries;
  } catch {
    return [];
  }
}
export function readCodexFallbackOrder(homeDir) {
  const local = readFallbackOrderFile(path.join(homeDir, '.claude', 'codex-fallback-order.local.json'));
  if (local !== undefined) return local;
  const shared = readFallbackOrderFile(codexFallbackOrderFile(homeDir));
  return shared === undefined ? null : shared;
}

export function cheapCodeBackendWithReason(name, homeDir) {
  const provider = name.split(':')[1] || '';
  if (!['glm', 'deepseek'].includes(provider)) return { backend: null, reason: 'unknown-provider' };
  // キーが無い機体で cheap-code を先頭にすると毎回即死するので、キーがある時だけ候補に入れる。
  const cooldownFile = path.join(homeDir, '.claude', 'provider-cooldown.json');
  // 仕様C2b: 定額レーン glm が usage_limit でクールダウン中のときは、同じ位置を deepseek へ自動差し替えする。
  // provider-limit-history.jsonl で until が未来の provider は候補から外す(glm は deepseek へ差し替え、deepseek は除外)。
  // 🔴 deepseek は provider-cooldown.json の billing provider(openrouter)の cooldown も見る。
  //    HTTP 402 残高切れが provider-cooldown.json に openrouter キーで書かれるのに、
  //    history.jsonl だけ見ていると恒久課金切れの deepseek が毎回フォールバック候補に戻る
  //    (2026-10-29 実測: delegation-health lane_outage_unrepaired が毎日再起票)。
  const historyFile = path.join(homeDir, '.claude', 'provider-limit-history.jsonl');
  const billingName = provider === 'deepseek' ? 'openrouter' : provider;
  const limitedByHistory = providerLimitedUntil(historyFile, billingName) > 0;
  const inCooldown = provider === 'deepseek' && providerCooldownMs(billingName, Date.now(), cooldownFile) > 0;
  if (provider === 'deepseek' && (limitedByHistory || inCooldown)) return { backend: null, reason: 'billing-openrouter' };
  if (provider === 'glm' && (limitedByHistory || providerCooldownMs('glm', Date.now(), cooldownFile) > 0)) {
    if (!loadDeepseekKey(homeDir)) return { backend: null, reason: 'glm-limit-no-deepseek-fallback' };
    if (providerLimitedUntil(historyFile, 'openrouter') > 0) return { backend: null, reason: 'glm-limit-no-deepseek-fallback' };
    if (providerCooldownMs('openrouter', Date.now(), cooldownFile) > 0) return { backend: null, reason: 'glm-limit-no-deepseek-fallback' };
    console.error('[codex-do] cheap-code:glm は usage_limit クールダウン中のため cheap-code:deepseek へフォールバックします');
    return { backend: { kind: 'cheap-code', name: 'cheap-code:deepseek', provider: 'deepseek', model: GATEWAY_MODELS.deepseek } };
  }
  const keyFile = provider === 'glm' ? 'zai.env' : 'openrouter.env';
  const keyEnv = provider === 'glm' ? 'ZAI_API_KEY' : 'OPENROUTER_API_KEY';
  if (!loadEnvKey(homeDir, keyFile, keyEnv)) return { backend: null, reason: 'missing-key', keyFile, keyEnv };
  return { backend: { kind: 'cheap-code', name, provider, model: provider === 'glm' ? 'glm-5.3' : GATEWAY_MODELS.deepseek } };
}

function cheapCodeBackend(name, homeDir) {
  return cheapCodeBackendWithReason(name, homeDir).backend;
}

export function findExecutable(name, { env = process.env, platform = process.platform, existsImpl = fs.existsSync } = {}) {
  try {
    const searchPath = env.PATH || env.Path || '';
    const delimiter = platform === 'win32' ? ';' : path.delimiter;
    const pathImpl = platform === 'win32' ? path.win32 : path;
    const extensions = platform === 'win32'
      ? String(env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)
      : [''];
    for (const dir of searchPath.split(delimiter).filter(Boolean)) {
      for (const extension of extensions) {
        const candidate = pathImpl.resolve(dir, `${name}${extension}`);
        if (existsImpl(candidate)) return candidate;
      }
    }
  } catch {}
  return null;
}


export function cursorAgentAuthPaths(homeDir, env = process.env) {
  const homes = [...new Set([homeDir, env.USERPROFILE, env.HOME].filter(Boolean))];
  const rels = [
    ['.cursor', 'cli-config.json'],
    ['.cursor', 'auth.json'],
    ['.config', 'cursor', 'auth.json'],
  ];
  const paths = [];
  for (const home of homes) {
    for (const rel of rels) paths.push(path.join(home, ...rel));
  }
  return paths;
}

export function findCursorAgentCommand({
  env = process.env,
  platform = process.platform,
  existsImpl = fs.existsSync,
  executableAvailable,
  homeDir,
} = {}) {
  // Windows の ~/.claude/bin ラッパーは USERPROFILE 配下の PowerShell を経由する。
  // cursor-agent だけ専用 home で起動して Claude Code の user hooks を隔離できるよう、
  // インストール本体を先に選ぶ。API key は cursorAgentChildEnv が明示的に引き継ぐ。
  if (platform === 'win32' && homeDir) {
    const localAppData = env.LOCALAPPDATA
      || (env.USERPROFILE ? path.join(env.USERPROFILE, 'AppData', 'Local') : '');
    if (localAppData) {
      for (const name of ['cursor-agent.cmd', 'agent.cmd']) {
        const candidate = path.join(localAppData, 'cursor-agent', name);
        if (existsImpl(candidate)) return candidate;
      }
    }
  }
  // homeDir を明示したときだけラッパーを優先する（テストの PATH 優先ケースを壊さない）。
  // resolveCursorAgentBackend は必ず homeDir を渡す。
  if (homeDir) {
    const wrapperNames = platform === 'win32'
      ? ['cursor-agent.cmd', 'agent.cmd']
      : ['cursor-agent', 'agent'];
    for (const name of wrapperNames) {
      const wrapper = path.join(homeDir, '.claude', 'bin', name);
      if (existsImpl(wrapper)) return wrapper;
    }
  }
  const names = ['cursor-agent', 'agent'];
  for (const name of names) {
    if (typeof executableAvailable === 'function') {
      if (executableAvailable(name)) return name;
    } else {
      const found = findExecutable(name, { env, platform, existsImpl });
      if (found) return found;
    }
  }
  const localAppData = env.LOCALAPPDATA
    || (env.USERPROFILE ? path.join(env.USERPROFILE, 'AppData', 'Local') : '');
  if (!localAppData) return '';
  const dir = path.join(localAppData, 'cursor-agent');
  const wellKnown = platform === 'win32'
    ? [path.join(dir, 'agent.cmd'), path.join(dir, 'cursor-agent.cmd')]
    : [path.join(dir, 'agent'), path.join(dir, 'cursor-agent')];
  for (const candidate of wellKnown) {
    if (existsImpl(candidate)) return candidate;
  }
  return '';
}

export function readCursorApiKeyFromEnvFile(homeDir, { readFileImpl = fs.readFileSync } = {}) {
  try {
    const content = readFileImpl(path.join(homeDir, '.claude', 'cursor.env'), 'utf8');
    for (const rawLine of String(content).split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const match = line.match(/^(?:export\s+)?CURSOR_API_KEY\s*=\s*(.*)$/);
      if (!match) continue;
      let value = match[1].trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      return value;
    }
  } catch { /* ファイルが無い */ }
  return '';
}

export function isCursorAgentLoggedIn(homeDir, {
  env = process.env,
  existsImpl = fs.existsSync,
  cursorAgentLoggedIn,
} = {}) {
  if (cursorAgentLoggedIn === true) return true;
  if (cursorAgentLoggedIn === false) return false;
  if (String(env.CURSOR_API_KEY || '').trim()) return true;
  if (String(readCursorApiKeyFromEnvFile(homeDir) || '').trim()) return true;
  return cursorAgentAuthPaths(homeDir, env).some((p) => existsImpl(p));
}

export function resolveCursorAgentBackend(homeDir, options = {}) {
  const command = findCursorAgentCommand({ ...options, homeDir });
  if (!command) return null;
  if (!isCursorAgentLoggedIn(homeDir, options)) return null;
  const env = options.env || process.env;
  return {
    kind: 'cursor-agent',
    name: 'cursor-agent',
    provider: 'cursor-agent',
    command,
    model: env.CURSOR_AGENT_MODEL || 'cursor-agent',
  };
}

export function buildCursorAgentArgs({ workspace } = {}) {
  const args = ['-p', '--force', '--trust'];
  if (workspace) args.push('--workspace', workspace);
  return args;
}

export function cursorAgentChildEnv(homeDir, baseEnv = process.env, { mkdirImpl = fs.mkdirSync } = {}) {
  const env = { ...baseEnv };
  if (!String(env.CURSOR_API_KEY || '').trim()) {
    const key = readCursorApiKeyFromEnvFile(homeDir);
    if (key) env.CURSOR_API_KEY = key;
  }
  if (process.platform === 'win32') {
    // Cursor Agent 2026.11.22 は ~/.claude/settings.json を互換読込し、Claude hook を
    // PowerShell 文へ変換した後に bash eval へ渡すため、全ツールを fail-closed にする。
    // Cursor 子プロセスだけ home を隔離し、Claude の user hooks を読ませない。
    // LOCALAPPDATA / APPDATA は維持するので CLI 本体や通常の Cursor 設定は変えない。
    const isolatedHome = path.join(os.tmpdir(), 'codex-do-cursor-agent-home');
    mkdirImpl(isolatedHome, { recursive: true });
    env.USERPROFILE = isolatedHome;
    env.HOME = isolatedHome;
  }
  return env;
}

const GEMINI_LAUNCH_WINDOW_MS = 6 * 60 * 60 * 1000;
const GEMINI_LAUNCH_LIMIT = 2;
const geminiLaunchFile = (homeDir) => claudeFile(homeDir, 'codex-do-gemini-launches.json');

function geminiCwdKey(cwd) {
  let resolved = path.resolve(cwd);
  try { resolved = fs.realpathSync(resolved); } catch {}
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function readGeminiLaunches(file, now) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')).filter(({ at }) => at > now - GEMINI_LAUNCH_WINDOW_MS);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

function geminiLaunchLimitReached(history, cwd, log) {
  if (history.filter((entry) => entry.cwd === cwd).length < GEMINI_LAUNCH_LIMIT) return false;
  log('[codex-do] 同一 cwd で6時間に2回起動済みのため gemini-cli を候補から外します');
  return true;
}

// 候補の作成後に別プロセスが起動する場合に備え、起動直前にロック内で再判定する。
export function reserveGeminiLaunch(homeDir, { cwd, now = Date.now(), log = console.error }) {
  const file = geminiLaunchFile(homeDir);
  try {
    const release = acquireLock(`${file}.lock`);
    if (!release) throw new Error('別プロセスが起動履歴を更新中');
    try {
      const history = readGeminiLaunches(file, now);
      const key = geminiCwdKey(cwd);
      if (geminiLaunchLimitReached(history, key, log)) return false;
      history.push({ cwd: key, at: now });
      const temp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(temp, `${JSON.stringify(history)}\n`, { mode: 0o600 });
      fs.renameSync(temp, file);
      return true;
    } finally {
      release();
    }
  } catch (error) {
    log(`[codex-do] Gemini CLI の起動履歴を更新できないため候補から外します: ${String(error.message).replace(/\s+/g, ' ')}`);
    return false;
  }
}

function geminiBlockedByBudget(homeDir, { now, fsImpl, readBudget, log }) {
  try {
    const status = readBudget({ home: homeDir, now, fsImpl });
    if (status.level !== 'stop') return false;
    log(`[codex-do] Gemini 予算ガードが level=stop（今月 $${status.spentUsd.toFixed(2)}）のため gemini-cli を候補から外します`);
    return true;
  } catch (error) {
    log(`[codex-do] Gemini 予算ガードの判定に失敗したため gemini-cli は候補に残します: ${String(error.message).replace(/\s+/g, ' ')}`);
    return false;
  }
}

export function resolveFallbackBackends(homeDir, options = {}) {
  const executableAvailable = options.executableAvailable || ((cmd) => Boolean(findExecutable(cmd, options)));
  const geminiKey = loadGeminiKey(homeDir);
  const openrouterKey = loadEnvKey(homeDir, 'openrouter.env', 'OPENROUTER_API_KEY');
  const deepseekKey = loadDeepseekKey(homeDir);
  const geminiAvailable = !geminiKey || executableAvailable('gemini');
  const qwenAvailable = !(deepseekKey || openrouterKey) || executableAvailable('qwen');
  if (geminiKey && !geminiAvailable) console.error('[codex-do] gemini-cli の CLI(gemini) が見つからないため候補から外します');
  if (deepseekKey && !qwenAvailable) console.error('[codex-do] deepseek の CLI(qwen) が見つからないため候補から外します');
  if (openrouterKey && !qwenAvailable) console.error('[codex-do] openrouter-free の CLI(qwen) が見つからないため候補から外します');
  if (!qwenAvailable && (deepseekKey || openrouterKey)) { maybeAutoInstallQwen(homeDir, { env: process.env }); }
  const geminiBillingBlocked = isProviderBillingBlocked(homeDir, 'gemini');
  const geminiCooling = providerCooldownMs('gemini', Date.now(), path.join(homeDir, '.claude', 'provider-cooldown.json')) > 0;
  if (geminiKey && geminiBillingBlocked) console.error('[codex-do] gemini 直 API は残高不足(402)のため gemini-cli を候補から外します');
  const disabledNames = disabledLanes(homeDir);
  const taskKind = String(options.taskKind || '');
  const env = options.env || process.env;
  const geminiDisabled = disabledNames.has('gemini-cli');
  if (geminiKey && geminiDisabled) console.error('[codex-do] gemini-cli は lanes-disabled.json で無効化されているため候補から外します');
  const { now = Date.now(), cwd = process.cwd(), fsImpl, readBudget = readGeminiBudgetStatus, log = console.error } = options;
  const geminiBudgetBlocked = geminiKey && geminiBlockedByBudget(homeDir, { now, fsImpl, readBudget, log });
  let gemini = false;
  let geminiLaunchBlocked = false;
  if (geminiKey && geminiAvailable && !geminiCooling && !geminiBillingBlocked && !geminiDisabled && !geminiBudgetBlocked) {
    try {
      geminiLaunchBlocked = geminiLaunchLimitReached(readGeminiLaunches(geminiLaunchFile(homeDir), Number(now)), geminiCwdKey(cwd), log);
    } catch (error) {
      geminiLaunchBlocked = true;
      log(`[codex-do] Gemini CLI の起動履歴を読めないため候補から外します: ${String(error.message).replace(/\s+/g, ' ')}`);
    }
    if (!geminiLaunchBlocked) gemini = { kind: 'gemini', name: 'gemini-cli', model: env.CODEX_DO_GEMINI_MODEL || 'gemini-3.6-flash', apiKey: geminiKey };
  }
  const deepseek = deepseekKey && qwenAvailable && { kind: 'qwen', name: 'deepseek', model: GATEWAY_MODELS.deepseek, baseUrl: OPENROUTER_BASE, apiKey: deepseekKey };
  const openrouter = openrouterKey && qwenAvailable && { kind: 'qwen', name: 'openrouter-free', model: env.CODEX_DO_FREE_MODEL || 'cohere/north-mini-code:free', baseUrl: 'https://openrouter.ai/api/v1', apiKey: openrouterKey };
  const openrouterCode = openrouterKey && qwenAvailable && { kind: 'qwen', name: 'openrouter-code', model: env.CODEX_DO_PAID_CODE_MODEL || 'qwen/qwen3-coder', baseUrl: 'https://openrouter.ai/api/v1', apiKey: openrouterKey };
  const cursorOptIn = String((options.env || process.env).CODEX_DO_ENABLE_CURSOR_AGENT || '') === '1';
  const cursorAgent = cursorOptIn ? resolveCursorAgentBackend(homeDir, { ...options, executableAvailable }) : null;
  const byName = {
    'cursor-agent': () => cursorAgent,
    'gemini-cli': () => gemini,
    'qwen': () => deepseek,
    'openrouter-free': () => openrouter,
    'openrouter-code': () => openrouterCode,
  };
  const skipCursorAgent = !cursorOptIn || String((options.env || process.env).CODEX_DO_SKIP_CURSOR_AGENT || '') === '1';
  function withCursorAgentFirst(backends) {
    // 2026-11-25 金さん指示: Cursor は追加料金対象のため既定 OFF。
    // CODEX_DO_ENABLE_CURSOR_AGENT=1 の明示オプトイン時だけ旧互換経路へ入れる。
    if (skipCursorAgent) return backends.filter((b) => b.name !== 'cursor-agent');
    const usesCursor = shouldPreferCursorAgent({
      kind: taskKind,
      instruction: options.instruction,
      env: options.env || process.env,
      halt: isCursorUsageHalted(homeDir, options.env || process.env),
    });
    if (!usesCursor) return backends;
    const ready = acceptBackend(cursorAgent);
    if (!ready || backends.some((b) => b.name === 'cursor-agent')) return backends;
    return uniqueBackendsByName([ready, ...backends]);
  }
  function isBackendDisabled(backend) {
    const name = String(backend?.name || '').toLowerCase();
    if (!name) return false;
    if (disabledNames.has(name)) return true;
    return name.startsWith('cheap-code:') && disabledNames.has('cheap-code');
  }
  function acceptBackend(backend) {
    if (!backend) return null;
    if (isBackendPermanentlyBroken(homeDir, backend.name)) {
      console.error(`[codex-do] ${backend.name} は lane-health.json で恒久故障(unrecognized_model)のため候補から外します`);
      return null;
    }
    if (isBackendDisabled(backend)) {
      console.error(`[codex-do] ${backend.name} は lanes-disabled.json で無効化されているため候補から外します`);
      return null;
    }
    if (backend.name === 'openrouter-free' && taskKind && taskKind !== 'summarize' && taskKind !== 'classify') return null;
    if (backend.name === 'openrouter-code' && taskKind && taskKind !== 'implement' && taskKind !== 'verify') return null;
    return backend;
  }
  const order = readCodexFallbackOrder(homeDir);
  if (Array.isArray(order)) {
    if (!order.length) return [];
    const backends = [];
    for (const name of order) {
      let requested = name;
      if ((taskKind === 'implement' || taskKind === 'verify') && name === 'openrouter-free') requested = 'openrouter-code';
      if ((taskKind === 'summarize' || taskKind === 'classify') && name === 'openrouter-code') requested = 'openrouter-free';
      const cheapCodeResult = requested.startsWith('cheap-code:') ? cheapCodeBackendWithReason(requested, homeDir) : null;
      const raw = cheapCodeResult ? cheapCodeResult.backend : byName[requested]?.();
      const backend = acceptBackend(raw);
      if (backend) backends.push(backend);
      else if (!raw && !(requested === 'gemini-cli' && (geminiBudgetBlocked || geminiLaunchBlocked))) {
        if (cheapCodeResult?.reason === 'billing-openrouter') console.error(`[codex-do] codex-fallback-order.json の ${name} は OpenRouter が残高切れ/クールダウン中のためスキップ（deepseek レーンは OpenRouter 経由。復帰まで待つか入金が必要）`);
        else if (cheapCodeResult?.reason === 'missing-key') console.error(`[codex-do] codex-fallback-order.json の ${name} はキー未設定のためスキップ（${cheapCodeResult.keyFile} の ${cheapCodeResult.keyEnv}）`);
        else if (cheapCodeResult?.reason === 'glm-limit-no-deepseek-fallback') console.error(`[codex-do] codex-fallback-order.json の ${name} は GLM が usage_limit 中で、deepseek への退避も利用できないためスキップ（GLM の復帰を待つか OpenRouter のキー・残高・クールダウンを確認）`);
        else if (cheapCodeResult || !Object.hasOwn(byName, requested)) console.error(`[codex-do] codex-fallback-order.json の ${name} は未知の名前のためスキップ`);
        else console.error(`[codex-do] codex-fallback-order.json の ${name} はキー未設定のためスキップ`);
      }
    }
    if (backends.length) return withCursorAgentFirst(uniqueBackendsByName(backends));
    console.error('[codex-do] codex-fallback-order.json に使えるバックエンドが無いため従来順へ戻します');
  }
  const ccDeepseek = cheapCodeBackend('cheap-code:deepseek', homeDir);
  const ccGlm = cheapCodeBackend('cheap-code:glm', homeDir);
  // 2026-10-29 実測: gemini-cli を既定の先頭にした根拠（2026-09-03 の「Gemini Flash 5/5」品質実測）は、
  // gemini CLI 側の sandbox 不調（run_shell_command のポリシー拒否・workspace 解決失敗で無音停滞）により
  // 10-23〜10-28 のフォールバックで 15/15 が最大600秒を廃棄してタイムアウトした。同時期に
  // cheap-code:deepseek は 141〜482 秒で成功しており、品質も 2026-09-03 実測で同率(5/5 対 5/5)。
  // cost-improve-loop の writeCodexFallbackOrder も gemini-cli を最後に置くため、既定を
  // 「成功が速く確実な cheap-code → 最終手段の gemini-cli」に揃える
  // （delegation-health:fallback_chain_timeout 2026-10-27 起票の対処）。
  const ordered = [];
  if (cursorOptIn && (taskKind === 'implement' || taskKind === 'verify')) ordered.push(cursorAgent);
  ordered.push(ccDeepseek, ccGlm, gemini);
  if (taskKind === 'implement' || taskKind === 'verify') ordered.push(openrouterCode);
  if (taskKind === 'summarize' || taskKind === 'classify') ordered.push(openrouter);
  return withCursorAgentFirst(uniqueBackendsByName(ordered.map((backend) => acceptBackend(backend)).filter(Boolean)));
}

export function detectOutsideScopeChanges(beforePorcelain, afterPorcelain, instructionText) {
  if (!beforePorcelain && !afterPorcelain) return [];
  const parseFiles = (text) => {
    const files = new Set();
    for (const line of (text || '').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      // Porcelain: XY<space> path (columns 0-1 = status, column 2 = space, column 3+ = path)
      const path = trimmed.slice(2).trim().replace(/\\/g, '/');
      if (path) files.add(path);
    }
    return files;
  };
  const before = parseFiles(beforePorcelain);
  const after = parseFiles(afterPorcelain);
  // Files newly changed by this run (in after but not in before)
  const changed = [];
  for (const file of after) {
    if (!before.has(file)) changed.push(file);
  }
  // Filter out paths that are in-scope (path or parent directory appears in instruction text)
  return changed.filter(file => !isPathInScope(file, instructionText));
}

function isPathInScope(filePath, instructionText) {
  if (instructionText.includes(filePath)) return true;
  const parts = filePath.split('/');
  for (let i = 1; i < parts.length; i++) {
    const dir = parts.slice(0, i).join('/') + '/';
    if (instructionText.includes(dir)) return true;
  }
  return false;
}

export function isProviderBillingBlocked(homeDir, provider, now = Date.now()) {
  const dir = path.join(homeDir, '.claude');
  try {
    const health = JSON.parse(fs.readFileSync(path.join(dir, 'lane-health.json'), 'utf8').replace(/^\uFEFF/, ''));
    if (health?.lanes?.[provider]?.reason === 'billing') return true;
  } catch {}
  try {
    const cooldown = JSON.parse(fs.readFileSync(path.join(dir, 'provider-cooldown.json'), 'utf8').replace(/^\uFEFF/, ''));
    const state = cooldown?.[provider];
    if (Number(state?.until) > now && /billing|payment|402/i.test(String(state?.reason || ''))) return true;
  } catch {}
  return false;
}

export function isBackendPermanentlyBroken(homeDir, backend) {
  try {
    const health = JSON.parse(fs.readFileSync(path.join(homeDir, '.claude', 'lane-health.json'), 'utf8').replace(/^\uFEFF/, ''));
    const lane = health?.lanes?.[backend];
    return lane?.alive === false && lane?.reason === 'broken' && lane?.errorKind === 'unrecognized_model';
  } catch { return false; }
}

export function rememberBackendPermanentlyBroken(homeDir, backend, errorKind, now = Date.now()) {
  const file = path.join(homeDir, '.claude', 'lane-health.json');
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    let health = {};
    try { health = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (!health || typeof health !== 'object' || Array.isArray(health)) return null;
    health.lanes ??= {};
    if (typeof health.lanes !== 'object' || Array.isArray(health.lanes)) return null;
    health.lanes[backend] = { alive: false, reason: 'broken', errorKind, probedAt: new Date(now).toISOString() };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(tmp, `${JSON.stringify(health, null, 2)}\n`, 'utf8');
    fs.renameSync(tmp, file);
    return health.lanes[backend];
  } catch (error) {
    try { fs.unlinkSync(tmp); } catch {}
    console.error(`[codex-do] ${backend} の lane-health 記録失敗: ${error.code || error.name}`);
    return null;
  }
}

function rememberProviderBillingFailure(homeDir, provider, now = Date.now()) {
  const file = path.join(homeDir, '.claude', 'provider-cooldown.json');
  let cooldown = {};
  try { cooldown = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch {}
  cooldown[provider] = { until: now + 86400_000, at: now, reason: 'billing' };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(cooldown, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, file);
}

// cheap-code:glm が cooldown で cheap-code:deepseek へ差し替わると同名が連鎖に2回入り、timeout した backend を再投入して時間を捨てる。
function uniqueBackendsByName(backends) {
  return backends.filter((backend, index) => backends.findIndex((other) => other.name === backend.name) === index);
}

export function resolveQwenBackends(homeDir, options = {}) {
  return resolveFallbackBackends(homeDir, options);
}

// ~/.claude/qwen-autoinstall.json の lastAttemptAt が24時間以内かどうかを判定する。
// CODEX_DO_NO_AUTOINSTALL=1 なら常に false（テスト・CI 用）。
export function shouldAutoInstallQwen(homeDir, { env = process.env, now = Date.now() } = {}) {
  if (env.CODEX_DO_NO_AUTOINSTALL === '1') return false;
  try {
    const state = JSON.parse(fs.readFileSync(path.join(homeDir, '.claude', 'qwen-autoinstall.json'), 'utf8'));
    if (state.lastAttemptAt && (now - new Date(state.lastAttemptAt).getTime()) < 86400000) return false;
  } catch {}
  return true;
}

// qwen CLI が無いとき、裏で npm i -g を切り離した子プロセスで起動する。
// codex-do 自身は待たずに今の処理を続ける。24時間以内の再試行は抑制する。
// Windows では shell 経由で起動する。
export function maybeAutoInstallQwen(homeDir, { env = process.env, spawnImpl = spawn, now = Date.now() } = {}) {
  if (!shouldAutoInstallQwen(homeDir, { env, now })) return;

  const file = path.join(homeDir, '.claude', 'qwen-autoinstall.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  const body = JSON.stringify({ lastAttemptAt: new Date(now).toISOString() }) + '\n';
  fs.writeFileSync(tmp, body, 'utf8');
  try { fs.renameSync(tmp, file); } catch { fs.writeFileSync(file, body, 'utf8'); try { fs.unlinkSync(tmp); } catch {} }

  const isWin = process.platform === 'win32';
  const child = spawnImpl(
    isWin ? 'cmd' : 'npm',
    isWin ? ['/c', 'npm', 'i', '-g', '@qwen-code/qwen-code', '--no-fund', '--no-audit'] : ['i', '-g', '@qwen-code/qwen-code', '--no-fund', '--no-audit'],
    { detached: true, windowsHide: true, stdio: 'ignore', shell: isWin }
  );
  child?.unref();

  console.log('[codex-do] qwen CLI を裏で導入しています（次回の実行から deepseek レーンが使えます）');
}

// 429/413 はコード上の行番号(例: "foo.ts:429:12")と衝突するため、コロンで数字に
// 隣接していない・かつ同じ行に HTTP/quota 文脈語があるときだけ一致とみなす。
function isHttpStatusCodeLine(line, code) {
  const index = line.search(new RegExp(`\\b${code}\\b`));
  if (index === -1) return false;
  if (/:\s*$/.test(line.slice(0, index))) return false;
  if (/^\s*:/.test(line.slice(index + code.length))) return false;
  return /too many requests|rate|limit|quota|payload|http|status|error/i.test(line);
}

// 無料枠の上限(429 / rate limit / quota / insufficient / Request too large / 413)に
// 当たった時に次のバックエンドへ落とすための判定。
export function isBackendExhausted(output, stderr) {
  const merged = `${output || ''}\n${stderr || ''}`;
  const lower = merged.toLowerCase();
  const patterns = ['rate limit', 'rate-limited', 'quota', 'insufficient', 'prepayment credits are depleted', 'payment required', 'request too large', 'クールダウン中', 'cooldown'];
  if (patterns.some((p) => lower.includes(p))) return true;
  if (merged.split(/\r?\n/).some((line) => isHttpStatusCodeLine(line, '402'))) return true;
  return merged.split(/\r?\n/).some((line) => isHttpStatusCodeLine(line, '429') || isHttpStatusCodeLine(line, '413'));
}

export function isBackendBillingFailure(output, stderr) {
  // 語マッチは stderr のみ（stdout の生成本文で誤判定しないようにする）。
  // HTTP ステータス行（401/402/403）は output・stderr 両方で判定する。
  const stderrOnly = `${stderr || ''}`;
  const merged = `${output || ''}\n${stderr || ''}`;
  return /prepayment credits are depleted|payment required|insufficient\s+balance|invalid api key|unauthori[sz]ed|forbidden/i.test(stderrOnly)
    || merged.split(/\r?\n/).some((line) => ['401', '402', '403'].some((code) => isHttpStatusCodeLine(line, code)));
}

export function isBackendCliMissing(output, stderr) {
  const merged = `${output || ''}\n${stderr || ''}`;
  if (/not recognized as an internal or external command|内部コマンドまたは外部コマンド|command not found|\/bin\/sh: .*: not found/i.test(merged)) return true;
  if (/^\s*['"]?[^\s:'"]+['"]?\s*:\s*not found\s*$/im.test(merged)) return true;
  // 素の ENOENT はアプリのビルドエラーにも現れる。spawn 失敗の文言と同時に出た時だけ拾う。
  if (/\bspawn\b[^\n]*\bENOENT\b|\bENOENT\b[^\n]*\bspawn\b/i.test(merged)) return true;
  return false;
}

export const POLICY_STALL_MIN_ELAPSED_SECS = 300;
export const POLICY_STALL_MIN_OUTPUT_CHARS = 400;
export const POLICY_STALL_MIN_DENIALS = 3;
// gemini-cli は許可ワークスペース外のパス・ignore パターンの読み取り拒否を別文言で出し、それも
// 『tool execution denied by policy』と同じ停滞を生む（2026-10-27/28 実測: 3件が拒否文言0回扱いで 600 秒 timeout）。
export const POLICY_DENIAL_PATTERN = /tool execution denied by policy|resolves outside the allowed workspace directories|ignored by configured ignore patterns/gi;

export function countPolicyDenials(text) {
  return typeof text === 'string' ? (text.match(POLICY_DENIAL_PATTERN) || []).length : 0;
}

// 実時間待ちのテストを避けるため、閾値秒と再評価間隔は環境変数で注入できる（正の数だけ採用）。
const positiveEnv = (value, fallback) => Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : fallback;
export const policyStallMinElapsedSecs = (env = {}) => positiveEnv(env.CODEX_DO_POLICY_STALL_MIN_ELAPSED_SECS, POLICY_STALL_MIN_ELAPSED_SECS);
// タイムアウトで kill してから 'close' を待つ猶予。超えたら pipe を破棄して打ち切る。
export const timeoutKillGraceMs = (env = {}) => positiveEnv(env.CODEX_DO_TIMEOUT_KILL_GRACE_MS, 5000);

export function remainingPrimaryBudgetSecs(budgetSecs, elapsedSecs) {
  return Math.max(1, budgetSecs - elapsedSecs);
}
export function primaryTimeoutLimitSecs(timeoutSeconds, explicit, env = process.env) {
  // 既定の長い全体予算では、単発の試行に使う時間を抑える（2026-11-12 実測）。
  return explicit ? timeoutSeconds : fallbackBackendTimeoutSecs(timeoutSeconds, env);
}

export const policyStallCheckMs = (env = {}) => positiveEnv(env.CODEX_DO_POLICY_STALL_CHECK_MS, 5000);
export const DEEPSEEK_FIRST_OUTPUT_TIMEOUT_SECS = 60;
export const deepseekFirstOutputTimeoutSecs = (env = {}) => positiveEnv(
  env.CODEX_DO_DEEPSEEK_FIRST_OUTPUT_TIMEOUT_SECS,
  DEEPSEEK_FIRST_OUTPUT_TIMEOUT_SECS
);

export function shouldAbortFirstOutputStall({ elapsedSecs, outputChars, stderrChars = 0, timeoutSecs = DEEPSEEK_FIRST_OUTPUT_TIMEOUT_SECS } = {}) {
  return [elapsedSecs, outputChars, timeoutSecs].every(Number.isFinite)
    && Number.isFinite(stderrChars)
    && timeoutSecs > 0
    && elapsedSecs >= timeoutSecs
    && outputChars === 0
    && stderrChars === 0;
}

// 子 CLI が起動直後に stderr へ書く既知の警告行を除外し、実質的な進捗字数を返す。
// Node の起動時警告や cheap-code の unknown model 注意は進捗に数えない。
export function isProgressStderrChars(text) {
  if (!text || typeof text !== 'string') return 0;
  const warningLineRx = /^(?:\s*\(?(?:Use\s+`node\s+--trace|node:\d+\)\s*(?:\[DEP\d+\]\s*)?(?:Warning:|DeprecationWarning|ExperimentalWarning)|Warning:|DeprecationWarning|ExperimentalWarning)|.*\[claude-code:unrecognized_model\])/;
  let progress = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!warningLineRx.test(line)) progress += line.length;
  }
  return progress;
}

export function shouldAbortPolicyStall({
  elapsedSecs,
  outputChars,
  stderr,
  minElapsedSecs = POLICY_STALL_MIN_ELAPSED_SECS,
  minOutputChars = POLICY_STALL_MIN_OUTPUT_CHARS,
  minDenials = POLICY_STALL_MIN_DENIALS
} = {}) {
  if (![elapsedSecs, outputChars, minElapsedSecs, minOutputChars, minDenials].every(Number.isFinite)) return false;
  return elapsedSecs >= minElapsedSecs
    && outputChars < minOutputChars
    && countPolicyDenials(stderr) >= minDenials;
}

export function shouldAdvanceToNextBackend({ timedOut, status, exhausted, cliMissing, aborted, laneIncompatible } = {}) {
  if (aborted) return { advance: true, outcome: 'blocked' };
  if (timedOut) return { advance: true, outcome: 'timeout' };
  // status 0 は exhausted/cliMissing/laneIncompatible より優先（成功終了は絶対に捨てない）
  if (status === 0) return { advance: false, outcome: 'ok' };
  if (cliMissing) return { advance: true, outcome: 'cli_missing' };
  // cheap-code は一般エラーを status=3 で返すため exhausted と同時に立つことがある。
  // 恒久的な構成不一致を quota_wait 相当として記録しないよう、incompatible を優先する。
  if (laneIncompatible) return { advance: true, outcome: 'incompatible' };
  if (exhausted) return { advance: true, outcome: 'exhausted' };
  return { advance: false, outcome: 'failed' };
}

// WSL codex の起動確認は「codex が無い」と「一過性で起動できない」を分けて扱う。
// codex --version の失敗だけで「無い」と断定して npm i -g を走らせると、非root の
// WSL では EACCES で必ず失敗し、時間を消費した末にネイティブ(信頼できないディレクトリ
// では空出力で即終了)へ落ちる。codex-do の out=0 空出力行の根本原因(2026-09-08 実測)。
// 戻り値: 'wsl'=そのまま WSL codex で実行 / 'retry'=在るのに起動確認失敗→再試行(再インストールしない)
//         'install'=本当に無いときだけ1回インストール / 'native'=解決できるネイティブへ（require-wsl 時は中断） / 'abort'=中断。
export const WSL_PROBE_TIMEOUT_MS = 60000;

export function recordLaneMode(mode, sandbox, { home = process.env.ORGIAST_HOME || os.homedir(), now = new Date() } = {}) {
  const file = path.join(home, '.claude', 'lane-mode.json');
  let state = {};
  try { state = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + process.pid + '.tmp';
  const body = JSON.stringify({ ...state, codex: { mode, sandbox, verifiedAt: now.toISOString() } }, null, 2) + '\n';
  fs.writeFileSync(tmp, body);
  // Windows では他プロセス(並行 codex-do・ウイルス対策)が開いていると rename が EPERM/EBUSY になる。
  // ただの記録なので短く再試行し、駄目なら直接上書きし、それも駄目なら諦めて起動を止めない(2026-10-24 実測)。
  for (let attempt = 0; attempt < 5; attempt++) {
    try { fs.renameSync(tmp, file); return; } catch (e) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50 * (attempt + 1));
    }
  }
  try { fs.writeFileSync(file, body); } catch (e) { console.error(`[codex-do] lane-mode.json を記録できませんでした(${e.code})。起動は続けます`); }
  try { fs.unlinkSync(tmp); } catch {}
}

// `wsl -l -v` の出力から、WSL2 のディストリ名だけを拾う。WSL1 は Codex の bubblewrap
// サンドボックスが動かない(user namespace を作れない)ため、起動候補から外す。
export function parseWslDistros(stdout) {
  const all = [];
  const wsl2 = [];
  for (const raw of String(stdout || '').split(/\r?\n/)) {
    const line = raw.replace(/\0/g, '').trim();
    if (!line) continue;
    const body = line.startsWith('*') ? line.slice(1).trim() : line;
    const cols = body.split(/\s{1,}/).filter(Boolean);
    if (cols.length < 3) continue;
    const name = cols[0];
    const version = Number(cols[cols.length - 1]);
    if (!Number.isFinite(version)) continue; // ヘッダ行 (NAME STATE VERSION) はここで落ちる
    all.push(name);
    if (version >= 2) wsl2.push(name);
  }
  return { all, wsl2 };
}

export function wslCodexLaunchPlan({ distroFound, codexPresent, versionOk, installAttempted, retried, nativeAvailable = false, requireWsl = false, allowNative = false }) {
  if (versionOk) return 'wsl';
  if (distroFound && codexPresent && !retried) return 'retry';
  if (distroFound && !codexPresent && !installAttempted) return 'install';
  return !requireWsl && nativeAvailable ? 'native' : 'abort';
}

// 台帳 1 行分を組み立てる純粋関数。recordUsage から切り出してテスト可能にしている。
// timeoutSecs は「この実行に与えた全体の --timeout」。これが無い旧行を 900 秒固定で
// 判定すると、主経路の既定 1800 秒を「上限破り」と誤検出する（2026-10-20 実測:
// provider=codex / secs=1800.28 / chain 無し = 既定 --timeout 1800 秒を予定どおり使い切った行）。
export function codexCategory(kind, prompt = '', env = process.env) {
  if (env.ORGIAST_LLM_CATEGORY) return env.ORGIAST_LLM_CATEGORY;
  if (isHealthPrompt(prompt) || prompt.trim() === 'Reply with exactly: PONG. Do not modify any files.' || prompt.trim() === 'OK とだけ返答。ファイルを変更しない') return 'health_probe';
  return { classify: 'classification', summarize: 'summarize', investigate: 'web_research' }[kind] || 'implement';
}

export function buildUsageRow({
  result, model, seconds, provider = 'codex', attempts = 1, chain = null,
  timeoutSecs = null, lane = null, escalated = false, promptChars = 0, promptText = '',
  origin = null, kind = null, cwd = null, reason = '', job = process.env.ORGIAST_JOB || null, order = process.env.ORDER_ID || null, now = new Date()
} = {}) {
  // child.on('error') で spawn 自体に失敗した行は status が数値で残らず、原因は result.error にしか無い。
  // stderr は空のままなので、放っておくと台帳からは「codex が走って何も出さなかった」と区別できない
  // （2026-10-04 診断: 直近24hの codex out=0 のうち3件がこの形）。spawnError として必ず残す。
  const spawnError = result?.error ? String(result.error.message ?? result.error).replace(/\s+/g, ' ').trim().slice(-200) : '';
  const backendTail = String(result?.stderr || spawnError || '').replace(/\s+/g, ' ').trim().slice(-160);
  const stderrTail = [reason, backendTail].filter(Boolean).join(' | ').slice(-200);
  return {
    t: now.toISOString(), ...usageCategory({ category: codexCategory(kind, promptText), caller: 'codex-do' }), provider, model,
    lane, escalated,
    in: Math.ceil(promptChars / 4), out: Math.ceil((result?.outputChars || 0) / 4),
    launched: result?.launched !== false,
    timedOut: result?.timedOut === true,
    status: executorExitStatus(result),
    executionOrigin: origin, kind, ...(job ? { job } : {}), ...(order ? { order } : {}),
    ...(process.env.ORDER_VIA_HOOK === '1' ? { via: 'hook' } : {}),
    exitCode: result?.status ?? null,
    cwd,
    stderrTail,
    ...(reason ? { reason } : {}),
    ...(spawnError ? { spawnError } : {}),
    fastFail: result?.timedOut !== true && Number(result?.status) !== 0 && (result?.outputChars || 0) === 0,
    attempts,
    ...(Array.isArray(chain) && chain.length ? { chain } : {}),
    ...(Number.isFinite(timeoutSecs) && timeoutSecs > 0 ? { timeoutSecs } : {}),
    secs: Number(seconds.toFixed(3))
  };
}

// 再確認で Codex 自体が正常終了した時だけ古い封鎖を解除する。
export function clearCooldownAfterRecheck({ home, recheck, result, quotaMatched, log = console.error }) {
  if (!recheck || result?.status !== 0 || result.timedOut || result.launched === false || quotaMatched
    || isUsageLimitText(`${result.output || ''}\n${result.stderr || ''}`)) return false;
  fs.rmSync(claudeFile(home, 'codex-cooldown.json'), { force: true });
  log('[codex-do] cooldown を期限前の生存確認で解除');
  return true;
}

if (isEntry(import.meta.url)) {

const args = process.argv.slice(2);
const usage = `使い方: node tools/codex-do.mjs "<指示>" [--cwd <path>] [--prompt-file <file>] [--review] [--timeout <秒>] [--model <slug|astra|sol>] [--effort <low|medium|high|xhigh|max>] [--lane <sol|astra|auto>] [--no-escalate] [--dry-run] [--no-fallback] [--allow-fallback] [--allow-shrink] [--side-effects] [--force-native] [--allow-native] [--require-wsl] [--origin <unattended|interactive>] [--kind <implement|verify|investigate|classify|summarize>] [--budget]

オプション:
  --help, -h           この使い方を表示して終了（エージェントは起動しない）
  --prompt-file <file> 指示をファイルから読む（推奨。DONE_CRITERIA 必須）
  --cwd <path>         作業ディレクトリ（この中だけで作業する）
  --kind <kind>        implement|verify|investigate|classify|summarize
  --lane <lane>        sol|astra|cheap|neon|auto（既定: auto）
  --model <slug>       astra|sol|cheap|neon|mistral|任意スラッグ
  --effort <level>     low|medium|high|xhigh|max
  --timeout <秒>       タイムアウト秒（既定: 1800）
  --dry-run            実行せずプロンプト等を表示
  --budget             日次件数の割当終了を表示
  --review             レビューモード
  --no-fallback        フォールバック抑止
  --allow-fallback     フォールバック許可
  --allow-shrink       明示した縮小・削除で縮小ガードを解除
  --side-effects       副作用ありとして扱う
  --force-native       ネイティブ Codex を強制
  --require-wsl        WSL 経路を強制
  --origin <origin>    unattended|interactive（既定: interactive）
  --no-escalate        昇格しない

注意: 指示は argv より --prompt-file を推奨（シェルのコマンド置換事故を防ぐ）。
protocols/HANDOFF.md のテンプレに従う。`;
// --help を指示文としてエージェントに渡すと無駄な起動になる（本修正の実害）。
if (args.includes('--help') || args.includes('-h')) {
  console.log(usage);
  process.exit(0);
}
const dryRun = args.includes('--dry-run');
const allowFallback = args.includes('--allow-fallback');
const allowShrink = args.includes('--allow-shrink');
const forceSideEffects = args.includes('--side-effects');
const forceNative = args.includes('--force-native') && !args.includes('--require-wsl') && process.env.ORGIAST_CODEX_REQUIRE_WSL !== '1';
const allowNative = args.includes('--allow-native'); // 互換用の no-op。
const requireWsl = args.includes('--require-wsl') || process.env.ORGIAST_CODEX_REQUIRE_WSL === '1';
let noFallback = args.includes('--no-fallback') || process.env.CODEX_DO_NO_FALLBACK === '1';
// WSL 経路が使えず codex を起動できなかったか。true のときは再試行/昇格をせず、
// 既存のフォールバック連鎖へそのまま渡す（2026-09-19）。
let launchUnavailable = false;
// codex が usage_limit クールダウン中か無人枠上限で、代替バックエンド(deepseek/glm/gemini-cli)が使えるとき true。
// 保留(exit 75)で終わらせず、codex 起動を飛ばしてフォールバック連鎖へ渡す（2026-10-10 実害: autopilot が
// 4日先の cooldown で deferred を返され、監督が自分で実装する羽目になった）。
let cooldownSkipCodex = false;
let skipCodexReason = '';
// Codex が認証失敗(401 / 未ログイン)で死んだか。再試行では直らないので即フォールバックへ回す。
let authFailed = false;
const review = args.includes('--review');
const noEscalate = args.includes('--no-escalate');
const showBudget = args.includes('--budget');
const originIndex = args.indexOf('--origin');
const kindIndex = args.indexOf('--kind');
const origin = originIndex >= 0 ? args[originIndex + 1] : 'interactive';
const explicitKind = kindIndex >= 0 ? args[kindIndex + 1] : undefined;
const modelIndex = args.indexOf('--model');
const effortIndex = args.indexOf('--effort');
const laneIndex = args.indexOf('--lane');
const model = modelIndex >= 0 ? args[modelIndex + 1] : undefined;
const effort = effortIndex >= 0 ? args[effortIndex + 1] : undefined;
const lane = laneIndex >= 0 ? args[laneIndex + 1] : 'auto';
const cwdIndex = args.indexOf('--cwd');
const promptFileIndex = args.indexOf('--prompt-file');
const timeoutIndex = args.indexOf('--timeout');
const cwdValidation = validateCwd(cwdIndex >= 0 ? args[cwdIndex + 1] : undefined);
const cwd = cwdValidation.cwd;
if (!cwdValidation.ok) {
  console.error(`[codex-do] --cwd 検証失敗: ${cwd} (reason=${cwdValidation.reason})`);
  if (cwdValidation.reason === 'cwd_mangled') {
    console.error('バックスラッシュが消えています。ダブルクォートで囲んでください: --cwd "C:\\Users\\..."');
  } else {
    console.error('--cwd のディレクトリが存在しません');
  }
  process.exit(2);
}
// cwdIndex が -1 のとき cwdIndex+1 が 0 になり、指示文(第1引数)を捨ててしまうので条件付きで除外する。
const omitted = new Set();
if (dryRun) omitted.add(args.indexOf('--dry-run'));
if (allowFallback) omitted.add(args.indexOf('--allow-fallback'));
if (allowShrink) omitted.add(args.indexOf('--allow-shrink'));
if (forceSideEffects) omitted.add(args.indexOf('--side-effects'));
if (args.includes('--force-native')) omitted.add(args.indexOf('--force-native'));
if (allowNative) omitted.add(args.indexOf('--allow-native'));
if (args.includes('--require-wsl')) omitted.add(args.indexOf('--require-wsl'));
if (noFallback) omitted.add(args.indexOf('--no-fallback'));
if (review) omitted.add(args.indexOf('--review'));
if (noEscalate) omitted.add(args.indexOf('--no-escalate'));
if (showBudget) omitted.add(args.indexOf('--budget'));
for (const index of [modelIndex, effortIndex, laneIndex, originIndex, kindIndex]) {
  if (index >= 0) { omitted.add(index); omitted.add(index + 1); }
}
if (cwdIndex >= 0) { omitted.add(cwdIndex); omitted.add(cwdIndex + 1); }
if (promptFileIndex >= 0) { omitted.add(promptFileIndex); omitted.add(promptFileIndex + 1); }
if (timeoutIndex >= 0) { omitted.add(timeoutIndex); omitted.add(timeoutIndex + 1); }

if ((modelIndex >= 0 && (!model || !/^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/.test(model))) ||
    (effortIndex >= 0 && !['low', 'medium', 'high', 'xhigh', 'max'].includes(effort)) ||
    !['sol', 'astra', 'cheap', 'neon', 'auto'].includes(lane) ||
    !['unattended', 'interactive'].includes(origin) ||
    (kindIndex >= 0 && !TASK_KINDS.includes(explicitKind))) {
  console.error(`--model / --effort / --lane / --origin / --kind の指定が不正です\n${usage}`);
  process.exit(2);
}

// 旧 --budget 呼び出しでもジョブを起動しない。
if (showBudget) {
  console.log(JSON.stringify({ dailyLimit: null }));
  process.exit(0);
}

// タイムアウト既定30分。無限に待って気付かないより、切って原因を見に行くほうが安い。
const explicitTimeout = timeoutIndex >= 0;
const timeoutSeconds = explicitTimeout ? Number(args[timeoutIndex + 1]) : 1800;
if (!Number.isFinite(timeoutSeconds) || timeoutSeconds <= 0) {
  console.error(`--timeout は正の秒数で指定してください\n${usage}`);
  process.exit(2);
}

// 指示文はファイルから読むのを既定にする。argv で渡すとシェルがバッククォートを
// コマンド置換として実行し、仕様の一部が消えたプロンプトが Codex に届く(2026-08-26 実害)。
let instruction = args.filter((_, index) => !omitted.has(index)).join(' ').trim();
if (promptFileIndex >= 0) {
  const promptFile = args[promptFileIndex + 1];
  if (!promptFile) { console.error(`--prompt-file にファイルパスが必要です\n${usage}`); process.exit(2); }
  try {
    instruction = fs.readFileSync(promptFile, 'utf8');
  } catch (error) {
    console.error(`--prompt-file を読めません: ${promptFile} (${error.code || error.message})`);
    process.exit(2);
  }
}
if (!instruction.trim()) { console.error(usage); process.exit(2); }
// --prompt-file 本文や前後空白付き argv が --help/-h だけのときも usage を出して終了する。
// argv.includes だけでは ' --help ' や prompt-file 経由を取りこぼす。完了条件警告より先に判定する。
if (isHelpInstruction(instruction)) {
  console.log(usage);
  process.exit(0);
}
if (allowShrink && !hasExplicitShrinkIntent(instruction)) {
  console.error('[codex-do] --allow-shrink は指示本文に削除・全文置換・truncate等の明示的な縮小意図がある場合だけ指定できます');
  process.exit(2);
}
if (promptFileIndex >= 0 && !/(?:DONE_CRITERIA|完了条件|成功条件)/.test(instruction)) {
  console.error('[codex-do] 警告: 指示ファイルに完了条件がありません（protocols/HANDOFF.md 参照）');
}
const executionPolicy = decideExecutionPolicy({ instruction, noFallback, allowFallback, sideEffects: forceSideEffects });
const { irreversible } = executionPolicy;
noFallback = executionPolicy.noFallback;
if (irreversible) {
  console.error(`[codex-do] 副作用を含む指示のためフォールバックを抑止します: ${executionPolicy.sideEffectReasons.join(', ')}`);
}

const home = process.env.ORGIAST_HOME || os.homedir();
const slug = cwd.replace(/[^a-z0-9]/gi, '-').toLowerCase();
const projects = path.join(home, '.claude', 'projects');
let memoryFile = path.join(projects, slug, 'memory', 'MEMORY.md');
if (!fs.existsSync(memoryFile)) {
  const candidates = [];
  try {
    for (const project of fs.readdirSync(projects)) {
      const candidate = path.join(projects, project, 'memory', 'MEMORY.md');
      try { candidates.push({ file: candidate, mtime: fs.statSync(candidate).mtimeMs }); } catch {}
    }
  } catch {}
  candidates.sort((a, b) => b.mtime - a.mtime);
  memoryFile = candidates[0]?.file || '';
}
const readLimit = (file, limit) => { try { return fs.readFileSync(file, 'utf8').slice(0, limit); } catch { return ''; } };
const mainMemory = memoryFile ? readLimit(memoryFile, 8000) : '';
const memoryDir = memoryFile ? path.dirname(memoryFile) : '';
const terms = [...new Set((instruction.toLowerCase().match(/[\p{L}\p{N}_-]{2,}/gu) || []))];
const related = [];
if (memoryDir) {
  try {
    for (const name of fs.readdirSync(memoryDir)) {
      if (!name.endsWith('.md') || name === 'MEMORY.md') continue;
      const file = path.join(memoryDir, name);
      const body = readLimit(file, 12000);
      const header = body.split(/\r?\n/).filter((line) => /^(name|description)\s*:/i.test(line)).join(' ').toLowerCase();
      const haystack = `${name.toLowerCase()} ${header}`;
      const score = terms.reduce((sum, term) => sum + (haystack.includes(term) ? 1 : 0), 0);
      if (score) related.push({ name, score, body: body.slice(0, 4000) });
    }
  } catch {}
}
related.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
const claudeMd = readLimit(path.join(cwd, 'CLAUDE.md'), 6000);
const context = [];
if (mainMemory || related.length || claudeMd) {
  context.push('これは Claude(監督)が蓄積したコンテキスト。既存の失敗パターンを繰り返さないこと。');
  if (mainMemory) context.push(`\n## MEMORY.md\n${mainMemory}`);
  for (const item of related.slice(0, 3)) context.push(`\n## 関連 memory: ${item.name}\n${item.body}`);
  if (claudeMd) context.push(`\n## 対象プロジェクト CLAUDE.md\n${claudeMd}`);
}
// Codex / cheap-code に渡す指示には、context の有無に関係なく Claude API 禁止の固定ブロックを
// 必ず先頭に付ける（app-llm-cost-gate は Claude Code の PreToolUse でしか効かないため、
// 委譲先の指示としてここで強制する。ONBOARDING §2.8.0）。
const GLOBAL_PROHIBITION = '## 全プロジェクト共通の禁止事項\n- アプリ（デプロイ済み・GitHub Actions・cron・GAS・スクリプト）が呼ぶ LLM/検索に Claude API（@anthropic-ai/sdk・api.anthropic.com・claude-* モデル）を新しく使わない。他AI（Gemini・Groq・DeepSeek・OpenRouter・Perplexity・Grok・Kimi 等）を既定にし、Claude へ自動フォールバックする分岐も書かない（ONBOARDING §2.8.0）。';
const promptBody = `${GLOBAL_PROHIBITION}\n\n${context.join('\n')}\n\n## 実装指示\n${instruction}`.trim();
// WSL 実機に触るのは auto かつ明示指定が無い時だけ。--dry-run も実際の実行計画を見せる
// ものなので probe 自体はする(モデルだけ変わって中身は実行しないので副作用は無い)。
const chatgptAuth = (!model && lane === 'auto') ? probeChatGptAuth({ forceNative }) : null;
let selectedLane = decideCodexLane({ lane, model, promptText: instruction, timeoutSecs: timeoutSeconds, review, astraCooldownMs: providerCooldownMs('codex-astra'), chatgptAuth });
if (effort) selectedLane.effort = effort;
if (selectedLane.reason.includes('astra_cooldown')) console.error('[codex-do] astra_cooldown: Astra クールダウン中のため Sol へ退避');
if (selectedLane.reason.startsWith('chatgpt_auth_default')) console.error('[codex-do] chatgpt_auth_default: ChatGPTアカウント認証のため sol/astra を使わず codex 既定モデルで実行します');
if (selectedLane.reason.startsWith('lane_cheap') || selectedLane.reason.startsWith('header_cheap') || selectedLane.reason.startsWith('auto_cheap')) console.error('[codex-do] T3 Code: cheap lane (Mistral 5) を選択しました — 抽出・分類・初稿の安価処理');
if (selectedLane.reason.startsWith('lane_neon') || selectedLane.reason.startsWith('header_neon') || selectedLane.reason.startsWith('auto_neon')) console.error('[codex-do] T3 Code: neon lane (Gemini 2.5 Pro) を選択しました — 計画・大規模読み込み');
const logCodex = () => console.log(`[codex-do] executor=codex model=${selectedLane.slug || '既定(codexのデフォルト)'} effort=${selectedLane.effort || 'default'} lane=${selectedLane.reason}`);
// 作業の種類。明示 --kind を最優先。--model/--lane/--review の明示は「Codex で」という意思なので自動判定しない。
// 長い --prompt-file(仕様書)は文面から判定すると誤爆するため、1500字未満のときだけ自動判定する。
const kindAuto = !explicitKind && !model && lane === 'auto' && !review && (promptFileIndex < 0 || instruction.length < 1500);
const taskKind = explicitKind || (kindAuto ? classifyTaskKind(instruction) : 'implement');
// T3 Code: cheap(Mistral)とneon(Gemini)は Codex ではなく llm-ask 経路へ回す。
// ただし明示 --kind implement/verify は「Codex で実行」の意思なので T3 の自動キーワード判定より優先する
// （2026-12-23: session 6 の T3 導入で「調査」等のキーワードが --kind implement を llm-ask へ倒す回帰を修正）。
const isT3CheapOrNeon = (selectedLane.slug === MISTRAL || selectedLane.slug === NEON)
  && !(explicitKind && CODEX_KINDS.has(explicitKind));
const useCodex = CODEX_KINDS.has(taskKind) && !isT3CheapOrNeon;
const healthCall = codexCategory(taskKind, instruction) === 'health_probe';
const goal = healthCall ? '' : `${DECISION_GOAL}\n\n`;
const prompt = goal + promptBody;
const guardedPrompt = goal + GEMINI_CWD_GUARD + promptBody;
let shrinkSnapshots = [];
if (dryRun) { console.log(`[codex-do] kind=${taskKind} origin=${origin} route=${useCodex ? 'codex' : 'llm-ask'}${isT3CheapOrNeon ? ` lane=${selectedLane.reason}` : ''}`); if (useCodex) logCodex(); console.log(prompt); process.exit(0); }
const isCliHealthProbe = useCodex && healthCall && noFallback && /^(?:Reply with exactly: PONG(?:\. Do not modify any files\.)?|Reply with (?:exactly: ok|OK only)|OK とだけ返答。ファイルを変更しない)$/i.test(instruction.trim());
const stateDir = path.join(home, '.claude');
const healthCandidate = { provider: 'codex', model: `codex-cli/${selectedLane.slug || 'default'}` };
const directProbeEnv = isCliHealthProbe && process.env.ORGIAST_HEALTH_PROBE_CYCLE == null
  ? { ...process.env, ORGIAST_HEALTH_PROBE_CYCLE: '1' } : process.env;
const healthMeta = () => usageCategory({ category: 'health_probe', caller: 'codex-do' });
const takeHealthSlot = () => enforceDailyCap({ home, category: 'health_probe', meta: healthMeta(), ledger: path.join(stateDir, 'executor-usage.jsonl') });
if (isCliHealthProbe) {
  const cached = process.env.ORGIAST_HEALTH_PROBE_CYCLE !== '1' && cachedProbe(stateDir, healthCandidate);
  if (cached) { console.log(cached.result.output); process.exit(0); }
}
function storeHealthSuccess(candidate, result) {
  if (result?.status !== 0 || !/^(?:PONG|OK)[.!]?$/im.test(String(result.output || '').trim())) return;
  try { rememberProbe(stateDir, candidate, { status: 0, output: result.output, outputChars: result.outputChars }); }
  catch (error) { console.error(`[probe-cache] ${error.message}`); }
}
if (irreversible) {
  console.error('[codex-do] irreversible: 外部送信を含むため再試行・フォールバックを無効化（1回だけ実行）');
}

// 保留判定: 上限中・無人枠超過なら Codex を起動せず deferred(終了コード 75)で返す。失敗ではない。
function recordDeferred(gate) {
  try {
    const ledger = path.join(home, '.claude', 'executor-usage.jsonl');
    fs.mkdirSync(path.dirname(ledger), { recursive: true });
    // 代替バックエンドを試した後に全滅した場合も記録する
    let fallbackSkipped;
    if (noFallback) {
      fallbackSkipped = 'no_fallback_flag';
    } else if (gate.reason === 'all_backends_failed') {
      fallbackSkipped = 'all_backends_failed';
    } else {
      fallbackSkipped = resolveFallbackBackends(home, { taskKind, cwd }).length === 0 ? 'no_backends' : undefined;
    }
    fs.appendFileSync(ledger, `${JSON.stringify({ t: new Date().toISOString(), ...usageCategory({ category: codexCategory(taskKind, instruction), caller: 'codex-do' }), provider: 'codex', model: `codex-cli/${selectedLane.slug || 'default'}`, status: 'deferred', reason: gate.reason, retryAt: gate.retryAt, executionOrigin: origin, kind: taskKind, launched: false, cwd, ...(fallbackSkipped ? { fallbackSkipped } : {}) })}\n`, 'utf8');
  } catch {}
}
function stopProtectedCheapLane() {
  const gate = { reason: 'protected_file_cheap_lane', retryAt: Date.now() + 3600000 };
  recordDeferred(gate);
  console.error('[codex-do] 保留: protected_file_cheap_lane（保護ファイルを安いレーンへ渡しません）');
  console.log(JSON.stringify(deferredPayload(gate, { origin, kind: taskKind })));
  process.exit(EX_TEMPFAIL);
}
// WSL 側の Codex ログインが Windows 側と別アカウントなら揃える（揃えたら古いアカウントの上限待ちも消す）。
// テスト（NODE_TEST_CONTEXT）と明示無効化（CODEX_DO_NO_AUTH_SYNC=1）では実機の WSL に触らない。
if (useCodex && !forceNative && !process.env.NODE_TEST_CONTEXT && process.env.CODEX_DO_NO_AUTH_SYNC !== '1') {
  try {
    syncWslCodexAuth({ clearCooldown: () => fs.rmSync(claudeFile(home, 'codex-cooldown.json'), { force: true }), log: m => console.error(m) });
  } catch (e) { console.error(`[codex-do] WSL の Codex ログイン照合に失敗（続行）: ${e.message}`); }
}
let cooldownRecheck = false;
if (useCodex) {
  const gate = decideCodexGate({ home });
  cooldownRecheck = gate.recheck === true;
  // 全ての deferred 理由（codex_cooldown / usage_limit 等）で、
  // --no-fallback が無ければ既定で代替バックエンドへ回す。終了コード75は代替が全滅した時だけ。
  if (gate.deferred && !noFallback && resolveFallbackBackends(home, { taskKind, cwd }).length > 0) {
    if (mentionsProtectedFile(instruction)) stopProtectedCheapLane();
    cooldownSkipCodex = true;
    skipCodexReason = gate.reason;
    launchUnavailable = true;
    const retryAt = new Date(gate.retryAt).toLocaleString();
    console.error(`[codex-do] ${skipCodexReason}（${retryAt} まで）のため codex を起動せず代替バックエンドへ回します`);
  } else if (gate.deferred) {
    recordDeferred(gate);
    console.error(`[codex-do] 保留: ${gate.reason}（${new Date(gate.retryAt).toLocaleString()} 以降に再試行）`);
    console.log(JSON.stringify(deferredPayload(gate, { origin, kind: taskKind })));
    process.exit(EX_TEMPFAIL);
  }
}

// 実行前の作業ツリーを控える。未コミット差分が常時あるリポでは diff が空にならず、
// 下の「空diffなら書き込めていない」判定が一度も発火しないため（2026-09-03 実害）。
const treeSnapshot = () => snapshotWorkingTree(cwd);
const treeBefore = treeSnapshot();
shrinkSnapshots = snapshotShrinkGuardFiles(instruction, { cwd, home });
let porcelainBefore = '';
try {
  const porcelainResult = spawnSync('git', ['-C', cwd, 'status', '--porcelain'], { windowsHide: true, encoding: 'utf8' });
  if (porcelainResult.status === 0) porcelainBefore = (porcelainResult.stdout || '');
} catch {}
// kind=verify/investigate/classify/summarize は読み取り専用の依頼なので、文面に「修正」等が
// 入っていても編集を要求していない。文面だけで判定すると「〜を修正したか検証して」が wantedEdit に
// なり、空diff→codex の不要な astra 昇格→gemini fallback まで走って failure として台帳に残る
// (2026-10-19 実測: fallback の直近3件中2件が kind:verify の空diff)。kind を優先する。
const wantedEdit = executionPolicy.requireTreeChanges && wantsEdit(taskKind, instruction, review);
const started = Date.now();
let mockIndex = 0;
const cheapFirst = executionPolicy.cheapFirstAllowed && useCodex && isCheapFirstEnabled({ kind: taskKind, instruction, review, env: process.env });
if (cheapFirst) {
  if (mentionsProtectedFile(instruction)) stopProtectedCheapLane();
  console.error('[codex-do] cheap-first: 安いAIを先に実行します（Codex は失敗時のみ）');
} else if (executionPolicy.cheapFirstAllowed && useCodex && taskKind === 'implement'
  && !review && !/lane:\s*codex/i.test(String(instruction || ''))
  && String(process.env.CODEX_DO_CHEAP_FIRST ?? '') !== '0'
  && detectCheapFirstUnsuitable(instruction)) {
  console.error('[codex-do] cheap-first: 指示がデザイン/PR着地/ルール文のため Codex 本体で実行します');
}


function execute(command, commandArgs, options = {}) {
  if (command === process.execPath && commandArgs.some(arg => /(?:^|[\\/])(?:llm-ask|codex-do|cheap-code)\.mjs$/.test(arg))) {
    options = { ...options, env: { ...process.env, ...options.env, ORGIAST_CALLER: 'codex-do.mjs' } };
  }
  if (process.env.CODEX_DO_MOCK_RESULTS) {
    try {
      const mocks = JSON.parse(process.env.CODEX_DO_MOCK_RESULTS);
      const mock = mocks[mockIndex++];
      if (!mock) throw new Error('CODEX_DO_MOCK_RESULTS exhausted');
      for (const [file, content] of Object.entries(mock.writeFiles || {})) {
        fs.writeFileSync(path.isAbsolute(file) ? file : path.join(options.cwd || cwd, file), content, 'utf8');
      }
      // real:true は mock を使わず実プロセスを起動する（偽 CLI で実行ループ自体を検証するテスト用）。
      if (mock && !mock.real) {
        if (mock.output) process.stdout.write(mock.output);
        if (mock.stderr) process.stderr.write(mock.stderr);
        return Promise.resolve({
          status: mock.status !== undefined ? mock.status : 0,
          output: mock.output || '',
          stderr: mock.stderr || '',
          outputChars: (mock.output || '').length,
          timedOut: mock.timedOut || false,
          aborted: null,
          error: mock.error || null
        });
      }
    } catch (e) {
      throw e;
    }
  }
  return new Promise((resolve) => {
    let outputChars = 0, output = '', stderr = '', stderrProgressChars = 0, timedOut = false, abortedReason = null;
    const callStarted = Date.now();
    const callTimeoutSeconds = Number.isFinite(options.timeoutSecs) && options.timeoutSecs > 0
      ? options.timeoutSecs
      : timeoutSeconds;
    const spawnOptions = { ...options };
    delete spawnOptions.timeoutSecs;
    delete spawnOptions.abortPolicyStall;
    delete spawnOptions.firstOutputTimeoutSecs;
    delete spawnOptions.abortOnBillingFailure;
    delete spawnOptions.wslDistro;
    // stdio を全て pipe にして TTY を渡さない。TTY 付きで起動すると codex が端末入力を
    // 待ったまま眠り続ける(2026-08-26 に 1日00:57 hang した実害)。
    const child = spawn(command, commandArgs, { ...spawnOptions, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let settled = false, forceTimer = null;
    const settle = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer); clearTimeout(forceTimer); clearTimeout(firstOutputTimer); clearInterval(stallTimer);
      resolve(value);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      // 予算が停滞判定の閾値秒（300秒）以下だと、締切タイマーが周期判定より先に発火し続け、
      // ポリシー拒否で停滞した試行が outcome=timeout として記録される（2026-11-02 実測: gemini-cli 301秒/予算300秒 out0）。
      // 締切到達時点で経過秒は予算に達しているので、秒数条件だけ外して拒否回数・出力字数で同じ判定を行う。
      if (!abortedReason
        && options.abortPolicyStall === true
        && process.env.CODEX_DO_POLICY_STALL_ABORT !== '0'
        && shouldAbortPolicyStall({ elapsedSecs: callTimeoutSeconds, outputChars, stderr, minElapsedSecs: 0 })) {
        abortedReason = 'policy_stall';
      }
      console.error(`\n⏱ ${command} が ${callTimeoutSeconds} 秒で応答を終えなかったので停止しました。--timeout で延長できます`);
      // 猶予タイマーは kill より先に張る。kill が同期で固まっても（旧実装の taskkill は最大10秒）
      // 猶予の起点を締切時刻に固定し、打ち切りが予算+猶予を超えないようにする（2026-11-04 修正）。
      // 親が先に終わって孫が pipe を握ったままだと taskkill /T の木から外れ 'close' が来ない
      // (2026-10-28 実測: 予算600秒の gemini-cli 試行が 1044 秒)。猶予後は close を待たず打ち切る。
      forceTimer = setTimeout(() => {
        for (const stream of [child.stdin, child.stdout, child.stderr]) { try { stream?.destroy(); } catch { /* 既に閉じている */ } }
        settle({ status: 124, outputChars, output, stderr, timedOut, aborted: abortedReason });
      }, timeoutKillGraceMs(process.env));
      // forceTimer は unref しない。kill 後に孫が pipe を握ったままだと
      // 'close' が発火せず、unref されたタイマーはイベントループに参照が無いと
      // 発火しない（2026-12-15〜22 実測: WSL codex の主経路が timeoutSecs+10〜55秒）。
      // ref されたタイマーは常に発火し、予算+猶予内で打ち切る。
      killProcessTree(child, { wslDistro: options.wslDistro });
    }, callTimeoutSeconds * 1000);
    // timer は unref しない。子プロセスのイベントリスナーだけではループを生かせないことがある
    // （2026-12-15〜22 実測: WSL codex の主経路が timeoutSecs+10〜55秒）。timer が ref されていれば
    // 常に発火し、settle() で clearTimeout されるため正常終了時の滞留は発生しない。
    // 拒否が閾値秒より前に出尽くして以後 stderr が静かになる停滞（2026-10-23 実測: gemini が拒否3回後に
    // 無音で600秒）は chunk 到着時の判定では再評価されないため、周期タイマーでも同じ判定を回す。
    const checkPolicyStall = () => {
      if (abortedReason
        || options.abortPolicyStall !== true
        || process.env.CODEX_DO_POLICY_STALL_ABORT === '0'
        || !shouldAbortPolicyStall({
          elapsedSecs: (Date.now() - callStarted) / 1000,
          outputChars,
          stderr,
          minElapsedSecs: policyStallMinElapsedSecs(process.env)
        })) return;
      abortedReason = 'policy_stall';
      console.error(`
[codex-do] ${command} はポリシー拒否が続き、出力 ${outputChars} 文字のまま停滞したため停止します`);
      killProcessTree(child, { wslDistro: options.wslDistro });
    };
    const stallTimer = setInterval(checkPolicyStall, policyStallCheckMs(process.env));
    stallTimer.unref?.();
    const abortChild = (reason) => {
      abortedReason = reason;
      if (!forceTimer) {
        forceTimer = setTimeout(() => {
          for (const stream of [child.stdin, child.stdout, child.stderr]) { try { stream?.destroy(); } catch {} }
          settle({ status: 3, outputChars, output, stderr, timedOut: false, aborted: abortedReason });
        }, timeoutKillGraceMs(process.env));
        // forceTimer は unref しない。主経路の timeout と同じ理由（2026-12-15〜22 実測）。
      }
      killProcessTree(child, { wslDistro: options.wslDistro });
    };
    const firstOutputTimeoutSecs = Number(options.firstOutputTimeoutSecs);
    const firstOutputTimer = Number.isFinite(firstOutputTimeoutSecs) && firstOutputTimeoutSecs > 0
      ? setTimeout(() => {
          if (!shouldAbortFirstOutputStall({ elapsedSecs: firstOutputTimeoutSecs, outputChars, stderrChars: stderrProgressChars, timeoutSecs: firstOutputTimeoutSecs })) return;
          console.error(`\n[codex-do] ${command} は ${firstOutputTimeoutSecs} 秒間、出力が無いため停止します`);
          abortChild('first_output_stall');
        }, firstOutputTimeoutSecs * 1000)
      : null;
    firstOutputTimer?.unref?.();
    const abortBillingIfNeeded = () => {
      if (abortedReason || options.abortOnBillingFailure !== true || !isBackendBillingFailure(output, stderr)) return;
      console.error(`\n[codex-do] ${command} の課金停止応答を検出したため待たずに停止します`);
      abortChild('billing');
    };
    child.stdout.on('data', (chunk) => {
      outputChars += chunk.length; output += chunk.toString(); process.stdout.write(chunk);
      clearTimeout(firstOutputTimer);
      // stdout の生成本文で誤判定しないため abortBillingIfNeeded は呼ばない
    });
    child.stderr.on('data', (chunk) => {
      const chunkStr = chunk.toString();
      stderr += chunkStr;
      process.stderr.write(chunk);
      const progress = isProgressStderrChars(chunkStr);
      if (progress > 0) {
        stderrProgressChars += progress;
        clearTimeout(firstOutputTimer);
      }
      checkPolicyStall();
      abortBillingIfNeeded();
    });
    child.on('error', (error) => settle({ status: null, error, outputChars, output, stderr, timedOut, aborted: abortedReason }));
    child.on('close', (status) => settle({ status: timedOut ? 124 : status, outputChars, output, stderr, timedOut, aborted: abortedReason }));
    // 指示は stdin で渡し、必ず閉じる。閉じないと codex が
    // "Reading additional input from stdin..." のまま永久に待つ。
    const textToSend = options.promptText ?? prompt;
    child.stdin.end(textToSend);
  });
}

const probeProviderForBackend = backend => backend.provider || (backend.kind === 'gemini' ? 'gemini' : backend.name?.startsWith('openrouter') ? 'openrouter' : backend.name || backend.kind);
async function executeHealthAwareBackend(backend, command, commandArgs, options) {
  if (codexCategory(taskKind, instruction) !== 'health_probe') return execute(command, commandArgs, options);
  const provider = probeProviderForBackend(backend), file = path.join(home, '.claude', 'health-probe-budget.json');
  const code = reportProbeDecision(decideProbe({ provider, file }), { provider, home });
  if (code !== null) process.exit(code);
  try { await takeHealthSlot(); }
  catch (error) { console.error(error.message); process.exit(error.exitCode || EX_TEMPFAIL); }
  const result = await execute(command, commandArgs, options);
  recordProbeResult({ provider, file, ok: result.status === 0, text: result.output, error: result.stderr || result.output });
  return result;
}
function propagateChildProbe(result) {
  if (codexCategory(taskKind, instruction) === 'health_probe' && /\[probe-shared\]|\[probe-budget\]/.test(result.stderr || '')) process.exit(result.status ?? 1);
  return result;
}

// cheap-code バックエンド: 指示は argv で渡さず一時ファイル経由(§1.17 argv経由の指示破壊防止)。
// shell も通さない(node の引数配列をそのまま渡す)。
async function executeCheapCode(backend, backendTimeout) {
  const promptFile = path.join(os.tmpdir(), `orgiast-codex-fallback-${process.pid}-${Date.now()}.md`);
  fs.writeFileSync(promptFile, prompt, 'utf8');
  try {
    const cheapCode = path.join(path.dirname(fileURLToPath(import.meta.url)), 'cheap-code.mjs');
    const childResult = await execute(process.execPath, [cheapCode, '--provider', backend.provider, '--prompt-file', promptFile, '--cwd', cwd], {
      cwd,
      ...(codexCategory(taskKind, instruction) === 'health_probe' ? { env: { ...process.env, ORGIAST_LLM_CATEGORY: 'health_probe' } } : {}),
      timeoutSecs: backendTimeout,
      ...(backend.provider === 'deepseek' ? {
        firstOutputTimeoutSecs: deepseekFirstOutputTimeoutSecs(process.env),
        abortOnBillingFailure: true,
      } : {}),
    });
    return propagateChildProbe(childResult);
  } finally {
    try { fs.rmSync(promptFile, { force: true }); } catch {}
  }
}

let result;
let executorName = 'codex';
let fallbackBackend = null;
let lastBackend = null;
let fallbackChain = [];

let escalated = false;
// 失敗の理由を台帳へ残す。これが無いと、fallback 行はバックエンドの stderr(YOLO mode is enabled…
// などの情報行)だけが stderrTail に残り、delegation-health は「全滅」の原因を stderrTail から
// 特定できない(2026-10-19 実測: fallback 3件の stderrTail は全て無害な情報行だった)。
let ledgerReason = '';
function recordUsage(result, modelName, seconds, provider = 'codex', attempts = 1, chain = null, reasonOverride = '') {
  try {
    const ledger = path.join(home, '.claude', 'executor-usage.jsonl');
    fs.mkdirSync(path.dirname(ledger), { recursive: true });
    const row = buildUsageRow({
      result, model: modelName, seconds, provider, attempts, chain,
      timeoutSecs: timeoutSeconds, lane: selectedLane.reason, escalated,
      promptChars: prompt.length, promptText: instruction, origin, kind: taskKind, cwd,
      reason: reasonOverride || ledgerReason
    });
    fs.appendFileSync(ledger, `${JSON.stringify(row)}\n`, 'utf8');
  } catch {}
}
// investigate / classify / summarize は Codex を使わず llm-ask へ回す。
// T3 Code: cheap(Mistral 5)は mistral を先頭に、neon(Gemini)は gemini を先頭に試す。
async function runLlmAsk({ preferredProviders } = {}) {
  const llmAsk = path.join(path.dirname(fileURLToPath(import.meta.url)), 'llm-ask.mjs');
  const category = codexCategory(taskKind, instruction);
  const chain = [];
  let last = null;
  const providers = preferredProviders || ['gemini', 'deepseek', 'groq'];
  for (const provider of providers) {
    const attemptStarted = Date.now();
    const extraArgs = [];
    // T3 Code: cheap は Mistral モデルを明示、neon は Gemini 2.5 Pro を明示
    if (provider === 'mistral') extraArgs.push('--model', 'mistralai/mistral-medium-3-5');
    if (provider === 'gemini' && selectedLane.slug === NEON) extraArgs.push('--model', 'gemini-2.5-pro');
    console.log(`[codex-do] kind=${taskKind} → llm-ask provider=${provider}${extraArgs.length ? ` model=${extraArgs[1]}` : ''}`);
    const res = await execute(process.execPath, [llmAsk, '--provider', provider, ...extraArgs, '--category', category, '--no-fallback', instruction], { cwd, timeoutSecs: Math.min(timeoutSeconds, 600) });
    propagateChildProbe(res);
    last = res;
    if (res.status === EX_TEMPFAIL && /daily-cap/.test(res.stderr || '')) return { result: res, provider, chain };
    const ok = res.status === 0 && String(res.output || '').trim().length > 0;
    chain.push({ backend: provider, status: res.status ?? null, out: Math.ceil((res.outputChars || 0) / 4), secs: Number(((Date.now() - attemptStarted) / 1000).toFixed(3)), outcome: ok ? 'ok' : 'failed' });
    if (ok) return { result: res, provider, chain };
    if (irreversible) break;
  }
  return { result: last || { status: 1, outputChars: 0, output: '', stderr: '' }, provider: null, chain };
}
if (!useCodex) {
  const llmAskWarning = '[codex-do] 注意: llm-ask 経路のためコマンドは実行していません。出力中の「実行結果」は検証されていません';
  const started2 = Date.now();
  const halt = isCursorUsageHalted(home, process.env);
  if (shouldPreferCursorAgent({ kind: taskKind, instruction, env: process.env, halt })) {
    const cursorFirst = await tryCursorDefaultFirst();
    if (cursorFirst?.succeeded) {
      recordUsage(cursorFirst.result, `cursor-agent/${cursorFirst.lastBackend?.model || 'cursor-agent'}`, (Date.now() - started2) / 1000, 'fallback', 1, cursorFirst.chainResult);
      console.log(`[codex-do] executor=cursor-agent kind=${taskKind}`);
      process.exit(cursorFirst.result.status ?? 0);
    }
    if (cursorFirst?.chainResult?.length) console.error('[codex-do] cursor-agent が既定担当として失敗したため llm-ask へ控えます');
  }
  console.log(llmAskWarning);
  // T3 Code: cheap は mistral 優先、neon は gemini 優先、他は既存順(gemini→deepseek→groq)
  const t3Providers = selectedLane.slug === MISTRAL
    ? ['mistral', 'gemini', 'deepseek', 'groq']
    : selectedLane.slug === NEON
      ? ['gemini', 'deepseek', 'groq']
      : undefined;
  const routed = await runLlmAsk({ preferredProviders: t3Providers });
  const routedStatus = irreversible ? (routed.result.status ?? 1) : (routed.provider ? 0 : (routed.result.status || 1));
  recordUsage({ ...routed.result, status: routedStatus }, `llm-ask/${routed.provider || 'none'}`, (Date.now() - started2) / 1000, 'llm-ask', routed.chain.length, routed.chain);
  if (!routed.provider) console.error(`[codex-do] llm-ask(${(t3Providers || ['gemini', 'deepseek', 'groq']).join('/')})がすべて失敗しました。Codex が必要な作業なら --kind implement を付けて再実行してください`);
  console.log(`[codex-do] executor=llm-ask${routed.provider ? `:${routed.provider}` : ''} kind=${taskKind}`);
  console.log(llmAskWarning);
  process.exit(routedStatus);
}

async function executeCursorAgent(backend, { timeoutSecs, promptText, cwd: runCwd = cwd, probeOnly = false } = {}) {
  const cmd = backend.command || 'cursor-agent';
  const run = probeOnly ? execute : (command, args, options) => executeHealthAwareBackend(backend, command, args, options);
  return run(cmd, buildCursorAgentArgs({ workspace: runCwd }), {
    cwd: runCwd,
    env: cursorAgentChildEnv(home, process.env),
    shell: process.platform === 'win32',
    timeoutSecs,
    promptText: probeOnly ? GEMINI_CWD_GUARD + promptText : guardedPrompt,
  });
}

async function tryCheapFirstFallback() {
  if (!cheapFirst) return null;
  const resolvedBackends = resolveFallbackBackends(home, { taskKind, cwd });
  const cooling = coolingBackendNames(home);
  const history = readFallbackBackendHistory(home);
  // 2026-11-29: cheap-first は「安いAIを先に試す」最適化であって必須ではない。
  // 冷却中の backend が1件も使えなければ諦めて Codex に回す（keepAtLeastOne=false）。
  const backends = deprioritizeUnreliableBackends(deprioritizeRecentFailures(skipCoolingBackends(resolvedBackends, cooling, { keepNames: ['cursor-agent'], keepAtLeastOne: false }), history), history);
  if (backends.length === 0) return { succeeded: false, result: null, chainResult: [], lastBackend: null };
  const chainResult = [];
  let lastBackend = null, lastResult = null, cheapSucceeded = false;
  const chainStarted = Date.now();
  let chainExcessPenalty = 0; // 予算超過した試行の過剰秒を累積し、後続の予算を削る
  for (const [bi, backend] of backends.entries()) {
    if (shouldSkipFallbackBackendAfterTimeout(backend.name, chainResult)) {
      console.error(`[codex-do] cheap-first: ${backend.name} は同じ upstream の timeout 済み候補があるためスキップします`);
      continue;
    }
    const isLast = bi === backends.length - 1;
    const bt = effectiveBackendTimeoutSecs(backend.name, {
      chainBudget: chainBackendBudgetSecs(timeoutSeconds, (Date.now() - chainStarted) / 1000 + chainExcessPenalty, process.env, { backendName: backend.name, kind: taskKind }),
      cooling: cooling.has(backend.name), isLastBackend: isLast, kind: taskKind,
    });
    if (bt <= 0) break;
    if (backend.kind === 'gemini' && !reserveGeminiLaunch(home, { cwd })) continue;
    const as = Date.now();
    const backendTreeBefore = treeSnapshot();
    lastBackend = backend;
    console.log(`[codex-do] cheap-first: ${backend.name} model=${backend.model}`);
    const res = backend.kind === 'gemini'
      ? await executeHealthAwareBackend(backend, 'gemini', buildGeminiArgs({ model: backend.model, policyFile: prepareGeminiWorkerPolicy(home) }), { cwd, env: buildGeminiEnv(process.env, backend.apiKey), shell: process.platform === 'win32', timeoutSecs: bt, abortPolicyStall: true, promptText: guardedPrompt })
      : backend.kind === 'cheap-code'
        ? await executeCheapCode(backend, bt)
        : backend.kind === 'cursor-agent'
          ? await executeCursorAgent(backend, { timeoutSecs: bt })
          : await executeHealthAwareBackend(backend, 'qwen', buildQwenArgs({ timeoutSecs: bt, model: backend.model }), {
            cwd,
            env: buildQwenEnv(process.env, backend.apiKey, { model: backend.model, baseUrl: backend.baseUrl }),
            shell: process.platform === 'win32',
            timeoutSecs: bt,
            firstOutputTimeoutSecs: deepseekFirstOutputTimeoutSecs(process.env),
            abortOnBillingFailure: true,
          });
    lastResult = res;
    if (res.status === null) res.status = 1;
    const cliMissing = isBackendCliMissing(res.output, `${res.stderr || ''}\n${res.error?.message || ''}`);
    const billingFailure = isBackendBillingFailure(res.output, res.stderr);
    if (backend.name === 'gemini-cli' && billingFailure) rememberProviderBillingFailure(home, 'gemini');
    if ((backend.name === 'deepseek' || backend.name === 'cheap-code:deepseek') && billingFailure) rememberProviderBillingFailure(home, 'openrouter');
    const exhausted = isBackendExhausted(res.output, res.stderr) || (backend.kind === 'cheap-code' && res.status === 3);
    const laneIncompatible = isLaneIncompatible(res.output, res.stderr, res.status);
    const dec = shouldAdvanceToNextBackend({ timedOut: res.timedOut === true, status: res.status, exhausted, cliMissing, aborted: Boolean(res.aborted), laneIncompatible });
    const diffNow = dec.outcome === 'ok' && (backend.name === 'openrouter-free' || backend.name === 'openrouter-code')
      ? spawnSync('git', ['-C', cwd, 'diff', '--stat'], { windowsHide: true, encoding: 'utf8' })
      : null;
    const quality = diffNow ? assessFallbackQuality({ backendName: backend.name, taskKind, diffText: diffNow.stdout, output: res.output, cwd }) : '';
    const invalid = dec.outcome === 'ok' ? (quality || cheapFirstFailureReason({
      kind: taskKind, result: res, treeChanged: backendTreeBefore.trim() !== treeSnapshot().trim(), irreversible,
    })) : '';
    const outcome = quality ? 'quality_fail' : (invalid || dec.outcome);
    if (outcome === 'incompatible') {
      rememberBackendPermanentlyBroken(home, backend.name, 'unrecognized_model');
      console.error(`[codex-do] cheap-first: ${backend.name} はモデル非対応 (incompatible) のため次の安いレーンへ移ります`);
    }
    if (invalid) {
      res.status = 1;
      console.error('[codex-do] cheap-first: ' + backend.name + ' failed validation (' + invalid + ')');
      if (quality) recordFallbackBackendOutcome(home, { backend: backend.name, outcome: 'quality_fail' });
    }
    chainResult.push({ backend: backend.name, model: backend.model, status: res.status ?? null, timedOut: res.timedOut === true, out: Math.ceil((res.outputChars || 0) / 4), outChars: res.outputChars || 0, secs: Number(((Date.now() - as) / 1000).toFixed(3)), budgetSecs: bt, stderrTail: String(res.stderr || '').replace(/\s+/g, ' ').trim().slice(-200), outcome });
    // 予算超過試行の過剰秒を累積し、後続の chain 予算を削る（delegation-health:timeout_waste_exceeds_cap）。
    // probe_timeout（冷却中の短縮予算での timeout）は excess と数えない（設計上短い探り予算が timeout するのは予定どおり）。
    if (outcome === 'timeout' || chainResult.at(-1).outcome === 'timeout') {
      const cx = chainUnitExcess(chainResult.at(-1));
      if (cx.exceeds) {
        const excessMsg = cx.excessSecs > 60
          ? `%（${Math.round(cx.excessSecs)}秒超過）`.replace('）', '） — chainExcessPenalty=' + chainExcessPenalty + '+' + Math.round(cx.excessSecs))
          : '';
        if (cx.excessSecs > 0) {
          chainExcessPenalty += cx.excessSecs;
          console.error(`[codex-do] cheap-first: ${backend.name} は予算 ${bt}秒 を超えて ${Math.round(cx.excessSecs)}秒 超過したため、後続の予算を ${chainExcessPenalty.toFixed(1)}秒 削ります${excessMsg}`);
        }
      }
    }
    const toRecord = fallbackOutcomeToRecord(outcome, { cooling: cooling.has(backend.name), budgetSecs: bt, normalSecs: backendSpecificTimeoutSecs(backend.name, process.env, { kind: taskKind }) });
    if (outcome === 'timeout' && !toRecord) { chainResult.at(-1).outcome = 'probe_timeout'; console.error(`[codex-do] cheap-first: ${backend.name} は冷却中の短縮予算(${bt}秒)で timeout。本番失敗としては記録しません`); }
    if (dec.advance) { if (toRecord) recordFallbackBackendOutcome(home, { backend: backend.name, outcome: toRecord }); continue; }
    if (invalid) continue;
    if (outcome === 'ok') cheapSucceeded = true;
    if (toRecord) recordFallbackBackendOutcome(home, { backend: backend.name, outcome: toRecord });
    break;
  }
  try { applyCandidateHealth(home); } catch {}
  return { succeeded: cheapSucceeded, result: lastResult || { status: 1, outputChars: 0, output: '', stderr: '' }, chainResult, lastBackend };
}

async function tryCursorDefaultFirst() {
  const halt = isCursorUsageHalted(home, process.env);
  if (!shouldPreferCursorAgent({ kind: taskKind, instruction, env: process.env, halt })) return null;
  const resolvedBackends = resolveFallbackBackends(home, { taskKind, cwd, instruction, env: process.env });
  const backend = resolvedBackends.find((b) => b.name === 'cursor-agent');
  if (!backend) return null;
  const bt = effectiveBackendTimeoutSecs('cursor-agent', {
    chainBudget: timeoutSeconds,
    cooling: false,
    isLastBackend: false,
    kind: taskKind,
  });
  if (bt <= 0) return null;
  const as = Date.now();
  const backendTreeBefore = treeSnapshot();
  console.log(`[codex-do] cursor-default: cursor-agent を既定の担当として起動します（${bt}秒）`);
  const res = await executeCursorAgent(backend, { timeoutSecs: bt });
  if (res.status === null) res.status = 1;
  const invalid = res.timedOut || res.status !== 0
    ? ''
    : cheapFirstFailureReason({
      kind: taskKind, result: res, treeChanged: backendTreeBefore.trim() !== treeSnapshot().trim(), irreversible,
    });
  const outcome = res.timedOut ? 'timeout' : invalid ? invalid : (res.status === 0 ? 'ok' : `exit_${res.status}`);
  if (invalid) {
    res.status = 1;
    console.error('[codex-do] cursor-default: cursor-agent failed validation (' + invalid + ')');
  }
  const chainResult = [{
    backend: 'cursor-agent',
    model: backend.model,
    status: res.status ?? null,
    timedOut: res.timedOut === true,
    out: Math.ceil((res.outputChars || 0) / 4),
    outChars: res.outputChars || 0,
    secs: Number(((Date.now() - as) / 1000).toFixed(3)),
    budgetSecs: bt,
    outcome,
  }];
  recordFallbackBackendOutcome(home, { backend: 'cursor-agent', outcome: outcome === 'ok' ? 'ok' : (res.timedOut ? 'timeout' : 'error') });
  return { succeeded: outcome === 'ok', result: res, chainResult, lastBackend: backend };
}

const primaryLimitSecs = primaryTimeoutLimitSecs(timeoutSeconds, explicitTimeout);
let primaryLimitLogged = false;
async function launchCodex(codexArgs, primaryStarted = Date.now()) {
  let result;
  if (!primaryLimitLogged) {
    console.error(`[codex-do] 主経路の上限=${primaryLimitSecs}秒`);
    primaryLimitLogged = true;
  }

  const remainingTimeoutSecs = () => Math.min(
    remainingPrimaryBudgetSecs(timeoutSeconds, (Date.now() - primaryStarted) / 1000),
    primaryLimitSecs,
  );

  if (process.platform === 'win32' && !forceNative) {
    // 実機の distro 有無で分岐が変わると abort 経路のテストが非決定的になるため、
    // CODEX_DO_MOCK_RESULTS と同じ流儀でプローブ結果を注入できるようにする。
    // - 'absent': status 1 (WSL 無し)
    // - 'wsl1':   status 0, stdout は WSL1 の出力（bubblewrap 非対応）
    // - その他:   status 0, stdout は WSL2 の出力（正常動作想定）
    const fakeWslProbe = process.env.CODEX_DO_WSL_PROBE;
    const listed = fakeWslProbe === 'absent'
      ? { status: 1, stdout: '' }
      : fakeWslProbe === 'wsl1'
        ? { status: 0, stdout: '  NAME      STATE           VERSION\n* Ubuntu    Stopped         1\n' }
        : fakeWslProbe
          ? { status: 0, stdout: '  NAME      STATE           VERSION\n* Ubuntu    Running         2\n' }
          : spawnSync('wsl', ['-l', '-v'], { windowsHide: true, encoding: 'utf16le', timeout: WSL_PROBE_TIMEOUT_MS });
    const parsed = listed.status === 0 ? parseWslDistros(listed.stdout) : { all: [], wsl2: [] };
    const distros = parsed.wsl2; // WSL2 のみ起動候補にする(WSL1 は bubblewrap 非対応)
    const distro = distros.find((x) => x.toLowerCase() === 'ubuntu') || distros[0];
    const wsl1Only = !distro && parsed.all.length > 0;
    let usable = false;
    // WSL が無くてもネイティブ Windows codex が起動できるなら、codex レーンをそこで成立させる。
    // 2026-10-12 実測(codex-cli 0.162.1): `-s danger-full-access` なら実ファイルが保存される。
    // 既定で有効化し、「WSL 不在 → launch_failed → 毎日 codex_lane_unavailable 再起票」を止める。
    // テストで実機の native codex 有無に依存しないよう、CODEX_DO_WSL_PROBE と同じ流儀で注入できる。
    const nativeProbe = process.env.CODEX_DO_NATIVE_PROBE;
    const nativeOk = nativeProbe === 'absent' ? false : nativeProbe === 'present' ? true : nativeCodexAvailable();
    const nativeUsable = nativeOk;
    let failureReason = wsl1Only
      ? `WSL2 のディストリがありません（${parsed.all.join(', ')} は WSL1 で bubblewrap 非対応）`
      : 'WSL ディストリが見つかりませんでした';
    let finalStep = wslCodexLaunchPlan({ distroFound: Boolean(distro), codexPresent: false, versionOk: false, installAttempted: false, retried: false, nativeAvailable: nativeUsable, requireWsl });
    if (distro) {
      const versionProbe = () => {
        const probe = spawnSync('wsl', ['-d', distro, '--', 'codex', '--version'], { windowsHide: true, encoding: 'utf8', timeout: WSL_PROBE_TIMEOUT_MS });
        return { ok: probe.status === 0, stderr: (probe.stderr || '').toString().trim().slice(0, 300) };
      };
      const present = spawnSync('wsl', ['-d', distro, '--', 'sh', '-lc', 'command -v codex >/dev/null 2>&1'], { windowsHide: true, timeout: WSL_PROBE_TIMEOUT_MS }).status === 0;
      const first = versionProbe();
      usable = first.ok;
      failureReason = present ? `WSL ${distro} の codex 起動確認に失敗しました` : `WSL ${distro} に codex が見つかりませんでした`;
      const step = wslCodexLaunchPlan({ distroFound: true, codexPresent: present, versionOk: first.ok, installAttempted: false, retried: false, nativeAvailable: nativeUsable, requireWsl });
      finalStep = step;
      if (step === 'retry') {
        console.error(`WSL ${distro} には codex が在りますが起動確認が失敗しました。一過性の可能性があるため再試行します${first.stderr ? ` (${first.stderr})` : ''}`);
        usable = versionProbe().ok;
        if (!usable) finalStep = wslCodexLaunchPlan({ distroFound: true, codexPresent: true, versionOk: false, installAttempted: false, retried: true, nativeAvailable: nativeUsable, requireWsl });
        if (!usable) console.error(`WSL ${distro} の codex は再試行でも起動確認できませんでした。在るのに失敗しているため npm 再インストールはしません`);
      } else if (step === 'install') {
        console.error(`WSL ${distro} に codex が見つからないため自動インストールを試します`);
        const installed = spawnSync('wsl', ['-d', distro, '--', 'npm', 'i', '-g', '@openai/codex'], { windowsHide: true, stdio: 'inherit', timeout: 120000 });
        if (installed.status === 0) usable = versionProbe().ok;
        else console.error(`WSL ${distro} への codex 自動インストールが失敗しました(exit ${installed.status})。WSL 内に手動で導入してください`);
        if (!usable) finalStep = wslCodexLaunchPlan({ distroFound: true, codexPresent: false, versionOk: false, installAttempted: true, retried: false, nativeAvailable: nativeUsable, requireWsl });
      }
    }
    if (usable) {
      const gitFile = path.join(cwd, '.git');
      try {
        if (fs.statSync(gitFile).isFile() && needsWorktreeRepair(fs.readFileSync(gitFile, 'utf8'))) {
          const repaired = spawnSync('git', ['-C', cwd, '-c', 'worktree.useRelativePaths=true', 'worktree', 'repair'], { windowsHide: true, encoding: 'utf8' });
          if (repaired.status === 0) console.error('⚠️ Windows 絶対パスの gitdir は WSL 側 codex が解決できないため相対パスへ直しました');
          else console.error(`⚠️ Windows 絶対パスの gitdir を相対パスへ修復できませんでした（処理は続行します）: ${(repaired.stderr || repaired.error?.message || `exit ${repaired.status}`).trim()}`);
        }
      } catch (error) {
        if (error?.code !== 'ENOENT') console.error(`⚠️ worktree の gitdir 確認に失敗しました（処理は続行します）: ${error?.message ?? error}`);
      }
      recordLaneMode('wsl', review ? 'read-only' : 'workspace-write');
      result = await execute('wsl', wslCodexArgs({ distro, cwd, codexArgs, inGitRepo: isInsideGitRepo(cwd) }), { timeoutSecs: remainingTimeoutSecs(), wslDistro: distro });
    }
    else {
      if (finalStep !== 'native') console.error(`🚨 ${failureReason}`);
      if (finalStep !== 'native') {
        // 台帳には必ず1行残す。ここで記録せずに exit すると無音故障になる（2026-09-16 診断）。
        // ただし process.exit すると codex-do 本来のフォールバック連鎖に到達せず、WSL の無い PC では
        // 委譲が必ず死ぬ（2026-09-19 実測: この PC は `wsl -l -q` が空）。--no-fallback の明示がある
        // ときだけ従来どおり中断し、それ以外は起動失敗を結果として返してフォールバックへ渡す。
        if (noFallback) {
          console.error('🚨 WSL の codex 経路が使えず、ネイティブ Windows codex も起動できないため中断しました（--no-fallback 指定）。WSL を整備するか、`npm i -g @openai/codex` でネイティブ版を入れてください。');
          recordUsage({ outputChars: 0, status: 3, stderr: failureReason, timedOut: false, launched: false }, `codex-cli/${selectedLane.slug || 'default'}`, 0, 'codex', 0);
          process.exit(3);
        }
        launchUnavailable = true;
        return { status: 3, outputChars: 0, output: '', stderr: failureReason, timedOut: false, launched: false };
      }
      if (wsl1Only) {
        console.error('codex: WSL1 (bubblewrap 非対応) のため Windows ネイティブ(danger-full-access)で実行します');
      } else {
        console.error('codex: WSL ディストリ不在のため Windows ネイティブ(danger-full-access)で実行します');
      }
      recordLaneMode('native', nativeSandboxMode({ review }));
      const native = resolveNativeCodex();
      const nativeArgs = applyNativeSandbox(codexArgs, { review });
      if (!isInsideGitRepo(cwd)) nativeArgs.splice(-1, 0, '--skip-git-repo-check');
      result = await execute(native.command, [...native.prefixArgs, ...nativeArgs], { cwd, timeoutSecs: remainingTimeoutSecs() });
    }
  } else {
    if (process.platform === 'win32') console.error('⚠️ --force-native によりネイティブ Windows codex で実行します');
    recordLaneMode('native', process.platform === 'win32' ? nativeSandboxMode({ review }) : (review ? 'read-only' : 'workspace-write'));
    const native = resolveNativeCodex();
    const nativeArgs = process.platform === 'win32' ? applyNativeSandbox(codexArgs, { review }) : [...codexArgs];
    if (!isInsideGitRepo(cwd)) nativeArgs.splice(-1, 0, '--skip-git-repo-check');
    result = await execute(native.command, [...native.prefixArgs, ...nativeArgs], { cwd, timeoutSecs: remainingTimeoutSecs() });
  }

  return result;
}

// codex は WSL の名前解決失敗などで、セッションを作る前に 1〜9 秒で exit 1 / 出力ゼロで死ぬことがある
// (2026-09-14 実測・stderr に "failed to lookup address information")。同一プロンプトの再実行は
// 2 分後に成功していた実例があるため、即時失敗に限って 1 回だけ再試行する。
const FAST_FAIL_SECS = 60;
function isFastFail(result, elapsedSecs) {
  return result?.timedOut !== true && Number(result?.status) !== 0
    && (result?.outputChars || 0) === 0 && elapsedSecs < FAST_FAIL_SECS;
}

async function executeCodex() {
  if (cooldownSkipCodex) {
    return { status: 3, outputChars: 0, output: '', stderr: skipCodexReason || 'codex_cooldown', timedOut: false, launched: false };
  }
  const codexArgs = buildCodexExecArgs({ ...selectedLane, review });
  let result = null, attempts = 0, seconds = 0;
  const primaryStarted = Date.now();
  for (let attempt = 1; attempt <= executionPolicy.maxAttempts; attempt++) {
    const attemptStarted = Date.now();
    logCodex();
    const probeFile = path.join(home, '.claude', 'health-probe-budget.json');
    if (healthCall) {
      const code = reportProbeDecision(decideProbe({ provider: 'codex', file: probeFile, env: directProbeEnv }), { provider: 'codex', home });
      if (code !== null) process.exit(code);
      try { await takeHealthSlot(); }
      catch (error) { console.error(error.message); process.exit(error.exitCode || EX_TEMPFAIL); }
    }
    result = await launchCodex(codexArgs, primaryStarted);
    if (healthCall && result.launched !== false) recordProbeResult({ provider: 'codex', ok: result.status === 0, text: result.output, error: result.stderr || result.output, file: probeFile });
    const elapsed = (Date.now() - attemptStarted) / 1000;
    seconds += elapsed;
    attempts = attempt;
    // A probe is one measurement; record it before any later caller shares the result.
    if (healthCall) break;
    if (!executionPolicy.allowModelRetry) break;
    // そもそも起動できていない(launched:false)なら再試行しても結果は変わらない。
    if (result?.launched === false) break;
    // 認証失敗は再試行しても直らない。出力ゼロの再試行を省いてフォールバックへ回す。
    if (isCodexAuthFailure(result, prompt)) {
      authFailed = true;
      const tail = String(result?.stderr || result?.output || '').replace(/\s+/g, ' ').trim().slice(-200);
      console.error(`[codex-do] Codex の認証に失敗しました（未ログイン）。再試行せず代替バックエンドへ回します${tail ? `: ${tail}` : ''}`);
      break;
    }
    if (!isFastFail(result, elapsed)) break;
    const tail = String(result?.stderr || '').replace(/\s+/g, ' ').trim().slice(-200);
    if (attempt === 1) console.error(`[codex-do] codex が ${elapsed.toFixed(1)} 秒で出力ゼロ(exit ${result.status})のため 1 回だけ再試行します${tail ? `: ${tail}` : ''}`);
  }
  // Codex CLI が編集・テストまで進めた後、final 応答だけを書かず exit 1 になることがある。
  // out=0 だけでは「何も実行されなかった」と区別できないため、作業証跡を台帳へ残す。
  const completedWorkWithoutFinal = result?.timedOut !== true && Number(result?.status) !== 0
    && (result?.outputChars || 0) === 0 && seconds >= FAST_FAIL_SECS
    && (treeBefore.trim() !== treeSnapshot().trim() || Boolean(verifyExternalWork({
      output: `${result?.output || ''}\n${result?.stderr || ''}`, cwd, started,
      status: result?.status, timedOut: result?.timedOut,
    })));
  if (isCliHealthProbe) storeHealthSuccess(healthCandidate, result);
  recordUsage(result, `codex-cli/${selectedLane.slug || 'default'}`, seconds, 'codex', attempts, null,
    completedWorkWithoutFinal ? 'work_completed_no_final' : '');
  return result;
}

const workEvidence = new WeakMap();
function hasExternalWork(result) {
  if (!workEvidence.has(result)) workEvidence.set(result, verifyExternalWork({
    output: `${result.output || ''}\n${result.stderr || ''}`, cwd, started,
    status: result.status, timedOut: result.timedOut,
  }));
  return Boolean(workEvidence.get(result));
}
const failureReason = (result, resultOutput = '', instructionText = '') => {
  if (result.timedOut) return 'timedOut';
  if (result.status !== 0) return `exit_${result.status}`;
  if (wantedEdit && treeBefore.trim() === treeSnapshot().trim() && !hasExternalWork(result)) {
    // 指示文に中止条件があり、Codex がそれに従って意図的に中止した場合は成功扱い。
    // フォールバックさせると禁止事項を破る代替AIに渡るリスクがある（PR #2510）。
    if (isIntentionalAbort(resultOutput || result.output || '', instructionText)) return '';
    return 'empty_diff';
  }
  return '';
};
let quotaCheck;
let quotaResetUntil = 0;
let escalationFailed = false;
let astraRetreated = false;
let cheapFirstFallbackDone = false;
const preferCursorDefault = shouldPreferCursorAgent({
  kind: taskKind,
  instruction,
  env: process.env,
  halt: isCursorUsageHalted(home, process.env),
});
if (!cheapFirst && preferCursorDefault) {
  const cursorFirst = await tryCursorDefaultFirst();
  if (cursorFirst?.succeeded) {
    const secs2 = (Date.now() - started) / 1000;
    result = cursorFirst.result;
    executorName = 'fallback';
    fallbackBackend = cursorFirst.lastBackend;
    lastBackend = cursorFirst.lastBackend;
    fallbackChain = cursorFirst.chainResult;
    recordUsage(result, `${cursorFirst.lastBackend?.name ?? 'cursor-agent'}/${cursorFirst.lastBackend?.model ?? 'cursor-agent'}`, secs2, 'fallback', 1, cursorFirst.chainResult);
    quotaCheck = { matched: false };
    cheapFirstFallbackDone = true;
    console.error('[codex-do] cursor-default: 既定の担当が成功したため Codex は起動しません');
  } else if (cursorFirst?.chainResult?.length) {
    fallbackChain = cursorFirst.chainResult;
    fallbackBackend = cursorFirst.lastBackend || null;
    lastBackend = cursorFirst.lastBackend || null;
    console.error('[codex-do] cursor-default: cursor-agent が失敗したため従来の経路へ進みます');
  }
}
if (cheapFirst) {
  const cheapResult = await tryCheapFirstFallback();
  // 2026-11-30(018 実害): 候補が1件も無い（全部が冷却スキップ）場合は「cheap-first 実行済み」にしない。
  // true のままだと keepAtLeastOne=true と生存 probe を備えた通常のフォールバック経路へ到達できず、
  // Codex も冷却中だと1件も実装しないまま exit 3 で終わる。
  const cheapFirstRanAnyBackend = (cheapResult?.chainResult?.length || 0) > 0;
  cheapFirstFallbackDone = cheapFirstRanAnyBackend;
  if (cheapResult?.succeeded) {
    const secs2 = (Date.now() - started) / 1000;
    result = cheapResult.result;
    executorName = 'fallback';
    fallbackBackend = cheapResult.lastBackend;
    lastBackend = cheapResult.lastBackend;
    fallbackChain = cheapResult.chainResult;
    recordUsage(result, `${cheapResult.lastBackend?.name ?? 'unknown'}/${cheapResult.lastBackend?.model ?? 'unknown'}`, secs2, 'fallback', 1, cheapResult.chainResult);
    quotaCheck = { matched: false };
    console.error('[codex-do] cheap-first: 代替 AI が成功したため Codex は起動しません');
  } else {
    fallbackChain = cheapResult?.chainResult || [];
    fallbackBackend = cheapResult?.lastBackend || null;
    lastBackend = cheapResult?.lastBackend || null;
    console.error(cheapFirstRanAnyBackend
      ? '[codex-do] cheap-first: 代替 AI が全て失敗したため Codex を起動します'
      : '[codex-do] cheap-first: 冷却中で候補が0件のため、生存確認つきの通常フォールバック経路へ進みます');
  }
}
while (!(cheapFirstFallbackDone && executorName === 'fallback')) {
  result = await executeCodex();
  quotaCheck = detectQuotaLimit(result?.output, result?.stderr, result?.status, prompt);
  if (clearCooldownAfterRecheck({ home, recheck: cooldownRecheck, result, quotaMatched: quotaCheck.matched })) cooldownRecheck = false;
  if (executionPolicy.allowModelRetry && quotaCheck.matched && selectedLane.slug === ASTRA && !astraRetreated) {
    const resetUntil = parseCodexResetUntil(`${result.output || ''}\n${result.stderr || ''}`);
    try { writeCodexCooldown(resetUntil, 'codex-astra', 'usage_limit'); } catch {}
    try {
      fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
      fs.appendFileSync(path.join(home, '.claude', 'codex-limit-history.jsonl'), `${JSON.stringify({ t: new Date().toISOString(), model: ASTRA, pattern: quotaCheck.pattern })}\n`, 'utf8');
    } catch {}
    console.log('[codex-do] astra usage limit → sol へ退避');
    astraRetreated = true;
    selectedLane = { slug: SOL, effort, reason: 'astra_usage_limit' };
    continue;
  }
  const failure = failureReason(result, result?.output, prompt);
  if (executionPolicy.allowModelRetry && !quotaCheck.matched && failure && !launchUnavailable && !authFailed && selectedLane.slug === SOL && lane === 'auto' && !model && !noEscalate && !escalated && !astraRetreated && providerCooldownMs('codex-astra') === 0) {
    console.log(`[codex-do] sol 失敗 → astra へ昇格 (理由: ${failure})`);
    escalated = true;
    selectedLane = { slug: ASTRA, effort: 'high', reason: `escalated:${failure}` };
    continue;
  }
  escalationFailed = escalated && Boolean(failure);
  if (escalationFailed && result.status === 0) result.status = 1;
  break;
}
if (quotaCheck.matched && selectedLane.slug !== ASTRA) {
  // Sol/既定モデルの上限: 次回以降の起動を保留にするため codex-cooldown.json を書く。
  // 本文に上限メッセージ(You've hit your usage limit)がある時だけ。解析できなければ24時間後だが、
  // writeCodexCooldownFile が 5 時間を上限に丸める(週次リセット等の遠い until でレーンが無音で死ぬのを防ぐ)。
  const limitText = normalizeQuotes(`${result?.output || ''}\n${result?.stderr || ''}`);
  if (isUsageLimitText(limitText)) {
    try { writeCodexCooldownFile(claudeFile(home, 'codex-cooldown.json'), parseUsageLimitUntil(limitText)); } catch {}
  }
}
// フォールバック前と最終検査で復元を再試行し、同じ警告は一度だけ出す。
const shrinkWarnings = new Set();
function checkShrinkGuard() {
  let firstRestoreReason;
  for (const item of restoreShrunkFiles(shrinkSnapshots, { allowShrink })) {
    if (item.skipped) {
      const warning = `shrink_guard_skipped: ${item.file} (${item.skipped}: ${item.code})`;
      if (!shrinkWarnings.has(warning)) console.error(`[codex-do] ${warning}`);
      shrinkWarnings.add(warning);
      continue;
    }
    const reason = `shrink_guard_restored: ${item.file} ${item.beforeLines}→${item.afterLines} 行`;
    console.error(`[codex-do] ${reason}`);
    firstRestoreReason ??= reason;
  }
  return firstRestoreReason;
}

// Codex 本体が縮小した直後に失敗・上限扱いになった場合も、フォールバックへ渡す前に復元する。
// 最終検査まで待つと安いレーンが壊れた内容を引き継いで再編集してしまう。
if (checkShrinkGuard()) {
  result.status = 1;
  noFallback = true;
}
const fallbackReason = cooldownSkipCodex ? 'Codex usage limit クールダウン中'
  : authFailed ? 'Codex 未ログイン(認証失敗)'
  : launchUnavailable ? 'WSL 経路が無く codex を起動できない'
  : quotaCheck.matched ? 'Codex usage limit を検出' : 'Astra 昇格後も失敗';
if (!irreversible && (quotaCheck.matched || escalationFailed || launchUnavailable || authFailed)) {
  if (quotaCheck.matched) {
    quotaResetUntil = parseCodexResetUntil(`${result?.output || ''}\n${result?.stderr || ''}`);
    try { writeCodexCooldown(quotaResetUntil); } catch {}
  }
  if (noFallback) {
    if (quotaCheck.matched) console.error(`[codex-do] Codex usage limit detected: ${quotaCheck.pattern} at index ${quotaCheck.index}. Context: "${quotaCheck.snippet}"`);
    console.error(`[codex-do] --no-fallback is specified. Fallback skipped.`);
    if (result.status === 0 || result.status === null) {
      result.status = 1;
    }
  } else if (cheapFirstFallbackDone) {
    console.error('[codex-do] cheap-first で代替 AI は既に実行済みです（Codex も失敗）。台帳は cheap-first の chain が残っています');
  } else {
    if (mentionsProtectedFile(instruction)) stopProtectedCheapLane();
    executorName = 'fallback';
    if (launchUnavailable && !cooldownSkipCodex) console.error('[codex-do] WSL の codex 経路が使えないため、代替バックエンドで実行します（WSL を整備するか、承知の上で native を使うなら --allow-native）');
    console.log(`[codex-do] executor=fallback (理由: ${fallbackReason})`);
    if (quotaCheck.matched) console.error(`[codex-do] Codex usage limit detected: ${quotaCheck.pattern} at index ${quotaCheck.index}. Context: "${quotaCheck.snippet}"`);
    console.error(`[codex-do] Falling back to an agentic CLI...`);

    const resolvedBackends = resolveFallbackBackends(home, { taskKind, cwd });
    const cooling = coolingBackendNames(home);
    const history = readFallbackBackendHistory(home);
    const backends = deprioritizeUnreliableBackends(deprioritizeRecentFailures(skipCoolingBackends(resolvedBackends, cooling, { keepNames: ['cursor-agent'] }), history), history);
    if (backends.length === 0) {
      console.error('GEMINI_API_KEY、OPENROUTER_API_KEY、ZAI_API_KEY が無いためフォールバックを実行できません');
      result.status = 1;
    } else {
      // 冷却中 backend の生存確認。指示「OK とだけ返答。ファイルを変更しない」を 45 秒で実行する。
      // probeDir(os.tmpdir()配下)が常に使われるため、ping 中の AI が本番リポジトリを読んだり触ったりしない。
      async function probeBackendAlive(backend, options) {
        const candidate = { provider: backend.name, model: backend.model || 'default' };
        const cached = process.env.ORGIAST_HEALTH_PROBE_CYCLE !== '1' && cachedProbe(stateDir, candidate);
        if (cached) return cached.result;
        const provider = probeProviderForBackend(backend);
        const file = path.join(stateDir, 'health-probe-budget.json');
        if (backend.kind === 'cheap-code') {
          const result = await runBackendProbe(backend, options);
          if (result.status === 75 && /\[probe-budget\]|daily-cap/.test(result.stderr || '')) process.exit(75);
          if (!/\[probe-shared\]/.test(result.stderr || '')) storeHealthSuccess(candidate, result);
          return result;
        }
        const decision = decideProbe({ provider, file, env: { ...process.env, ORGIAST_HEALTH_PROBE_CYCLE: '1' } });
        const code = reportProbeDecision(decision, { provider, home });
        if (code !== null) return { status: code, stderr: '[probe-budget]', launched: false };
        try { await takeHealthSlot(); }
        catch (error) { return { status: error.exitCode || EX_TEMPFAIL, stderr: error.message }; }
        const began = Date.now();
        const result = await runBackendProbe(backend, options);
        storeHealthSuccess(candidate, result);
        recordProbeResult({ provider, file, ok: result.status === 0, text: result.output, error: result.stderr || result.output });
        if (backend.kind !== 'cheap-code') {
          const row = { ...healthMeta(), t: new Date().toISOString(), ...candidate,
            status: executorExitStatus(result), secs: (Date.now() - began) / 1000 };
          try { fs.appendFileSync(path.join(stateDir, 'executor-usage.jsonl'), JSON.stringify(row) + '\n'); }
          catch (error) { console.error(`[usage] ${error.message}`); }
        }
        return result;
      }
      async function runBackendProbe(backend, { timeoutSecs = 45, promptText } = {}) {
        const pingPrompt = promptText || 'OK とだけ返答。ファイルを変更しない';
        const probeDir = path.join(os.tmpdir(), `codex-probe-${process.pid}-${Date.now()}`);
        fs.mkdirSync(probeDir, { recursive: true });
        try {
          if (backend.kind === 'gemini') {
            return await execute('gemini', buildGeminiArgs({ model: backend.model }), {
              cwd: probeDir,
              env: buildGeminiEnv(process.env, backend.apiKey),
              shell: process.platform === 'win32',
              timeoutSecs,
              promptText: pingPrompt,
            });
          }
          if (backend.kind === 'cursor-agent') {
            return await executeCursorAgent(backend, { timeoutSecs, promptText: pingPrompt, cwd: probeDir, probeOnly: true });
          }
          if (backend.kind === 'cheap-code') {
            const promptFile = path.join(os.tmpdir(), `orgiast-probe-${process.pid}-${Date.now()}.md`);
            try {
              fs.writeFileSync(promptFile, pingPrompt, 'utf8');
              const cheapCode = path.join(path.dirname(fileURLToPath(import.meta.url)), 'cheap-code.mjs');
              return await execute(process.execPath, [cheapCode, '--provider', backend.provider, '--prompt-file', promptFile, '--cwd', probeDir], { cwd: probeDir, timeoutSecs, promptText: pingPrompt, env: { ...process.env, ORGIAST_LLM_CATEGORY: 'health_probe' } });
            } finally {
              try { fs.rmSync(promptFile, { force: true }); } catch {}
            }
          }
          return await execute('qwen', buildQwenArgs({ timeoutSecs, model: backend.model }), {
            cwd: probeDir,
            env: buildQwenEnv(process.env, backend.apiKey, { model: backend.model, baseUrl: backend.baseUrl }),
            shell: process.platform === 'win32',
            timeoutSecs,
            promptText: pingPrompt,
          });
        } finally {
          try { fs.rmSync(probeDir, { recursive: true, force: true }); } catch {}
        }
      }
      const chainStarted = Date.now();
      fallbackChain = [];
      let chainExcessPenalty = 0; // 予算超過試行の過剰秒を累積
      for (const [backendIndex, backend] of backends.entries()) {
        if (shouldSkipFallbackBackendAfterTimeout(backend.name, fallbackChain)) {
          console.error(`[codex-do] backend=${backend.name} は同じ upstream の timeout 済み候補があるためスキップします`);
          continue;
        }
        const isCooling = cooling.has(backend.name);
        const isLast = backendIndex === backends.length - 1;
        // 冷却中（かつ末尾以外）の backend は本番実行前に短い生存確認を行う。
        // 確認に成功したら冷却扱いを外して通常予算で実行する。
        let effectiveCooling = isCooling;
        if (isCooling && !isLast) {
          // 一時ディレクトリでのプローブも依頼元 cwd の起動枠を消費する。
          if (backend.kind === 'gemini' && !reserveGeminiLaunch(home, { cwd })) continue;
          console.log(`[codex-do] backend=${backend.name} の信号確認中...`);
          const probeAttemptStarted = Date.now();
          const probeResult = await probeBackendAlive(backend);
          if (probeResult.status !== 0) {
            const probeSecs = Number(((Date.now() - probeAttemptStarted) / 1000).toFixed(3));
            console.error(`[codex-do] backend=${backend.name} の信号確認に失敗したためスキップ`);
            fallbackChain.push({
              backend: backend.name,
              model: backend.model,
              status: probeResult.status ?? null,
              timedOut: probeResult.timedOut === true,
              out: Math.ceil((probeResult.outputChars || 0) / 4),
              outChars: probeResult.outputChars || 0,
              secs: probeSecs,
              budgetSecs: 45,
              stderrTail: String(probeResult.stderr || '').replace(/\s+/g, ' ').trim().slice(-200),
              outcome: 'probe_failed',
            });
            continue;
          }
          console.error(`[codex-do] backend=${backend.name} の信号確認成功 → 冷却解除、通常予算で実行`);
          // プローブ成功は本番試行ではないので recordFallbackBackendOutcome に記録しない。
          effectiveCooling = false;
        }
        // 全冷却で戻されたチェーンも末尾には通常予算を残す（1件だけの場合も同じ）。
        const backendTimeout = effectiveBackendTimeoutSecs(backend.name, {
          chainBudget: chainBackendBudgetSecs(timeoutSeconds, (Date.now() - chainStarted) / 1000 + chainExcessPenalty, process.env, { backendName: backend.name, kind: taskKind }),
          cooling: effectiveCooling,
          isLastBackend: isLast,
          kind: taskKind
        });
        if (backendTimeout <= 0) {
          console.error(`[codex-do] フォールバック全体の時間枠(${timeoutSeconds}秒)を使い切ったため、残りのバックエンドは実行しません`);
          break;
        }
        if (backend.kind === 'gemini' && !reserveGeminiLaunch(home, { cwd })) continue;
        const attemptStarted = Date.now();
        lastBackend = backend;
        console.log(`[codex-do] fallback backend=${backend.name} model=${backend.model}`);
        result = backend.kind === 'gemini'
          ? await executeHealthAwareBackend(backend, 'gemini', buildGeminiArgs({ model: backend.model, policyFile: prepareGeminiWorkerPolicy(home) }), {
              cwd,
              env: buildGeminiEnv(process.env, backend.apiKey),
              shell: process.platform === 'win32',
              timeoutSecs: backendTimeout,
              abortPolicyStall: true,
              promptText: guardedPrompt
            })
          : backend.kind === 'cheap-code'
            ? await executeCheapCode(backend, backendTimeout)
            : backend.kind === 'cursor-agent'
              ? await executeCursorAgent(backend, { timeoutSecs: backendTimeout })
              : await executeHealthAwareBackend(backend, 'qwen', buildQwenArgs({ timeoutSecs: backendTimeout, model: backend.model }), {
                cwd,
                env: buildQwenEnv(process.env, backend.apiKey, { model: backend.model, baseUrl: backend.baseUrl }),
                shell: process.platform === 'win32',
                timeoutSecs: backendTimeout,
                firstOutputTimeoutSecs: deepseekFirstOutputTimeoutSecs(process.env),
                abortOnBillingFailure: true,
              });
        const originalStatus = result.status;
        if (result.status === null) {
          console.error(`[codex-do] Failed to spawn ${backend.name} fallback:`, result.error);
          result.status = 1;
        }
        const spawnFailed = originalStatus === null;
        const cliMissing = isBackendCliMissing(result.output, `${result.stderr || ''}\n${result.error?.message || ''}`);
        const billingFailure = isBackendBillingFailure(result.output, result.stderr);
        if (backend.name === 'gemini-cli' && billingFailure) rememberProviderBillingFailure(home, 'gemini');
        if ((backend.name === 'deepseek' || backend.name === 'cheap-code:deepseek') && billingFailure) rememberProviderBillingFailure(home, 'openrouter');
        const exhausted = isBackendExhausted(result.output, result.stderr)
          || (backend.kind === 'cheap-code' && result.status === 3);
        const laneIncompatible = isLaneIncompatible(result.output, result.stderr, result.status);
        const decision = shouldAdvanceToNextBackend({ timedOut: result.timedOut === true, status: result.status, exhausted, cliMissing, aborted: Boolean(result.aborted), laneIncompatible });
        const outcome = decision.outcome;

        fallbackChain.push({
          backend: backend.name,
          model: backend.model,
          status: result.status ?? null,
          timedOut: result.timedOut === true,
          spawnFailed,
          out: Math.ceil((result.outputChars || 0) / 4),
          // stderrTail は末尾200字のため拒否回数が欠ける。打ち切り判定と同じ実測値（全 stderr の拒否回数・出力文字数）を残す。
          policyDenials: countPolicyDenials(result.stderr),
          outChars: result.outputChars || 0,
          secs: Number(((Date.now() - attemptStarted) / 1000).toFixed(3)),
          // この試行に実際に与えた予算。delegation-health の timeout 判定が
          // 「900 秒固定」ではなく与えた予算で判定できるようにする（2026-10-22）。
          budgetSecs: backendTimeout,
          stderrTail: String(result.stderr || '').replace(/\s+/g, ' ').trim().slice(-200),
          outcome
        });
        // 予算超過試行の過剰秒を累積し、後続の予算を削る
        if (outcome === 'timeout') {
          const cx = chainUnitExcess(fallbackChain.at(-1));
          if (cx.exceeds && cx.excessSecs > 0) {
            chainExcessPenalty += cx.excessSecs;
            console.error(`[codex-do] backend=${backend.name} は予算 ${backendTimeout}秒 を超えて ${Math.round(cx.excessSecs)}秒 超過したため、後続の予算を ${chainExcessPenalty.toFixed(1)}秒 削ります`);
          }
        }

        // ok も記録する。以前は失敗だけを追記していたため、timeout のあとに成功しても
        // 「最後の outcome」が timeout のままで6時間冷却が解けず、全 backend が冷却中になって
        // keepAtLeastOne が死んだ組み合わせを丸ごと復活させていた（2026-11-02 実測:
        // deepseek は 10:13:40 に 568秒で成功しているのに、その後の 12:23 も timeout 扱いで
        // 300秒+600秒を再試行）。成功を残せば冷却は実績どおり即座に解ける。
        if (outcome === 'blocked') {
          const blockedReason = result.aborted === 'policy_stall'
            ? 'ポリシー拒否で停滞している'
            : result.aborted === 'first_output_stall'
              ? '初回出力なしで停滞している'
              : result.aborted === 'billing'
                ? '課金停止応答を返した'
                : 'blocked になった';
          console.error(`[codex-do] backend=${backend.name} が${blockedReason}ため ${fallbackChain.at(-1).secs} 秒で打ち切って次へ`);
        } else if (outcome === 'timeout') {
          console.error(`[codex-do] backend=${backend.name} が ${backendTimeout} 秒でタイムアウトしたため次のバックエンドへ移ります`);
        } else if (outcome === 'cli_missing') {
          console.error(`[codex-do] backend=${backend.name} の CLI が見つからないため次のバックエンドへ移ります`);
        } else if (outcome === 'exhausted') {
          console.error(`[codex-do] backend=${backend.name} が上限/エラーで使えないため次へ`);
        } else if (outcome === 'incompatible') {
          rememberBackendPermanentlyBroken(home, backend.name, 'unrecognized_model');
          console.error(`[codex-do] backend=${backend.name} はモデル非対応 (incompatible) のため次のバックエンドへ移ります`);
        }
        if (decision.advance) {
          const toRecord = fallbackOutcomeToRecord(outcome);
          if (toRecord) recordFallbackBackendOutcome(home, { backend: backend.name, outcome: toRecord });
          continue;
        }
        // 実装系指示で終了コード 0 でも変更ファイルが 0 件の場合は「変更なし」として次のバックエンドへ進む
        // （2026-11-11 実測: openrouter-free が「実装完了」と答えて変更0件）。
        // 末尾のバックエンドではスキップせず、後続の shouldFlagEmptyFallbackDiff に任せる（既存テスト互換）。
        const treeUnchangedNow = wantedEdit && !result.timedOut && treeBefore.trim() === treeSnapshot().trim() && !hasExternalWork(result);
        if (!isLast && outcome === 'ok' && treeUnchangedNow) {
          const lastEntry = fallbackChain.at(-1);
          if (lastEntry) lastEntry.outcome = 'no_changes';
          // recordFallbackBackendOutcome は no_changes では記録しない（ok と偽らないため）。
          console.error(`[codex-do] backend=${backend.name} が終了コード 0 で終了しましたが変更ファイルが 0 件のため次のバックエンドへ移ります`);
          continue;
        }
        if (outcome === 'ok' && (backend.name === 'openrouter-free' || backend.name === 'openrouter-code')) {
          const diffNow = spawnSync('git', ['-C', cwd, 'diff', '--stat'], { windowsHide: true, encoding: 'utf8' });
          const quality = assessFallbackQuality({ backendName: backend.name, taskKind, diffText: diffNow.stdout, output: result.output, cwd });
          if (quality) {
            const lastEntry = fallbackChain.at(-1);
            if (lastEntry) lastEntry.outcome = 'quality_fail';
            recordFallbackBackendOutcome(home, { backend: backend.name, outcome: 'quality_fail' });
            console.error(`[codex-do] backend=${backend.name} の品質検証に失敗 (${quality}) したため次の候補へ移ります`);
            if (!isLast) continue;
            result.status = 1;
            break;
          }
        }
        if (outcome === 'ok' || outcome === 'timeout' || outcome === 'cli_missing' || outcome === 'blocked') recordFallbackBackendOutcome(home, { backend: backend.name, outcome });
        if (outcome === 'ok') {
          fallbackBackend = backend;
        }
        // 上限/エラー以外の失敗(実装エラー等)は次のバックエンドへ落とさず、この結果で止める。
        break;
      }
      try { applyCandidateHealth(home); } catch {}
      // 全バックエンドが no_changes で終わった場合、末尾の result が exit 0 のまま残るので
      // 非ゼロに矯正する（次の節で樹木不変＋wantedEdit の判定が走り result.status=1 になるが、
      // shouldAdvanceToNextBackend が status=0 で advance=false を返すとループがここまで来ない
      // ケースをカバーするため、確実に非ゼロにする）。
      if (wantedEdit && !fallbackBackend && treeBefore.trim() === treeSnapshot().trim() && !hasExternalWork(result)) {
        result.status = 1;
      }
    }
  }
}

const restoreReason = checkShrinkGuard();
if (restoreReason) {
  result.status = 1;
  ledgerReason = restoreReason;
}

// 実行後の作業ツリー（git diff HEAD ＋ 未追跡ファイル全行）を unified diff 文字列へ合成する。
// 未追跡ファイルは `--- /dev/null\n+++ b/<path>` の疑似 hunk として scanDiffForClaudeApi に渡す。
function collectWorktreeDiffForScan(cwd) {
  const tracked = spawnSync('git', ['-C', cwd, 'diff', 'HEAD'], { windowsHide: true, encoding: 'utf8' });
  const parts = [String(tracked.stdout || '')];
  const untracked = spawnSync('git', ['-C', cwd, 'ls-files', '--others', '--exclude-standard'], { windowsHide: true, encoding: 'utf8' });
  for (const file of String(untracked.stdout || '').split(/\r?\n/)) {
    if (!file.trim()) continue;
    let content = '';
    try { content = fs.readFileSync(path.join(cwd, file), 'utf8'); } catch { continue; }
    parts.push(`--- /dev/null\n+++ b/${file}\n${content.split(/\r?\n/).map(line => `+${line}`).join('\n')}`);
  }
  return parts.join('\n');
}

const secs = (Date.now() - started) / 1000;
const reportedFallbackBackend = fallbackBackend ?? lastBackend;
const diff = spawnSync('git', ['-C', cwd, 'diff', '--stat'], { windowsHide: true, encoding: 'utf8' });
if (diff.stdout) process.stdout.write(diff.stdout);
// 範囲外変更の検出と判定表示
let porcelainAfter = '';
try {
  const porcelainResult = spawnSync('git', ['-C', cwd, 'status', '--porcelain'], { windowsHide: true, encoding: 'utf8' });
  if (porcelainResult.status === 0) porcelainAfter = (porcelainResult.stdout || '');
} catch {}
if (porcelainBefore || porcelainAfter) {
  const outsideChanges = detectOutsideScopeChanges(porcelainBefore, porcelainAfter, prompt);
  if (outsideChanges.length) {
    process.stderr.write(`[codex-do] 範囲外の変更: ${outsideChanges.join(', ')}\n`);
  } else {
    process.stderr.write('[codex-do] 範囲外の変更: なし\n');
  }
}
const lastLedgerStatus = (() => {
  try {
    const ledgerPath = path.join(home, '.claude', 'executor-usage.jsonl');
    const content = fs.readFileSync(ledgerPath, 'utf8').trim();
    const lines = content.split('\n').filter(Boolean);
    if (lines.length > 0) {
      const last = JSON.parse(lines[lines.length - 1]);
      return last.status || 'unknown';
    }
  } catch {}
  return 'unknown';
})();
const diffStatLines = (diff.stdout || '').trim().split('\n').filter(Boolean);
const numChangedFiles = diffStatLines.length > 0 ? diffStatLines.filter(l => /\|/.test(l)).length : 0;
process.stderr.write(`[codex-do] 判定: 台帳 status=${lastLedgerStatus} / 変更ファイル ${numChangedFiles} 件 / 終了コード ${result?.status ?? 'null'}（終了コードだけで成否を決めないこと）\n`);
// 読み取り専用の質問(説明して/調べて)では空diffが正常なので、指示自体が実装系のときだけ判定する。
// 「空か」ではなく「この実行で変わったか」を見る。
const treeUnchanged = treeBefore.trim() === treeSnapshot().trim() && !hasExternalWork(result);
if (executorName === 'codex') {
  if (wantedEdit && !result.timedOut && treeUnchanged && /実装|変更|修正|implemented|updated|modified/i.test(result.output || '')) {
    console.error('🚨 Codex は変更を書き込めていません（read-only サンドボックスの疑い）。WSL 経路で再実行してください');
    result.status = 1;
  }
}
// Gemini は引数を1つ取り違えるだけで使い方(ヘルプ)を出して exit 0 で終わる。
// DeepSeek / OpenRouter も含め、出力の中身を見ないと「1行も書かずに成功」を見逃す（2026-09-03 実測）。
if (shouldFlagEmptyFallbackDiff({ executorName, wantedEdit, timedOut: result.timedOut, diffText: diff.stdout, treeChanged: !treeUnchanged })) {
  const printedUsage = /^\s*(Usage|使い方)[:：]|--approval-mode\s+Set the approval mode/m.test(result.output || result.stderr || '');
  const fallbackName = reportedFallbackBackend?.name ?? 'unknown';
  ledgerReason = printedUsage && reportedFallbackBackend?.kind === 'gemini' ? 'fallback_usage_help' : 'empty_diff';
  console.error(reportedFallbackBackend?.kind === 'gemini' && printedUsage
    ? '🚨 Gemini が使い方(ヘルプ)を表示して終了しました＝指示が届いていません。引数の渡し方を確認してください'
    : `🚨 フォールバック(${fallbackName})は作業ツリーを1行も変更していません。指示が届いたか確認してください`);
  result.status = 1;
}
if (quotaCheck.matched && executorName === 'fallback' && result?.status !== 0) {
  try { writeCodexCooldown(quotaResetUntil, undefined, 'usage_limit_no_fallback'); } catch {}
}
if (executorName === 'fallback' && !cheapFirstFallbackDone) {
  recordUsage(result, `${reportedFallbackBackend?.name ?? 'unknown'}/${reportedFallbackBackend?.model ?? 'unknown'}`, secs, 'fallback', 1, fallbackChain);
}
// 代替バックエンドが全滅した場合、記録して deferred(75)で終了する。
if (cooldownSkipCodex && executorName === 'fallback' && result?.status !== 0 && !fallbackBackend) {
  const gateForDeferred = { reason: skipCodexReason, retryAt: Date.now() + 3600000 };
  recordDeferred({ reason: 'all_backends_failed', retryAt: Date.now() + 3600000 });
  console.error(`[codex-do] 代替バックエンドが全て失敗しました（${skipCodexReason}）。保留にします`);
  console.log(JSON.stringify(deferredPayload({ reason: skipCodexReason, retryAt: Date.now() + 3600000 }, { origin, kind: taskKind })));
  process.exit(EX_TEMPFAIL);
}

// 実行後スキャン: Codex / cheap-code が書いたコードにも Claude API 禁止を効かせる。
// app-llm-cost-gate は Claude Code の PreToolUse でしか動かないため、委譲先の出力をここで検査する。
// 違反があれば終了コード 3（deferred=75 はそのまま）。--review / --kind investigate / --dry-run では実行しない。
let gateBlocked = false;
if (!review && !dryRun && taskKind !== 'investigate' && isInsideGitRepo(cwd) && result) {
  try {
    const violations = scanDiffForClaudeApi(collectWorktreeDiffForScan(cwd));
    if (violations.length) {
      gateBlocked = true;
      console.error('[codex-do] ⛔ app-llm-cost-gate: アプリに Claude API の呼び出しが追加されました（ONBOARDING §2.8.0）。他AIに置き換えてください:');
      for (const violation of violations) console.error(`  ${violation.file}: ${violation.line}`);
    }
  } catch (error) {
    console.error(`[codex-do] app-llm-cost-gate スキャン失敗（続行）: ${error?.message ?? error}`);
  }
}
console.log(`[codex-do] executor=${executorName}${executorName === 'fallback' ? `:${reportedFallbackBackend?.name ?? 'unknown'} (理由: ${fallbackReason})` : ''}`);
process.exit(gateBlocked ? (result?.status === EX_TEMPFAIL ? EX_TEMPFAIL : 3) : (result?.status ?? 1));
}
