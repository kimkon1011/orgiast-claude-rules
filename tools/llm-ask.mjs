import { resolveCategory, isMeteredBlockedCategory, isXCategory, isGrokCandidate, requestFuwaOverflow } from './llm-category.mjs';
// 複数プロバイダのLLMを1本で叩く統合CLIヘルパー。
import { gatewayConfig, gatewayParams, routeCandidate, usageCostFields } from './provider-routing.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { readEnvValue } from './env-kv.mjs';
import { allowedForCategory, callWithFallback, chainForCategory, FALLBACK_CHAIN, preferredForCategory } from './llm-fallback.mjs';
import { geminiUsage, recordGeminiUsage } from './gemini-usage-ledger.mjs';
import { isEntry } from './is-entry.mjs';
import { DECISION_GOAL } from './lib/decision-goal.mjs';
import { decideProbe, recordProbeResult, reportProbeDecision } from './lib/health-probe-budget.mjs';
import { RATE_CAP_EXIT, takeDailySlot, takeSlot, takeRunSlot, runKeyFrom } from './lib/llm-rate-cap.mjs';
import { isLlmCategory, LLM_CATEGORIES, normalizeCategory } from './lib/llm-categories.mjs';
import { categoryCandidates, excludedProviders, laneForCategory, readCheapAiRouting, extractionFallback } from './lib/cheap-ai-routing.mjs';
import { usageOrigin } from './lib/usage-origin.mjs';
import { BATCH_SIZE, parseBatch, batchPrompt, batchResults } from './lib/llm-batch.mjs';
import { resolveCategory as resolveJobCategory } from './lib/llm-category.mjs';
import { FUWA_RESULT, fuwaBackground, waitForFuwa, checkFuwa, fuwaDraftOnly, fuwaPending } from './fuwa-lane.mjs';
import { modelLaneBlock } from './lib/llm-model-health.mjs';

const PROVIDERS = {
  codex: { model: 'codex-cli/default' },
  // 実測で精度が高く、llama-3.3-70b より安価な共通既定モデル。
  openrouter: { base: 'https://openrouter.ai/api/v1/chat/completions', keyEnv: 'OPENROUTER_API_KEY', keyFile: 'openrouter.env', model: 'openai/gpt-oss-120b', extraHeaders: { 'HTTP-Referer': 'https://orgiast.jp', 'X-Title': 'orgiast' } },
  groq: { base: 'https://api.groq.com/openai/v1/chat/completions', keyEnv: 'GROQ_API_KEY', keyFile: 'groq.env', model: 'openai/gpt-oss-120b' },
  // 汎用エンドポイントはウォレット従量課金になるため、Coding Plan のサブスク枠専用エンドポイントを使う。
  glm: { base: 'https://api.z.ai/api/coding/paas/v4/chat/completions', keyEnv: 'ZAI_API_KEY', keyFile: 'zai.env', model: 'glm-5.3' },
  // Cerebras Code(定額サブスク・GLM-4.7・24M tok/日)。従量プロバイダより先に使いたいので連鎖では groq の直後。
  cerebras: { base: 'https://api.cerebras.ai/v1/chat/completions', keyEnv: 'CEREBRAS_API_KEY', keyFile: 'cerebras.env', model: 'zai-glm-4.7' },
  // Genspark Pro の前払いクレジット枠。OpenAI 互換の LLM proxy で claude-opus-5 等36モデルが1キーで叩ける。
  genspark: { base: 'https://www.genspark.ai/api/llm_proxy/v1/chat/completions', keyEnv: 'GSK_PROXY_KEY', keyFile: 'genspark-proxy.env', model: 'gpt-5.6-luna' },
  gemini: { base: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', keyEnv: 'GEMINI_API_KEY', keyFile: 'gemini.env', model: 'gemini-3.6-flash' },
  deepseek: gatewayConfig('deepseek'),
  grok: { base: 'https://api.x.ai/v1/chat/completions', keyEnv: 'XAI_API_KEY', keyFile: 'xai.env', model: 'grok-3' },
  kimi: gatewayConfig('kimi'),
  mistral: gatewayConfig('mistral'),
  // OpenRouter 経由の Claude モデル（直接の Claude API ではなく OpenRouter の proxy）。
  // Haiku/Sonnet/Opus の実測ベンチマーク用。--model で `anthropic/claude-sonnet-5` 等を指定。
  claude: { base: 'https://openrouter.ai/api/v1/chat/completions', keyEnv: 'OPENROUTER_API_KEY', keyFile: 'openrouter.env', model: 'anthropic/claude-haiku-5.5', extraHeaders: { 'HTTP-Referer': 'https://orgiast.jp', 'X-Title': 'orgiast' } },
};
export const OPENROUTER_GEMINI_MODEL = `google/${PROVIDERS.gemini.model}`;

export function llmProbeCandidate(provider) {
  return routeCandidate({ provider, model: PROVIDERS[provider]?.model });
}

// OpenRouter 経由 Anthropic モデルでプロンプトキャッシュを効かせる。
// system だけを content blocks 形式に変換し cache_control を付ける。user は動的で毎回ミスするため付けない。
export function addCacheControlToMessages(msgs) {
  return msgs.map((msg) => {
    if (msg.role === 'system' && typeof msg.content === 'string') {
      return { role: 'system', content: [{ type: 'text', text: msg.content, cache_control: { type: 'ephemeral' } }] };
    }
    return msg;
  });
}

// プロバイダ差異を吸収してキャッシュ関連トークン数を抽出する。台帳記録・テストで共用。
export function extractCacheTokens(usage) {
  const result = {};
  if (usage.prompt_cache_hit_tokens != null) result.cacheHit = usage.prompt_cache_hit_tokens;
  if (usage.prompt_cache_miss_tokens != null) result.cacheMiss = usage.prompt_cache_miss_tokens;
  // Gemini OpenAI 互換 endpoint は prompt_tokens_details.cached_tokens を返す
  if (usage.prompt_tokens_details?.cached_tokens != null) result.cachedContent = usage.prompt_tokens_details.cached_tokens;
  // Gemini native 互換 endpoint は cachedContentTokenCount を返す
  if (usage.cachedContentTokenCount != null) result.cachedContent = usage.cachedContentTokenCount;
  if (usage.cache_read_input_tokens != null) result.cacheRead = usage.cache_read_input_tokens;
  if (usage.cache_creation_input_tokens != null) result.cacheCreate = usage.cache_creation_input_tokens;
  return result;
}

if (isEntry(import.meta.url)) {
const args = process.argv.slice(2);
function opt(name, def) { const i = args.indexOf(name); return (i >= 0 && args[i + 1]) ? args[i + 1] : def; }
const explicitProvider = args.includes('--provider');
const rawCategoryHint = normalizeCategory(opt('--category', process.env.ORGIAST_LLM_CATEGORY || ''));
let draftOnly = fuwaDraftOnly(rawCategoryHint);
const extraction = extractionFallback();
const classification = laneForCategory('classification');
const provider = (opt('--provider', '') || (!explicitProvider && ({
  extraction: extraction.provider, classification: classification.provider,
})[rawCategoryHint]) || '').toLowerCase();
const selected = PROVIDERS[provider] || (draftOnly ? FUWA_RESULT : undefined);
if (!selected) { console.error(`使い方: node llm-ask.mjs --provider <openrouter|groq|glm|cerebras|genspark|gemini|deepseek|grok|kimi|mistral|codex> "指示" [--model X] [--system S] [--max N] --category <${LLM_CATEGORIES.join('|')}> [--prompt-file PATH | --batch-file JSONL] [--lane fuwa | --fuwa | --immediate] [--usage-file PATH] [--no-fallback] [--prefer-provider] [--per-provider-timeout-ms N]`); process.exit(2); }
const model = opt('--model', !explicitProvider && rawCategoryHint === 'extraction' ? extraction.model : selected.model);
// claude-fable-5 系は別課金枠のため組織ルールで全用途禁止。
if (!draftOnly && /fable/i.test(model)) { console.error('fable を含むモデルは組織ルールにより使用できません'); process.exit(2); }
const requestedSystem = opt('--system', '');
const maxTok = parseInt(opt('--max', '4000'), 10) || 4000;
const timeoutArg = opt('--per-provider-timeout-ms', '');
const perProviderTimeoutMs = args.includes('--per-provider-timeout-ms') ? Number(timeoutArg) : undefined;
if (perProviderTimeoutMs !== undefined && (!Number.isSafeInteger(perProviderTimeoutMs) || perProviderTimeoutMs <= 0 || perProviderTimeoutMs > 2147483647)) { console.error('--per-provider-timeout-ms requires a positive timer-safe integer'); process.exit(2); }
const skip = new Set();
['--provider', '--model', '--system', '--max', '--category', '--prompt-file', '--per-provider-timeout-ms', '--usage-file', '--batch-file', '--lane', '--metered-reason'].forEach((flag) => { const i = args.indexOf(flag); if (i >= 0) { skip.add(i); skip.add(i + 1); } });
const promptFile = opt('--prompt-file', '');
if (args.includes('--prompt-file') && (!promptFile || promptFile.startsWith('--'))) { console.error('--prompt-file requires a path'); process.exit(2); }
const batchFile = opt('--batch-file', '');
let batch;
if (args.includes('--batch-file')) {
  try {
    if (!batchFile || batchFile.startsWith('--') || promptFile) throw new Error('--batch-file には JSONL ファイルを1つ指定してください');
    batch = parseBatch(fs.readFileSync(batchFile, 'utf8'));
  } catch (error) { console.error(error.message); process.exit(2); }
}
const prompt = batch ? '' : promptFile ? fs.readFileSync(promptFile, 'utf8') : args.filter((arg, i) => !arg.startsWith('--') && !skip.has(i)).join(' ').trim();
const home = process.env.ORGIAST_HOME || os.homedir();
const usageFile = opt('--usage-file', '');
if (args.includes('--usage-file') && (!usageFile || usageFile.startsWith('--'))) { console.error('--usage-file requires a path'); process.exit(2); }
const ledger = usageFile || path.join(home, '.claude', 'executor-usage.jsonl');
const routing = readCheapAiRouting(new URL('./cheap-ai-routing.json', import.meta.url));
const persist = !args.includes('--no-persist') || Boolean(usageFile);
// CLI の明示指定を優先する。--category が明示された場合、空値でも環境変数へ逃がさない。
const categoryExplicit = args.includes('--category');
const rawCategory = categoryExplicit ? opt('--category', '') : process.env.ORGIAST_LLM_CATEGORY || '';
const categoryOptional = args.includes('--print-key-status') || args.includes('--usage-file');
const inferredCategoryMeta = resolveCategory({ flag: rawCategory, prompt });
// 明示カテゴリ必須の通常実行ではジョブ名で検証を迂回しない。
if (categoryOptional && !inferredCategoryMeta.category) {
  const inferred = resolveJobCategory({ job: process.env.ORGIAST_JOB, caller: process.env.ORGIAST_CALLER, script: process.env.ORGIAST_CALLER_SCRIPT });
  if (inferred.category) Object.assign(inferredCategoryMeta, { category: inferred.category, categorySource: inferred.source });
}
const category = normalizeCategory(rawCategory || (categoryOptional ? inferredCategoryMeta.category : ''));
const system = category === 'health_probe' || args.includes('--health-probe')
  ? requestedSystem
  : [DECISION_GOAL, requestedSystem].filter(Boolean).join('\n\n');
draftOnly = fuwaDraftOnly(category);
const categoryMeta = {
  ...inferredCategoryMeta,
  category,
  categorySource: rawCategory ? (categoryExplicit ? 'flag' : 'env') : inferredCategoryMeta.categorySource,
};
const origin = usageOrigin({ callerScript: categoryMeta.callerScript });
Object.assign(categoryMeta, origin);
if (!categoryOptional && !isLlmCategory(category)) {
  if (!category) appendRow({ categorySource: 'none', provider: 'none', model: 'none', status: 'no_category' });
  console.error('--category は必須です。指定可能: ' + LLM_CATEGORIES.join('|'));
  process.exit(2);
}
if (categoryOptional && !category) console.error(`[category-required] --category がありません caller=${inferredCategoryMeta.callerScript || 'unknown'}`);
const wantFuwa = opt('--lane', process.env.ORGIAST_LLM_LANE) === 'fuwa';
const allowMetered = args.includes('--allow-metered');
const meteredReason = opt('--metered-reason', '').trim();
if (allowMetered && (meteredReason.startsWith('--') || meteredReason.length < 10)) {
  console.error('[routing] --allow-metered には10文字以上の --metered-reason が必要です');
  process.exit(2);
}
if (allowMetered) categoryMeta.meteredReason = meteredReason;
const defaultExtraction = category === 'extraction' && !explicitProvider;
const configuredLane = laneForCategory(category)?.lane;
const lane = defaultExtraction ? 'fuwa-fallback' : category === 'extraction' ? undefined : configuredLane === 'fuwa' ? 'metered_fuwa_candidate' : configuredLane;
if (!draftOnly && isGrokCandidate({ provider, model }) && !isXCategory(category)) {
  console.error('[routing] grok は X 関連カテゴリ (x_research・x_fetch・x_post・x_trend) だけで使用できます'); process.exit(2);
}
// ベンチ・eval が --prefer-provider で明示固定した候補は比較対象として維持する。
const preferProvider = args.includes('--prefer-provider');
const pinnedEvaluation = preferProvider && args.includes('--no-persist') && !args.includes('--usage-file');
const meteredBlocked = !draftOnly && isMeteredBlockedCategory(category) && !pinnedEvaluation;
const replacedMetered = meteredBlocked && !allowedForCategory({ provider, model }, category);
if (replacedMetered) console.error(`[routing] ${category} は従量プロバイダを使いません`);

// --category 指定時は eval 実測のルーティング表(routing-table.json)の最安候補を先頭にする。
// 表に無い・暫定の場合は指定された provider をそのまま使い、フォールバック連鎖は維持する。
const routedStart = !draftOnly && category && !preferProvider && !args.includes('--no-fallback') && category !== 'extraction' && category !== 'health_probe'
  ? preferredForCategory(category, { home }) : null;
const configuredStart = !preferProvider && !args.includes('--no-fallback') && category === 'classification' ? classification : null;
let start = routedStart && PROVIDERS[routedStart.provider] && (isXCategory(category) || !isGrokCandidate(routedStart))
  ? { provider: routedStart.provider, model: routedStart.model || selected.model }
  : configuredStart ? { provider: configuredStart.provider, model: configuredStart.model } : { provider, model };
if (meteredBlocked) start = chainForCategory(category, [start, ...FALLBACK_CHAIN])[0];
const excluded = excludedProviders(category, routing);
if (!draftOnly && !pinnedEvaluation && explicitProvider && (excluded.includes(provider) || excluded.includes(routeCandidate({ provider, model }).provider))) {
  console.error(`[routing] ${category} は ${provider} を使いません（cheap-ai-routing.json excludeProviders）`);
  [start] = categoryCandidates(category, { home, cfg: routing });
  if (!start) {
    console.error(`[routing] ${category} に利用可能な候補がありません`);
    process.exit(1);
  }
} else if (draftOnly) {
  // Explicit provider/model flags cannot move reply drafts out of the fuwa queue.
} else if (category === 'transcript' && !allowedForCategory({ provider, model }, category)) {
  console.error('[routing] transcript は話者・発言の取り違えを避けるため、指定された DeepSeek を除外します');
} else if (meteredBlocked || isXCategory(category)) {
  console.error(`[routing] カテゴリ ${category} の設定に従い ${start.provider}/${start.model} を先頭にします`);
} else if (preferProvider) {
  console.error(`[routing] --prefer-provider: ${start.provider}/${start.model} を先頭にします`);
} else if (category && routedStart) {
  console.error(`[routing] カテゴリ ${category} は実測表から ${routedStart.provider}/${routedStart.model} を先頭にします${routedStart.provisional ? ' (暫定)' : ''}`);
} else if (category) {
  console.error(`[routing] カテゴリ ${category} の実測候補が無いため --provider ${provider} を使います`);
}

function loadKey(name) {
  const P = PROVIDERS[name];
  if (!P || name === 'codex') return '';
  if (process.env[P.keyEnv]) return process.env[P.keyEnv];
  const files = [path.join(home, '.claude', P.keyFile)];
  if (name === 'gemini') files.unshift(path.join(home, '.gemini', '.env'));
  for (const file of files) { const value = readEnvValue(file, P.keyEnv); if (value) return value; }
  return '';
}
const selectedKey = draftOnly ? '' : loadKey(provider);
if (args.includes('--print-key-status')) { console.log(selectedKey ? `${selected.keyEnv}: 設定済み` : `${selected.keyEnv}: 未設定`); process.exit(selectedKey ? 0 : 2); }
if (!prompt && !batch) { console.error('指示テキストがありません'); process.exit(2); }

// 明示した非同期依頼だけをローカルキューに入れる。返信下書きは既存の結果取得経路を維持する。
if (wantFuwa && !draftOnly && !allowMetered) {
  if (batch || !category || !isLlmCategory(category)) {
    console.error('--lane fuwa には有効なカテゴリと単一の指示が必要です');
    process.exit(2);
  }
  const t = new Date().toISOString();
  const id = `fuwa-${crypto.randomUUID()}`;
  const queueFile = path.join(home, '.claude', 'fuwa-queue.jsonl');
  fs.mkdirSync(path.dirname(queueFile), { recursive: true });
  fs.appendFileSync(queueFile, JSON.stringify({ id, t, category, job: origin.job, order: origin.order || '',
    system, maxTok, prompt, requestedBy: 'llm-ask', status: 'queued' }) + '\n', { mode: 0o600 });
  appendRow({ ...FUWA_RESULT, status: 'queued', usd: 0, in: 0, out: 0 });
  console.log(`[fuwa-queued] ${id}`);
  process.exit(0);
}

const routeMissingGemini = candidate => !draftOnly && candidate.provider === 'gemini' && category !== 'health_probe'
  && !modelLaneBlock(path.join(home, '.claude'), candidate) && !loadKey('gemini') && loadKey('openrouter')
  ? { provider: 'openrouter', model: OPENROUTER_GEMINI_MODEL }
  : candidate;
const routedGeminiStart = start.provider === 'gemini' && routeMissingGemini(start).provider === 'openrouter';
const effectiveStart = routeMissingGemini(start);
// CLI defaults stay X-only even when the shared evaluation path allows general/empty.
const effectiveChain = chainForCategory(category, (category === 'extraction'
  ? defaultExtraction ? [] : [extraction] : FALLBACK_CHAIN).map(routeMissingGemini))
  .filter(candidate => isXCategory(category) || !isGrokCandidate(candidate));
if (routedGeminiStart) console.error(`[routing] gemini 鍵なし → openrouter/${OPENROUTER_GEMINI_MODEL}`);

const probeCandidate = routeCandidate(effectiveStart);
const probeProvider = probeCandidate.provider;
const probeFile = path.join(home, '.claude', 'health-probe-budget.json');
const probeAccounting = (category === 'health_probe' || args.includes('--health-probe'))
  && !args.includes('--no-persist') && !args.includes('--usage-file');
let measuredProbe = false;

function checkLegacyCaps() {
  if (args.includes('--no-persist') || args.includes('--usage-file')) return;
  const dailySlot = takeDailySlot({ category, file: path.join(home, '.claude', 'llm-daily-cap.json'), exempt: Boolean(process.env.ORDER_ID) });
  if (!dailySlot.ok) {
    appendRow({ provider: 'none', model: 'none', status: 'rate_capped', capScope: 'daily', cap: dailySlot.cap, used: dailySlot.used });
    throw Object.assign(new Error(`[rate-cap] category=${category} は1日（24時間）あたり上限 ${dailySlot.cap} 回に達しました`), { exitCode: RATE_CAP_EXIT });
  }
  const slot = takeSlot({ category, file: path.join(home, '.claude', 'llm-rate-cap.json') });
  if (!slot.ok) {
    appendRow({ provider: 'none', model: 'none', status: 'rate_capped', capScope: 'hourly', cap: slot.cap, used: slot.used });
    throw Object.assign(new Error(`[rate-cap] category=${category} は1時間あたり上限 ${slot.cap} 回に達しました`), { exitCode: RATE_CAP_EXIT });
  }
  const maxCallsPerRun = routing.categories[category]?.maxCallsPerRun;
  const run = runKeyFrom(maxCallsPerRun ? { ...process.env, ORGIAST_JOB: origin.job } : process.env);
  const capEnv = maxCallsPerRun && process.env.ORGIAST_LLM_RUN_CAP == null
    ? { ...process.env, ORGIAST_LLM_RUN_CAP: String(maxCallsPerRun) } : process.env;
  const runSlot = takeRunSlot({ run, job: process.env.ORGIAST_JOB, env: capEnv, file: path.join(home, '.claude', 'llm-run-cap.json') });
  if (runSlot.ok) return;
  if (runSlot.first) {
    appendRow({ run, provider: 'none', model: 'none', status: 'run_cap', cap: runSlot.cap, calls: runSlot.used });
    if (run.startsWith('order:') && process.env.ORGIAST_ORDER_SUMMARY_FILE) {
      try {
        const summary = process.env.ORGIAST_ORDER_SUMMARY_FILE;
        if (fs.existsSync(summary)) {
          const stamp = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 16).replace('T', ' ');
          fs.appendFileSync(summary, `
### 安いAI上限到達（指示ID ${run.slice(6)}・${stamp} JST）
- 1指示あたりの安いAI呼び出しが上限 ${runSlot.cap} 件に達したため、以降の呼び出しを止めた（llm-ask run-cap）。
- 止めた時点の呼び出し元: job=${process.env.ORGIAST_JOB || ''} category=${category} caller=${process.env.ORGIAST_CALLER || 'llm-ask'}
- 続ける場合は複数件を1回の呼び出しにまとめる（バッチ集約）か、ORGIAST_LLM_RUN_CAP を明示して再実行する。
`);
        }
      } catch {}
    }
  }
  throw Object.assign(new Error(`[run-cap] ${run} は1実行あたり上限 ${runSlot.cap} 回に達しました`), { exitCode: RATE_CAP_EXIT });
}

const GEMINI_MIN_MAX_TOKENS = 256;
const GPT_OSS_PROBE_MIN_MAX_TOKENS = 256;

function probeTokenLimitReached(choice) {
  return choice?.finish_reason === 'length' && !String(choice.message?.content ?? '').trim();
}
function appendRow(row) {
  if (!persist) return;
  try {
    fs.mkdirSync(path.dirname(ledger), { recursive: true });
    fs.appendFileSync(ledger, JSON.stringify({ t: new Date().toISOString(), ...categoryMeta, caller: 'llm-ask', ...row }) + '\n');
  } catch (error) { console.error(`[usage] ${error.message}`); }
}
function appendAttempt(info, usage = {}, errorText = '', items) {
  const configuredFallback = routeCandidate(extraction);
  if (category === 'extraction' && info.candidate.provider === configuredFallback.provider && info.candidate.model === configuredFallback.model) {
    info = { ...info, lane: 'fuwa-fallback' };
  }
  if (args.includes('--no-persist') && !usageFile) return;
  if (info.candidate.provider === 'gemini') {
    const measured = geminiUsage({ usage });
    try {
      recordGeminiUsage({
        model: info.candidate.model,
        ...measured,
        source: 'llm-ask', ...categoryMeta, caller: 'llm-ask',
        ...(items !== undefined ? { items } : {}),
        status: info.status,
        ...(info.lane !== undefined ? { lane: info.lane } : {}),
        attempt: info.attempt,
        failover: info.failover,
        secs: Number(info.secs.toFixed(3)),
      }, { home, usageFile: ledger });
    } catch {}
    return;
  }
  // 失敗理由も残す。reason が無いと delegation-health 側で「残高切れ」と「ただの rate limit」を
  // 区別できず、直せない全滅として毎日起票される（2026-10-22 実測: kimi の 2337 行が reason 欠落）。
  const reasonField = info.status !== 'ok' && info.reason ? { reason: String(info.reason).slice(0, 400) } : {};
  const errorField = errorText ? { error: errorText } : {};
  const cacheFields = extractCacheTokens(usage);
  appendRow({ provider: info.candidate.provider, model: info.candidate.model, ...(info.lane !== undefined ? { lane: info.lane } : {}), ...usageCostFields(usage), in: usage.prompt_tokens || 0, out: usage.completion_tokens || 0, ...cacheFields, secs: Number(info.secs.toFixed(3)), status: info.status, attempt: info.attempt, failover: info.failover, ...reasonField, ...errorField, ...(items !== undefined ? { items } : {}) });
}

async function ask(prompt, items) {
  if (draftOnly) {
    const answer = checkFuwa({ home, category, job: origin.job, prompt: system ? JSON.stringify({ system, prompt }) : prompt });
    appendRow({ ...FUWA_RESULT, status: answer === null ? 'queued' : 'ok',
      ...(explicitProvider && { requestedProvider: provider }), ...(items !== undefined ? { items } : {}) });
    if (answer === null) throw fuwaPending();
    return answer;
  }
  if (defaultExtraction && !args.includes('--immediate') && (args.includes('--fuwa') || fuwaBackground(origin.job) || fuwaBackground(origin.origin))) {
    const answer = await waitForFuwa({ home, category, job: origin.job, prompt: system ? JSON.stringify({ system, prompt }) : prompt });
    if (answer !== null) {
      appendRow({ ...FUWA_RESULT, status: 'ok', ...(items !== undefined ? { items } : {}) });
      return answer;
    }
  }
  if (probeAccounting) {
    const direct = args.includes('--model') || modelLaneBlock(path.join(home, '.claude'), probeCandidate) === 'suspended';
    const env = direct ? { ...process.env, ORGIAST_HEALTH_PROBE_CYCLE: '1' } : process.env;
    const code = reportProbeDecision(decideProbe({ provider: probeProvider, file: probeFile, env }), { provider: probeProvider, home });
    if (code !== null) process.exit(code);
  }
  checkLegacyCaps();
  const messages = [...(system ? [{ role: 'system', content: system }] : []), { role: 'user', content: prompt }];
  const probeResult = (category === 'health_probe' || args.includes('--health-probe')) && prompt.trim() === 'Reply with exactly: PONG';
  const result = await callWithFallback({
    persistState: !args.includes('--no-persist'),
    caller: 'llm-ask',
    originMeta: { ...categoryMeta, caller: 'llm-ask' },
    usageCategoryOverride: probeResult ? 'health_probe' : category,
    attemptLedger: persist ? ledger : undefined,
    items,
    ...(probeResult && { validateResponse(json) {
      const choice = json?.choices?.[0];
      if (!json?.error && !choice?.error && (/^PONG[.!]?$/i.test(String(choice?.message?.content ?? '').trim()) || probeTokenLimitReached(choice))) return true;
      return 'PONG 応答がありません';
    } }),
    start: effectiveStart,
    explicitStart: preferProvider || args.includes('--no-fallback'),
    // 固定プロバイダのベンチは候補選択ではなく受理確認。台帳の category は上で保持する。
    // 通常実行は元カテゴリを渡し、fuwa の従量除外を callWithFallback 側でも必ず適用する。
    category: pinnedEvaluation ? '' : category,
    lane,
    messages,
    perProviderTimeoutMs,
    chain: (args.includes('--no-fallback') || probeResult) && !replacedMetered ? [] : effectiveChain,
    allowGatewayFallback: !args.includes('--no-fallback'),
    payloadFor(candidate) {
      const P = PROVIDERS[candidate.provider]; const key = loadKey(candidate.provider);
      if (!P || !key) return null;
      // OpenRouter→Anthropic(claude provider) だけ cache_control を system に差し込む。
      // 他のプロバイダ（deepseek/groq/glm 等）には付けない（400 エラーの原因になる）。
      const msgs = candidate.provider === 'claude' ? addCacheControlToMessages(messages) : messages;
      // gemini の思考トークンは max_tokens から差し引かれる。--max 10 のプローブは本文が空・out=0 の ok 行になり、
      // delegation-health が lane_outage_unrepaired(gemini) と判定していた（2026-10-30〜11-01 実測）。
      const payload = { model: candidate.model || P.model, messages: msgs, max_tokens: candidate.provider === 'gemini' ? Math.max(maxTok, GEMINI_MIN_MAX_TOKENS) : maxTok, stream: false };
      Object.assign(payload, gatewayParams(payload.model));
      if (probeResult && candidate.provider === 'openrouter' && payload.model.startsWith('openai/gpt-oss-')) {
        payload.max_tokens = Math.max(maxTok, GPT_OSS_PROBE_MIN_MAX_TOKENS);
        payload.reasoning = { effort: 'low' };
      }
      if (P.special === 'kimi') Object.assign(payload, { reasoning_effort: 'none', temperature: 0.6 });
      return { url: P.base, init: { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(P.extraHeaders || {}) }, body: JSON.stringify(payload) } };
    },
    async onAttempt(info) {
      if (info.candidate.provider === probeProvider && info.candidate.model === probeCandidate.model) measuredProbe = true;
      if (args.includes('--no-persist') && !usageFile) return;
      let usage = {};
      let errorText = '';
      if (info.status === 'ok') {
        usage = (await info.response.clone().json().catch(() => ({}))).usage || {};
      } else if (info.response) {
        const body = await info.response.clone().text().catch(() => '');
        errorText = body.replace(/Authorization:\s*Bearer\s+\S+/gi, '').replace(/[Aa]pi[_-]?[Kk]ey['"]?\s*[:=]\s*['"]?\S+/gi, '').slice(0, 300).trim();
      }
      appendAttempt(info, usage, errorText, items);
    },
    onFailover({ from, to, reason }) { console.error(`[failover] ${from.provider}:${from.model} ${reason} → ${to.provider}:${to.model}`); },
  });
  const json = await result.response.json();
  const choice = json.choices?.[0];
  const text = choice?.message?.content ?? '';
  const usage = json.usage ?? {};
  const reached = probeResult && probeTokenLimitReached(choice)
    ? 'finish_reason=length: API 到達確認、生成上限で本文なし' : '';
  if (probeAccounting && measuredProbe && !args.includes('--model')) {
    const direct = result.candidate.provider === probeProvider && result.candidate.model === probeCandidate.model;
    recordProbeResult({ provider: probeProvider, file: probeFile, ok: direct, text: direct ? reached || text.trim() : '',
      error: direct ? '' : `fallback: ${result.candidate.provider}/${result.candidate.model} が応答（${probeProvider} は失敗）` });
  }

  const cacheStats = [];
  if (usage.prompt_cache_hit_tokens != null) cacheStats.push(`cacheHit=${usage.prompt_cache_hit_tokens}`);
  if (usage.prompt_cache_miss_tokens != null) cacheStats.push(`cacheMiss=${usage.prompt_cache_miss_tokens}`);
  if (usage.cache_read_input_tokens != null) cacheStats.push(`cacheRead=${usage.cache_read_input_tokens}`);
  if (usage.cache_creation_input_tokens != null) cacheStats.push(`cacheCreate=${usage.cache_creation_input_tokens}`);
  if (usage.cachedContentTokenCount != null) cacheStats.push(`cachedContent=${usage.cachedContentTokenCount}`);
  if (usage.prompt_tokens_details?.cached_tokens != null) cacheStats.push(`cachedContent=${usage.prompt_tokens_details.cached_tokens}`);
  const cacheSuffix = cacheStats.length ? ` ${cacheStats.join(' ')}` : '';
  const finishReason = choice?.finish_reason;
  if (reached) {
    console.error(`[probe-reachable] ${reached}`);
  } else if (finishReason && finishReason !== 'stop') {
    console.error(`[truncated] ${result.candidate.provider}:${result.candidate.model} finish_reason=${finishReason} out=${usage.completion_tokens || 0}tok — 本文が途中で切れている可能性`);
  }
  console.error(`[${result.candidate.provider}:${result.candidate.model}] in=${usage.prompt_tokens || 0} out=${usage.completion_tokens || 0}tok${cacheSuffix}`);
  return text.trim();
}

try {
  if (!batch) {
    const answer = await ask(prompt);
    console.log(draftOnly ? answer : answer || '(出力なし)');
  }
  else {
    for (let offset = 0; offset < batch.length; offset += BATCH_SIZE) {
      const items = batch.slice(offset, offset + BATCH_SIZE);
      const rows = batchResults(await ask(batchPrompt(items), items.length), items);
      for (const row of rows) console.log(JSON.stringify(row));
      if (rows.some(row => row.error)) process.exitCode = 1;
    }
  }
} catch (error) {
  if (probeAccounting && measuredProbe && !args.includes('--model')) recordProbeResult({ provider: probeProvider, ok: false, error: error.message, file: probeFile });
  console.error(error.message);
  process.exitCode = error.exitCode || (meteredBlocked ? 75 : 1);
  if (meteredBlocked && !error.message.startsWith('[daily-cap]')) {
    console.error(`[deferred] ${category}: 無料・定額・前払いの連鎖が利用できないため保留します`);
    if (persist) requestFuwaOverflow({ home, category, job: origin.job, prompt: system ? JSON.stringify({ system, prompt }) : prompt, caller: categoryMeta.callerScript || 'llm-ask' });
  }
}
}
