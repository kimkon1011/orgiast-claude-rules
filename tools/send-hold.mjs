#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { isEntry } from './is-entry.mjs';
import { listAll, listOpen, show, withdraw } from './lib/send-hold.mjs';

export function stats(rows, days = 7, now = Date.now()) {
  if (!(Number.isFinite(days) && days > 0)) throw Error('--days は正の数です');
  const counts = { held:0, resent:0, withdrawn:0, escalated:0 };
  const durations = [];
  let total = 0;
  for (const row of rows) {
    if (Date.parse(row.createdAt) < now - days * 86400000) continue;
    total++;
    counts[row.state]++;
    if (row.closedAt) durations.push(Date.parse(row.closedAt) - Date.parse(row.createdAt));
  }
  durations.sort((a,b) => a-b);
  const n = durations.length;
  const medianMinutes = n ? (durations[Math.floor((n-1)/2)] + durations[Math.floor(n/2)]) / 120000 : null;
  return { days, total, counts, medianMinutes };
}
export function main([cmd,...args] = process.argv.slice(2)) {
  const { values:v } = parseArgs({ args, options:{
    id:{type:'string'}, reason:{type:'string'}, json:{type:'boolean'}, days:{type:'string',default:'7'},
  } });
  let result;
  switch (cmd) {
    case 'list':
      result = listOpen();
      if (!v.json) {
        for (const r of result) console.log(r.id,r.createdAt,r.channel,r.to || '宛先不明',r.checks.join(','),r.lastPass ? '再検査合格' : '');
        return;
      }
      break;
    case 'show': result = show(v.id); break;
    case 'withdraw':
      result = withdraw(v.id,v.reason);
      if (!result) throw Error('すでに終了しています');
      break;
    case 'stats': result = stats(listAll(),Number(v.days)); break;
    default: throw Error('list [--json] | show --id ID | withdraw --id ID --reason 理由 | stats --days 7 --json');
  }
  console.log(JSON.stringify(result,null,2));
}
if (isEntry(import.meta.url)) {
  try { main(); } catch (e) { console.error(e.message); process.exitCode = 1; }
}
