import { createHash } from 'node:crypto';
import { longTermValue, resolveValues, tierOf, rankStuck, policyForItem } from './stuck-value-rank.mjs';

const JST = 'Asia/Tokyo';
const ASK_RE = /(承認|判断|可否|決めて|選んで|押して|送ってよければ|よろしいですか|いただければ|一言ください|上限|台帳|締切まで|期限まで|進めてよい|確認.*ボタン)/u;
const REQUEST_RE = /(ください|下さい|ますか|でしょうか|よろしいですか|お願いします|いただければ|いただけますか|可否|押して|選んで|決めて|一言|ご判断|ご承認|判断が要る|判断が必要|上限[:：]|台帳(?:へ|に)\s*#\d+|ボタン)/u;
const PROGRESS_RE = /(完了|済み|した[？?]?|大丈夫|放置|進捗|その後|どうなって|まだ|おくれ|遅れ|終わ|できた|できて|届い|やった|進んで|どうなっ|どう[？?]|どこまで)/u;
const QUESTION_RE = /(？|\?|かな|ですか|ますか|どう|どこ|まだ|放置)/u;
const RESOLUTION_RE = /(承認|却下|やめ|進めて|送って|購入|注文|変更|完了|送信済み|取り下げ)/u;
const REGISTRATION_RE = /#\d+.*(?:承認待ち台帳|台帳)|(?:承認待ち台帳|台帳).*#\d+/u;

export const plainText = value => String(value ?? '').replace(/\r\n/g, '\n')
  .replace(/<br\s*\/?\s*>/gi, '\n').replace(/<\/p>|<\/li>/gi, '\n')
  .replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();

export const askCandidate = text => ASK_RE.test(plainText(text)) && REQUEST_RE.test(plainText(text));
export const progressCandidate = text => PROGRESS_RE.test(plainText(text)) && QUESTION_RE.test(plainText(text));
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

function compact(value) { return plainText(value).replace(/[\s　]+/g, ''); }

function expressionTokens(value) {
  const text = compact(value);
  return text.match(/(?:\d{4}[年\/-])?\d{1,2}[月\/-]\d{1,2}日?|\d{1,2}日|(?:午前|午後)?\d{1,2}(?::|時)\d{0,2}分?|正午|本日中|今日中|明日|翌日|今夜/gu) || [];
}

function deadlineIsGrounded(deadlineText, body) {
  const tokens = expressionTokens(deadlineText);
  const source = compact(body);
  return tokens.length > 0 && tokens.every(token => source.includes(token));
}

function arrivalIsGrounded(arrivalAt, message, body) {
  if (!arrivalAt) return false;
  const arrival = isoParts(arrivalAt), source = compact(body);
  const direct = [`${Number(arrival.month)}月${Number(arrival.day)}日`, `${Number(arrival.month)}/${Number(arrival.day)}`, `${arrival.month}/${arrival.day}`, `${Number(arrival.day)}日`];
  if (direct.some(token => source.includes(token))) return true;
  const messageDay = Date.parse(`${isoParts(message.ts).year}-${isoParts(message.ts).month}-${isoParts(message.ts).day}T00:00:00+09:00`);
  const arrivalDay = Date.parse(`${arrival.year}-${arrival.month}-${arrival.day}T00:00:00+09:00`);
  return (arrivalDay === messageDay && /本日|今日/u.test(source)) || (arrivalDay === messageDay + 86400000 && /明日|翌日/u.test(source));
}

export function purchaseDeadline(arrivalAt, messageAt, config) {
  if (!arrivalAt || !Number.isFinite(Date.parse(arrivalAt))) return null;
  const lead = config.purchaseLead || { daysBefore: 1, at: '12:00' };
  const q = isoParts(arrivalAt);
  const candidate = new Date(Date.parse(`${q.year}-${q.month}-${q.day}T${lead.at}:00+09:00`) - lead.daysBefore * 86400000);
  return candidate.getTime() > Date.parse(messageAt) ? candidate.toISOString() : null;
}

export function normalizeExtractedItem(raw, message, config) {
  const candidateArrival = validFutureIso(raw.arrivalAt, message.ts);
  const arrivalAt = arrivalIsGrounded(candidateArrival, message, message.text) ? candidateArrival : null;
  let deadlineAt = deadlineIsGrounded(raw.deadlineText, message.text) ? validFutureIso(raw.deadlineAt, message.ts) : null;
  let deadlineBasis = deadlineAt ? (raw.deadlineBasis || raw.deadlineText || '本文の期限') : '未記入';
  if (raw.kind === 'purchase' && arrivalAt) {
    const reversed = purchaseDeadline(arrivalAt, message.ts, config);
    if (reversed && (!deadlineAt || Date.parse(reversed) < Date.parse(deadlineAt))) {
      deadlineAt = reversed;
      const q = isoParts(arrivalAt);
      const days = config.purchaseLead?.daysBefore || 1;
      deadlineBasis = `必着 ${Number(q.month)}/${Number(q.day)} から逆算（${days === 1 ? '前日' : `${days}日前`}${config.purchaseLead?.at || '12:00'}）`;
    }
  }
  const ledgerRef = String(raw.ledgerRef || '').match(/#\d+/u)?.[0] || null;
  return {
    title: String(raw.title || '承認待ち').replace(/\s+/g, ' ').slice(0, 100),
    decisionPoints: Array.isArray(raw.decisionPoints) ? raw.decisionPoints.map(String).slice(0, 10) : [],
    deadlineText: typeof raw.deadlineText === 'string' ? raw.deadlineText : null,
    deadlineAt, arrivalAt, deadlineBasis,
    kind: ['purchase', 'send', 'payment', 'other'].includes(raw.kind) ? raw.kind : 'other',
    consequence: String(raw.consequence || '判断が遅れると作業が先へ進みません').slice(0, 300),
    ledgerRef,
    isRepush: raw.isRepush === true,
  };
}

export function stageAt(item, now, config) {
  const ageHours = (now - Date.parse(item.firstSeenAt)) / 3600000;
  if (!item.deadlineAt) {
    // value/unlocks のある A・B・U は noDeadlineStopHours で 0 を返さない
    if (item.value || (Array.isArray(item.unlocks) && item.unlocks.length > 0)) {
      const policy = policyForItem(item, config.valueTiers);
      if (policy) {
        // A or B
        if (ageHours >= config.stages.noDeadline.s3Hours) return 3;
        if (ageHours >= config.stages.noDeadline.s2Hours) return 2;
        return 1;
      }
      // U: value known=false だが noDeadlineStopHours を回避する
      if (!longTermValue(item).known) {
        if (ageHours >= config.stages.noDeadline.s3Hours) return 3;
        if (ageHours >= config.stages.noDeadline.s2Hours) return 2;
        return 1;
      }
    }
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

export function sortApprovalItems(items) {
  const hasValue = items.some(i => i.value || (Array.isArray(i.unlocks) && i.unlocks.length > 0));
  if (hasValue) {
    const resolved = resolveValues(items);
    return rankStuck(resolved.items).map(e => e.item);
  }
  return [...items].sort((a, b) => {
    const ad = a.deadlineAt ? Date.parse(a.deadlineAt) : Infinity;
    const bd = b.deadlineAt ? Date.parse(b.deadlineAt) : Infinity;
    if (ad !== bd) return ad - bd;
    return Date.parse(a.firstSeenAt) - Date.parse(b.firstSeenAt);
  });
}

export function buildApprovalPost(value, now) {
  const items = sortApprovalItems(Array.isArray(value) ? value : [value]);
  const first = items[0];
  if (!first) throw new Error('承認待ちの対象が空です');
  const remaining = first.deadlineAt ? Math.round((Date.parse(first.deadlineAt) - now) / 60000) : null;
  const head = remaining === null ? '期限未記入' : remaining < 0 ? `期限を${Math.abs(remaining)}分過ぎた` : `崩れる期限まであと${remaining}分`;
  const lines = items.slice(0, 5).map(item => {
    const minutes = item.deadlineAt ? Math.round((Date.parse(item.deadlineAt) - now) / 60000) : null;
    const left = minutes === null ? '期限なし' : minutes < 0 ? `${Math.abs(minutes)}分超過` : `残り${minutes}分`;
    let line = `- ${item.id}｜${item.title}｜崩れる期限 ${item.deadlineAt ? jst(item.deadlineAt) : '未記入'}（${item.deadlineBasis}）｜${left}｜遅れると：${item.consequence}`;
    // value のある件は効果額を末尾に追加
    if (item._longTermYen > 0) {
      line += ` ｜効果 長期約${Math.round(item._longTermYen / 10000)}万円（1日あたり約${Math.round(item._dailyLossYen)}円の損）`;
    } else if (item._valueKnown) {
      line += ` ｜効果 長期約${Math.round(item._longTermYen / 10000)}万円`;
    }
    return line;
  });
  if (items.length > 5) lines.push(`- ほか ${items.length - 5} 件は latest-approval-waiting-fuwa-chat.md を見て`);
  return `【自動の見張り・承認待ちの期限】ふわへ：${head}です。金さんへ今すぐ短く再提示してください（決める点と推奨を1行、押すボタンか返事の例つき）。承認待ち台帳に無ければ下記 ID で登録してください。\n${lines.join('\n')}\n金さんへ：この投稿は見張りの自動投稿です。返事はふわの再提示に対してで足ります。`;
}

/**
 * 期限なし・段階3の再投稿判定。ポリシーがあればその間隔と上限を使い、なければ既定値を使う。
 * dueRepeat から抽出した純関数。
 *
 * @param {object}   item   - { actionCounts, lastActions, value?, unlocks?, ... }
 * @param {number}   now    - 現在時刻（ms）
 * @param {object}   config - approval-chat-watch config
 * @returns {boolean}
 */
export function dueRepeatStage3(item, now, config) {
  const count = item.actionCounts?.s3 || 0;
  const policy = policyForItem(item, config.valueTiers);
  const limit = policy ? policy.maxPosts : config.maxNoDeadlineStage3Posts;
  if (count >= limit) return false;
  const last = Date.parse(item.lastActions?.s3 || 0);
  let gap;
  if (policy) {
    const intervalHours = count < (policy.firstEscalateAfter ?? policy.maxPosts)
      ? policy.intervalHours
      : (policy.afterEscalateIntervalHours ?? policy.intervalHours);
    gap = intervalHours * 3600000;
  } else {
    gap = config.repeat.s3Hours * 3600000;
  }
  return !Number.isFinite(last) || now - last >= gap;
}

export function perDayKey(value) { const q = isoParts(value); return `${q.year}-${q.month}-${q.day}`; }
