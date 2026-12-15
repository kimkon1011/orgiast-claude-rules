import { createHash } from 'node:crypto';

const JST = 'Asia/Tokyo';
const ASK_RE = /(承認|判断|決めて|選んで|押して|送ってよければ|よろしいですか|いただければ|上限|台帳|締切まで|期限まで|進めてよい|確認.*ボタン)/u;
const PROGRESS_RE = /(完了|済み|した[？?]?|大丈夫|放置|進捗|その後|どうなって|まだ|おくれ|遅れ)/u;
const RESOLUTION_RE = /(承認|却下|やめ|進めて|送って|購入|注文|変更|完了|送信済み|取り下げ)/u;
const REGISTRATION_RE = /#\d+.*(?:承認待ち台帳|台帳)|(?:承認待ち台帳|台帳).*#\d+/u;

export const plainText = value => String(value ?? '')
  .replace(/<br\s*\/?\s*>/gi, '\n').replace(/<\/p>|<\/li>/gi, '\n')
  .replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();

export const askCandidate = text => ASK_RE.test(plainText(text));
export const progressCandidate = text => PROGRESS_RE.test(plainText(text));
export const resolutionCandidate = text => RESOLUTION_RE.test(plainText(text));
export const registrationCandidate = text => REGISTRATION_RE.test(plainText(text));

export function chatAwId(chatID, messageId, index = 0) {
  return `AW-CHAT-${createHash('sha1').update(`${chatID}${messageId}${index}`).digest('hex').slice(0, 8)}`;
}

function isoParts(value) {
  return Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: JST, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(value)).map(x => [x.type, x.value]));
}

export function jst(value) {
  const q = isoParts(value);
  return `${q.year}-${q.month}-${q.day} ${q.hour}:${q.minute} JST`;
}

export function validFutureIso(value, messageAt) {
  if (!value || !Number.isFinite(Date.parse(value)) || Date.parse(value) <= Date.parse(messageAt)) return null;
  return new Date(value).toISOString();
}

export function purchaseDeadline(arrivalAt, messageAt, config) {
  if (!arrivalAt || !Number.isFinite(Date.parse(arrivalAt))) return null;
  const lead = config.purchaseLead || { daysBefore: 1, at: '12:00' };
  const q = isoParts(arrivalAt);
  const candidate = new Date(Date.parse(`${q.year}-${q.month}-${q.day}T${lead.at}:00+09:00`) - lead.daysBefore * 86400000);
  return candidate.getTime() > Date.parse(messageAt) ? candidate.toISOString() : null;
}

export function normalizeExtractedItem(raw, message, config) {
  const arrivalAt = validFutureIso(raw.arrivalAt, message.ts);
  let deadlineAt = validFutureIso(raw.deadlineAt, message.ts);
  let deadlineBasis = deadlineAt ? (raw.deadlineBasis || raw.deadlineText || '本文の期限') : '未記入';
  if (!deadlineAt && raw.kind === 'purchase' && arrivalAt) {
    deadlineAt = purchaseDeadline(arrivalAt, message.ts, config);
    if (deadlineAt) deadlineBasis = raw.deadlineBasis || `必着から逆算（${config.purchaseLead?.daysBefore || 1}日前${config.purchaseLead?.at || '12:00'}）`;
  }
  return {
    title: String(raw.title || '承認待ち').replace(/\s+/g, ' ').slice(0, 100),
    decisionPoints: Array.isArray(raw.decisionPoints) ? raw.decisionPoints.map(String).slice(0, 10) : [],
    deadlineText: typeof raw.deadlineText === 'string' ? raw.deadlineText : null,
    deadlineAt, arrivalAt, deadlineBasis,
    kind: ['purchase', 'send', 'payment', 'other'].includes(raw.kind) ? raw.kind : 'other',
    consequence: String(raw.consequence || '判断が遅れると作業が先へ進みません').slice(0, 300),
    ledgerRef: /^#\d+$/.test(String(raw.ledgerRef || '')) ? String(raw.ledgerRef) : null,
    isRepush: raw.isRepush === true,
  };
}

export function stageAt(item, now, config) {
  const ageHours = (now - Date.parse(item.firstSeenAt)) / 3600000;
  if (!item.deadlineAt) {
    if (ageHours >= config.noDeadlineStopHours) return 0;
    if (ageHours >= config.stages.noDeadline.s3Hours) return 3;
    if (ageHours >= config.stages.noDeadline.s2Hours) return 2;
    return 1;
  }
  const hours = (Date.parse(item.deadlineAt) - now) / 3600000;
  if (hours <= config.stages.s4Hours) return 4;
  if (hours <= config.stages.s3Hours) return 3;
  if (hours <= config.stages.s2Hours) return 2;
  return 1;
}

function minutesOfDay(value) { const q = isoParts(value); return Number(q.hour) * 60 + Number(q.minute); }
function hm(value) { const [h, m] = value.split(':').map(Number); return h * 60 + m; }
export function isQuiet(now, config) {
  const n = minutesOfDay(now), start = hm(config.quietHours.start), end = hm(config.quietHours.end);
  return start > end ? n >= start || n < end : n >= start && n < end;
}

export function shouldAdvance(item, now, config) {
  if (!item.deadlineAt || isQuiet(now, config)) return false;
  const n = minutesOfDay(now), advance = hm(config.quietHours.advanceFrom), quiet = hm(config.quietHours.start);
  if (n < advance || n >= quiet) return false;
  const q = isoParts(now);
  const tomorrowMorning = Date.parse(`${q.year}-${q.month}-${q.day}T${config.quietHours.end}:00+09:00`) + 86400000;
  return stageAt(item, tomorrowMorning, config) >= 3;
}

export function buildApprovalPost(item, now) {
  const remaining = item.deadlineAt ? Math.round((Date.parse(item.deadlineAt) - now) / 60000) : null;
  const head = remaining === null ? '期限未記入' : remaining < 0 ? `期限を${Math.abs(remaining)}分過ぎた` : `崩れる期限まであと${remaining}分`;
  return `【自動の見張り・承認待ちの期限】ふわへ：${head}です。金さんへ今すぐ短く再提示してください（決める点と推奨を1行、押すボタンか返事の例つき）。承認待ち台帳に無ければ ${item.id} で登録してください。\n対象：${item.title}（${item.chatName} ${jst(item.firstSeenAt)} の提示）\n崩れる期限：${item.deadlineAt ? jst(item.deadlineAt) : '未記入'}（${item.deadlineBasis}）／遅れると：${item.consequence}\n金さんへ：この投稿は見張りの自動投稿です。返事はふわの再提示に対してで足ります。`;
}

export function perDayKey(value) { const q = isoParts(value); return `${q.year}-${q.month}-${q.day}`; }
