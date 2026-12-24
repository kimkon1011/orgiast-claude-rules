import { readFile, open } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';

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
    const { fiveHourPct,sevenDayPct } = entry;
    const resets = [];
    if (fiveHourPct >= 85) resets.push(iso(entry.fiveHourResetsAt));
    if (sevenDayPct >= 95) resets.push(iso(entry.sevenDayResetsAt));
    const until = resets.length ? (resets.includes(null) ? null : resets.sort().at(-1)) : iso(hold.until);
    return { status:resets.length ? 'limit' : hold.hold || entry.hold ? 'hold' : 'ok',
      hold:!!resets.length || hold.hold || entry.hold,until,fiveHourPct,sevenDayPct,measuredAt };
  } catch { return unknown(); }
}

export function paceDecision(pace, count, max) {
  return { stop:pace.status !== 'unknown' && (pace.fiveHourPct >= 85 || pace.sevenDayPct >= 95),
    urgentOnly:count >= max || pace.status !== 'unknown' && pace.hold };
}
