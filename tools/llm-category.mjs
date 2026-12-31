import fs from 'node:fs';
import { usageOrigin, scriptName, parentCommand } from './lib/usage-origin.mjs';
export { scriptName, parentCommand } from './lib/usage-origin.mjs';
import { enqueueFuwa } from './fuwa-lane.mjs';

export const categoryConfig = JSON.parse(fs.readFileSync(new URL('./cheap-ai-routing.json', import.meta.url), 'utf8'));
export const canonicalCategory = value => ({ jp_reply: 'jp_reply_draft' }[String(value || '').trim().toLowerCase()] || String(value || '').trim().toLowerCase());
export const isFuwaCategory = category => categoryConfig.categories[canonicalCategory(category)]?.lane === 'fuwa';
export const isMeteredBlockedCategory = category => categoryConfig.meteredBlockedCategories.some(value => canonicalCategory(value) === canonicalCategory(category));
export const isXCategory = category => ['x_research', 'x_fetch', 'x_post', 'x_trend'].includes(canonicalCategory(category));
export const isGrokCandidate = candidate => candidate?.provider === 'grok' || /^x-ai\/grok/i.test(candidate?.model || '');
export const isHealthPrompt = prompt => ['Reply with exactly: PONG', 'Reply with exactly: ok', 'Reply with OK only'].includes(String(prompt || '').trim());

export function resolveCategory({ flag, prompt = '', env = process.env, getParent = parentCommand, defaults = categoryConfig.callerDefaults, cwd = process.cwd() } = {}) {
  let callerScript = scriptName(env.ORGIAST_CALLER) || String(env.ORGIAST_CALLER || '');
  let category = String(flag || '').trim().toLowerCase(), categorySource = 'flag';
  if (!category) { category = String(env.ORGIAST_LLM_CATEGORY || '').trim().toLowerCase(); categorySource = 'env'; }
  if (!category && isHealthPrompt(prompt)) { category = 'health_probe'; categorySource = 'probe'; }
  if (!category) {
    if (!callerScript) { try { callerScript = scriptName(getParent()); } catch {} }
    category = defaults?.[callerScript] || defaults?.[`${callerScript}.mjs`] || '';
    categorySource = category ? 'caller-default' : 'none';
  }
  return { category: canonicalCategory(category), categorySource, ...(callerScript ? { callerScript } : {}), cwd };
}

// Shared by direct ledger writers as well as the CLI. Unknown callers stay visible.
export function usageCategory({ category, prompt, caller, env = process.env } = {}) {
  const meta = resolveCategory({ flag: category, prompt, env: { ...env, ORGIAST_CALLER: env.ORGIAST_CALLER || caller }, getParent: () => '' });
  if (!meta.category && env.ORGIAST_CALLER && caller) {
    const fallback = resolveCategory({ env: { ORGIAST_CALLER: caller }, getParent: () => '' });
    meta.category = fallback.category;
    meta.categorySource = fallback.categorySource;
  }
  return { ...meta, caller: caller || meta.callerScript || 'unknown', ...usageOrigin({ env, callerScript: meta.callerScript }) };
}

export function requestFuwaOverflow({ home, category, caller = 'llm-ask', prompt, job = caller }) {
  try { return enqueueFuwa({ home, category, job, prompt: prompt || `${caller} の溢れ` }); }
  catch (error) { console.error(`[fuwa] ${error.message}`); }
}
