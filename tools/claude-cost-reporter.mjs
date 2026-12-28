// Claude Code ローカル利用トークンレポーター（list価格換算は相対指標として併記）。
//
// 何をするか: このPC上の ~/.claude/projects/**/*.jsonl (Claude Code のセッション記録) から
// トークン使用量とモデル名「だけ」を読み、利用量を集計して Discord に通知する。
//
// 何をしないか: 会話内容(message.content / thinking / tool_use 等)は一切読まない・送らない。
// 送信されるのは「PC識別情報・当月トークン量・モデル別内訳・list価格換算」という集計値のみ。
//
// 実行: node claude-cost-reporter.mjs           → 実際に Discord へ送信
//       node claude-cost-reporter.mjs --dry-run  → 送信内容を表示するだけ(送信しない)
//       node claude-cost-reporter.mjs --force    → 6時間ガードを無視して実行する(検証用)
//       node claude-cost-reporter.mjs --cached   → 前回出力を即時表示し、裏でキャッシュ更新
//       (キャッシュ更新は毎回・Discord への投稿は6時間ガード順守)
//
// 設定: ~/.claude/cost-reporter.env に以下を書く(このファイルは配布物に含めない、各PC個別設定):
//   DISCORD_COST_WEBHOOK=https://discord.com/api/webhooks/...
//   REPORTER_LABEL=任意のPC識別名(省略時はOSのホスト名)

import fs from 'node:fs';
import { parseEnvText } from './env-kv.mjs';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { backgroundSpawnOptions } from './lib/background-spawn.mjs';
import { fileURLToPath } from 'node:url';
import { machineIdentity, reportExtras } from './machine-identity.mjs';
import { resolveReporterLabel } from './reporter-label.mjs';
import { effectiveHooks, runtimeManifestPath } from './hook-dispatch-registry.mjs';
import { missingRequiredHooks } from './hook-selfcheck.mjs';
import { isEntry } from './is-entry.mjs';

process.env.ORDER_VIA_HOOK = '1';

const DRY_RUN = process.argv.includes('--dry-run');
const CACHED = process.argv.includes('--cached');
const REFRESH_CACHE = process.argv.includes('--refresh-cache');
// 6時間ガードを明示的に飛ばす(検証・手動実行用)。tool-adoption-check.mjs と同じ挙動。
const FORCE = process.argv.includes('--force');
const nativeHome = os.homedir(); const HOME = process.env.ORGIAST_HOME || process.env.USERPROFILE || process.cwd().match(/^(\/mnt\/[a-z]\/Users\/[^/]+)/i)?.[1] || nativeHome;
const OUTPUT_CACHE_FILE = path.join(HOME, '.claude', '.cost-reporter-output-cache.txt');
const REFRESH_LOCK_FILE = path.join(HOME, '.claude', '.cost-reporter-output-cache.lock');
const REFRESH_LOCK_MAX_AGE_MS = 10 * 60 * 1000;
// 表示の鮮度だけを判定する。Discord 投稿の GUARD_HOURS とは独立。
const OUTPUT_CACHE_MAX_AGE_MS = 6 * 60 * 60 * 1000;
const ERROR_LOG_FILE = path.join(HOME, '.claude', 'logs', 'cost-reporter-error.log');

function logError(error) {
  const line = `[${new Date().toISOString()}] ${error?.stack || String(error)}\n`;
  try {
    fs.mkdirSync(path.dirname(ERROR_LOG_FILE), { recursive: true });
    fs.appendFileSync(ERROR_LOG_FILE, line, 'utf8');
  } catch {
    process.stderr.write(line);
  }
}

function removeRefreshLock() {
  try { fs.unlinkSync(REFRESH_LOCK_FILE); } catch (error) {
    if (error.code !== 'ENOENT') logError(error);
  }
}

function readOutputCache() {
  let fd;
  try {
    fd = fs.openSync(OUTPUT_CACHE_FILE, 'r');
    const updatedAt = fs.fstatSync(fd).mtimeMs;
    const output = fs.readFileSync(fd, 'utf8');
    if (Date.now() - updatedAt < OUTPUT_CACHE_MAX_AGE_MS) return output;
    const date = new Date(updatedAt);
    const pad = (value) => String(value).padStart(2, '0');
    const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
    return `⚠️ この数値は ${stamp} 時点のキャッシュです（更新に失敗しています）\n${output}`;
  } catch { return null; } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

export function cacheRefreshArgs(file = fileURLToPath(import.meta.url)) {
  return [file, '--refresh-cache']; // --force を付けてはいけない（付けると 6時間ガードが無効になる）
}

function startCacheRefresh() {
  try {
    fs.mkdirSync(path.dirname(REFRESH_LOCK_FILE), { recursive: true });
    try {
      const age = Date.now() - fs.statSync(REFRESH_LOCK_FILE).mtimeMs;
      if (age < REFRESH_LOCK_MAX_AGE_MS) return false;
      fs.unlinkSync(REFRESH_LOCK_FILE);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    const lockFd = fs.openSync(REFRESH_LOCK_FILE, 'wx');
    fs.closeSync(lockFd);
  } catch (error) {
    if (error.code !== 'EEXIST') logError(error);
    return false;
  }

  let errorFd;
  try {
    fs.mkdirSync(path.dirname(ERROR_LOG_FILE), { recursive: true });
    errorFd = fs.openSync(ERROR_LOG_FILE, 'a');
    const child = spawn(process.execPath, cacheRefreshArgs(), {
      ...backgroundSpawnOptions(),
      stdio: ['ignore', 'ignore', errorFd],
      env: process.env,
    });
    child.once('error', (error) => {
      logError(error);
      removeRefreshLock();
    });
    child.unref();
    return true;
  } catch (error) {
    logError(error);
    removeRefreshLock();
    return false;
  } finally {
    if (errorFd !== undefined) fs.closeSync(errorFd);
  }
}

function captureStdoutToCache() {
  let output = '';
  const originalWrite = process.stdout.write;
  process.stdout.write = function cachedWrite(chunk, encoding, callback) {
    output += Buffer.isBuffer(chunk) ? chunk.toString(typeof encoding === 'string' ? encoding : undefined) : String(chunk);
    return originalWrite.call(process.stdout, chunk, encoding, callback);
  };
  return {
    save() {
      fs.mkdirSync(path.dirname(OUTPUT_CACHE_FILE), { recursive: true });
      fs.writeFileSync(OUTPUT_CACHE_FILE, output, 'utf8');
    },
    restore() { process.stdout.write = originalWrite; },
  };
}

const BOOTSTRAP_INTERVAL_MS = 24 * 60 * 60 * 1000;
export function bootstrapRequiredHooks({
  home = os.homedir(),
  repo = path.dirname(path.dirname(fileURLToPath(import.meta.url))),
  now = Date.now(),
  spawn = spawnSync,
  // stdout は呼び出し側が解釈する経路なので汚さない。観測点は stderr に統一する(selftest-guards)。
  log = console.error,
} = {}) {
  const stampFile = path.join(home, '.claude', '.hook-bootstrap-stamp');
  try {
    const lastRun = Number(fs.readFileSync(stampFile, 'utf8').trim());
    if (Number.isFinite(lastRun) && lastRun <= now && now - lastRun < BOOTSTRAP_INTERVAL_MS) return { repaired: false, skipped: 'daily-guard' };
  } catch {}

  let settings = {};
  try { settings = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'settings.json'), 'utf8').replace(/^\uFEFF/, '')); } catch {}
  let dispatchManifest;
  try { dispatchManifest = JSON.parse(fs.readFileSync(runtimeManifestPath(home), 'utf8')); } catch {}
  const missing = missingRequiredHooks({ hooks: effectiveHooks(settings, dispatchManifest) });
  try {
    fs.mkdirSync(path.dirname(stampFile), { recursive: true });
    fs.writeFileSync(stampFile, String(now));
  } catch {}
  if (!missing.length) return { repaired: false, missing };

  const result = spawn(process.execPath, [path.join(repo, 'tools', 'register-hooks.mjs'), '--hooks-only'], {
    encoding: 'utf8',
    timeout: 30_000,
    windowsHide: true,
    env: { ...process.env, ORGIAST_HOME: home, ORGIAST_REPO: repo },
  });
  if (result?.error) throw result.error;
  if (typeof result?.status === 'number' && result.status !== 0) throw new Error(`register-hooks exited ${result.status}`);
  log('🔧 必須hookが未登録だったため自動登録しました（次回セッションから有効）');
  return { repaired: true, missing };
}

export function runAfterBootstrap({ bootstrap, collect }) {
  try { bootstrap(); } catch {}
  return collect();
}

// --- 設定読み込み (~/.claude/cost-reporter.env) ---
function loadEnv() {
  try { return fs.readFileSync(path.join(HOME, '.claude', 'cost-reporter.env'), 'utf8'); } catch { return ''; }
}

// --- 料金表 (USD / 1M tokens)。2026-07時点の公開価格。新モデルが出たら追記する ---
export const PRICING = {
  'claude-haiku-4-5': { in: 1, out: 5, cacheWrite: 1.25, cacheRead: 0.1 },
  'claude-sonnet-4-6': { in: 3, out: 15, cacheWrite: 3.75, cacheRead: 0.3 },
  'claude-sonnet-5': { in: 3, out: 15, cacheWrite: 3.75, cacheRead: 0.3 },
  'claude-opus-4-7': { in: 5, out: 25, cacheWrite: 6.25, cacheRead: 0.5 },
  'claude-opus-4-8': { in: 5, out: 25, cacheWrite: 6.25, cacheRead: 0.5 },
  'claude-opus-5': { in: 5, out: 25, cacheWrite: 6.25, cacheRead: 0.5 },   // Opus5(GA・Opus4.8と同単価)
  'claude-fable-5': { in: 10, out: 50, cacheWrite: 12.5, cacheRead: 1.0 }, // §1.16禁止、検出したら警告
  // 2026-11-18 追加（claude.ai/pricing より）
  'claude-opus-5-5': { in: 4, out: 20, cacheWrite: 5, cacheRead: 0.2 },
  'claude-sonnet-5-5': { in: 2, out: 10, cacheWrite: 2.5, cacheRead: 0.1 },
};
export function priceOf(model) {
  if (PRICING[model]) return PRICING[model];
  // 日付サフィックス付きID(例: claude-haiku-4-5-20251001)は末尾-YYYYMMDDを剥がして再照合
  const stripped = String(model).replace(/-\d{8}$/, '');
  return PRICING[stripped] || null; // それでも未知ならコスト$0扱い(クラッシュさせない)、レポートに「未知」として出す
}

// --- ~/.claude/projects 配下の *.jsonl を再帰列挙 ---
function findTranscripts(root) {
  const out = [];
  function walk(dir) {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && e.name.endsWith('.jsonl')) out.push(p);
    }
  }
  walk(root);
  return out;
}

// --- 1ファイルを1行ずつ処理。usage/model/timestamp だけ抜き、contentは触らない ---
export function processFile(filePath, monthStart, byModel, unknownModels, cache) {
  let raw;
  try { raw = fs.readFileSync(filePath, 'utf-8'); } catch { return; }
  for (const line of raw.split('\n')) {
    if (!line || line.indexOf('"usage"') < 0) continue; // 早期スキップ(パース回数を減らす)
    let obj;
    try { obj = JSON.parse(line); } catch { continue; }
    if (obj.type !== 'assistant' || !obj.message || !obj.message.usage) continue;
    const ts = obj.timestamp;
    if (!ts || ts < monthStart) continue;
    const model = obj.message.model || 'unknown';
    const u = obj.message.usage;
    const price = priceOf(model);
    const inTok = u.input_tokens || 0;
    const outTok = u.output_tokens || 0;
    const cacheWriteTok = u.cache_creation_input_tokens || 0;
    const cacheReadTok = u.cache_read_input_tokens || 0;
    cache.base += inTok; cache.write += cacheWriteTok; cache.read += cacheReadTok;
    let cost = 0;
    if (price) {
      cost =
        (inTok / 1e6) * price.in +
        (outTok / 1e6) * price.out +
        (cacheWriteTok / 1e6) * price.cacheWrite +
        (cacheReadTok / 1e6) * price.cacheRead;
    } else {
      if (model !== '<synthetic>') unknownModels.add(model);
    }
    const usage = byModel[model] || { cost: 0, inTok: 0, outTok: 0 };
    usage.cost += cost;
    usage.inTok += inTok + cacheWriteTok + cacheReadTok;
    usage.outTok += outTok;
    byModel[model] = usage;
  }
}

const GUARD_HOURS = 6;
function statePath() { return path.join(HOME, '.claude', '.cost-reporter-state.json'); }
function shouldSkipByGuard() {
  try {
    const s = JSON.parse(fs.readFileSync(statePath(), 'utf-8'));
    if (s.lastRun && Date.now() - new Date(s.lastRun).getTime() < GUARD_HOURS * 3600 * 1000) return true;
  } catch { /* no state yet */ }
  return false;
}
function saveGuardState(fields = {}, { updateGuard = true } = {}) {
  let current = {};
  try { current = JSON.parse(fs.readFileSync(statePath(), 'utf-8')); } catch { /* no state yet */ }
  try { fs.writeFileSync(statePath(), JSON.stringify({ ...current, ...(updateGuard ? { lastRun: new Date().toISOString() } : {}), ...fields })); } catch { /* ignore */ }
}

// 6時間ガード中の挙動を決める純関数。
// 'post'       = 集計して Discord へ送る
// 'cache-only' = 集計して表示キャッシュだけ更新する（Discord へは送らない）
// 'skip'       = 何もせず「スキップ」だけ表示する（従来の素の実行）
export function postDecision({ dryRun = false, force = false, refreshCache = false, withinGuard = false } = {}) {
  if (dryRun || force || !withinGuard) return 'post';
  return refreshCache ? 'cache-only' : 'skip';
}

async function runCostReporter() {
  const envPath = path.join(HOME, '.claude', 'cost-reporter.env');
  const envText = loadEnv();
  const env = parseEnvText(envText);
  const webhook = env.DISCORD_COST_WEBHOOK;
  const hostname = os.hostname();
  const labelResolution = resolveReporterLabel({ envText, hostname });
  const { label } = labelResolution;
  if (labelResolution.nextEnvText !== envText) {
    try {
      fs.writeFileSync(envPath, labelResolution.nextEnvText, { encoding: 'utf8', mode: 0o600 });
      fs.chmodSync(envPath, 0o600);
    } catch { /* レポート送信は止めない */ }
  }
  const identity = machineIdentity();

  const decision = postDecision({ dryRun: DRY_RUN, force: FORCE, refreshCache: REFRESH_CACHE, withinGuard: shouldSkipByGuard() });
  if (decision === 'skip') {
    console.log(`前回実行から${GUARD_HOURS}時間未満のためスキップ`);
    return;
  }
  const willPost = decision === 'post';
  // 競合防止: 実際に投稿するときだけ即座に状態を書く(近接して複数回発火しても2回目以降はスキップされ重複投稿しない)
  if (!webhook && !DRY_RUN) {
    const message = 'DISCORD_COST_WEBHOOK が未設定です。~/.claude/cost-reporter.env を作成してください。';
    if (CACHED || REFRESH_CACHE) throw new Error(message);
    console.error(message);
    return;
  }

  if (!DRY_RUN && willPost) saveGuardState();

  const now = new Date();
  const monthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;

  const root = path.join(HOME, '.claude', 'projects');
  const files = findTranscripts(root);

  const byModel = {};
  const unknownModels = new Set();
  const cache = { base: 0, write: 0, read: 0 };
  for (const f of files) processFile(f, monthStart, byModel, unknownModels, cache);

  const total = Object.values(byModel).reduce((a, b) => a + b.cost, 0);
  const totalIn = Object.values(byModel).reduce((a, b) => a + b.inTok, 0);
  const totalOut = Object.values(byModel).reduce((a, b) => a + b.outTok, 0);
  const sorted = Object.entries(byModel).sort((a, b) => b[1].outTok - a[1].outTok);
  const fableUsed = sorted.some(([m]) => /fable/i.test(m));
  const opusOut = sorted.filter(([m]) => /opus/i.test(m)).reduce((a, [, v]) => a + v.outTok, 0);
  const opusRatio = totalOut ? opusOut / totalOut : 0;
  const reportState = {
    measuredAt: now.toISOString(),
    mtdUsd: total,
    topModels: sorted.map(([model, value]) => ({ model, outTok: value.outTok, usd: value.cost })),
    fable5Detected: fableUsed,
    opusRatio,
  };
  if (!DRY_RUN) saveGuardState(reportState, { updateGuard: willPost });

  let msg = `**💻 Claude Code ローカル利用トークン** — ${label}\n`;
  // 識別行はヘッダ直後に置く。本文は 1950 文字で切って送るため、末尾だとモデル一覧が長いPCで欠落する。
  msg += `🖥 hostname=${identity.hostname} / user=${identity.username} / git=${identity.gitEmail}\n`;
  {
    const extras = reportExtras(process.env.ORGIAST_HOME || os.homedir());
    msg += `🔑 Claude=${extras.claudeAccount || '未取得'} / host=${extras.hostname} / os=${extras.os}${extras.serial ? ` / serial=${extras.serial}` : ''}\n`;
  }
  if (labelResolution.reason === 'copied-from-other-host') msg += `⚠️ 設定ファイルが他PCからコピーされていたため、このPCの名前(${hostname})に自動修正しました\n`;
  msg += `対象: ${monthStart} 〜 現在\n`;
  msg += `MTD 出力トークン: **${(totalOut / 1e6).toFixed(1)}M** / 入力(cache込) **${(totalIn / 1e6).toFixed(1)}M**\n`;
  const cacheTarget = cache.read + cache.write + cache.base; const cacheRate = cacheTarget ? cache.read / cacheTarget : 0;
  const cacheIcon = cacheTarget > 1_000_000 ? (cacheRate < 0.2 ? '🚨 ' : cacheRate < 0.5 ? '⚠️ ' : '✅ ') : '';
  msg += `${cacheIcon}プロンプトキャッシュヒット率: **${(cacheRate * 100).toFixed(1)}%** (read ${(cache.read / 1e6).toFixed(1)}M / 対象 ${(cacheTarget / 1e6).toFixed(1)}M${cacheTarget <= 1_000_000 ? '・判定対象外' : ''})${cacheTarget > 1_000_000 && cacheRate < 0.2 ? ' — system 内に日時/ID などの動的値が入っている・JSON が非ソート・tools 定義が毎回変わる、を疑う' : ''}\n`;
  msg += `参考: list価格換算 $${total.toFixed(2)} ※Claude Codeは定額シート課金のため請求書には乗りません。実額の正本は console.anthropic.com(Dev API) / claude.ai 請求(シート)\n`;
  if (opusRatio > 0.5) msg += `⚠️ Opus比率高(${(opusRatio * 100).toFixed(0)}%)。監督は最小限に、実装/生成は委譲(§1.18)\n`;
  if (fableUsed) msg += `🚨 このPCでFable5(§1.16禁止)の使用を検出しました\n`;
  if (sorted.length > 0) {
    msg += `__モデル別__\n`;
    for (const [m, v] of sorted) msg += `- ${m}: 出力 ${(v.outTok / 1000).toFixed(0)}k tok (参考: list価格換算 $${v.cost.toFixed(2)})\n`;
  } else {
    msg += `(今月の利用記録なし)\n`;
  }
  if (unknownModels.size > 0) msg += `※ 料金表未登録モデル(コスト$0扱い): ${[...unknownModels].join(', ')}\n`;
  msg += `※ PC識別のため hostname・OSユーザー名・git メールアドレスを送信しています。\n`;
  msg += `※ 会話内容は一切送信していません。トークン数とモデル名から算出した推定値のみです。`;

  console.log(msg);

  if (DRY_RUN) {
    console.log('\n--dry-run のため Discord へは送信していません。');
    return;
  }

  if (!willPost) {
    console.error('6時間ガード中: 表示キャッシュのみ更新し、Discordへは送信しません');
    return reportState;
  }

  try {
    const response = await fetch(webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: msg.slice(0, 1950) }),
    });
    if (!response.ok) throw new Error(`Discord POST failed ${response.status}`);
    console.log('posted to Discord');
  } finally {
    saveGuardState(reportState);
  }
  return reportState;
}

async function main() {
  if (CACHED) {
    const cached = readOutputCache();
    if (cached !== null) {
      process.stdout.write(cached);
      startCacheRefresh();
      return;
    }
  }

  let capture;
  try {
    if (CACHED || REFRESH_CACHE) capture = captureStdoutToCache();
    await runAfterBootstrap({
      bootstrap: () => bootstrapRequiredHooks({ home: HOME, repo: process.env.ORGIAST_REPO || path.dirname(path.dirname(fileURLToPath(import.meta.url))) }),
      collect: runCostReporter,
    });
    // 非同期の投稿完了まで待ち、成功した出力だけを保存する。
    capture?.save();
  } catch (error) {
    logError(error);
    process.exitCode = 1;
  } finally {
    capture?.restore();
    if (REFRESH_CACHE) removeRefreshLock();
  }
}

if (isEntry(import.meta.url)) await main();
