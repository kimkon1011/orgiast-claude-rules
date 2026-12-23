import { createHash } from 'node:crypto';
import { AI_CALENDAR } from './calendar-shared.mjs';

export const calendarBase = id => `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(id)}/events`;
export const calendarOptions = { user: 'kim@orgiast.jp', scope: 'https://www.googleapis.com/auth/calendar.events' };
export function calendarIds(config) {
  const kim = config.calendar.kimCalendarId || 'kim@orgiast.jp';
  // A legacy primary setting must not make the hidden destination primary too.
  const configured = config.calendar.calendarId;
  return { kim, task: !configured || ['primary', kim].includes(configured) ? AI_CALENDAR : configured };
}
export const normalizeCase = value => String(value || '').normalize('NFKC').toLowerCase().replace(/株式会社|有限会社|医療法人|\(株\)|様|[\s\p{P}\p{S}]/gu, '');
const validCustomer = value => value && !/^(?:株式会社)?オージャスト(?:株式会社)?$|未特定|^顧客未解決$/.test(value);
export function customerName(row, existing = [], config = {}) {
  if (row.kind === '車検' || row.vehicleName) return '社内・車両';
  const codes = String([row.title, row.action, row.quote, row.notes].join(' ')).match(/\bC\d{4}\b/g) || [];
  const mapped = config.calendar?.customerNames?.[row.id] || codes.map(c => config.calendar?.caseNames?.[c]).find(Boolean);
  if (validCustomer(mapped)) return mapped;
  for (const value of [row.customerName, row.caseName, row.company]) if (validCustomer(value?.trim())) return value.trim().replace(/様$/, '');
  const text = [row.title, row.action, row.quote, row.notes, row.sourceId].filter(Boolean).join('\n');
  const explicit = text.match(/(?:顧客名|顧客|取引先|案件名|案件)\s*[:：]\s*([^\n、;]+)/)?.[1]?.trim();
  if (validCustomer(explicit)) return explicit.replace(/様$/, '');
  const honorific = text.match(/(?:^|[\n【])([^\n【】:：]{2,60}?)\s*様/u)?.[1]?.trim();
  if (validCustomer(honorific)) return honorific;
  for (const e of existing) {
    const name = String(e.description || '').match(/^案件:\s*(.+)$/m)?.[1]?.trim();
    if (validCustomer(name)) return name.replace(/様$/, '');
  }
  if (/\bPR\s*#?\d+|lane-doctor|codex-do|DeadlineWatch|rescue-policy|next-session-rotate|ハートビート|夜間ジョブ/i.test(text)) return '社内開発';
  return '';
}
export function isAiAssignee(assignee) {
  return /Claude|Codex|\bAI\b|\bPC\b|\d{3}|DESKTOP[-_]|LAPTOP[-_]|開発|PR|lane-doctor|夜間/i.test(String(assignee || '').normalize('NFKC'));
}
export function isKimTask(row, config) {
  const text = `${row.action || ''}\n${row.notes || ''}\n${row.assignee || ''}`;
  if (/(?:金さん|金功勇|kim)\s*(?:が|の)?\s*(?:送信(?:を)?承認|承認|操作|確認|判断|送信)/iu.test(text)) return true;
  const needed = row.needsKim ?? text.match(/"needsKim"\s*:\s*"([^"\n]*)"/)?.[1];
  // Session notes often contain stale/conditional approvals for an AI task.
  // An approval/send metadata type with arbitrary needsKim text is not a human
  // assignment (e.g. Claude(対話セッション), needsKim:"2の範囲").
  const required = needed && !/不要|なし|無し|false|^0$|ときだけ|場合だけ/i.test(String(needed));
  if (required && (row.needsKim === true || /^(?:要|true)(?:[（(]|$)/i.test(String(needed)))) return true;
  if (isAiAssignee(row.assignee)) return false;
  return new Set([...(config.kimNames || []), 'kim', '金', '金功勇', '金さん', ''].map(x => String(x).trim().toLowerCase())).has(String(row.assignee || '').trim().toLowerCase());
}
export function sameCase(row, event, customer = '') {
  const source = [row.source, row.sourceId, row.quote].join('\n');
  if (event.htmlLink && source.includes(event.htmlLink)) return true;
  if (event.id && /calendar/i.test(source) && source.includes(event.id)) return true;
  const text = normalizeCase(`${event.summary || ''}\n${event.description || ''}`);
  return [customer, row.caseName, row.company].filter(validCustomer).map(normalizeCase).some(name => name.length >= 3 && text.includes(name));
}
export function readableEvent(row, config, existing = []) {
  const customer = customerName(row, existing, config);
  if (!customer) return null;
  const all = [row.title, row.action].join(' ');
  const codePattern = /\b(?:C\d{4}|D-\d+|S-[A-Z0-9]+|V\d+|EIG-[A-Z0-9]+)\b/g;
  const codes = [...new Set([...(all.match(codePattern) || []), row.id].filter(Boolean))];
  const clean = text => String(text || '').replace(/【(?:期限|案件未特定|重複)】/g, '').replace(codePattern, '').replace(/[（(]\s*[）)]/g, '').replace(/https?:\/\/\S+/g, '').replace(/^[\s:：/・\-]+|[\s:：/・\-]+$/g, '').trim();
  let content = clean(row.title);
  const action = clean(row.action);
  if (action && !content.includes(action)) content = [content, action].filter(Boolean).join('・');
  const customerPrefix = customer.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  content = content.replace(new RegExp(`^${customerPrefix}(?:様)?[\\s:：]+`), '');
  if (/(?:金さん|金功勇|kim)\s*(?:が)?\s*送信(?:を)?承認/iu.test(`${row.action || ''} ${row.assignee || ''} ${row.notes || ''}`) && !/承認/.test(content)) content += 'を送信承認';
  content ||= '対応内容を確認';
  const label = /^社内|^(?:株式会社)?オージャスト/.test(customer)
    ? (row.kind === '車検' || /車両/.test(customer) ? '社内・車両' : '社内')
    : customer === '労働審判' || customer.endsWith('様') ? customer : `${customer}様`;
  const url = `https://docs.google.com/spreadsheets/d/${config.sheetId}/edit?authuser=kim@orgiast.jp`;
  return { customer, summary: `【${label}】${content}（${codes.join(' / ')}）`, description: `案件: ${customer}\n担当: ${row.assignee || 'kim'}\nやること: ${row.action || content}\n期限台帳: ${url}\nコード: ${codes.join(' / ')}\n出典: ${row.sourceId || row.quote || ''}` };
}
export async function listCalendarEvents(request, calendar, params) {
  const items = []; let pageToken;
  do {
    const query = new URLSearchParams({ maxResults: '2500', ...params, ...(pageToken ? { pageToken } : {}) });
    const result = await request(`${calendarBase(calendar)}?${query}`, calendarOptions);
    items.push(...result.items || []); pageToken = result.nextPageToken;
  } while (pageToken);
  return items.filter(e => e.status !== 'cancelled');
}
export function belongsToLedger(event, config) {
  const sheet = event.extendedProperties?.private?.deadlineSheetId || String(event.description || '').match(/spreadsheets\/(?:a\/[^/]+\/)?d\/([\w-]+)/)?.[1];
  return !sheet || sheet === config.sheetId;
}
/** Deterministic Calendar event id for a ledger row (sha256 hex). */
export function deadlineEventId(sheetId, rowId) {
  return createHash('sha256').update(`${sheetId}:${rowId}`).digest('hex');
}
/**
 * Own this event for sync/update purposes.
 * The deterministic id encodes sheetId, so a matching id is this ledger's slot even when
 * deadlineSheetId/description still point at a retired ledger copy.
 * A different deadlineId on that slot is a true foreign collision.
 */
export function isDeadlineOwnedEvent(event, row, config) {
  if (!event) return false;
  const privId = event.extendedProperties?.private?.deadlineId;
  if (privId && privId !== row.id) return false;
  if (event.id === deadlineEventId(config.sheetId, row.id)) return true;
  return privId === row.id && belongsToLedger(event, config);
}
/**
 * Safe to DELETE on ledger close.
 * Ownership (`isDeadlineOwnedEvent`) alone is not enough: belongsToLedger is true when
 * sheet metadata is missing, so a legacy D-xxx from another ledger would match.
 * Delete only (1) this sheet's deterministic id slot, or (2) events whose sheet
 * metadata (deadlineSheetId / description URL) exists and equals config.sheetId.
 */
export function isDeletableDeadlineEvent(event, row, config) {
  if (!event || !row) return false;
  if (event.id === deadlineEventId(config.sheetId, row.id)) return true;
  const sheet = event.extendedProperties?.private?.deadlineSheetId
    || String(event.description || '').match(/spreadsheets\/(?:a\/[^/]+\/)?d\/([\w-]+)/)?.[1];
  return Boolean(sheet) && sheet === config.sheetId;
}
export async function moveCalendarEvent(request, event, from, to) {
  if (from === to) return event;
  const moved = await request(`${calendarBase(from)}/${encodeURIComponent(event.id)}/move?${new URLSearchParams({ destination: to, sendUpdates: 'none' })}`, { ...calendarOptions, method: 'POST' });
  if (!moved?.id) throw Error('Calendar move の応答にIDがありません');
  return moved;
}
export async function timedDuplicates(row, due, customer, config, request) {
  const shift = n => new Date(Date.parse(due) + n * 86400000).toISOString().slice(0, 10);
  const events = await listCalendarEvents(request, calendarIds(config).kim, { timeMin: `${shift(-1)}T00:00:00+09:00`, timeMax: `${shift(2)}T00:00:00+09:00`, singleEvents: 'true' });
  return events.filter(e => e.start?.dateTime && sameCase(row, e, customer));
}
// --- Cross-ledger / cross-source duplicate guard (2026-12-05) ---
// Several PCs each own a ledger copy (different sheetId) and detect the same mail, so ids
// derived from sheetId alone never collide. Match on the mail message-id and on a loose
// "same hearing/case" signature instead of exact customer names.
const COURT_ALIASES = [[/さいたま地方裁判所|さいたま地裁|埼玉地方裁判所|埼玉地裁|埼玉裁判所|さいたま裁判所/u, 'court:さいたま']];
const HEARING = /労働審判|期日|出頭|出席|審判|裁判|公判|口頭弁論/u;
export function caseSignature(text) {
  const t = String(text || '').normalize('NFKC');
  const tokens = new Set();
  for (const [re, token] of COURT_ALIASES) if (re.test(t)) tokens.add(token);
  if (/労働審判/u.test(t)) tokens.add('labor-tribunal');
  if (HEARING.test(t)) tokens.add('hearing');
  return tokens;
}
/** Same hearing under different wording: shares a court alias and both mention a hearing/appearance. */
export function looseSameCase(row, event) {
  const a = caseSignature([row.title, row.action, row.company, row.caseName].join('\n'));
  const b = caseSignature(`${event.summary || ''}\n${event.description || ''}`);
  return [...a].some(t => t.startsWith('court:') && b.has(t)) && a.has('hearing') && b.has('hearing');
}
/** Gmail message-id of a ledger row, accepting mailbox-qualified and forwarded ids. */
export function messageIdOf(row) {
  let meta = {};
  try { meta = JSON.parse(String(row.notes || '{}').split('\n')[0]) || {}; } catch { /* plain notes */ }
  const candidates = [meta.messageId, String(row.sourceId || '').split(':').pop()];
  return candidates.map(x => String(x || '').trim().toLowerCase()).find(x => /^[0-9a-f]{12,}$/.test(x)) || '';
}
/** One id per mail+date shared by every ledger, so a second creator gets a 409 instead of a twin. */
export const mailEventId = (messageId, due) => createHash('sha256').update(`mail:${messageId}:${due}`).digest('hex');
const eventDate = e => String(e.start?.date || e.start?.dateTime || '').slice(0, 10);
/**
 * Existing events that already represent this row's case on the same date.
 * Hand-entered timed events match by customer name or hearing signature; D-events written by
 * any ledger match only by mail message-id or hearing signature (a shared customer name alone
 * is not the same deadline).
 */
export function matchDuplicateEvents(row, due, customer, events, config) {
  const mid = messageIdOf(row);
  return events.filter(e => {
    if (e.status === 'cancelled' || e.extendedProperties?.private?.deadlineArchive) return false;
    if (eventDate(e) !== due || isDeadlineOwnedEvent(e, row, config)) return false;
    if (mid && String(e.description || '').toLowerCase().includes(mid)) return true;
    if (looseSameCase(row, e)) return true;
    return !e.extendedProperties?.private?.deadlineId && Boolean(e.start?.dateTime) && sameCase(row, e, customer);
  });
}
export async function findDuplicateEvents(row, due, customer, config, request) {
  const shift = n => new Date(Date.parse(due) + n * 86400000).toISOString().slice(0, 10);
  const range = { timeMin: `${shift(-1)}T00:00:00+09:00`, timeMax: `${shift(2)}T00:00:00+09:00`, singleEvents: 'true' };
  const ids = calendarIds(config);
  const found = [];
  for (const calendar of new Set([ids.kim, ids.task])) found.push(...matchDuplicateEvents(row, due, customer, await listCalendarEvents(request, calendar, range), config));
  return found;
}
/**
 * Only the canonical ledger creates calendar events for a case. A non-canonical copy defers
 * to the canonical row (same mail+date, or same title+date) and never creates its own event.
 */
export function canonicalTwin(row, due, config, canonicalRows = []) {
  const sheet = config.calendar?.canonicalSheetId;
  if (!sheet || sheet === config.sheetId || !canonicalRows) return null;
  const mid = messageIdOf(row);
  return canonicalRows.find(r => r.due === due && !['完了', '不要', '見送り', '候補'].includes(r.status)
    && ((mid && messageIdOf(r) === mid) || (normalizeCase(r.title) && normalizeCase(r.title) === normalizeCase(row.title)))) || null;
}
/** Written by the cleanup tooling after a deliberate delete: never recreate that event. */
export const eventDeletedNote = row => /予定削除済み/.test(String(row.notes || ''));
