#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { AsyncLocalStorage } from 'node:async_hooks';
import { withAbort, budgetMs } from './lib/deadline-budget.mjs';
import { checkCompletion, validateCompletion } from './lib/deadline-completion.mjs';
import { migrate } from './deadline-ledger-migrate.mjs';
import { appendMobilePush } from './lib/mobile-push-queue.mjs';
import { resolveOwner } from './lib/fleet-owner.mjs';
import { fileURLToPath } from 'node:url';
import { releaseDeadlineWorkerLock } from './kim-inbox.mjs';
import { isEntry } from './is-entry.mjs';
import { seatCheck } from './lib/deadline-seat.mjs';
import { parseRows as parseVehicles } from './vehicle-inspection-watch.mjs';
import { createSheetsClient, quoteTab } from './lib/sheets-dwd.mjs';
import { gwsFetch } from './lib/gws-proxy.mjs';
import { reportHeartbeat } from './lib/heartbeat.mjs';
import { calendarBase, calendarOptions, calendarIds, readableEvent, isKimTask, listCalendarEvents, deadlineEventId, isDeadlineOwnedEvent, isDeletableDeadlineEvent, moveCalendarEvent, timedDuplicates, findDuplicateEvents, canonicalTwin, eventDeletedNote, messageIdOf, mailEventId } from './lib/deadline-calendar.mjs';
import { DEFAULT_CONFIG, uniqueRow, createLedger, loadConfig, defaultHome, dataPath, readJson, saveJson, sheetUrl, googleClient, withLedgerLock, parseSheetDate, jstDate, daysUntil, isDuplicate, initialize, parseRows } from './deadline-ledger.mjs';
const exec = promisify(execFile);
const inboxScript = fileURLToPath(new URL('./kim-inbox.mjs', import.meta.url));
const inboxWorker = fileURLToPath(new URL('./lib/deadline-inbox-worker.mjs', import.meta.url));
const inboxOptions = (home, signal) => ({ encoding: 'utf8', windowsHide: true, timeout: 120_000, killSignal: 'SIGKILL', signal, env: { ...process.env, ORGIAST_HOME: home } });
export async function readInboxKeys(home, signal) {
  const { stdout } = await exec(process.execPath, [inboxWorker, 'list'], { ...inboxOptions(home, signal), windowsHide: true });
  return JSON.parse(stdout);
}
export const STAGES = { default: [30,14,7,3,1,0], '訴訟・法務': [30,14,7,3,2,1,0], '契約更新': [60,30,14,7,1,0], '支払': [7,3,1,0], '回答・返信': [3,1,0] };
export const closed = row => ['完了','不要','見送り'].includes(row.status);
export function effectiveDue(row) {
  if (row.status === '延期') return parseSheetDate(String(row.notes || '').match(/(?:延期先|延期|until)\s*[:：=]?\s*(\d{4}-\d{2}-\d{2})/)?.[1]);
  return parseSheetDate(row.due);
}
// 前倒し・バッファ20%以上（kim 2026-11-26 絶対ルール）。期限日ではなく着手期限で知らせる。
// 所要日数 = 種別の標準日数 + 郵送/オンライン請求・処理・確認・返信待ちの日数。着手期限 = 期限日 − ceil(所要日数 × (1 + buffer))。
export const LEAD_DAYS = { '車検': 21, '訴訟・法務': 14, '行政・消防': 10, '補助金・申請': 14, '契約更新': 14, '支払': 3, '回答・返信': 1, '提出': 7, 'その他': 5 };
export const LEAD_EXTRAS = [
  { re: /登記|謄本|履歴事項|証明書|印鑑証明|住民票|納税証明|戸籍|法務局/, days: 7, method: 'オンライン請求＋郵送受取（窓口に行かない）' },
  { re: /郵送|書留|原本|押印|捺印|署名|返送/, days: 5, method: '郵送（往復）' },
  { re: /申請|届出|許可|申込|手続/, days: 5, method: 'オンライン申請（審査・処理待ち込み）' },
  { re: /見積|相見積|発注|手配|業者/, days: 5, method: '見積取得・比較（返信待ち込み）' },
  { re: /確認|承認|レビュー|回答|返信/, days: 2, method: '確認・返信待ち' },
];
export const BUFFER_RATE = 0.2;
export function startPlan(row, config = DEFAULT_CONFIG) {
  const due = effectiveDue(row); if (!due) return null;
  const text = `${row.title || ''} ${row.action || ''} ${row.kind || ''}`;
  const manual = Number(String(row.notes || '').match(/所要日数\s*[:：=]?\s*(\d+)/)?.[1]);
  const base = (config.leadDays || {})[row.kind] ?? LEAD_DAYS[row.kind] ?? LEAD_DAYS['その他'];
  const extras = LEAD_EXTRAS.filter(x => x.re.test(text));
  const lead = Number.isFinite(manual) && manual > 0 ? manual : base + extras.reduce((a, x) => a + x.days, 0);
  const rate = Math.max(BUFFER_RATE, Number(config.bufferRate) || 0);
  const total = Math.max(lead + 1, Math.ceil(lead * (1 + rate)));
  const d = new Date(`${due}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - total);
  return { startBy: d.toISOString().slice(0, 10), leadDays: lead, totalDays: total, method: extras[0]?.method || '最安の方法（オンライン・郵送を優先）' };
}
const alwaysNotify = new Set(['訴訟・法務', '支払', '行政・消防', '契約更新', '補助金・申請']);
function completionKeys(rows) {
  const counts = new Map();
  for (const row of rows) {
    const key = row.sourceId || row.id;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return row => {
    const key = row.sourceId || row.id;
    return counts.get(key) > 1 ? JSON.stringify([key, row.title, row.due, row.kind, row.detectedAt]) : key;
  };
}
function recentCheck(check, today) {
  if (!['open', 'unknown'].includes(check?.status)) return;
  if (check.status === 'open' && (typeof check.quote !== 'string' || !check.quote.trim())) return;
  const age = daysUntil(String(check.at).slice(0, 10), today);
  if (age >= 0 && age < 7) return check;
}
export function evaluate(row, today, config = DEFAULT_CONFIG, check) {
  const due = effectiveDue(row), remainingDays = due ? daysUntil(today, due) : null;
  const stages = STAGES[row.kind] || STAGES.default;
  const eligible = !closed(row) && row.status !== '候補' && remainingDays !== null;
  const plan = eligible ? startPlan(row, config) : null;
  const startDays = plan ? daysUntil(today, plan.startBy) : null;
  // 未着手は着手期限の3日前・当日・超過（毎日）で知らせる。期限日の段階通知も残す。
  const startAlert = !!plan && remainingDays >= 0 && (startDays <= 0 || [3, 0].includes(startDays));
  const overdue = eligible && remainingDays < 0;
  const waiting = overdue && !row.readOnly && !alwaysNotify.has(row.kind) && check?.status !== 'open';
  const completionNote = !overdue || waiting ? '' : check?.status === 'open'
    ? `未完了: ${String(check.reason || '').slice(0, 80)}（原文「${check.quote.slice(0, 60)}」）` : check ? '完了の記録は自動照合で見つかっていません' : '未照合';
  return { ...(overdue ? { waiting, completionNote } : {}), due, remainingDays, startBy: plan?.startBy || null, startDays, leadDays: plan?.totalDays ?? null, method: plan?.method || null,
    startOverdue: !!plan && startDays < 0,
    stage: eligible && (remainingDays < 0 || stages.includes(remainingDays) || startAlert),
    kim: eligible && !waiting && (config.kimNames.includes(String(row.assignee || '')) || remainingDays <= 3 || (startAlert && startDays <= 0)) };
}
export function notificationLine(row, decision, config) {
  const n = decision.remainingDays;
  const color = n <= 3 || decision.startDays < 0 ? '🔴' : n <= 14 || decision.startDays === 0 ? '🟠' : '🟡';
  const sb = decision.startBy ? decision.startBy.slice(5).replace('-', '/') : '';
  const start = !sb || n < 0 ? '' : decision.startDays < 0 ? `【着手期限超過 ${sb}・安い方法が間に合わない恐れ】` : decision.startDays === 0 ? `【本日着手 ${sb}】` : `【着手期限 ${sb}】`;
  const when = `${start}${n < 0 ? `期限切れ ${decision.due.slice(5).replace('-', '/')}` : `あと${n}日 ${decision.due.slice(5).replace('-', '/')}`}`;
  const url = String(row.quote || '').match(/https?:\/\/[^\s<>]+/)?.[0] || sheetUrl(config);
  return `${color} ${row.id} ${when}｜${row.title}（担当 ${row.assignee || 'kim'}）→ ${row.action || '対応状況を確認'}${decision.completionNote ? '｜' + decision.completionNote : ''}｜根拠: ${url}`.replace(/[\r\n]+/g, ' ');
}
export function formatDigest(rows, today, config, state = {}) {
  const keyOf = completionKeys(rows);
  const entries = rows.map(row => ({ row, ...evaluate(row, today, config, row.readOnly ? undefined : recentCheck(state.completionChecks?.[keyOf(row)], today)) })).filter(x => !closed(x.row) && x.row.status !== '候補' && x.remainingDays !== null && (x.remainingDays <= 14 || (x.startDays !== null && x.startDays <= 7))).sort((a, b) => (a.startDays ?? a.remainingDays) - (b.startDays ?? b.remainingDays));
  const waiting = entries.filter(x => x.waiting).length;
  return ['今週の期限（着手期限＝期限日−所要日数×1.2 の早い順）', ...entries.filter(x => !x.waiting).map(x => `${x.row.id} ${x.due}（${x.remainingDays < 0 ? `${-x.remainingDays}日超過` : `あと${x.remainingDays}日`}${x.startBy ? `／着手期限 ${x.startBy}${x.startDays < 0 ? ' 超過' : ''}` : ''}）${x.row.title}｜担当 ${x.row.assignee || 'kim'}${x.completionNote ? '｜' + x.completionNote : ''}`), waiting ? `期限超過でAI照合待ち ${waiting}件（台帳で確認）` : '', entries.length ? '' : '14日以内・超過の期限はありません。', `期限台帳: ${sheetUrl(config)}`].filter(Boolean).join('\n');
}
export function vehicleRows(values, config) {
  return parseVehicles(values).map(v => ({ id: v.id, vehicleName: v.name, plate: v.plate, title: `${v.name} 車検`, kind: '車検', company: v.company, assignee: v.assignee || 'kim', due: v.expiry,
    status: ['完了','売却済'].includes(v.status) ? '完了' : '未完了',
    action: v.status === '完了' && !v.nextExpiry ? '次回満了日を車検台帳に記録' : '入庫手配・更新確認',
    quote: `https://docs.google.com/spreadsheets/d/${config.vehicleSheetId}/edit`, source: '車検台帳', sourceId: v.id, readOnly: true }));
}
export async function loadRows({ config, ledger, sheets }) {
  const rows = await ledger.read();
  const vehicles = config.vehicleSheetId ? vehicleRows(await sheets.get(config.vehicleSheetId, "'車検台帳'!A1:O10000"), config) : [];
  // Imported vehicle IDs always follow the authoritative vehicle sheet.
  const byId = new Map(vehicles.map(row => [row.id, row]));
  return [...rows.filter(row => !byId.has(row.id)), ...vehicles];
}
export async function inboxAction({ home, row, decision, config, close = false, execImpl = exec, signal }) {
  const options = inboxOptions(home, signal);
  if (close) return execImpl(process.execPath, [inboxScript, '--close-key', row.id], options);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deadline-inbox-'));
  const file = path.join(dir, 'body.txt');
  fs.writeFileSync(file, notificationLine(row, decision, config), { mode: 0o600 });
  const result = await execImpl(process.execPath, [inboxScript, '--add', '--kind', 'deadline', '--key', row.id, '--due', decision.due, '--remaining-days', String(decision.remainingDays), '--source', 'deadline-watch', '--body-file', file], options);
  signal?.throwIfAborted();
  if (row.readOnly && row.vehicleName && row.plate) await execImpl(process.execPath, [inboxWorker, 'retire', row.vehicleName, row.plate], options);
  return result;
}
export function buildInboxOp({ row, decision, config, close = false, markNotified = false }) {
  if (close) return { type: 'close', key: row.id };
  return {
    type: 'add', key: row.id, due: decision.due, remainingDays: decision.remainingDays,
    text: notificationLine(row, decision, config), source: 'deadline-watch',
    markNotified, readOnly: !!row.readOnly, notifyCount: Number(row.notifyCount || 0),
    ...(row.readOnly && row.vehicleName && row.plate ? { vehicleName: row.vehicleName, plate: row.plate } : {}),
  };
}
// The 90s child budget is 3x the 30s performance target, and leaves
// time for child termination and lock cleanup before the 120s outer step.
export async function runInboxBatch(ops, { home, signal, execImpl = exec, batchImpl, timeoutMs = 90_000 } = {}) {
  if (!ops.length) return [];
  if (batchImpl) return batchImpl(ops, { home, signal });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deadline-inbox-batch-'));
  const file = path.join(dir, 'ops.json');
  fs.writeFileSync(file, JSON.stringify(ops), { mode: 0o600 });
  let child;
  let exited;
  try {
    const pending = execImpl(process.execPath, [inboxWorker, 'batch', file], { ...inboxOptions(home, signal), timeout: timeoutMs });
    child = pending.child;
    if (child) exited = new Promise(resolve => child.once('close', resolve));
    const { stdout } = await pending;
    return JSON.parse(stdout);
  } finally {
    try {
      await exited;
      if (child?.pid) releaseDeadlineWorkerLock(home, child.pid);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
}
export function queueSheetWrite(pending, row, changes) {
  if (!row || row.readOnly) return;
  const pendingRowNumber = pending.get(row.id)?.rowNumber;
  const key = pendingRowNumber && row.rowNumber && pendingRowNumber !== row.rowNumber
    ? `${row.id}#${row.rowNumber}` : row.id;
  const current = pending.get(key) || { id: row.id, changes: {} };
  if (row.rowNumber) {
    current.rowNumber = row.rowNumber;
    current.header = row.header;
    current.tab = row.tab;
  }
  Object.assign(current.changes, changes);
  pending.set(key, current);
}
export function sourceMetadata(row) {
  try { return JSON.parse(String(row.notes || '{}').split('\n')[0]); } catch { return {}; }
}
export async function hasSentReply(row, request, onGmail404, mailboxes = [], onGmailQuota) {
  if (row.kind !== '回答・返信' || !/^gmail$/i.test(row.source)) return false;
  const meta = sourceMetadata(row);
  if (!meta.mailbox || !Number.isFinite(Date.parse(row.detectedAt))) return false;
  let threadId = meta.threadId;
  if (!threadId && meta.messageId) {
    try {
      const message = await request(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(meta.messageId)}?format=metadata`, { user: meta.mailbox, scope: 'https://www.googleapis.com/auth/gmail.readonly' });
      threadId = message.threadId;
    } catch (e) {
      if (e.status === 404 || String(e.message || '').includes('notFound') || String(e.message || '').includes('HTTP 404')) {
        if (onGmail404) onGmail404();
        return false;
      }
      if (e.status === 403 || e.status === 429 || /quota|rate.limit|too many/i.test(String(e.message || ''))) {
        if (onGmailQuota) onGmailQuota(e);
        return false;
      }
      throw e;
    }
  }
  if (!threadId) return false;
  try {
    const thread = await request(`https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(threadId)}?format=metadata`, { user: meta.mailbox, scope: 'https://www.googleapis.com/auth/gmail.readonly' });
    if ((thread.messages || []).some(m => m.labelIds?.includes('SENT') && Number(m.internalDate) > Date.parse(row.detectedAt))) return true;
    // A reply sent from a sibling mailbox / a new thread (same subject) also closes the item.
    const source = thread.messages?.find(m => m.id === meta.messageId) || (thread.messages || []).filter(m => !m.labelIds?.includes('SENT')).at(-1) || thread.messages?.[0];
    const subject = String(source?.payload?.headers?.find(h => /^subject$/i.test(h.name))?.value || '').replace(/^(?:\s*(?:re|fw|fwd)\s*[:：]\s*)+/i, '').replace(/["\\]/g, '').trim();
    // Only a message sent back to the original sender counts; an internal forward of the same subject is not a reply.
    const sender = String(source?.payload?.headers?.find(h => /^from$/i.test(h.name))?.value || '').match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/)?.[0];
    if (!subject || !sender || !mailboxes.length) return false;
    const q = encodeURIComponent(`in:sent to:${sender} subject:"${subject}" after:${Math.floor(Date.parse(row.detectedAt) / 1000)}`);
    for (const user of mailboxes) {
      const found = await request(`https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${q}&maxResults=1`, { user, scope: 'https://www.googleapis.com/auth/gmail.readonly' });
      if (found?.messages?.length) return true;
    }
    return false;
  } catch (e) {
    if (e.status === 404 || String(e.message || '').includes('notFound') || String(e.message || '').includes('HTTP 404')) {
      if (onGmail404) onGmail404();
      return false;
    }
    if (e.status === 403 || e.status === 429 || /quota|rate.limit|too many/i.test(String(e.message || ''))) {
      if (onGmailQuota) onGmailQuota(e);
      return false;
    }
    throw e;
  }
}
export function calendarEventMatches(row, event, { due, summary, sheetId }) {
  if (!event || event.extendedProperties?.private?.deadlineArchive) return false;
  if (event.extendedProperties?.private?.deadlineId !== row.id) return false;
  if ((event.extendedProperties?.private?.deadlineSheetId || '') !== sheetId) return false;
  if (event.start?.date !== due) return false;
  return String(event.summary || '') === String(summary || '');
}
/** Ledger note for a row whose calendar event was not created; null when nothing new to write. */
export function skipNote(row, result, today) {
  if (!result?.skipped || result.skipped === 'deleted') return null;
  const id = result.eventId || result.canonicalRowId;
  if (!id || String(row.notes || '').includes(id)) return null;
  const line = result.skipped === 'canonical'
    ? `予定重複: 正本台帳(${result.canonicalSheetId})の${result.canonicalRowId}が予定を管理（予定ID ${result.eventId}・${result.summary}）。この行では予定を作らない（${today}）`
    : `予定重複: 既存予定ID ${result.eventId}（${result.summary}）と同じ案件・同じ日付のため予定を作らない（${today}）`;
  return `${row.notes || ''}\n${line}`.trim();
}
export async function syncCalendar(row, { config, state, request, persist = () => {}, log = console.error, warnings, canonical }) {
  if (!config.calendar.enabled || state.calendarSync === false) return;
  const ids = calendarIds(config), opts = calendarOptions;
  try {
    const due = effectiveDue(row);
    const inactive = closed(row) || !due || row.status === '候補';
    const cancelled = /見送り済み|発送不要|先方見送り/.test(String(row.notes || ''));
    // Prefer one GET on the expected calendar; skip writes when date+title match.
    const kimLikely = !inactive && !cancelled && isKimTask(row, config);
    const probeTarget = kimLikely ? ids.kim : ids.task;
    const probeEvents = await listCalendarEvents(request, probeTarget, { privateExtendedProperty: `deadlineId=${row.id}` });
    const ownedAllDay = e => isDeadlineOwnedEvent(e, row, config) && !e.start?.dateTime;
    const probeOwned = probeEvents.filter(ownedAllDay);
    if (!inactive && !cancelled && probeOwned.length === 1 && !probeOwned[0].extendedProperties?.private?.deadlineArchive) {
      const label = readableEvent(row, config, probeOwned);
      if (label && calendarEventMatches(row, probeOwned[0], { due, summary: label.summary, sheetId: config.sheetId })) return;
    }
    const found = probeOwned.map(event => ({ calendar: probeTarget, event }));
    const other = probeTarget === ids.kim ? ids.task : ids.kim;
    for (const calendar of [other]) {
      const events = await listCalendarEvents(request, calendar, { privateExtendedProperty: `deadlineId=${row.id}` });
      found.push(...events.filter(ownedAllDay).map(event => ({ calendar, event })));
    }
    // Close the ledger first. Notes alone are not proof of cancellation, and
    // legacy events without a ledger namespace must not match another D-150.
    // Ownership allows sync of no-sheet legacy events; DELETE requires
    // deterministic id or explicit matching sheet metadata (isDeletableDeadlineEvent).
    if (closed(row)) {
      for (const { calendar, event } of found) {
        if (!isDeletableDeadlineEvent(event, row, config)) continue;
        try { await request(`${calendarBase(calendar)}/${encodeURIComponent(event.id)}?sendUpdates=none`, { ...opts, method: 'DELETE' }); }
        catch (error) { if (![404, 410].includes(error.status)) throw error; }
      }
      return;
    }
    const label = readableEvent(row, config, found.map(x => x.event));
    // Cancellation evidence is retained even when the ledger remains open for audit.
    const duplicates = !inactive && !cancelled && label && isKimTask(row, config) ? await timedDuplicates(row, due, label.customer, config, request) : [];
    const target = !inactive && !cancelled && label && isKimTask(row, config) && !duplicates.length ? ids.kim : ids.task;
    const active = found.filter(x => !x.event.extendedProperties?.private?.deadlineArchive);
    const primary = active.find(x => x.calendar === target) || active[0];
    if (primary && primary.calendar === target && label && !duplicates.length && active.length === 1
      && calendarEventMatches(row, primary.event, { due, summary: label.summary, sheetId: config.sheetId })) return;
    const patch = async (event, calendar, body) => request(`${calendarBase(calendar)}/${encodeURIComponent(event.id)}?sendUpdates=none`, { ...opts, method: 'PATCH', body });
    for (const item of found) {
      const archive = item.event.extendedProperties?.private?.deadlineArchive;
      const duplicate = item !== primary || archive === 'duplicate';
      const destination = duplicate || archive ? ids.task : target;
      const moved = await moveCalendarEvent(request, item.event, item.calendar, destination);
      const privateProps = { ...item.event.extendedProperties?.private, deadlineId: row.id, deadlineSheetId: config.sheetId };
      if (duplicate) privateProps.deadlineArchive = 'duplicate';
      else if (cancelled || inactive) privateProps.deadlineArchive = cancelled ? 'cancelled' : 'closed';
      const prefix = !label ? '【顧客未解決】' : '';
      const summary = `${prefix}${(label?.summary || item.event.summary || row.title).replace(/^(?:【(?:重複|顧客未解決|完了|不要|保留|見送り済み)】)+/, '')}`;
      const body = { summary, ...(label ? { description: label.description } : {}), extendedProperties: { private: privateProps } };
      if (!inactive && !duplicate && !archive) Object.assign(body, { start: { date: due }, end: { date: new Date(Date.parse(due) + 86400000).toISOString().slice(0,10) } });
      await patch(moved, destination, body);
    }
    // Never recreate preserved duplicates or unresolved/closed ledger entries.
    if (found.length || inactive || cancelled || !label) return;
    const { customer, ...labeled } = label;
    // Never create a second event for a case that is already on the calendar (hand-entered,
    // another D-row, or another ledger's copy of the same mail), nor for a deliberate delete.
    if (eventDeletedNote(row)) return { skipped: 'deleted' };
    const twin = canonicalTwin(row, due, config, canonical);
    if (twin) return { skipped: 'canonical', canonicalSheetId: config.calendar.canonicalSheetId, canonicalRowId: twin.id, eventId: deadlineEventId(config.calendar.canonicalSheetId, twin.id), summary: twin.title };
    const [existingTwin] = await findDuplicateEvents(row, due, customer, config, request);
    if (existingTwin) return { skipped: 'duplicate', eventId: existingTwin.id, summary: existingTwin.summary || '' };
    const body = { ...labeled, start: { date: due }, end: { date: new Date(Date.parse(due) + 86400000).toISOString().slice(0,10) },
      reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 10080 }, { method: 'popup', minutes: 1440 }] }, extendedProperties: { private: { deadlineId: row.id, deadlineSheetId: config.sheetId } } };
    const base = calendarBase(target);
    {
      // The same mail on the same date maps to one id for every ledger, so a racing second writer gets 409.
      const mid = messageIdOf(row);
      const id = mid ? mailEventId(mid, due) : deadlineEventId(config.sheetId, row.id);
      try { await request(`${base}?sendUpdates=none`, { ...opts, method: 'POST', body: { ...body, id } }); }
      catch (e) {
        if (e.status !== 409) throw e;
        const existing = await request(`${base}/${id}`, opts);
        const privId = existing.extendedProperties?.private?.deadlineId;
        const ours = privId === row.id && (existing.extendedProperties?.private?.deadlineSheetId || config.sheetId) === config.sheetId;
        if (mid && existing.status !== 'cancelled' && !ours) return { skipped: 'duplicate', eventId: existing.id || id, summary: existing.summary || '' };
        // Deterministic id encodes this sheetId. Reclaim cancelled stubs and stale
        // deadlineSheetId metadata when deadlineId is ours or unset. Only a different
        // deadlineId is a true foreign occupant — skip that row without failing the run.
        if (privId && privId !== row.id) {
          const message = `Calendar ID衝突: ${row.id}（別予定へのPATCHを停止）`;
          log(`deadline-watch: ${message}`);
          warnings?.push({ id: row.id, phase: 'Calendar sync', warning: message });
          return;
        }
        await patch(existing, target, { ...body, ...(existing.status === 'cancelled' ? { status: 'confirmed' } : {}) });
      }
    }
  } catch (e) {
    if (e.status !== 403) throw e;
    state.calendarSync = false; persist(); log('deadline-watch: Calendar HTTP 403、以降の同期を停止しました');
  }
}
export async function manualOperation({ operation, id, until, note, ledger, home, today, config, notify = inboxAction, dryRun = false }) {
  if (operation === 'approve') {
    const candidates = await ledger.read('候補'), mainRows = await ledger.read();
    const selected = candidates.filter(r => r.status === '候補' && (id === '全部' || r.rowNumber === Number(id)));
    if (!selected.length) throw new Error('承認する候補行がありません');
    const actions = [];
    for (const row of selected) {
      if (!parseSheetDate(row.due)) { actions.push({ id: row.id, skipped: '期限未確認' }); continue; }
      if (!dryRun) {
        if (!mainRows.some(r => r.id === row.id) && !isDuplicate(row, mainRows)) {
          await ledger.append([{ ...row, status: '未完了' }]); if (!mainRows.some(r => r.id === row.id)) mainRows.push(row);
        }
        await ledger.patch(row.id, { status: '完了', notes: `${row.notes || ''}\n期限台帳へ承認済み` }, '候補');
        await notify({ home, row, config, close: true });
      }
      actions.push({ id: row.id, operation });
    }
    return actions;
  }
  const row = uniqueRow(await ledger.read(), id);
  if (!row) throw new Error('期限台帳にIDがありません（車両は車検台帳で更新）');
  const changes = operation === 'done' ? { status: '完了', completedAt: today } : operation === 'drop' ? { status: '不要' } : { status: '延期', notes: `${row.notes || ''}`.replace(/(?:延期先|延期|until)\s*[:：=]?\s*\d{4}-\d{2}-\d{2}/g, '').trim() + `\n延期先: ${until}`, lastNotified: '' };
  if (note) changes.notes = `${changes.notes ?? row.notes ?? ''}\n${note}`.trim();
  if (!dryRun) { await ledger.patch(id, changes); await notify({ home, row, config, close: true }); }
  return [{ id, operation, changes }];
}
export function isTimeout(error) {
  return !!error && (error.code === 'DEADLINE_TIMEOUT' || error.name === 'TimeoutError' ||
    error.name === 'AbortError' || error.killed || isTimeout(error.cause));
}
function appendRunLog(filename, event, name, stderr) {
  try { fs.appendFileSync(filename, `${new Date().toISOString()} ${event} ${name}\n`); }
  catch (e) { stderr(`deadline-watch: log write failed (${e.code || e.message})`); }
}

export function watchRuntime(home, { stderr = console.error, totalMs = 45 * 60_000, httpMs = 60_000, inboxMs = 120_000, lockMs = 300_000, logging = true, filename: suppliedFilename } = {}) {
  const filename = suppliedFilename || dataPath(home, `run-${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}.log`);
  if (logging) fs.mkdirSync(path.dirname(filename), { recursive: true });
  const context = new AsyncLocalStorage();
  const global = new AbortController();
  const log = (event, name) => logging && appendRunLog(filename, event, name, stderr);
  const fail = (name, error) => { const message = `${name}: ${error.message}`; log('WARN', message); stderr(`deadline-watch: ${message}`); };
  let active = 'startup';
  const timeout = name => Object.assign(new Error(`${name} timeout`), { code: 'DEADLINE_TIMEOUT' });
  const deadline = Date.now() + totalMs;
  const timer = setTimeout(() => {
    const error = timeout('overall watchdog (45min)');
    fail(active, error); global.abort(error);
  }, totalMs);
  async function step(name, operation, ms = httpMs) {
    const parent = context.getStore() || global.signal;
    parent.throwIfAborted();
    const previous = active;
    active = name; log('START', name);
    const controller = new AbortController();
    const local = setTimeout(() => controller.abort(timeout(name)), ms);
    const signal = AbortSignal.any([parent, controller.signal]);
    try { return await withAbort(signal, () => context.run(signal, () => operation(signal))); }
    catch (error) { fail(name, error); throw error; }
    finally { clearTimeout(local); log('END', name); active = previous; }
  }
  return { step, log, deadline, filename, currentSignal: () => context.getStore() || global.signal, signal: global.signal, inboxMs, lockMs, httpMs, finish: () => clearTimeout(timer) };
}
async function withAbortTimeout(run, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('完了照合タイムアウト')), ms);
  try { return await withAbort(controller.signal, () => run(controller.signal)); }
  finally { clearTimeout(timer); }
}
export async function runWatch({ home, config, ledger, sheets, request, today, dryRun = false, rows: suppliedRows, state = {}, notify = inboxAction, heartbeat = reportHeartbeat, stderr = console.error, runtime, readInbox = readInboxKeys, inboxBatch, completionCheck = checkCompletion }) {
  const checkUntil = Math.min(Date.now() + 30 * 60_000, (runtime?.deadline ?? Infinity) - 5 * 60_000);
  const perform = runtime?.step || ((name, fn) => fn());
  let rows = suppliedRows;
  const errors = [], warnings = [], pushLines = [];
  const attempt = async (id, phase, fn, ms) => {
    try { return { ok: true, value: await perform(`${id} ${phase}`, fn, ms) }; }
    catch (e) {
      runtime?.signal.throwIfAborted();
      errors.push({ id, phase, error: e.message, ...(isTimeout(e) ? { timeout: true } : {}) });
      return { ok: false };
    }
  };
  let loaded = true;
  if (!rows) {
    const main = await attempt('ledger', 'Sheets read', () => ledger.read());
    const vehicle = config.vehicleSheetId ? await attempt('vehicle', 'Sheets read', async () => vehicleRows(await sheets.get(config.vehicleSheetId, "'車検台帳'!A1:O10000"), config)) : { value: [] };
    loaded = main.ok && (!config.vehicleSheetId || vehicle.ok);
    const imported = vehicle.value || [];
    const ids = new Set(imported.map(row => row.id));
    rows = [...(main.value || []).filter(row => !ids.has(row.id)), ...imported];
  }
  const inbox = dryRun ? { value: [] } : await attempt('inbox', 'listItems', signal => readInbox(home, signal), runtime?.inboxMs);
  const openKeys = new Set(inbox.value || []);
  const persist = () => saveJson(dataPath(home, 'state.json'), state);
  const decisions = [];
  const pendingSheet = new Map();
  const inboxByKey = new Map();
  const keyOf = completionKeys(rows);
  const checks = state.completionChecks || {};
  const checkLimit = Math.max(0, Math.floor(config.completionCheckLimit ?? 60));
  // The canonical ledger is read once per run; an unreadable one falls back to event matching only.
  let canonicalLoad;
  const canonicalRows = () => canonicalLoad ||= (async () => {
    const sheet = config.calendar?.canonicalSheetId;
    if (!sheet || sheet === config.sheetId || !sheets) return null;
    try { return parseRows(await sheets.get(sheet, `${quoteTab('期限台帳')}!A1:Q`)); }
    catch (e) { warnings.push({ id: 'ledger', phase: 'canonical read', warning: e.message }); return null; }
  })();
  const flushSheets = async (phase = 'Sheets batchWrite') => {
    if (dryRun || !pendingSheet.size) return { ok: true };
    const entries = [...pendingSheet.values()];
    pendingSheet.clear();
    if (typeof ledger.batchPatch === 'function') return attempt('ledger', phase, () => ledger.batchPatch(entries));
    for (const entry of entries) {
      const result = await attempt(entry.id, phase, () => {
        uniqueRow(rows, entry.id);
        return ledger.patch(entry.id, entry.changes);
      });
      if (!result.ok) return result;
    }
    return { ok: true };
  };
  try {
    const candidates = [];
    const complete = (row, check) => {
      const changes = { status: '完了', completedAt: row.completedAt || today };
      if (check) changes.notes = `${row.notes || ''}\n自動照合で完了: ${check.reason} (根拠 ${check.evidenceIds.join(', ')})`;
      if (!dryRun) queueSheetWrite(pendingSheet, row, changes);
      Object.assign(row, changes);
    };
    for (const row of rows) {
      runtime?.signal.throwIfAborted();
      if (!dryRun && !row.readOnly) queueSheetWrite(pendingSheet, row, { remainingDays: evaluate(row, today, config).remainingDays ?? '' });
      if (closed(row) || row.readOnly) continue;
      if (row.kind === '支払' && row.completedAt) { complete(row); continue; }
      const checked = await attempt(row.id, 'auto-close', () => hasSentReply(row, request, () => warnings.push({ id: row.id, phase: 'auto-close', warning: '元メールが見つからない(404)' }), config.mailboxes, () => warnings.push({ id: row.id, phase: 'auto-close', warning: 'Gmail API 割当超過' })));
      if (checked.value) { complete(row); continue; }
      const due = effectiveDue(row);
      if (dryRun || !due || due >= today || row.status === '候補') continue;
      const key = keyOf(row);
      if (!recentCheck(checks[key], today)) candidates.push({ row, key, due, at: String(checks[key]?.at || '') });
    }
    // 未照合を先にし、再照合は古いものから。後続の通知・書き込み時間を確保する。
    candidates.sort((a, b) => a.at.localeCompare(b.at));
    for (const { row, key, due } of candidates.slice(0, checkLimit)) {
      const ms = Math.min(125_000, checkUntil - Date.now());
      if (ms <= 0) break;
      let check;
      try {
        const run = signal => completionCheck(row, { due, home, config, request, signal });
        const raw = runtime ? await perform(`${row.id} 完了照合`, run, ms)
          : await withAbortTimeout(run, ms);
        check = validateCompletion(raw);
      } catch (error) {
        runtime?.signal.throwIfAborted();
        warnings.push({ id: row.id, phase: 'completion', warning: error.message });
        check = { status: 'unknown', reason: '照合失敗', evidenceIds: [] };
      }
      state.completionChecks = checks;
      checks[key] = { at: today, ...check };
      if (check.status === 'done') complete(row, check);
    }
    for (const row of rows) {
      runtime?.signal.throwIfAborted();
      try {
        const check = row.readOnly ? undefined : recentCheck(checks[keyOf(row)], today);
        const decision = evaluate(row, today, config, check);
        if (!dryRun && !row.readOnly) queueSheetWrite(pendingSheet, row, { remainingDays: decision.remainingDays ?? '' });
        const priorDate = row.readOnly ? state.vehicles?.[row.id]?.lastNotified : row.lastNotified;
        const shouldNotify = decision.stage && decision.kim && priorDate !== today;
        decisions.push({ id: row.id, title: row.title, status: row.status, ...decision, notify: !!shouldNotify, ...(shouldNotify ? { line: notificationLine(row, decision, config) } : {}) });
        if (!dryRun) {
          // 期限の知らせはチャットへのプッシュ（カレンダー予定は作らない・2026-12-07 金さん決定）
          if (shouldNotify && !row.readOnly) pushLines.push(notificationLine(row, decision, config));
          // 旧IDの共有キーは通知対象が一つでもあれば閉じず、対象行の本文をまとめる。
          const group = inboxByKey.get(row.id);
          if (!decision.kim && openKeys.has(row.id) && !group) {
            inboxByKey.set(row.id, { op: buildInboxOp({ row, config, close: true }), row, notified: [] });
          } else if (decision.kim && (shouldNotify || openKeys.has(row.id))) {
            const op = buildInboxOp({ row, decision, config, markNotified: shouldNotify });
            if (group?.op.type === 'add') {
              group.op.text += '\n' + op.text;
              group.op.markNotified ||= shouldNotify;
              if (shouldNotify) group.notified.push(row);
            } else inboxByKey.set(row.id, { op, row, decision, notified: shouldNotify ? [row] : [] });
          }
          const synced = await attempt(row.id, 'Calendar sync', async () => syncCalendar(row, { config, state, request, persist, log: stderr, warnings, canonical: await canonicalRows() }));
          const note = skipNote(row, synced.value, today);
          if (note) { queueSheetWrite(pendingSheet, row, { notes: note }); row.notes = note; }
        }
      } catch (e) { runtime?.signal.throwIfAborted(); errors.push({ id: row.id, error: e.message, ...(isTimeout(e) ? { timeout: true } : {}) }); }
    }
    // 1回の実行で1通にまとめて送る（超過が多い日に行ごとのプッシュで溢れさせない）
    if (!dryRun && pushLines.length) {
      try {
        const shown = pushLines.slice(0, 12), rest = pushLines.length - shown.length;
        appendMobilePush(home, { owner: resolveOwner({ home }), title: `【期限】本日の知らせ ${pushLines.length}件`, body: [...shown, ...(rest > 0 ? [`ほか ${rest}件: ${sheetUrl(config)}`] : [])].join('\n').slice(0, 900) });
      } catch (e) { warnings.push({ id: 'mobile-push', phase: 'mobile-push', warning: e.message }); }
    }
    const inboxOps = [...inboxByKey.values()].map(group => group.op);
    if (!dryRun && inboxOps.length) {
      const batch = await attempt('inbox', 'batch', signal => {
        if (inboxBatch) return inboxBatch(inboxOps, { home, signal });
        if (notify !== inboxAction) {
          return Promise.all(inboxOps.map(async op => {
            const { row, decision } = inboxByKey.get(op.key);
            try {
              await notify({ home, row, decision, config, close: op.type === 'close', signal });
              return { key: op.key, ok: true, markNotified: !!op.markNotified, readOnly: !!op.readOnly, notifyCount: op.notifyCount };
            } catch (error) {
              return { key: op.key, ok: false, error: error.message, markNotified: false };
            }
          }));
        }
        return runInboxBatch(inboxOps, { home, signal });
      }, runtime?.inboxMs);
      for (const result of batch.value || []) {
        if (!result.ok) {
          errors.push({ id: result.key, phase: 'kim-inbox batch', error: result.error || 'failed' });
          continue;
        }
        if (!result.markNotified) continue;
        for (const row of inboxByKey.get(result.key)?.notified || []) {
          if (row.readOnly) {
            state.vehicles ||= {};
            state.vehicles[result.key] = { lastNotified: today };
            persist();
          } else queueSheetWrite(pendingSheet, row, { lastNotified: today, notifyCount: Number(row.notifyCount || 0) + 1 });
        }
      }
    }
  } finally {
    // Watchdog/abort must still flush queued remainingDays / completion writes.
    await flushSheets();
  }
  if (!dryRun && loaded) await attempt('state', 'persist digest', () => {
    state.lastWatchAt = new Date().toISOString(); persist();
    saveJson(dataPath(home, 'digest.json'), { at: state.lastWatchAt, today, text: formatDigest(rows, today, config, state) });
  });
  return { today, dryRun, decisions, errors, warnings };
}
export async function readDigest({ home = defaultHome(), today = jstDate(), ...deps } = {}) {
  const config = deps.config || loadConfig(home);
  if (!config.sheetId) return '';
  const sheets = deps.sheets || createSheetsClient({ fetchImpl: gwsFetch });
  const ledger = deps.ledger || createLedger({ config, sheets });
  return formatDigest(await loadRows({ config, ledger, sheets }), today, config, deps.state || readJson(dataPath(home, 'state.json'), {}));
}
export function parseArgs(argv) {
  const args = {}; const values = ['--now','--fixture','--done','--defer','--drop','--approve','--until','--note'];
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (['--dry-run','--digest'].includes(flag)) args[flag.slice(2)] = true;
    else if (values.includes(flag) && argv[i + 1] && !argv[i + 1].startsWith('--')) args[flag.slice(2)] = argv[++i];
    else throw new Error(`不明な引数または値不足: ${flag}`);
  }
  if (args.now && parseSheetDate(args.now) !== args.now) throw new Error('--now は YYYY-MM-DD');
  if (args.defer && (!args.until || parseSheetDate(args.until) !== args.until)) throw new Error('--until は YYYY-MM-DD');
  if (['done','defer','drop','approve'].filter(k => args[k]).length > 1) throw new Error('操作は1つずつ指定してください');
  if (args.digest && ['done','defer','drop','approve'].some(k => args[k])) throw new Error('--digest と更新操作は併用できません');
  if (args.until && !args.defer || args.note && !['done','defer','drop'].some(k => args[k])) throw new Error('--until / --note に対応する操作がありません');
  if (args.fixture && !args['dry-run']) throw new Error('--fixture は --dry-run と併用してください');
  return args;
}
export async function main(argv = process.argv.slice(2), deps = {}) {
  const home = deps.home || defaultHome(), stdout = deps.stdout || console.log, stderr = deps.stderr || console.error;
  let args, runtime; const startedAt = new Date().toISOString(); let ok = false; let resultSummary = ''; let partial = false;
  try {
    args = parseArgs(argv);
    runtime = watchRuntime(home, { stderr, logging: !args['dry-run'] && !args.digest, filename: deps.logFile, ...deps.timeouts, totalMs: budgetMs(deps.timeouts?.totalMs, 45 * 60_000, 45 * 60_000) });
    const makeSheets = () => {
      const client = deps.sheets || createSheetsClient({ fetchImpl: gwsFetch, totalTimeoutMs: runtime.httpMs, signalProvider: runtime.currentSignal });
      return Object.fromEntries(Object.entries(client).map(([name, method]) => [name, (...values) => runtime.step(`Sheets ${name}`, () => method(...values))]));
    };
    const rawRequest = deps.request || googleClient();
    const boundedRequest = (url, options = {}) => runtime.step(`HTTP ${options.method || 'GET'} ${new URL(url).hostname}`, signal => rawRequest(url, { ...options, signal }));
    const today = args.now || jstDate();
    if (!args.fixture && deps.skipSeatCheck !== true) {
      const seat = deps.seatCheck ? deps.seatCheck(home) : seatCheck(home);
      if (!seat.kim) { resultSummary = '鍵なし席のためスキップ'; stdout(JSON.stringify({ skip: true, reason: resultSummary, seat })); ok = true; return 0; }
    }
    const fixture = args.fixture ? readJson(args.fixture) : null;
    if (args.fixture && (!fixture || !Array.isArray(fixture.rows))) throw new Error('fixture の台帳JSONがありません、または形式が不正です');
    const config = fixture ? { ...DEFAULT_CONFIG, ...fixture.config, calendar: { enabled: false } } : deps.config || loadConfig(home);
    if (!config.sheetId) {
      stderr('deadline-watch: deadline-ledger 未初期化のため自動初期化します');
      const result = await runtime.step('initialize', () => initialize({ home, sheets: makeSheets(), request: boundedRequest }), 300_000);
      config.sheetId = result.sheetId;
      saveJson(dataPath(home, 'config.json'), config);
    }
    const sheets = makeSheets();
    const rawLedger = deps.ledger || (fixture ? { read: async tab => (tab === '候補' ? fixture.candidates || [] : fixture.rows).map((r, i) => ({ ...r, rowNumber: i + 2 })) } : createLedger({ sheets, config }));
    const ledger = Object.fromEntries(Object.entries(rawLedger).map(([name, method]) => [name, typeof method === 'function' ? (...values) => runtime.step(`ledger ${name}`, () => method(...values)) : method]));
    const rows = fixture ? [...fixture.rows, ...(fixture.vehicles || [])] : undefined;
    const request = fixture ? (deps.request || (async () => ({ messages: [] }))) : boundedRequest;
    const operation = ['done','defer','drop','approve'].find(k => args[k]);
    const work = async () => {
      if (args.digest) { stdout(formatDigest(rows || await loadRows({ config, ledger, sheets }), today, config, fixture ? {} : readJson(dataPath(home, 'state.json'), {}))); return { errors: [] }; }
      let result;
      if (operation) result = { actions: await manualOperation({ operation, id: args[operation], until: args.until, note: args.note, ledger, home, today, config, notify: args => runtime.step('kim-inbox manual', signal => (deps.notify || inboxAction)({ ...args, signal }), runtime.inboxMs), dryRun: !!args['dry-run'] }), errors: [] };
      else result = await runWatch({ home, config, ledger, sheets, request, today, dryRun: !!args['dry-run'], rows, state: fixture ? {} : readJson(dataPath(home, 'state.json'), {}), notify: deps.notify, stderr, runtime, readInbox: deps.readInbox, inboxBatch: deps.inboxBatch, completionCheck: deps.completionCheck });
      // 完了行は「完了アーカイブ」へ移す（進行中は1シートに統一・2026-12-07 金さん決定）。失敗しても本処理は止めない。
      if (!operation && !fixture && !deps.ledger && !args['dry-run']) await runtime.step('archive done', () => migrate({ target: config.sheetId, from: [], apply: true, sheets }).then(r => { if (r.archived) stderr(`deadline-watch: 完了${r.archived}件をアーカイブへ移動`); }).catch(e => { result.warnings = [...(result.warnings || []), { id: 'archive', phase: 'archive', warning: e.message }]; }));
      stdout(JSON.stringify(result, null, 2)); return result;
    };
    let lockAcquired = false;
    const lockedWork = async () => { lockAcquired = true; runtime.log('END', 'ledger lock acquisition'); return work(); };
    if (!args['dry-run'] && !args.digest) runtime.log('START', 'ledger lock acquisition');
    let result;
    try { result = args['dry-run'] || args.digest ? await work() : await withLedgerLock(home, lockedWork, { waitMs: runtime.lockMs, signal: runtime.signal }); }
    catch (error) {
      if (!args['dry-run'] && !args.digest && !lockAcquired) {
        runtime.log('WARN', 'ledger lock acquisition: ' + error.message);
        runtime.log('END', 'ledger lock acquisition');
      }
      throw error;
    }
    ok = !result.errors.length;
    if (result.errors.length) resultSummary = `期限追跡エラー: ${result.errors.map(e => e.id || e.message || String(e)).join(', ')}`;
    else if (result.warnings?.length) {
      const ids = result.warnings.map(w => w.id);
      const suffix = ids.length === 1 ? ids[0] : `${ids[0]} ほか ${ids.length - 1}件`;
      const allMail404 = result.warnings.every(w => /元メールが見つからない\(404\)/.test(w.warning || ''));
      resultSummary = allMail404
        ? `期限追跡完了（警告: ${suffix} 元メール404）`
        : `期限追跡完了（警告: ${suffix}）`;
    } else resultSummary = '期限追跡完了';
    partial = result.errors.some(e => e.timeout);
    return ok ? 0 : partial ? 2 : 1;
  } catch (e) { resultSummary = `期限追跡エラー: ${e.message}`; stderr(`deadline-watch: ${e.message}`); runtime?.log('WARN', e.message); partial = isTimeout(e); return partial ? 2 : 1; }
  finally {
    let heartbeatError;
    if (args && !args['dry-run'] && !args.digest) {
      try {
        const writeHeartbeat = () => (deps.heartbeat || reportHeartbeat)({ job: 'OrgiastDeadlineWatch', startedAt, finishedAt: new Date().toISOString(), ok, summary: resultSummary || (ok ? '期限追跡完了' : '期限追跡エラー'), cycleMinutes: 1440 }, { homeDir: home, localOnly: true });
        if (runtime && !runtime.signal.aborted) await runtime.step('heartbeat', writeHeartbeat);
        else if (!runtime) await withAbort(AbortSignal.timeout(60_000), writeHeartbeat);
      } catch (e) {
        heartbeatError = e; ok = false;
        resultSummary = `期限追跡エラー: heartbeat: ${e.message}`;
        stderr(`deadline-watch: heartbeat: ${e.message}`);
      }
      try { const log = path.join(home, '.claude/logs/deadline-watch-app.log'); fs.mkdirSync(path.dirname(log), { recursive: true }); fs.appendFileSync(log, `${new Date().toISOString()} deadline-watch ${ok ? 'ok' : (resultSummary || 'error')}\n`); } catch (e) { stderr(`deadline-watch: log write failed (${e.code || e.message})`); }
    }
    runtime?.finish();
    if (heartbeatError && (partial || isTimeout(heartbeatError))) return 2;
    if (heartbeatError) return 1;
  }
}
// Separate process so the wall-clock guard also covers synchronous filesystem
// stalls (including the inbox directory scan and vehicle ask retirement).
export async function supervise(argv, { home = defaultHome(), timeoutMs = 45 * 60_000, spawnImpl = spawn, stderr = console.error } = {}) {
  const filename = dataPath(home, `run-${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}.log`);
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  return new Promise((resolve, reject) => {
    const child = spawnImpl(process.execPath, [fileURLToPath(import.meta.url), ...argv], {
      stdio: 'inherit', windowsHide: true, env: { ...process.env, ORGIAST_DEADLINE_WATCH_CHILD: '1', ORGIAST_DEADLINE_WATCH_LOG: filename },
    });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      const message = 'overall watchdog timeout (45min); see last START in run log';
      stderr(`deadline-watch: ${message}`);
      appendRunLog(filename, 'WARN', message, stderr);
      child.kill('SIGKILL');
      resolve(2);
    }, timeoutMs);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => { clearTimeout(timer); resolve(timedOut ? 2 : code ?? 1); });
  });
}
if (isEntry(import.meta.url)) {
  const argv = process.argv.slice(2);
  if (process.env.ORGIAST_DEADLINE_WATCH_CHILD === '1') {
    const code = await main(argv, { logFile: process.env.ORGIAST_DEADLINE_WATCH_LOG });
    process.exitCode = code;
    if (code === 2) process.exit(2);
  } else if (argv.includes('--dry-run') || argv.includes('--digest')) process.exitCode = await main(argv);
  else process.exitCode = await supervise(argv);
}
