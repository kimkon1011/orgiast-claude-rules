import fs from 'node:fs';
import path from 'node:path';
import { loadInterimRules } from './judgment-gate.mjs';

const DEFAULT_SINCE = '2026-12-15T20:02:00+09:00';
const normalizeNewlines = value => String(value ?? '').replace(/\r\n/g, '\n');
function orderSections(text) {
  const matches = [...text.matchAll(/(?:^##\s+(?:指示\s+)?(\d{8}-\d{4}-\d{3}-[\w-]*kaizen-\d{2,3}(?:-\d{2,3})*)\s*$|^指示ID:\s*(\d{8}-\d{4}-\d{3}-[\w-]*kaizen-\d{2,3}(?:-\d{2,3})*)\s*$)/gmu)];
  return matches.map((match, i) => ({ id: match[1] || match[2], text: text.slice(match.index, matches[i + 1]?.index ?? text.length) }));
}
function idTime(id) {
  const m = id.match(/^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})/);
  return Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00+09:00`);
}
function orderFiles(root) {
  const files = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) files.push(...orderFiles(full));
    else if (/^order-.*\.md$/u.test(entry.name)) files.push(full);
  }
  return files;
}
export function auditInterim({ reports, now = new Date(), since = DEFAULT_SINCE, out } = {}) {
  since ||= DEFAULT_SINCE;
  const rules = loadInterimRules(reports, now), orders = [];
  if (reports && fs.existsSync(reports)) for (const file of orderFiles(reports)) {
    const text = normalizeNewlines(fs.readFileSync(file, 'utf8'));
    for (const section of orderSections(text)) if (!orders.some(order => order.id === section.id)) orders.push({ ...section, file });
  }
  const missing = [], legacy = [];
  for (const order of orders) {
    if (idTime(order.id) < Date.parse(since)) { legacy.push(order); continue; }
    const inline = /【暫定ルール】/u.test(order.text), ledger = rules.some(rule => !rule.error && rule.order === order.id);
    if (!inline || !ledger) missing.push({ ...order, inline, ledger, code: 'INTERIM_MISSING' });
  }
  let events = [];
  try { events = normalizeNewlines(fs.readFileSync(path.join(reports, 'approval-chat-watch', 'events.jsonl'), 'utf8')).split('\n').filter(Boolean).map(JSON.parse).filter(row => ['judgment-gate', 'original-text-check', 'order-spec-check', 'premise-source-check', 'correction-head-check'].includes(row.type)); } catch {}
  const metrics = rules.filter(rule => !rule.error).map(rule => {
    const rows = events.filter(event => Date.parse(event.at) >= Date.parse(rule.issuedAt) && event.interim?.some(value => value.id === rule.id));
    const passed = rows.filter(event => event.interim.find(value => value.id === rule.id)?.passed).length;
    const redo = rows.length - passed, last = rows.map(row => row.at).sort().at(-1) || '-';
    const orderDir = reports && fs.readdirSync(reports).find(name => name.endsWith(`-${rule.order}`));
    const unfinished = !orderDir || !fs.existsSync(path.join(reports, orderDir, 'DONE.txt'));
    return { id: rule.id, total: rows.length, passed, redo, last, recurrences: unfinished ? rows.filter(row => !row.ok) : [] };
  });
  const jst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(now)).reduce((parts, part) => ({ ...parts, [part.type]: part.value }), {});
  const updated = `${jst.year}-${jst.month}-${jst.day} ${jst.hour}:${jst.minute} JST`;
  const lines = ['# 暫定ルール監査', `更新: ${updated}`, `発行漏れ: ${missing.length}件`, `旧指示: ${legacy.length}件`];
  for (const row of missing) lines.push(`- INTERIM_MISSING ${row.id}（指示内:${row.inline ? '有' : '無'}／台帳:${row.ledger ? '有' : '無'}）`);
  for (const row of metrics) lines.push(`- ${row.id}: 対象 ${row.total}件・合格 ${row.passed}・差し戻し ${row.redo}・最後 ${row.last}${row.recurrences.length ? `／カイゼン未完中の再発 ${row.recurrences.length}` : ''}`);
  const text = lines.slice(0, 20).join('\n') + '\n', output = out || path.join(reports, 'kaizen-interim', 'STATUS.md');
  fs.mkdirSync(path.dirname(output), { recursive: true }); fs.writeFileSync(output, text);
  return { exitCode: missing.length ? 2 : 0, findings: missing, legacy: legacy.length, metrics, text, out: output };
}
