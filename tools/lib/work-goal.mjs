import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { evaluateStopReport } from './goal-check.mjs';

const hash = s => createHash('sha256').update(s.normalize('NFKC').replace(/\s/g, '')).digest('hex').slice(0, 12);
const idRe = /\d{8}-\d{4}-[A-Za-z0-9._-]+/;
export function rawSections(text, pc, mtime) {
  const matches = [...String(text).matchAll(/^##\s+.*$/gm)];
  return matches.map((m, i) => {
    const body = text.slice(m.index, matches[i+1]?.index ?? text.length), title = m[0];
    const orderId = title.match(/指示ID\s*[:：]\s*([A-Za-z0-9._-]+)/)?.[1] || '';
    const date = title.match(/(\d{4}-\d\d-\d\d)[^\n]*?(\d{2}:[0-9x]{2})(?:\s*[〜~～-]\s*(\d{2}:[0-9x]{2}))?/i);
    const parsed = date && Date.parse(`${date[1]}T${(date[3] || date[2]).replace(/x/gi, '9')}:00+09:00`);
    const at = Number.isFinite(parsed) ? new Date(parsed).toISOString() : new Date(mtime).toISOString();
    return { body, title, orderId, at, pc, line: text.slice(0, m.index).split('\n').length };
  });
}
export function sections(text, pc, mtime) {
  return rawSections(text, pc, mtime).flatMap(({ body, title, orderId, at, line }) => {
    const result = evaluateStopReport(body);
    const records = result.checks.map(c => ({ key: c.sourceOrderId || hash(c.goal), pc, goal: c.goal, source: c.source, check: c, orderId, at, title, line, kind: result.violations.find(v => v.index === c.index && v.kind === 'STOP_WITHOUT_REASON')?.kind || '' }));
    if (!records.length && result.violations.some(v => v.kind === 'NO_GOAL_CHECK')) records.push({ key: orderId || hash(title), pc, goal: title, source: orderId, orderId, at, title, line, kind: 'NO_GOAL_CHECK', remaining: result.hits.map(h => h.sentence).join('\n') });
    return records;
  });
}
export function readSummaries(dir, pcs = []) {
  const names = fs.readdirSync(dir).filter(n => /^summary-[A-Za-z0-9._-]+\.md$/.test(n) && (!pcs.length || pcs.includes(n.slice(8,-3))));
  return names.flatMap(name => { const file = path.join(dir,name); return sections(fs.readFileSync(file,'utf8'), name.slice(8,-3), fs.statSync(file).mtime); });
}
export function groupLatest(records) {
  const latest = new Map();
  for (const record of records) if (!latest.has(record.key) || record.at > latest.get(record.key).at) latest.set(record.key, record);
  return [...latest.values()];
}
export function classify(record, now, policy) {
  const c = record.check, elapsed = (now - Date.parse(record.at)) / 60000;
  if (c?.remainingNone) return { status: 'done', kind: '', elapsed };
  if (record.kind && elapsed >= policy.idleMinutes) return { status: 'open', kind: record.kind, elapsed };
  if (c?.continuing && elapsed >= policy.idleMinutes * 3) return { status: 'open', kind: 'CONTINUING_IDLE', elapsed };
  if (c?.reasonCode) {
    if (c.reasonCode === 6 && c.nextDue && /^\d{4}-\d\d-\d\d/.test(c.nextDue)) {
      const value = c.nextDue.replace(' ', 'T'); const due = Date.parse(value + (/[zZ]|[+-]\d\d:\d\d$/.test(value) ? '' : '+09:00'));
      if (Number.isFinite(due) && now > due) return { status: 'open', kind: 'REASON_OVERDUE', elapsed };
    }
    return { status: 'waiting', kind: 'WAITING', elapsed, reasonCode: c.reasonCode };
  }
  return { status: 'open', kind: '', elapsed };
}
export { idRe };
