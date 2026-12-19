import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Calendar の書き込みと通知先には社内ドメインだけを使う。staffAddresses があればそれも社内扱い。 */
export function isInternalEmail(email, staffAddresses = loadStaffAddresses()) {
  if (typeof email !== 'string') return false;
  const lower = email.trim().toLowerCase();
  if (/^[^\s@]+@orgiast\.jp$/i.test(lower)) return true;
  if (Array.isArray(staffAddresses) && staffAddresses.some(sa => sa.toLowerCase() === lower)) return true;
  return false;
}

export function loadStaffAddresses() {
  const staffPath = path.join(__dirname, '..', '..', 'config', 'staff-addresses.json');
  try {
    if (fs.existsSync(staffPath)) {
      const data = JSON.parse(fs.readFileSync(staffPath, 'utf8'));
      if (Array.isArray(data.addresses)) {
        return data.addresses.map(a => String(a).toLowerCase());
      }
    }
  } catch { /* ignore */ }
  return [];
}

export function sanitizeAttendees(attendees, { log = console.warn, staffAddresses = loadStaffAddresses() } = {}) {
  if (!Array.isArray(attendees)) return [];
  const dropped = [];
  const kept = attendees.filter(attendee => {
    if (isInternalEmail(attendee?.email, staffAddresses)) return true;
    if (attendee?.email) dropped.push(attendee.email);
    return false;
  });
  if (dropped.length) log(`[calendar] 社外アドレスを attendees から除外: ${dropped.join(', ')}`);
  return kept.map(attendee => ({ ...attendee, email: attendee.email.trim().toLowerCase() }));
}

export function isAcademicGroup(group) {
  return typeof group === 'string' && /nxa|学会/iu.test(group);
}

export function isLogisticsPickupText(text) {
  return /集荷/u.test(String(text ?? ''));
}

export const GAKKAI_CALENDAR = 'seisaku-team@orgiast.jp';
export const RECRUITING_CALENDAR = 'seisaku-team@orgiast.jp';
export function isRecruitingInterview(ev = {}, { group, source } = {}) {
  return source === 'discord' && /面談設定/u.test(String(group || ''))
    || /^(?:【[^】]+】)?【自動】【面談設定】/u.test(String(ev.summary || ''));
}
export const AI_CALENDAR = 'orgiast.jp_qqukp0gg2l94o501uhugn0i63s@group.calendar.google.com';
export const PREPARATION_PREFIX = '📋 準備: ';

const MEETING_WORDS = /^(?:M[:：])|訪問|電話|面談|面接|中途面談|打ち?合わせ|ミーティング|MTG|会議/iu;
const MEETING_URL = /(?:meet\.google\.com|zoom\.us|teams\.microsoft\.com)/iu;

export function isKimMeeting(ev = {}) {
  if (isRecruitingInterview(ev)) return false;
  const text = [ev.summary, ev.description, ev.location, ev.hangoutLink].filter(Boolean).join('\n');
  const hasOtherAttendee = Array.isArray(ev.attendees)
    && ev.attendees.some(a => a?.email && a.email.toLowerCase() !== 'kim@orgiast.jp' && !a.resource);
  return MEETING_WORDS.test(String(ev.summary || '')) || MEETING_URL.test(text) || Boolean(ev.hangoutLink) || hasOtherAttendee;
}

/** 日付・時刻・運用ラベルしかない打合せ名を検出する。案件未特定は案件名ではない。 */
export function isGenericMeetingTitle(summary) {
  let text = String(summary ?? '').normalize('NFKC').trim().replace(/^📋\s*準備:\s*/u, '');
  text = text.replace(/【(?:案件未特定|未特定|不明|自動|仮|調整可|調整不可|面談設定)】/gu, '');
  if (!/(?:打ち?合わ?せ|ミーティング|MTG|会議|面談)/iu.test(text)) return false;
  text = text.replace(/(?:\d{4}年)?\d{1,2}月\d{1,2}日/gu, '')
    .replace(/(?:\d{4}[-/])?\d{1,2}[-/]\d{1,2}/gu, '')
    .replace(/\d{1,2}:\d{2}/gu, '').replace(/\d{1,2}時(?:\d{1,2}分)?/gu, '')
    .replace(/[月火水木金土日](?:曜日|曜)?/gu, '')
    .replace(/(?:お?打ち?合わ?せ|ご?訪問|ミーティング|MTG|会議|面談|オンライン|予定|日時|との|の|M:)/giu, '')
    .replace(/[\s()【】\[\]・:〜~～‐‑–—−-]/gu, '');
  return text.length === 0;
}

export function routeCalendar(ev = {}, { origin, group, source } = {}) {
  if (isRecruitingInterview(ev, { group, source })) return RECRUITING_CALENDAR;
  // 相手が特定できない打合せは、打ち合わせ語があっても kim のカレンダーへ入れない
  if (isGenericMeetingTitle(ev.summary)) return AI_CALENDAR;
  if (isKimMeeting(ev)) return 'primary';
  const text = [ev.summary, ev.description, ev.location].filter(Boolean).join('\n');
  const summary = String(ev.summary || '');
  const ai = /【(?:期限|自動|仮|延長)】/u.test(summary) || /DeadlineWatch|Codex|Claude|auto-progress|fleet-mail|担当[：:]\s*(?:Claude|Codex|夜間)/iu.test(text);
  const recruiting = /急募|時給|求人|応募|Indeed|アルバイト|バイト/iu.test(text);
  const academic = /学会|学術集会|協賛ナビ/iu.test(text);
  return origin === 'ai' || ai || recruiting || academic ? AI_CALENDAR : 'primary';
}

export function withCaseLabel({ summary = '', description = '' } = {}, caseName, source = '不明') {
  const name = String(caseName || '').trim();
  const label = name ? `【${name}】` : '【案件未特定】';
  const caseLine = name ? `案件: ${name}` : `案件: 未特定（登録元: ${source}）`;
  const nextSummary = String(summary).includes(label) ? String(summary) : `${label}${summary}`;
  const lines = String(description).split(/\r?\n/);
  const nextDescription = lines[0] === caseLine ? String(description) : [caseLine, description].filter(Boolean).join('\n');
  return { summary: nextSummary, description: nextDescription };
}

function tokyoHM(value) {
  if (value?.date && !value.dateTime) return null;
  let raw = typeof value === 'string' ? value : value?.dateTime;
  if (!raw || !/T\d{2}:\d{2}/u.test(raw)) return null;
  if (!/(?:Z|[+-]\d{2}:?\d{2})$/iu.test(raw)) {
    if (value?.timeZone === 'Asia/Tokyo') raw += '+09:00';
    else if (value?.timeZone === 'UTC') raw += 'Z';
    else return null; // ホストPCのタイムゾーンで推測しない
  }
  const time = Date.parse(raw);
  return Number.isFinite(time) ? new Date(time + 9 * 3600000).toISOString().slice(11, 16) : null;
}

/** 件名の時刻を JST と照合。単独時刻は開始時刻、範囲は開始・終了の両方と照合する。 */
export function titleTimeMatchesEvent(summary, start, end) {
  const text = String(summary ?? '').normalize('NFKC');
  const ranges = [...text.matchAll(/(?<!\d)(\d{1,2}):(\d{2})\s*[~〜～‐‑–—−-]\s*(\d{1,2}):(\d{2})(?!\d)/gu)];
  const hm = (h, m) => +h < 24 && +m < 60 ? `${h.padStart(2, '0')}:${m}` : null;
  const actualStart = tokyoHM(start), actualEnd = tokyoHM(end);
  if (ranges.length) return ranges.every(([, h, m, eh, em]) =>
    hm(h, m) !== null && hm(eh, em) !== null && hm(h, m) === actualStart && hm(eh, em) === actualEnd);
  const times = [...text.matchAll(/(?<!\d)(\d{1,2}):(\d{2})(?!\d)/gu)];
  if (!times.length) return null;
  return times.every(([, h, m]) => hm(h, m) !== null && hm(h, m) === actualStart);
}

/** 候補は文字列または {label, name, title, heading, fileName, filename, url}。順序・オブジェクトを保持。 */
export function filterStaleMaterialLinks(candidates) {
  if (!Array.isArray(candidates)) return [];
  return candidates.filter(candidate => {
    if (!candidate || !['string', 'object'].includes(typeof candidate)) return false;
    const text = typeof candidate === 'string' ? candidate :
      ['label', 'name', 'title', 'heading', 'fileName', 'filename'].map(key => candidate[key] || '').join('\n');
    return !/旧\s*[・･、/_-]?\s*使わない|旧版|初稿|使用禁止|廃止版/iu.test(text.normalize('NFKC'));
  });
}

/** 本文・URL・認証値をログに出さず、スキップの理由と呼出元だけを記録する。 */
export function logCalendarGuardSkip(reason, source = 'calendar', { home = process.env.ORGIAST_HOME || os.homedir() } = {}) {
  const file = path.join(home, '.claude', 'logs', 'calendar-guard-skips.log');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), source, reason }) + '\n', { mode: 0o600 });
}

export function calendarWriteGuard(event, { creating = true, source = 'calendar', log = logCalendarGuardSkip } = {}) {
  const reason = creating && isGenericMeetingTitle(event.summary) ? 'generic-meeting-title'
    : titleTimeMatchesEvent(event.summary, event.start, event.end) === false ? 'title-time-mismatch' : null;
  if (reason) log(reason, source);
  return reason;
}

/** 相手不明・件名時刻の食い違いは kim のカレンダーへ書かず、非表示の「タスク」へ送る。既存予定の更新は動かさない。 */
export function resolveCalendarTarget(event, calendarId = 'primary', opts = {}) {
  const reason = calendarWriteGuard(event, opts);
  const onKim = !calendarId || calendarId === 'primary' || String(calendarId).toLowerCase() === 'kim@orgiast.jp';
  if (reason && onKim) return { calendarId: AI_CALENDAR, reason };
  return { calendarId: calendarId || 'primary', reason };
}

export function isAcademicEvent(summary) {
  const title = summary?.startsWith(PREPARATION_PREFIX) ? summary.slice(PREPARATION_PREFIX.length) : summary;
  return isAcademicGroup(title?.match(/^【自動】【([^】]+)】/)?.[1]);
}

function calendarTimeMs(time) {
  return Date.parse(time?.dateTime || (time?.date ? `${time.date}T00:00:00+09:00` : ''));
}

export function calendarStartMs(event) {
  return calendarTimeMs(event.start);
}

export function calendarEndMs(event) {
  return calendarTimeMs(event.end);
}
