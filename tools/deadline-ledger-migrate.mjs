#!/usr/bin/env node
// 期限台帳の一本化（2026-12-07 金さん決定）。
//   node tools/deadline-ledger-migrate.mjs --target <正本ID> --from <統合元ID> [--from ...] [--apply] [--backup-dir <dir>]
// 1) 統合元の「期限台帳」「候補」を正本の「期限台帳」へ寄せる（重複は出典ID・件名＋期日で除外、ID は振り直し）
// 2) 状態を 未完了／完了 に正規化
// 3) 完了行を「完了アーカイブ」へ移す（先にコピー、読み戻してから元行を削除）
// 既定は dry-run。--apply の前に読んだ全行を backup-dir へ JSON 保存する。
import fs from 'node:fs';
import path from 'node:path';
import { createSheetsClient, quoteTab } from './lib/sheets-dwd.mjs';
import { gwsFetch } from './lib/gws-proxy.mjs';
import { ARCHIVE_TAB, readArchive, HEADERS, createLedger, googleClient, isDuplicate, nextId, normalizeStatus, serializeRow, withLedgerLock, defaultHome } from './deadline-ledger.mjs';
import { isEntry } from './is-entry.mjs';

const MAIN = '期限台帳', CAND = '候補';
const SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const batchUrl = id => `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}:batchUpdate`;

export function plan({ target, sources }) {
  const all = [...target.main, ...target.candidates, ...(target.archive || [])];
  const incoming = [], skipped = [];
  for (const source of sources) {
    // 未承認の旧候補は旧「候補」シートに据え置く（取り込むと期限切れ通知が溢れるため）。承認済みは主シート側にある。
    for (const [tab, rows] of [[MAIN, source.main]]) {
      for (const row of rows) {
        // 候補の完了＝台帳へ承認済み（本体は主シート側にある）
        if (tab === CAND && normalizeStatus(row.status) === '完了') { skipped.push({ from: source.id, tab, id: row.id, reason: '承認済み候補' }); continue; }
        if (isDuplicate(row, all)) { skipped.push({ from: source.id, tab, id: row.id, reason: '重複' }); continue; }
        const notes = `${tab === CAND ? '【候補・要確認】' : ''}旧台帳${source.id.slice(0, 6)}の${row.id}\n${row.notes || ''}`.trim();
        const next = { ...row, id: nextId(all), status: normalizeStatus(row.status), notes };
        all.push(next); incoming.push(next);
      }
    }
  }
  return { incoming, skipped };
}

async function readAll(sheets, id) {
  const ledger = createLedger({ sheets, config: { sheetId: id } });
  let candidates = [];
  try { candidates = await ledger.read(CAND); } catch (e) { if (!/400|Unable to parse range/.test(e.message)) throw e; }
  return { id, main: await ledger.read(MAIN), candidates };
}

export async function migrate({ target: targetId, from, apply = false, backupDir, sheets = createSheetsClient({ fetchImpl: gwsFetch }), request = googleClient() }) {
  const ledger = createLedger({ sheets, config: { sheetId: targetId } });
  const target = await readAll(sheets, targetId);
  target.archive = await readArchive(ledger);
  const sources = [];
  for (const id of from) sources.push(await readAll(sheets, id));
  if (apply && sources.length) {
    fs.mkdirSync(backupDir, { recursive: true });
    for (const book of [target, ...sources]) fs.writeFileSync(path.join(backupDir, `${book.id}.json`), JSON.stringify({ main: book.main, candidates: book.candidates }, null, 2));
  }
  const { incoming, skipped } = plan({ target, sources });
  const raw = await sheets.get(targetId, `${quoteTab(MAIN)}!A1:Q`);
  const si = raw[0].indexOf('状態');
  const rewrites = target.main.filter(r => r.status !== '完了' && (raw[r.rowNumber - 1]?.[si] ?? '') !== r.status);
  const doneTarget = target.main.filter(r => r.status === '完了');
  const doneIncoming = incoming.filter(r => r.status === '完了');
  const summary = { target: targetId, mainRows: target.main.length, incoming: incoming.length, skipped: skipped.length, statusRewrites: rewrites.length, toArchive: doneTarget.length + doneIncoming.length, afterMain: target.main.length - doneTarget.length + incoming.length - doneIncoming.length };
  if (!apply) return { dryRun: true, ...summary, skippedSample: skipped.slice(0, 5) };

  if (!(await sheets.metadata(targetId)).sheets.some(s => s.properties.title === ARCHIVE_TAB)) {
    await request(batchUrl(targetId), { scope: SCOPE, method: 'POST', body: { requests: [{ addSheet: { properties: { title: ARCHIVE_TAB, gridProperties: { columnCount: 17, frozenRowCount: 1 } } } }] } });
    await sheets.update(targetId, `${quoteTab(ARCHIVE_TAB)}!A1`, [HEADERS]);
  }
  // 過去に再利用されたIDだけでは別案件のコピーを確認できない。
  const archiveKey = r => JSON.stringify([r.id, r.sourceId, r.title, r.due, r.detectedAt]);
  const archivedBefore = new Set(target.archive.map(archiveKey));
  const live = incoming.filter(r => r.status !== '完了');
  if (live.length) await sheets.append(targetId, `${quoteTab(MAIN)}!A:Q`, live.map(serializeRow));
  const toArchive = [...doneTarget, ...doneIncoming].filter(r => !archivedBefore.has(archiveKey(r)));
  if (toArchive.length) await sheets.append(targetId, `${quoteTab(ARCHIVE_TAB)}!A:Q`, toArchive.map(serializeRow));
  const archived = new Set((await ledger.read(ARCHIVE_TAB)).map(archiveKey));
  const removable = doneTarget.filter(r => archived.has(archiveKey(r)));
  if (rewrites.length) await sheets.batchUpdate(targetId, rewrites.map(r => ({ range: `${quoteTab(MAIN)}!G${r.rowNumber}`, values: [[r.status]] })));
  if (removable.length) {
    const sheetId = (await sheets.metadata(targetId)).sheets.find(s => s.properties.title === MAIN).properties.sheetId;
    const requests = removable.map(r => r.rowNumber).sort((a, b) => b - a).map(n => ({ deleteDimension: { range: { sheetId, dimension: 'ROWS', startIndex: n - 1, endIndex: n } } }));
    await request(batchUrl(targetId), { scope: SCOPE, method: 'POST', body: { requests } });
  }
  return { dryRun: false, ...summary, appended: live.length, archived: toArchive.length, removedFromMain: removable.length };
}

if (isEntry(import.meta.url)) {
  const args = process.argv.slice(2), get = k => args.flatMap((a, i) => a === k ? [args[i + 1]] : []);
  const target = get('--target')[0], from = get('--from');
  if (!target) { console.error('使い方: --target <正本ID> --from <ID> [--from <ID>] [--apply] [--backup-dir <dir>]'); process.exit(2); }
  const apply = args.includes('--apply'), backupDir = get('--backup-dir')[0] || path.join(defaultHome(), '.claude/deadline-watch/backup-20261207');
  console.log(JSON.stringify(await withLedgerLock(defaultHome(), () => migrate({ target, from, apply, backupDir }), { waitMs: 60000 }), null, 2));
}
