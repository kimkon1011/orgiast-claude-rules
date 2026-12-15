import { createHash } from 'node:crypto';

const JST = 'Asia/Tokyo';
const ASK_RE = /(承認|判断|決めて|選んで|押してください|送ってよければ|よろしいですか|いただければ|上限|どうするかだけ|進めてよい|確認.*ボタン)/u;
const PROGRESS_RE = /(完了|済み|した[？?]?|大丈夫|放置|進捗|その後|どうなって|まだ|おくれ|遅れ)/u;
const REPORT_ONLY_RE = /(?:送信|登録|購入|注文|共有|処理)(?:しました|済みです|済み|しています|完了)/u;

export const plainText = value => String(value ?? '')
  .replace(/<br\s*\/?\s*>/gi, '\n').replace(/<\/p>|<\/li>/gi, '\n')
  .replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();

export function askCandidate(text) { return ASK_RE.test(plainText(text)); }
export function progressCandidate(text) { return PROGRESS_RE.test(plainText(text)); }

export function chatAwId(chatID, messageId, index = 0) {
  return `AW-CHAT-${createHash('sha1').update(`${chatID}${messageId}${index}`).digest('hex').slice(0, 8)}`;
}

function isoParts(value) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: JST, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(value)).map(x => [x.type, x.value]));
  return parts;
}

export function jst(value) {
  const p = isoParts(value);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute} JST`;
}

export function deriveDeadline(text, at, config) {
  const body = plainText(text);
  const base = isoParts(at);
  const year = Number(base.year);
  const explicit = [...body.matchAll(/(?:(\d{1,2})月(\d{1,2})日|本日|明日)\s*(\d{1,2}):(?:(\d{2}))?/gu)];
  if (explicit.length) {
    const m = explicit[0];
    let month = Number(m[1] || base.month), day = Number(m[2] || base.day);
    if (m[0].startsWith('明日')) {
      const d = new Date(Date.parse(`${base.year}-${base.month}-${base.day}T00:00:00+09:00`) + 86400000);
      const q = isoParts(d); month = Number(q.month); day = Number(q.day);
    }
    return { deadlineAt: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T${String(Number(m[3])).padStart(2, '0')}:${m[4] || '00'}:00+09:00`, basis: '本文の期限' };
  }
  const arrival = body.match(/(?:納期|必着|午前着|到着)[^\n。]*?(?:(\d{1,2})月)?(\d{1,2})日(?:[^\n。]*?(午前|午後|\d{1,2}:\d{2}))?/u)
    || body.match(/(\d{1,2})月(\d{1,2})日[^\n。]*?(午前着|必須条件)/u);
  if (arrival && /(購入|注文|発注|販売元|上限)/u.test(body)) {
    const month = Number(arrival[1] || base.month), day = Number(arrival[2]);
    const arrivalAt = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T12:00:00+09:00`;
    const lead = config.purchaseLead || { daysBefore: 1, at: '12:00' };
    const date = new Date(Date.parse(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T${lead.at}:00+09:00`) - lead.daysBefore * 86400000);
    const p = isoParts(date);
    return { deadlineAt: `${p.year}-${p.month}-${p.day}T${lead.at}:00+09:00`, arrivalAt, basis: `必着 ${month}/${day} から逆算（前日${lead.at}）` };
  }
  return { deadlineAt: null, arrivalAt: null, basis: '未記入' };
}

function titleFor(body) {
  const strong = body.match(/\*\*([^*\n]{4,100})\*\*/)?.[1];
  if (strong) return strong.replace(/（.*$/, '').slice(0, 80);
  if (/販売元ごと|鹿沼|トレカ用スリーブ/u.test(body)) return '鹿沼の購入3件';
  if (/Drive共有リクエスト/u.test(body)) return 'Drive共有リクエストの承認';
  if (/EC-019-004/u.test(body)) return 'EC-019-004';
  return body.split(/\n|。/u).find(x => x.trim().length > 3)?.trim().slice(0, 80) || '承認待ち';
}

export function classifyAskHeuristic(message, config) {
  const body = plainText(message.text);
  if (!askCandidate(body)) return { isAsk: false, items: [] };
  const ledgerRef = body.match(/#\d+/)?.[0] || null;
  const repush = /承認待ちのうち|締切まで残り|台帳へ\s*#\d+|承認待ち台帳/u.test(body);
  const actionable = /(押してください|判断が要る|承認.*(?:だけ|いただければ|可否)|決める点|販売元ごとに3件|対象は push|公開可否)/u.test(body);
  if (!actionable) return { isAsk: false, items: [] };
  const deadline = deriveDeadline(body, message.ts, config);
  return { isAsk: true, items: [{ title: titleFor(body), decisionPoints: body.slice(0, 1000), ...deadline,
    kind: /(購入|注文|発注|上限|販売元)/u.test(body) ? 'purchase' : /(送信|メール)/u.test(body) ? 'send' : 'other',
    consequence: deadline.deadlineAt ? '期限に間に合わなくなる' : '判断待ちのまま作業が止まる', ledgerRef,
    isRepush: repush, registered: Boolean(ledgerRef && /承認待ち台帳|台帳へ/u.test(body)) || repush } ] };
}

export function classifyProgressHeuristic(message) {
  const body = plainText(message.text);
  if (!progressCandidate(body)) return { isProgressQuestion: false };
  if (/(なぜ|どうかな|詐欺.*かな|どうして|全部.*選んだ|それだけ|進めて|にして|数量|プッシュして)/u.test(body)) return { isProgressQuestion: false };
  return { isProgressQuestion: /(完了.*かな|購入済み.*かな|送信した|放置|本当に大丈夫|おくれた|どうなって|進捗|まだ)/u.test(body) };
}

export function resolutionHeuristic(item, message) {
  const body = plainText(message.text);
  if (item.kind === 'purchase') return /(?:すべて|全部).*(?:進めて|購入)|購入.*進めて/u.test(body);
  if (item.kind === 'send') return /この文面で.*送信|送って/u.test(body);
  return /承認|進めて|取り下げ|却下/u.test(body);
}

export function stageAt(item, now, config) {
  const age = (now - Date.parse(item.firstSeenAt)) / 3600000;
  if (!item.deadlineAt) return age >= config.stages.noDeadline.s3Hours ? 3 : age >= config.stages.noDeadline.s2Hours ? 2 : 1;
  const remain = (Date.parse(item.deadlineAt) - now) / 3600000;
  return remain <= config.stages.s4Hours ? 4 : remain <= config.stages.s3Hours ? 3 : remain <= config.stages.s2Hours ? 2 : 1;
}

export function isQuiet(now, config) {
  const p = isoParts(now), minute = Number(p.hour) * 60 + Number(p.minute);
  const toMin = x => Number(x.slice(0, 2)) * 60 + Number(x.slice(3));
  return minute >= toMin(config.quietHours.start) || minute < toMin(config.quietHours.end);
}

export function shouldAdvance(item, now, config) {
  if (!item.deadlineAt) return false;
  const p = isoParts(now);
  if (p.hour !== config.quietHours.advanceFrom.slice(0, 2)) return false;
  const s3At = Date.parse(item.deadlineAt) - config.stages.s3Hours * 3600000;
  const nextMorning = Date.parse(`${p.year}-${p.month}-${String(Number(p.day) + 1).padStart(2, '0')}T${config.quietHours.end}:00+09:00`);
  return s3At >= now && s3At < nextMorning;
}

export function buildApprovalPost(item, now) {
  const remainMin = item.deadlineAt ? Math.round((Date.parse(item.deadlineAt) - now) / 60000) : null;
  const heading = remainMin == null ? '崩れる期限が未記入' : remainMin < 0 ? `期限を${Math.abs(remainMin)}分過ぎた` : item.stage >= 4 ? `期限超過まであと${remainMin}分` : '承認待ちの期限';
  const remain = remainMin == null ? '未記入' : remainMin < 0 ? `${Math.abs(remainMin)}分超過` : remainMin >= 60 ? `${Math.round(remainMin / 60)}時間` : `${remainMin}分`;
  return `【自動の見張り・${heading}】ふわへ：次の承認待ちが未決のまま、崩れる期限まで残り約${remain}です。金さんへ今すぐ短く再提示してください（決める点と推奨を1行、押すボタンか返事の例つき）。承認待ち台帳に無ければ ${item.id} で登録してください。\n対象：${item.title}（${item.chatName} ${jst(item.firstSeenAt).slice(5, 16)} の提示）\n崩れる期限：${item.deadlineAt ? jst(item.deadlineAt).slice(5) : '未記入'}（${item.deadlineBasis}）／遅れると：${item.consequence}\n金さんへ：この投稿は見張りの自動投稿です。返事はふわの再提示に対してで足ります。`;
}

export function registrationEvidence(item, messages, graceMinutes = 20) {
  if (item.registered || item.isRepush) return { status: 'registered', ref: item.ledgerRef };
  const end = Date.parse(item.firstSeenAt) + graceMinutes * 60000;
  const hit = messages.find(m => !m.fromKim && Date.parse(m.ts) >= Date.parse(item.firstSeenAt) && Date.parse(m.ts) <= end
    && /#\d+/u.test(plainText(m.text)) && /承認待ち台帳|台帳へ.*登録/u.test(plainText(m.text)));
  return hit ? { status: 'registered', ref: plainText(hit.text).match(/#\d+/)?.[0] } : { status: 'pending', ref: null };
}
