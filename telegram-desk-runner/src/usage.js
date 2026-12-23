import { business } from './routing.js';

export const tierOf = value => ['program','light','routine','full'].includes(value) ? value : 'full';

const pct = n => Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
export const percentages = pace => ({ fiveHourPct:pct(pace?.fiveHourPct), sevenDayPct:pct(pace?.sevenDayPct) });

const timestamp = s => typeof s === 'string' && s.length === 24 && Number.isFinite(Date.parse(s))
  && new Date(s).toISOString() === s;

// 自由記述は受け取らず、票の属性は窓口の値を優先する。
export function usageRecord(row, data) {
  if (!data || typeof row.id !== 'string' || !/^[a-z0-9-]{1,80}$/i.test(row.id)
      || !timestamp(data.startedAt) || !timestamp(data.endedAt)
      || !Number.isSafeInteger(data.launches) || data.launches < 0
      || !['claude','codex',null].includes(data.engine)
      || !['text','human','url','waiting','failed','paused','stopped','lost','proposed'].includes(data.state)) return null;
  const { startedAt, endedAt, launches, engine, state } = data;
  return { ticketId:row.id, business:business(row.business).id, tier:tierOf(row.tier),
    engine, switched:data.switched === true, launches, startedAt, endedAt,
    seconds:Math.max(0, Date.parse(endedAt)-Date.parse(startedAt))/1000, state,
    start:percentages(data.start), end:percentages(data.end) };
}

export function saveUsage(tx, row, data) {
  if (data === undefined) return;
  try {
    const entry = usageRecord(row,data);
    if (!entry || JSON.stringify(entry).length > 1024) throw Error();
    row.usage = [...(row.usage ?? []).slice(-19), entry];
    tx.put(row.incidentId ? 'internal' : 'rows', row.id, row);
  } catch {
    console.warn('実行記録を票に保存できませんでした');
  }
}
