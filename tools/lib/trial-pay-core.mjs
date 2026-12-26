import { createHash } from 'node:crypto';
import { addDays, weekday, addBusinessDays, lastBusinessDayOnOrBefore as prior } from './jp-business-days.mjs';

export const headers = 'キー 氏名 開始日 終了日 勤務形態 契約書の状態 契約の時給 契約書の支払日 更新の記載 勤務月 支払日 出勤簿の時間 出勤簿の金額 計算した金額 警告 次の締切 最終点検 勤務なし確認日 確定額 確定日 承認日 支払実績日 支払の証拠 精算連絡日 加入の確認 備考'.split(' ');
export const norm = v => String(v ?? '').normalize('NFKC').trim();
export const compact = v => norm(v).replace(/\s/g, '');
export const email = v => norm(v).toLowerCase();
export const hash = s => createHash('sha256').update(s).digest('hex').slice(0, 12);

// ファイル名から氏名を抽出。「出勤簿」「テンプレート」「第N期」「_」「＿」「（）」などを除去。
export function extractName(filename) {
  return norm(filename)
    .replace(/出勤簿|テンプレート/g, '')
    .replace(/第?\d+\s*期/g, '')
    .replace(/[＿_（）()\[\]【】]/g, '')
    .replace(/\s+/g, '')
    .trim();
}
const pad = n => String(n).padStart(2, '0');

export function date(value) {
  const m = norm(value).match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (!m) return '';
  const d = m[1] + '-' + pad(m[2]) + '-' + pad(m[3]);
  return Number.isFinite(Date.parse(d)) && addDays(d, 0) === d ? d : '';
}

export function deadlines(month) {
  const next = addDays(month + '-01', 31).slice(0, 7);
  const pay = prior(next + '-25');
  return { attendance: prior(next + '-05'), amount: prior(next + '-15'), approval: addBusinessDays(pay, -3), pay };
}

export function parseDoc(text) {
  const s = compact(text);
  const rate = s.match(/(?:時間給|時給)[^\d]{0,12}([\d,]+)円?/);
  const payday = s.match(/(?:賃金)?支払(?:期)?日[^\d]{0,12}?((?:翌月|毎月|当月)?\d{1,2}日)/)?.[1] ?? '';
  // 項目番号（3→1 など）が週の前に付く「31週間の所定労働時間」や
  // 「契約期間中の合計80時間」などの表記を許容する。
  const weekly = s.match(/(?:週間?の?)?所定(?:労働|勤務)?時間[^\d]{0,8}?((?:契約期間中の合計)?[\d.]+時間(?:\d+分)?)/)?.[1] ?? '';
  // 「契約更新の有無」の直後の値を優先。なければ最初の出現を使う。
  const renewalMatch = s.match(/契約更新の有無:?(更新(?:しない|する場合(?:がある)?))/);
  const renewal = renewalMatch?.[1] ?? s.match(/(更新しない|更新する場合)/)?.[0] ?? '';
  return {
    rate: rate ? Number(rate[1].replaceAll(',', '')) : null,
    payday,
    weekly,
    renewal,
  };
}

export function contract(row) {
  const start = date(row[4]), end = date(row[5]), mail = email(row[2]);
  if (!start || end < start || !mail || !norm(row[1])) return null;
  return { name: norm(row[1]), mail, start, end, form: norm(row[10]), status: norm(row[11]), url: norm(row[12]) };
}

export function months(c) {
  const result = [];
  for (let m = c.start.slice(0,7); m <= c.end.slice(0,7); m = addDays(m + '-01', 31).slice(0,7)) result.push(m);
  return result;
}

function minutes(value) {
  const m = norm(value).match(/^(\d{1,3}):([0-5]\d)(?::00)?$/);
  return m ? +m[1] * 60 + +m[2] : null;
}

function nightMinutes(start, end, worked) {
  if (start == null || end == null) return 0;
  if (end <= start) end += 1440;
  // 休憩の時刻は不明。深夜帯と重なる時間を実働まで算入する。
  const overlap = (a,b) => Math.max(0, Math.min(b,end) - Math.max(a,start));
  return Math.min(worked, overlap(0,300) + overlap(1320,1740));
}

export function attendance(rows, month, c) {
  const days = [], outsideDays = [];
  let total = null, error = false, hasInput = false;
  for (const [i, row] of rows.entries()) {
    const label = compact(row[0]);
    const col = row.findIndex(v => compact(v).includes('給与合計'));
    if (row.some(v => compact(v).includes('時給'))) {
      const values = rows[i+1] ?? [];
      const raw = compact(col < 0 ? values.findLast(v => norm(v)) : values[col]).replace(/[,¥￥円]/g,'');
      if (/^\d+(?:\.\d+)?$/.test(raw)) total = Number(raw);
      else error = true;
    }
    const day = label.match(/^(\d{1,2})日$/);
    if (!day) continue;
    // 打刻がない日にも実働列の数式だけが残ることがある。
    const from = norm(row[1]), to = norm(row[2]);
    if (!from && !to) continue;
    const d = date(month + '-' + pad(day[1]));
    const f = norm(row[5]);
    if (f.startsWith('#')) error = true;
    if (!d) continue;
    hasInput = true;
    const start = minutes(from), end = minutes(to);
    if (start == null || end == null) error = true;
    if ((from && start == null) || (to && end == null)) continue;

    let worked = minutes(f);
    if (f === '#VALUE!' && start != null && end != null) {
      const rest = minutes(row[4]);
      const duration = end - start + (end < start ? 1440 : 0);
      if (rest != null && rest <= duration && duration <= 1440) worked = duration - rest;
    }
    // 契約期間外の勤務日は outsideDays へ退避して計算には入れない。
    if (d < c.start || d > c.end) {
      if (worked) outsideDays.push({ date: d, worked });
      continue;
    }
    if (worked == null || worked > 1440) error = true;
    if (worked) days.push({ date: d, worked, night: nightMinutes(start,end,worked) });
  }
  return { days, total, error, outsideDays, hasInput };
}

// 週の集計は月境界でリセットしない。日次の割増対象は週40時間の判定から除く。
export function payroll(days, rate, wages = [], useMinimum = false) {
  const result = new Map();
  let week, count, regular;
  for (const { date: d, worked, night = 0 } of [...days].sort((a,b) => a.date.localeCompare(b.date))) {
    if (!worked) continue;
    const sunday = addDays(d, -weekday(d));
    if (sunday !== week) { week = sunday; count = regular = 0; }
    const seventh = ++count === 7;
    const normal = seventh ? 0 : Math.min(worked, 480, 2400 - regular);
    regular += normal;
    const month = d.slice(0,7);
    const item = result.get(month) ?? { minutes: 0, units: 0, low: false };
    item.minutes += worked;
    const units = worked * 100 + (worked - normal) * (seventh ? 35 : 25) + night * 25;
    item.units += units;
    const applicable = wages.filter(w => w.from <= d).sort((a,b) => b.from.localeCompare(a.from))[0];
    const hourly = useMinimum ? applicable?.yen : rate;
    // 単価のない勤務日があれば部分額を表示しない。端数は月合計で切り上げる。
    item.weighted = (item.weighted ?? 0) + units * (hourly || 0);
    item.amount = hourly && item.amount !== null ? Math.ceil(item.weighted / 6000) : null;
    if (rate && applicable && rate < applicable.yen) item.low = true;
    result.set(month, item);
  }
  return result;
}

export function indexLedger(rows) {
  if (rows.length && headers.some((h,i) => rows[0][i] !== h)) throw Error('管理表の見出しが一致しません');
  const index = new Map();
  rows.slice(1).forEach((row,i) => {
    const key = norm(row[0]);
    if (!key) return;
    if (index.has(key)) throw Error('管理表のキー重複');
    index.set(key, { line: i+2, manual: row.slice(17) });
  });
  return index;
}

export function review(contracts, ledger, today, wages) {
  const index = indexLedger(ledger);
  const out = [];
  let line = Math.max(2, ledger.length+1);
  for (const c of contracts) {
    const missingContract = c.status === '回答シートに契約なし';
    const overlap = !missingContract && contracts.some(b => b !== c && c.mail === b.mail && b.start <= c.end && c.start <= b.end);
    const allDays = Object.values(c.books).flatMap(b => b.days);
    const pay = payroll(allDays, c.doc.rate, wages, missingContract);
    for (const month of missingContract ? Object.keys(c.books).sort() : months(c)) {
      const key = c.mail ? hash([c.mail,c.start,month].join('|')) : hash([c.fileId,month].join('|'));
      const existing = index.get(key);
      const [none,amount,confirmed,approved,paid,,contact] = existing?.manual ?? [];
      const due = deadlines(month);
      const book = c.books[month];
      const calc = pay.get(month);
      const mins = calc?.minutes ?? 0;
      const draft = calc?.amount ?? (book && c.doc.rate && !mins ? 0 : null);
      const warnings = [], pending = [];
      const check = (deadline, type) => {
        pending.push(deadline);
        if (today >= deadline) warnings.push(type);
      };
      if (!c.status.startsWith('発行済') && !missingContract) {
        const complete = c.url && !c.doc.unreadable && c.doc.rate && c.doc.payday && c.doc.weekly && c.doc.renewal;
        const unissued = today >= c.start ? '開始済みなのに未発行' : '契約書未発行';
        check(addDays(c.start,-3), complete ? '発行の状態を確認' : unissued);
      }
      if (overlap) warnings.push('契約の重複');
      if (c.doc.unreadable) warnings.push('契約書を読めなかった');
      if (c.unreadable?.includes(month)) warnings.push('出勤簿を読めなかった');
      if (book?.error) warnings.push('出勤簿エラー');
      if (calc?.low) warnings.push('最低賃金割れ');
      if ((mins || book?.error) && draft != null && book?.total != null && Math.abs(draft-book.total) >= 1) warnings.push('金額差');
      if (missingContract) warnings.push('契約書を確認');
      if (c.doc.payday && c.doc.payday !== '翌月25日') warnings.push('支払日が基準と違う');
      const bookOutside = book?.outsideDays ?? [];
      if (bookOutside.length || c.outsideMonths?.has(month)) warnings.push('契約期間外の勤務あり');
      const noWork = !mins && date(none);
      if (!missingContract && !noWork && !mins) {
        const afterWeek = addDays(c.start,7);
        const first = month + '-01';
        const threshold = afterWeek > first ? afterWeek : first;
        const missing = threshold < due.attendance ? threshold : due.attendance;
        if (!book && !c.unreadable?.includes(month)) check(missing,'出勤簿なし');
        check(missing,'勤務の有無を確認');
      } else if (!noWork) {
        if (today < due.attendance) pending.push(due.attendance);
        if (!date(confirmed) || !norm(amount)) check(due.amount,'金額未確定');
        if (!date(approved)) check(due.approval,'承認未記録');
        if (!date(paid)) check(due.pay,'未払い');
        else if (!date(contact)) check(due.pay,'精算連絡なし');
      }
      const hours = book ? Math.floor(mins/60) + ':' + pad(mins%60) : '';
      const cells = [key,c.name,c.start,c.end,c.form,c.status,c.doc.rate ?? '',c.doc.payday,c.doc.renewal,
        month,due.pay,hours,book?.total ?? '',draft ?? '',warnings.join('、'),pending.sort()[0] ?? '',today];
      out.push({ key, line: existing?.line ?? line++, cells, warnings, month, name:c.name, person:hash(c.mail || c.fileId || c.name) });
    }
  }
  return out;
}

export function notification(items, failures, today, previous = {}) {
  const daily = ['未払い','開始済みなのに未発行'];
  const priorDay = previous.day === addDays(today,-1) || previous.day === today;
  const seen = new Set(priorDay ? previous.keys : []);
  // 同日の追加警告で inbox を更新しても、朝に通知した未解決分を残す。
  const sent = new Set(previous.day === today ? previous.sent : []);
  const namedTypes = new Set(['未払い','開始済みなのに未発行','契約書未発行','契約書を確認','最低賃金割れ',
    '支払日が基準と違う','契約の重複','承認未記録','出勤簿エラー']);
  const people = new Map(), counts = new Map();
  const keys = [], lines = [];
  let changed = false;
  for (const { key, month, warnings, name, person = name } of items) {
    const fresh = warnings.filter(type => {
      const id = key + ':' + type;
      keys.push(id);
      if (!seen.has(id) || (daily.includes(type) && previous.day !== today)) {
        changed = true;
        sent.add(id);
      }
      return sent.has(id);
    });
    for (const type of fresh) {
      if (!namedTypes.has(type)) {
        counts.set(type,(counts.get(type) ?? 0)+1);
        continue;
      }
      if (!people.has(person)) people.set(person,{name,byMonth:new Map()});
      const {byMonth} = people.get(person);
      if (!byMonth.has(month)) byMonth.set(month,new Set());
      byMonth.get(month).add(type);
    }
  }
  for (const {name,byMonth} of people.values()) {
    if (lines.length === 20) break;
    const label = /^[\p{L}\p{M} 々・ー]+$/u.test(name) ? name : '対象者';
    const detail = [...byMonth.keys()].sort().map(m => m+' '+[...byMonth.get(m)].join('、'));
    lines.push(label+' '+detail.join(' ／ '));
  }
  if (people.size > 20) lines.push('ほか'+(people.size-20)+'人');
  if (failures.length) {
    const ids = failures.map(f => typeof f === 'string' ? f : f.id);
    keys.push(...ids);
    if (ids.some(id => !seen.has(id))) changed = true;
    counts.set('読めなかった対象',failures.length);
  }
  if (counts.size) lines.push('ほか：'+[...counts].map(([type,n]) => type+' '+n+'件').join('、'));
  return { lines:changed ? lines : [], state: { day:today, keys, sent:keys.filter(id => sent.has(id)) } };
}
