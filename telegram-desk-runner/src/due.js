const offset = 9 * 3600_000;
const day = 86400_000;

// UTC の演算に固定オフセットを加え、実行ホストのタイムゾーンから切り離す。
export function parseDueAt(text, receivedAt = new Date()) {
  if (typeof text !== 'string' || !text.trim()) return '';
  const now = new Date(receivedAt).getTime() + offset;
  if (!Number.isFinite(now)) return '';
  const base = new Date(now);
  const today = Math.floor(now / day) * day;
  const input = text.normalize('NFKC').trim().replace(/まで(?:に)?$/, '').trim();
  const time = input.match(/(?:の?\s*)(午前|午後)?(\d{1,2})(?:時(?:(\d{1,2})分|半)?|:(\d{2}))$/);
  const date = time ? input.slice(0, time.index).trim() : input;
  let hour = time ? Number(time[2]) : 23;
  const minute = time ? Number(time[3] ?? time[4] ?? (time[0].endsWith('半') ? 30 : 0)) : 59;
  if (time?.[1]) {
    if (hour > 12) return '';
    hour = hour % 12 + (time[1] === '午後' ? 12 : 0);
  }
  if (hour > 23 || minute > 59) return '';
  const clock = (hour * 60 + minute) * 60_000;
  const relative = { 今日: 0, 今日中: 0, 本日: 0, 本日中: 0, 明日: 1, あした: 1, 明後日: 2, あさって: 2 };
  const weekday = date.match(/^(今週|来週)?(?:の)?([日月火水木金土])曜(?:日)?$/);
  const md = date.match(/^(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日$/)
    ?? date.match(/^(?:(\d{4})\/)?(\d{1,2})\/(\d{1,2})$/);
  let due;
  if (Object.hasOwn(relative, date)) {
    due = today + relative[date] * day + clock;
  } else if (!date && time) {
    due = today + clock;
    if (due < now) due += day;
  } else if (weekday) {
    const target = '月火水木金土日'.indexOf(weekday[2]);
    const delta = target - (base.getUTCDay() + 6) % 7;
    due = today + delta * day + clock;
    if (weekday[1] === '来週' || (!weekday[1] && due < now)) due += 7 * day;
  } else if (md) {
    let year = Number(md[1] ?? base.getUTCFullYear());
    const month = Number(md[2]) - 1;
    const dateNum = Number(md[3]);
    if (!md[1] && Date.UTC(year, month, dateNum) < today) year++;
    due = Date.UTC(year, month, dateNum) + clock;
    const check = new Date(due);
    if (check.getUTCMonth() !== month || check.getUTCDate() !== dateNum) return '';
  } else return '';
  if (due < now) return '';
  return new Date(due).toISOString().slice(0, 19) + '+09:00';
}

// 日時と隣接する期限語だけを採用する。日付順は日本時間の受信日を基準にする。
export function deadlineCandidates(text, receivedAt) {
  const pattern = /(?<![\d/年月])(?:明後日|明日|今日中?|本日中?|(?:今週の?|来週の?)?[月火水木金土日]曜日?|(?:\d{4}年)?\d{1,2}月\d{1,2}日|(?:\d{4}\/)?\d{1,2}\/\d{1,2}(?![\d/]))(?:の?\s*(?:午前|午後)?\d{1,2}(?:時(?:\d{1,2}分|半)?|:\d{2}))?/gu;
  const input = text.normalize('NFKC').replace(/https?:\/\/[^\s）)]+/gi, ' ');
  const dates = new Map();
  for (const m of input.matchAll(pattern)) {
    const before = input.slice(0,m.index);
    const after = input.slice(m.index + m[0].length);
    if (!/^\s*(?:まで|締め?切り?|〆切|必着|$)/.test(after)
        && !/(?:期限|納期|締め?切り?|〆切|必着)\s*(?:は|:)?\s*$/.test(before)) continue;
    const at = parseDueAt(m[0], receivedAt);
    if (at) dates.set(at, m[0]);
  }
  return [...dates].sort(([a],[b]) => a.localeCompare(b));
}

export function explicitDeadline(text, receivedAt) {
  return deadlineCandidates(text, receivedAt)[0]?.[1] ?? '';
}
