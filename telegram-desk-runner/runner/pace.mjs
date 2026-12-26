import { readFile, open } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';

const fiveLimit = 85, weekLimit = 95, humanLimit = 97;
export const unknown = () => ({ status:'unknown',hold:false,until:null,fiveHourPct:null,sevenDayPct:null,measuredAt:null });
const iso = value => Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;

async function lastLine(path) {
  const f = await open(path,'r');
  try {
    const { size } = await f.stat();
    const buffer = Buffer.alloc(Math.min(size,256*1024));
    await f.read(buffer,0,buffer.length,size-buffer.length);
    return JSON.parse(buffer.toString().trimEnd().split('\n').at(-1));
  } finally { await f.close(); }
}

export async function readPace(dir = join(homedir(),'.claude'), now = Date.now()) {
  try {
    const [hold,entry] = await Promise.all([
      readFile(join(dir,'claude-pace-hold.json'),'utf8').then(JSON.parse),
      lastLine(join(dir,'claude-pace-ledger.jsonl')),
    ]);
    const measuredAt = iso(entry.ts ?? entry.measuredAt ?? hold.writtenAt);
    const fresh = value => value && now-Date.parse(value) <= 3*3600_000 && Date.parse(value) <= now+60_000;
    if (!fresh(measuredAt) || !fresh(iso(hold.writtenAt)) || [entry,hold].some(x =>
      typeof x.status !== 'string' || x.status === 'unmeasurable' || typeof x.hold !== 'boolean')
      || ![entry.sevenDayPct,entry.fiveHourPct].every(n => Number.isFinite(n) && n>=0 && n<=100)) return unknown();
    const fiveReset = Date.parse(entry.fiveHourResetsAt) <= now;
    const weekReset = Date.parse(entry.sevenDayResetsAt) <= now;
    const fiveHourPct = fiveReset ? 0 : entry.fiveHourPct;
    const sevenDayPct = weekReset ? 0 : entry.sevenDayPct;
    // 人の依頼の解除時刻には、社内票だけを止める枠を含めない。
    const claudeBlocked = Math.max(fiveHourPct,sevenDayPct) >= humanLimit;
    const resets = [];
    if (fiveHourPct >= (claudeBlocked ? humanLimit : fiveLimit)) resets.push(iso(entry.fiveHourResetsAt));
    if (sevenDayPct >= (claudeBlocked ? humanLimit : weekLimit)) resets.push(iso(entry.sevenDayResetsAt));
    const held = (hold.hold || entry.hold) && !(Date.parse(hold.until) <= now)
      && !(fiveReset && entry.fiveHourPct >= fiveLimit || weekReset && entry.sevenDayPct >= weekLimit);
    const until = resets.length ? (resets.includes(null) ? null : resets.sort().at(-1)) : held ? iso(hold.until) : null;
    return { status:resets.length ? 'limit' : held ? 'hold' : 'ok',
      hold:!!resets.length || held,until,fiveHourPct,sevenDayPct,measuredAt };
  } catch { return unknown(); }
}

export function paceDecision(pace, count = 0, max = Infinity) {
  return { claudeBlocked:pace.status !== 'unknown' && Math.max(pace.fiveHourPct,pace.sevenDayPct) >= humanLimit,
    stop:pace.status !== 'unknown' && (pace.fiveHourPct >= fiveLimit || pace.sevenDayPct >= weekLimit),
    urgentOnly:count >= max || pace.status !== 'unknown' && pace.hold };
}
