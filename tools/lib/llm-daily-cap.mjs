import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { categoryConfig } from '../llm-category.mjs';
import { updateLlmState } from './llm-state.mjs';

export const DAILY_CAP_EXIT = 75;
const jstDay = now => new Date(now + 9 * 3600000).toISOString().slice(0, 10);

export function takeDailySlot({ home, category, job, now = Date.now(), cap = categoryConfig.categories[category]?.dailyCapPerJob }) {
  if (!(cap > 0)) return { ok: true };
  const day = jstDay(now);
  const key = JSON.stringify([category, job]);
  return updateLlmState(path.join(home, '.claude', 'llm-daily-cap.json'), state => {
    if (state.day !== day) Object.assign(state, { day, counts: {} });
    const entry = state.counts[key] ||= { used: 0 };
    if (entry.used < cap) return { ok: true, used: ++entry.used, cap };
    const first = !entry.notified;
    entry.notified = true;
    return { ok: false, used: entry.used, cap, first, day };
  });
}

export async function enforceDailyCap({ home, category, meta, ledger, now, notify, items }) {
  let slot;
  try { slot = takeDailySlot({ home, category, job: meta.job, now }); }
  catch (error) { throw Object.assign(error, { exitCode: DAILY_CAP_EXIT }); }
  if (slot.ok) return;
  const { cap, used, first, day } = slot;
  const message = `[daily-cap] ${day} JST ${category} ${meta.job}: ${used}/${cap} 回に達したため保留しました`;
  if (ledger) {
    try {
      fs.mkdirSync(path.dirname(ledger), { recursive: true });
      fs.appendFileSync(ledger, JSON.stringify({
        ...meta, t: new Date(now ?? Date.now()).toISOString(), category, provider: 'none', model: 'none',
        status: 'daily_cap', cap, used, ...(items && { items }),
      }) + '\n');
    } catch (error) { console.error(`[daily-cap] 台帳: ${error.message}`); }
  }
  if (first) {
    try {
      const addItem = notify ?? (await import('../kim-inbox.mjs')).addItem;
      const key = createHash('sha256').update(JSON.stringify([day, category, meta.job])).digest('hex').slice(0, 20);
      await addItem(home, { kind: 'info', forceKind: true, source: 'llm-daily-cap', text: message, dedupeKey: `llm-daily-cap:${key}` }, { drain: false, localOnly: true });
    } catch (error) { console.error(`[daily-cap] kim-inbox: ${error.message}`); }
  }
  throw Object.assign(new Error(message), { exitCode: DAILY_CAP_EXIT });
}
