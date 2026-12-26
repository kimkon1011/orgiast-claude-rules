import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { categoryConfig } from '../llm-category.mjs';
import { updateLlmState } from './llm-state.mjs';

export const DAILY_CAP_EXIT = 75;
const jstDay = now => new Date(now + 9 * 3600000).toISOString().slice(0, 10);

const DAY = 86400000;

function localLimit(home, category) {
  try {
    const file = path.join(home, '.claude', 'llm-cap.local.json');
    const limit = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))?.[category];
    if (Number.isFinite(limit?.perDay) && limit.perDay > 0) return limit;
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('[daily-cap] llm-cap.local.json:', error.message.replace(/[\r\n]+/g, ' '));
  }
}

export function takeDailySlot({ home, category, job, now = Date.now(), cap = categoryConfig.categories[category]?.dailyCapPerJob }) {
  const limit = localLimit(home, category);
  if (!(cap > 0) && !limit) return { ok: true };
  const day = jstDay(now);
  const key = JSON.stringify([category, job]);
  return updateLlmState(path.join(home, '.claude', 'llm-daily-cap.json'), state => {
    if (state.day !== day) Object.assign(state, { day, counts: {} });
    const entry = state.counts[key];
    if (cap > 0 && entry?.used >= cap) {
      const first = !entry.notified;
      entry.notified = true;
      return { ok: false, used: entry.used, cap, first, day };
    }
    if (limit) {
      const rolling = state.rolling ||= {};
      const rows = rolling[category] = (rolling[category] || []).filter(([t]) => t > now - DAY);
      const { perDay, reserved } = limit;
      const jobs = new Set(Array.isArray(reserved?.jobs) ? reserved.jobs : []);
      let used = rows.length, ceiling = perDay;
      if (used < perDay && jobs.size && !jobs.has(job) && Number.isFinite(reserved.calls) && reserved.calls > 0) {
        ceiling = Math.max(0, perDay - reserved.calls);
        used = rows.filter(([, name]) => !jobs.has(name)).length;
      }
      if (used >= ceiling) {
        const blocked = state.blocked ||= {};
        if (!blocked[key] || blocked[key].since <= now - DAY) blocked[key] = { since: now, count: 0 };
        const first = ++blocked[key].count === 1;
        return { ok: false, used, cap: ceiling, first, day, capScope: 'total' };
      }
      rows.push([now, job]);
    }
    if (!(cap > 0)) return { ok: true };
    const counter = state.counts[key] ||= { used: 0 };
    return { ok: true, used: ++counter.used, cap };
  });
}

export async function enforceDailyCap({ home, category, meta, ledger, now, notify, items }) {
  let slot;
  try { slot = takeDailySlot({ home, category, job: meta.job, now }); }
  catch (error) { throw Object.assign(error, { exitCode: DAILY_CAP_EXIT }); }
  if (slot.ok) return;
  const { cap, used, first, day, capScope = 'job' } = slot;
  const total = capScope === 'total';
  const period = total ? 'PC合計 直近24時間' : `${day} JST`;
  const message = `[daily-cap] ${period} ${category} ${meta.job}: ${used}/${cap} 回に達したため保留しました`;
  if (ledger && (!total || first)) {
    try {
      fs.mkdirSync(path.dirname(ledger), { recursive: true });
      fs.appendFileSync(ledger, JSON.stringify({
        ...meta, t: new Date(now ?? Date.now()).toISOString(), category, provider: 'none', model: 'none',
        status: 'daily_cap', capScope, cap, used, ...(items && { items }),
      }) + '\n');
    } catch (error) { console.error(`[daily-cap] 台帳: ${error.message}`); }
  }
  if (first) {
    try {
      const addItem = notify ?? (await import('../kim-inbox.mjs')).addItem;
      const key = createHash('sha256').update(JSON.stringify([total ? now ?? Date.now() : day, category, meta.job])).digest('hex').slice(0, 20);
      await addItem(home, { kind: 'info', forceKind: true, source: 'llm-daily-cap', text: message, dedupeKey: `llm-daily-cap:${key}` }, { drain: false, localOnly: true });
    } catch (error) { console.error(`[daily-cap] kim-inbox: ${error.message}`); }
  }
  throw Object.assign(new Error(message), { exitCode: DAILY_CAP_EXIT });
}
