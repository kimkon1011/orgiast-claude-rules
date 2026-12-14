import path from 'node:path';

export const JOB_CATEGORY = Object.freeze({
  'line-digest': 'digest',
  'fleet-mail': 'jp_reply_draft',
  'stalled-session-hourly': 'summarize',
  'nightly-batch': 'summarize',
  'cost-improve-loop': 'summarize',
  patrol: 'classification',
});

export const X_CATEGORIES = Object.freeze(['x_post', 'x_reply', 'x_research', 'x_related']);

export const CATEGORY_ALIASES = Object.freeze({
  jp_reply: 'jp_reply_draft',
  code: 'code_routine',
  transcript: 'extraction',
});

export function normalizeCategory(value) {
  const category = String(value || '').trim().toLowerCase();
  return category ? (CATEGORY_ALIASES[category] || category) : '';
}

export function resolveCategory({ explicit = '', env = '', job = '', caller = '', script = '' } = {}) {
  const direct = normalizeCategory(explicit);
  if (direct) return { category: direct, source: 'flag' };
  const fromEnv = normalizeCategory(env);
  if (fromEnv) return { category: fromEnv, source: 'env' };
  for (const name of [job, caller]) {
    const mapped = JOB_CATEGORY[String(name || '').trim().toLowerCase()];
    if (mapped) return { category: mapped, source: 'job' };
  }
  const base = path.basename(String(script || '')).replace(/\.[^.]+$/, '').toLowerCase();
  if (JOB_CATEGORY[base]) return { category: JOB_CATEGORY[base], source: 'script' };
  return { category: '', source: 'none' };
}

export function isXCategory(category) {
  return X_CATEGORIES.includes(normalizeCategory(category));
}

export function providerAllowed({ provider, category, restrictions } = {}) {
  const allowed = restrictions?.[provider]?.allowedCategories;
  if (!Array.isArray(allowed)) return true;
  const normalized = normalizeCategory(category);
  return Boolean(normalized) && allowed.map(normalizeCategory).includes(normalized);
}

export function laneFor(category, routing) {
  return routing?.categories?.[normalizeCategory(category)]?.lane || '';
}
