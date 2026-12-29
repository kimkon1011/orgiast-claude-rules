import fs from 'node:fs';

const scopeUrl = new URL('../../config/account-scope.json', import.meta.url);
const paceUrl = new URL('../../config/claude-pace.json', import.meta.url);

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

export function loadAccountScope(file = scopeUrl) {
  return readJson(file);
}

export function normalizePc(pc) {
  const value = String(pc ?? '').normalize('NFKC').trim();
  if (/^kim-pc$/i.test(value)) return '000';
  if (/^\d{1,3}$/.test(value)) return value.padStart(3, '0');
  return value.match(/(?:^|\D)(\d{3})(?=\D|$)/)?.[1] ?? value;
}

/** config is the existing claude-pace.json object, not a second PC map. */
export function accountForPc(pc, config = readJson(paceUrl)) {
  const normalized = normalizePc(pc);
  if (!normalized) return null;
  for (const [account, meta] of Object.entries(config?.accounts ?? {})) {
    if (Array.isArray(meta?.pcs) && meta.pcs.some((candidate) => normalizePc(candidate) === normalized)) return account;
  }
  return null;
}

export function isRestrictedPc(pc, { scope = loadAccountScope(), paceConfig } = {}) {
  const account = accountForPc(pc, paceConfig);
  return Boolean(account && Array.isArray(scope?.restricted?.[account]?.allowedCategories));
}

export function isPcAllowedFor(pc, category, { scope = loadAccountScope(), paceConfig } = {}) {
  const account = accountForPc(pc, paceConfig);
  const allowed = scope?.restricted?.[account]?.allowedCategories;
  // Missing/unreadable config preserves the existing selection behavior.
  return !Array.isArray(allowed) || allowed.includes(category);
}

export function filterPcsFor(category, pcs, options) {
  return (pcs ?? []).filter((pc) => isPcAllowedFor(pc, category, options));
}

export function nonEventFallbackPcs() {
  const scope = loadAccountScope();
  return filterPcsFor('other', Array.isArray(scope?.nonEventFallbackOrder) ? scope.nonEventFallbackOrder : [], { scope });
}

export function taskCategory(task) {
  if (task != null && Object.hasOwn(task, 'category')) return typeof task.category === 'string' && task.category.trim() ? task.category : 'other';
  return /展示会|ブース|イベント|出展企業|Reブース|物産展|催事|音響|照明|司会/.test(`${task?.title ?? ''}\n${task?.prompt ?? ''}`)
    ? 'event-sales' : 'other';
}
