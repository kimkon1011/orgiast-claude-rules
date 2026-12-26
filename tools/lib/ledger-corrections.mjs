import fs from 'node:fs';
import path from 'node:path';
import { acquireLock } from './progress-file-lock.mjs';
import { parseOriginalRefs } from './original-text-check.mjs';

const dir = reports => path.join(reports, 'ledger-corrections');
const file = reports => path.join(dir(reports), 'corrections.jsonl');
const oneLine = value => String(value ?? '').replace(/\s+/g, ' ').replace(/\|/g, '\\|');

export function extractLedgerRefs(text) {
  return [...new Set([
    ...String(text).matchAll(/AW-\d{3}-[0-9a-f]{8}|JG-[\w-]+|\d{8}-\d{4}-\d{3}-[\w-]+/gu),
  ].map(m => m[0]).concat(parseOriginalRefs(text).filter(r => r.kind === 'doc').map(r => r.id)))];
}

export function loadCorrections(reports) {
  if (!reports) return [];
  let text;
  try { text = fs.readFileSync(file(reports), 'utf8'); } catch { return []; }
  const rows = new Map();
  for (const line of text.split('\n').filter(Boolean)) {
    try {
      const row = JSON.parse(line);
      if (row.type === 'applied') {
        if (rows.has(row.id)) rows.set(row.id, { ...rows.get(row.id), applied: true, application: row });
      } else if (row.id && !rows.has(row.id)) rows.set(row.id, row);
    } catch { /* 途中で止まった行だけ読み飛ばす。 */ }
  }
  return [...rows.values()];
}

function writeStatus(reports) {
  const rows = loadCorrections(reports).filter(row => !row.applied);
  const lines = ['# 台帳の訂正（K-050）', '', '| ID | 原文 | 誤った要約 | 原文の訂正文 | 関係する台帳ID | 反映先 | 反映状態 |', '|---|---|---|---|---|---|---|'];
  for (const row of rows) lines.push(`| ${row.id} | ${oneLine(row.ref.raw)} | ${oneLine(row.wrong)} | ${oneLine(row.corrected)} | ${oneLine((row.ledgerRefs || []).join('・') || '未特定')} | ${oneLine((row.ledgerRefs || []).join('・') || '担当台帳（未特定）')} | 未反映 |`);
  const target = path.join(dir(reports), 'status.md'), temp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(temp, lines.join('\n') + '\n'); fs.renameSync(temp, target);
}

function locked(reports, fn) {
  const lockPath = path.join(dir(reports), '.lock');
  let release;
  const wait = new Int32Array(new SharedArrayBuffer(4));
  for (let i = 0; i < 40 && !release; i++) {
    release = acquireLock(lockPath);
    if (!release) Atomics.wait(wait, 0, 0, 25);
  }
  if (!release) throw new Error('台帳訂正をロックできません');
  try { return fn(); } finally { release(); }
}

export function recordCorrection(reports, correction, { sourceMessageId, chatID, ledgerRefs = [], at = new Date().toISOString() } = {}) {
  return locked(reports, () => {
    const previous = loadCorrections(reports).find(row => row.id === correction.id);
    if (!previous) {
      const refs = [...new Set([...(Array.isArray(ledgerRefs) ? ledgerRefs : extractLedgerRefs(ledgerRefs)), ...extractLedgerRefs(correction.wrong), ...(correction.ref.kind === 'doc' ? [correction.ref.id] : [])])];
      fs.appendFileSync(file(reports), JSON.stringify({ ...correction, type: 'correction', sourceMessageId, chatID, ledgerRefs: refs, at }) + '\n');
    }
    writeStatus(reports);
    return previous || correction;
  });
}

export function markApplied(reports, id, { by, at = new Date().toISOString(), where } = {}) {
  if (!by?.trim() || !where?.trim()) throw new Error('反映者 by と反映先 where が必要です');
  return locked(reports, () => {
    const row = loadCorrections(reports).find(row => row.id === id);
    if (!row) throw new Error('訂正IDが見つかりません');
    if (!row.applied) fs.appendFileSync(file(reports), JSON.stringify({ type: 'applied', id, by, at, where }) + '\n');
    writeStatus(reports);
    return { ...row, applied: true };
  });
}

export function applyToApprovalWaitingItems(items, corrections) {
  return items.map(item => {
    const text = [item.fullText, item.nextKim, item.title].filter(Boolean).join('\n');
    const correction = [...corrections].reverse().find(row => (row.ref?.id && text.includes(row.ref.id)) || (row.wrong && text.includes(row.wrong)) || row.ledgerRefs?.some(ref => text.includes(ref)));
    return correction ? { ...item, originalCorrection: { id: correction.id, corrected: correction.corrected, ref: correction.ref.raw } } : { ...item };
  });
}
