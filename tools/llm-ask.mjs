// 複数プロバイダのLLMを1本で叩く統合CLIヘルパー。
import { gatewayConfig, gatewayParams, usageCostFields } from './provider-routing.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { readEnvValue } from './env-kv.mjs';
import { allowedForCategory, callWithFallback, FALLBACK_CHAIN, preferredForCategory } from './llm-fallback.mjs';
import { geminiUsage, recordGeminiUsage } from './gemini-usage-ledger.mjs';
import { isEntry } from './is-entry.mjs';
import { RATE_CAP_EXIT, takeSlot, takeRunSlot, runKeyFrom } from './lib/llm-rate-cap.mjs';
import { laneFor, providerAllowed, resolveCategory } from './lib/llm-category.mjs';

const PROVIDERS = {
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
const provider = (opt('--provider', '') || '').toLowerCase();
const selected = PROVIDERS[provider];
if (!selected) { console.error('使い方: node llm-ask.mjs --provider <openrouter|groq|glm|cerebras|genspark|gemini|deepseek|grok|kimi|mistral> "指示" --category <classification|extraction|summarize|digest|jp_reply_draft|code_routine|x_*> [--model X] [--system S] [--max N] [--prompt-file PATH] [--usage-file PATH] [--no-fallback] [--prefer-provider] [--allow-metered --metered-reason TEXT] [--per-provider-timeout-ms N]'); process.exit(2); }
const model = opt('--model', selected.model);
// claude-fable-5 系は別課金枠のため組織ルールで全用途禁止。
if (/fable/i.test(model)) { console.error('fable を含むモデルは組織ルールにより使用できません'); process.exit(2); }
const home = process.env.ORGIAST_HOME || os.homedir();
const routing = JSON.parse(fs.readFileSync(new URL('./cheap-ai-routing.json', import.meta.url), 'utf8'));
const usageFile = opt('--usage-file', '');
if (args.includes('--usage-file') && (!usageFile || usageFile.startsWith('--'))) { console.error('--usage-file requires a path'); process.exit(2); }
const job = process.env.ORGIAST_JOB || '';
const callerScript = process.env.ORGIAST_CALLER_SCRIPT || '';
const resolvedCategory = resolveCategory({
  explicit: opt('--category', ''), env: process.env.ORGIAST_LLM_CATEGORY,
  job, caller: process.env.ORGIAST_CALLER, script: callerScript,
});
const { category, source: categorySource } = resolvedCategory;
const routingCategory = String(opt('--category', '') || '').trim().toLowerCase() === 'transcript' ? 'transcript' : category;
if (categorySource === 'none' && process.env.ORGIAST_LLM_STRICT_CATEGORY !== '0' && routing.strictCategory !== false) {
  if (!args.includes('--no-persist') && !args.includes('--usage-file')) {
    const ledger = path.join(home, '.claude', 'executor-usage.jsonl');
    try {
      fs.mkdirSync(path.dirname(ledger), { recursive: true });
      fs.appendFileSync(ledger, `${JSON.stringify({ t: new Date().toISOString(), category: '', categorySource: 'none', caller: 'llm-ask', job, callerScript, provider: 'none', model: 'none', status: 'no_category' })}\n`);
    } catch {}
  }
  console.error('[category] --category が必要です。用途カテゴリを付けて呼び出してください（classification/summarize/digest/extraction/code_routine/jp_reply_draft/x_* など）。暫定的に外すには ORGIAST_LLM_STRICT_CATEGORY=0');
  process.exit(2);
}
const system = opt('--system', '');
const maxTok = parseInt(opt('--max', '4000'), 10) || 4000;
const timeoutArg = opt('--per-provider-timeout-ms', '');
const perProviderTimeoutMs = args.includes('--per-provider-timeout-ms') ? Number(timeoutArg) : undefined;
if (perProviderTimeoutMs !== undefined && (!Number.isSafeInteger(perProviderTimeoutMs) || perProviderTimeoutMs <= 0 || perProviderTimeoutMs > 2147483647)) { console.error('--per-provider-timeout-ms requires a positive timer-safe integer'); process.exit(2); }
const skip = new Set();
['--provider', '--model', '--system', '--max', '--category', '--prompt-file', '--per-provider-timeout-ms', '--usage-file', '--metered-reason', '--lane'].forEach((flag) => { const i = args.indexOf(flag); if (i >= 0) { skip.add(i); skip.add(i + 1); } });
const promptFile = opt('--prompt-file', '');
if (args.includes('--prompt-file') && (!promptFile || promptFile.startsWith('--'))) { console.error('--prompt-file requires a path'); process.exit(2); }
const prompt = promptFile ? fs.readFileSync(promptFile, 'utf8') : args.filter((arg, i) => !arg.startsWith('--') && !skip.has(i)).join(' ').trim();

// --category 指定時は eval 実測のルーティング表(routing-table.json)の最安候補を先頭にする。
// 表に無い・暫定の場合は指定された provider をそのまま使い、フォールバック連鎖は維持する。
const preferProvider = args.includes('--prefer-provider');
const routedStart = category && !preferProvider ? preferredForCategory(category) : null;
const start = routedStart && PROVIDERS[routedStart.provider]
  ? { provider: routedStart.provider, model: routedStart.model || selected.model }
  : { provider, model };
if (!allowedForCategory({ provider, model }, category)) {
  console.error('[routing] transcript は話者・発言の取り違えを避けるため、指定された DeepSeek を除外します');
} else if (preferProvider) {
  console.error(`[routing] --prefer-provider: ${provider}/${model} を先頭にします`);
} else if (category && routedStart) {
  console.error(`[routing] カテゴリ ${category} は実測表から ${routedStart.provider}/${routedStart.model} を先頭にします${routedStart.provisional ? ' (暫定)' : ''}`);
} else if (category) {
  console.error(`[routing] カテゴリ ${category} の実測候補が無いため --provider ${provider} を使います`);
}

function loadKey(name) {
  const P = PROVIDERS[name];
  if (!P) return '';
  if (process.env[P.keyEnv]) return process.env[P.keyEnv];
  const files = [path.join(home, '.claude', P.keyFile)];
  if (name === 'gemini') files.unshift(path.join(home, '.gemini', '.env'));
  for (const file of files) { const value = readEnvValue(file, P.keyEnv); if (value) return value; }
  return '';
}
const selectedKey = loadKey(provider);
if (args.includes('--print-key-status')) { console.log(selectedKey ? `${selected.keyEnv}: 設定済み` : `${selected.keyEnv}: 未設定`); process.exit(selectedKey ? 0 : 2); }
if (!prompt) { console.error('指示テキストがありません'); process.exit(2); }

const allowMetered = args.includes('--allow-metered');
const meteredReason = opt('--metered-reason', '').trim();
const wantFuwa = (args.includes('--lane') && opt('--lane', '') === 'fuwa') || process.env.ORGIAST_LLM_LANE === 'fuwa';
let usageLane = laneFor(category, routing);
if (wantFuwa) {
  // --lane fuwa が指定（または環境変数 ORGIAST_LLM_LANE=fuwa）→ ふわキューへ投入
  if (allowMetered && meteredReason.length < 10) {
    console.error('[routing] --allow-metered には10文字以上の --metered-reason が必要です');
    process.exit(2);
  }
  if (!allowMetered) {
    const t = new Date().toISOString();
    const id = `fuwa-${t.replace(/\D/g, '')}-${Math.floor(Math.random() * 1_000_000).toString().padStart(6, '0')}`;
    const queueFile = path.join(home, '.claude', 'fuwa-queue.jsonl');
    const order = process.env.ORDER_ID || '';
    fs.mkdirSync(path.dirname(queueFile), { recursive: true });
    fs.appendFileSync(queueFile, `${JSON.stringify({ id, t, category, job, order, system, maxTok, prompt, requestedBy: 'llm-ask', status: 'queued' })}\n`);
    const ledger = path.join(home, '.claude', 'executor-usage.jsonl');
    fs.appendFileSync(ledger, `${JSON.stringify({ t, category, categorySource, caller: 'llm-ask', job, order, lane: 'fuwa', provider: 'fuwa', model: 'claude-max (fuwa)', status: 'queued', usd: 0, in: 0, out: 0 })}\n`);
    console.log(`[fuwa-queued] ${id}`);
    process.exit(0);
  }
  usageLane = 'metered_fallback';
} else if (usageLane === 'fuwa') {
  // カテゴリの routing は fuwa だが --lane fuwa 無し → 従量で実行し、記録は候補として
  usageLane = 'metered_fuwa_candidate';
}

const routeMissingGemini = candidate => candidate.provider === 'gemini' && !loadKey('gemini') && loadKey('openrouter')
  ? { provider: 'openrouter', model: OPENROUTER_GEMINI_MODEL }
  : candidate;
const routedGeminiStart = start.provider === 'gemini' && routeMissingGemini(start).provider === 'openrouter';
const restrictionAllows = candidate => providerAllowed({ provider: candidate.provider, category, restrictions: routing.providerRestrictions });
let restrictedStart = start;
if (!restrictionAllows(restrictedStart)) {
  console.error(`[routing] ${restrictedStart.provider} は X 関連カテゴリ専用のため category=${category} では使いません`);
  restrictedStart = { provider: 'openrouter', model: PROVIDERS.openrouter.model };
}
const effectiveStart = routeMissingGemini(restrictedStart);
const effectiveChain = FALLBACK_CHAIN.filter(candidate => {
  const allowed = restrictionAllows(candidate);
  if (!allowed) console.error(`[routing] ${candidate.provider} は X 関連カテゴリ専用のため category=${category} では使いません`);
  return allowed;
}).map(routeMissingGemini);
if (routedGeminiStart) console.error(`[routing] gemini 鍵なし → openrouter/${OPENROUTER_GEMINI_MODEL}`);

if (!args.includes('--no-persist') && !args.includes('--usage-file')) {
  const slot = takeSlot({ category, file: path.join(home, '.claude', 'llm-rate-cap.json') });
  if (!slot.ok) { console.error(`[rate-cap] category=${category} は 1 時間あたり上限 ${slot.cap} 回(${slot.used}回使用済み)に達したため実行しません。ORGIAST_LLM_CAP_${category.toUpperCase()}_PER_HOUR で変更可`); process.exit(RATE_CAP_EXIT); }
  const run = runKeyFrom(process.env);
  const runSlot = takeRunSlot({ run, job: process.env.ORGIAST_JOB, file: path.join(home, '.claude', 'llm-run-cap.json') });
  if (!runSlot.ok) {
    if (runSlot.first) { try { fs.appendFileSync(path.join(home, '.claude', 'executor-usage.jsonl'), JSON.stringify({ t: new Date().toISOString(), category: category || '', categorySource, caller: 'llm-ask', job, ...(process.env.ORDER_ID ? { order: process.env.ORDER_ID } : {}), ...(process.env.ORDER_VIA_HOOK === '1' ? { via: 'hook' } : {}), run, provider: 'none', model: 'none', status: 'run_cap', cap: runSlot.cap, calls: runSlot.used }) + '\n'); } catch {} }
    console.error(`[run-cap] ${run} は 1実行あたり上限 ${runSlot.cap} 回に達したため実行しません。ORGIAST_LLM_RUN_CAP で変更可`);
    process.exit(RATE_CAP_EXIT);
  }
}

const messages = [];
if (system) messages.push({ role: 'system', content: system });
messages.push({ role: 'user', content: prompt });
const GEMINI_MIN_MAX_TOKENS = 256;
const ledger = usageFile || path.join(home, '.claude', 'executor-usage.jsonl');
function appendAttempt(info, usage = {}, errorText = '') {
  if (args.includes('--no-persist') && !usageFile) return;
  if (info.candidate.provider === 'gemini') {
    const measured = geminiUsage({ usage });
    try {
      recordGeminiUsage({
        model: info.candidate.model,
        category,
        categorySource,
        ...measured,
        source: 'llm-ask',
        status: info.status,
        attempt: info.attempt,
        failover: info.failover,
        secs: Number(info.secs.toFixed(3)),
        ...(process.env.ORGIAST_JOB ? { job: process.env.ORGIAST_JOB } : {}),
      }, { home, usageFile: ledger });
    } catch {}
    return;
  }
  // 失敗理由も残す。reason が無いと delegation-health 側で「残高切れ」と「ただの rate limit」を
  // 区別できず、直せない全滅として毎日起票される（2026-10-22 実測: kimi の 2337 行が reason 欠落）。
  const reasonField = info.status !== 'ok' && info.reason ? { reason: String(info.reason).slice(0, 400) } : {};
  const errorField = errorText ? { error: errorText } : {};
  const cacheFields = extractCacheTokens(usage);
  const rec = { t: new Date().toISOString(), category: category || '', categorySource, caller: 'llm-ask', ...(job ? { job } : {}), ...(process.env.ORDER_ID ? { order: process.env.ORDER_ID } : {}), ...(process.env.ORDER_VIA_HOOK === '1' ? { via: 'hook' } : {}), ...(usageLane ? { lane: usageLane } : {}), ...(usageLane === 'metered_fallback' ? { meteredReason } : {}), provider: info.candidate.provider, model: info.candidate.model, ...usageCostFields(usage), in: usage.prompt_tokens || 0, out: usage.completion_tokens || 0, ...cacheFields, secs: Number(info.secs.toFixed(3)), status: info.status, attempt: info.attempt, failover: info.failover, ...reasonField, ...errorField };
  try { fs.mkdirSync(path.dirname(ledger), { recursive: true }); fs.appendFileSync(ledger, JSON.stringify(rec) + '\n'); } catch {}
}

try {
  const result = await callWithFallback({
    persistState: !args.includes('--no-persist'),
    start: effectiveStart,
    explicitStart: preferProvider || args.includes('--no-fallback'),
    category: routingCategory,
    perProviderTimeoutMs,
    chain: args.includes('--no-fallback') ? [] : effectiveChain,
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
      if (P.special === 'kimi') Object.assign(payload, { reasoning_effort: 'none', temperature: 0.6 });
      return { url: P.base, init: { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(P.extraHeaders || {}) }, body: JSON.stringify(payload) } };
    },
    async onAttempt(info) {
      if (args.includes('--no-persist') && !usageFile) return;
      let usage = {};
      let errorText = '';
      if (info.status === 'ok') {
        usage = (await info.response.clone().json().catch(() => ({}))).usage || {};
      } else if (info.response) {
        const body = await info.response.clone().text().catch(() => '');
        errorText = body.replace(/Authorization:\s*Bearer\s+\S+/gi, '').replace(/[Aa]pi[_-]?[Kk]ey['"]?\s*[:=]\s*['"]?\S+/gi, '').slice(0, 300).trim();
      }
      appendAttempt(info, usage, errorText);
    },
    onFailover({ from, to, reason }) { console.error(`[failover] ${from.provider}:${from.model} ${reason} → ${to.provider}:${to.model}`); },
  });
  const json = await result.response.json();
  const text = json.choices?.[0]?.message?.content ?? '';
  const usage = json.usage ?? {};
  console.log(text.trim() || '(出力なし)');
  const cacheStats = [];
  if (usage.prompt_cache_hit_tokens != null) cacheStats.push(`cacheHit=${usage.prompt_cache_hit_tokens}`);
  if (usage.prompt_cache_miss_tokens != null) cacheStats.push(`cacheMiss=${usage.prompt_cache_miss_tokens}`);
  if (usage.cache_read_input_tokens != null) cacheStats.push(`cacheRead=${usage.cache_read_input_tokens}`);
  if (usage.cache_creation_input_tokens != null) cacheStats.push(`cacheCreate=${usage.cache_creation_input_tokens}`);
  if (usage.cachedContentTokenCount != null) cacheStats.push(`cachedContent=${usage.cachedContentTokenCount}`);
  if (usage.prompt_tokens_details?.cached_tokens != null) cacheStats.push(`cachedContent=${usage.prompt_tokens_details.cached_tokens}`);
  const cacheSuffix = cacheStats.length ? ` ${cacheStats.join(' ')}` : '';
  const finishReason = json.choices?.[0]?.finish_reason;
  if (finishReason && finishReason !== 'stop') {
    console.error(`[truncated] ${result.candidate.provider}:${result.candidate.model} finish_reason=${finishReason} out=${usage.completion_tokens || 0}tok — 本文が途中で切れている可能性`);
  }
  console.error(`[${result.candidate.provider}:${result.candidate.model}] in=${usage.prompt_tokens || 0} out=${usage.completion_tokens || 0}tok${cacheSuffix}`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
}
