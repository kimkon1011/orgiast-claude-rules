// deepseek-ask.mjs — 安い推論/生成を DeepSeek(激安API・Claudeの約1/10〜1/20)へ委譲するCLIヘルパー。
// 目的: 分類・抽出・下書き・安い推論などを DeepSeek に流し、Claude従量トークンを節約(§1.13/§1.17.1)。
// 使い方: node deepseek-ask.mjs "指示/質問"
//   モデル: deepseek-flash。既定は推論なし、--reasoner で推論あり。
//   --system "..." でシステムプロンプト。--max <tokens>(既定4000)。
// 認証: OPENROUTER_API_KEY (env もしくは ~/.claude/openrouter.env)。
import { enforceDailyCap } from './lib/llm-daily-cap.mjs';
import { usageCategory } from './llm-category.mjs';
import { gatewayParams, usageCostFields } from './provider-routing.mjs';
import { executorCostUsd } from './llm-fallback.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { readEnvValue } from './env-kv.mjs';
const BASE = 'https://openrouter.ai/api/v1/chat/completions';

function loadKey() {
  if (process.env.OPENROUTER_API_KEY) return process.env.OPENROUTER_API_KEY;
  return readEnvValue(path.join((process.env.ORGIAST_HOME || os.homedir()), '.claude', 'openrouter.env'), 'OPENROUTER_API_KEY');
}

const args = process.argv.slice(2);
const useReasoner = args.includes('--reasoner');
let system = ''; const si = args.indexOf('--system'); if (si >= 0 && args[si + 1]) system = args[si + 1];
let maxTok = 4000; const mi = args.indexOf('--max'); if (mi >= 0 && args[mi + 1]) maxTok = parseInt(args[mi + 1], 10) || 4000;
const skip = new Set();
if (si >= 0) { skip.add(si); skip.add(si + 1); }
if (mi >= 0) { skip.add(mi); skip.add(mi + 1); }
const prompt = args.filter((a, i) => !a.startsWith('--') && !skip.has(i)).join(' ').trim();

const KEY = loadKey();
if (!KEY) { console.error('OPENROUTER_API_KEY 未設定 (~/.claude/openrouter.env)'); process.exit(2); }
if (!prompt) { console.error('使い方: node deepseek-ask.mjs "指示"'); process.exit(2); }

const messages = [];
if (system) messages.push({ role: 'system', content: system });
messages.push({ role: 'user', content: prompt });

(async () => {
  const home = process.env.ORGIAST_HOME || os.homedir();
  const ledger = path.join(home, '.claude', 'executor-usage.jsonl');
  const meta = usageCategory({ prompt, caller: 'deepseek-ask.mjs' });
  try {
    await enforceDailyCap({ home, category: meta.category, meta, ledger });
    const r = await fetch(BASE, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'deepseek/deepseek-v4-flash', ...(useReasoner ? {} : gatewayParams('deepseek/deepseek-v4-flash')), messages, max_tokens: maxTok, stream: false }),
    });
    if (!r.ok) { console.error(`DeepSeek失敗 ${r.status}: ${(await r.text().catch(() => '')).slice(0, 300)}`); process.exitCode = 1; return; }
    const j = await r.json();
    const text = j.choices?.[0]?.message?.content ?? '';
    const u = j.usage ?? {};
    console.log(text.trim() || '(出力なし)');
    const cost = executorCostUsd({ provider: 'openrouter', model: 'deepseek/deepseek-v4-flash', ...usageCostFields(u), in: u.prompt_tokens, out: u.completion_tokens });
    console.error(`[openrouter:deepseek/deepseek-v4-flash ${useReasoner ? 'reasoner' : 'chat'}] in=${u.prompt_tokens || 0} out=${u.completion_tokens || 0} 概算$${cost.toFixed(5)}`);
    try { fs.appendFileSync(ledger, JSON.stringify({ t: new Date().toISOString(), ...meta, provider: 'openrouter', ...usageCostFields(u), model: 'deepseek/deepseek-v4-flash', in: u.prompt_tokens || 0, out: u.completion_tokens || 0 }) + '\n'); } catch {}
  } catch (e) { console.error('DeepSeek例外:', e.message); process.exitCode = e.exitCode || 1; }
})();
