import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { usageRecord } from '../src/usage.js';
import { usagePath } from './usage.mjs';

const sum = values => Number(values.reduce((total,n) => total+n,0).toFixed(6));

export function summarize(records) {
  function group(key) {
    const groups = Map.groupBy(records, r => r[key] ?? '未起動');
    return [...groups].map(([name,rows]) => {
      const times = rows.map(r => r.seconds).sort((a,b) => a-b);
      const count = times.length;
      const medianSeconds = sum([times[Math.floor((count-1)/2)],times[Math.floor(count/2)]])/2;
      // 未計測と枠のリセットは消費に数えない。
      const deltas = rows.flatMap(({start,end}) =>
        Number.isFinite(start.sevenDayPct) && Number.isFinite(end.sevenDayPct)
          ? [Math.max(0,end.sevenDayPct-start.sevenDayPct)] : []);
      return { [key]:name, count, medianSeconds, totalSeconds:sum(times),
        sevenDayIncrease:deltas.length ? sum(deltas) : null, launches:sum(rows.map(r => r.launches)) };
    });
  }
  return { tier:group('tier'), business:group('business'), engine:group('engine') };
}

export async function readRecords(file, since = -Infinity) {
  const records = [];
  try {
    const lines = createInterface({ input:createReadStream(file), crlfDelay:Infinity });
    for await (const line of lines) {
      if (!line.trim()) continue;
      try {
        const data = JSON.parse(line);
        const record = usageRecord({ id:data.ticketId, business:data.business, tier:data.tier },data);
        if (record && Date.parse(record.startedAt) >= since) records.push(record);
      } catch { /* 書き込み途中の行を飛ばす */ }
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return records;
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({ options:{ since:{ type:'string' }, json:{ type:'boolean' } } });
    const since = values.since === undefined ? undefined : Date.parse(values.since);
    if (Number.isNaN(since)) throw Error();
    const records = await readRecords(usagePath(),since);
    const report = summarize(records);
    if (!records.length) console.log(values.json ? JSON.stringify({ message:'記録なし', ...report }) : '記録なし');
    else if (values.json) console.log(JSON.stringify(report));
    else for (const rows of Object.values(report)) console.table(rows);
  } catch {
    console.error('集計できませんでした。記録ファイルと --since <ISO> を確認してください');
    process.exitCode = 1;
  }
}
