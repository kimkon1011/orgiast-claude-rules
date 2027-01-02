#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { isEntry } from './is-entry.mjs';

export function readLedger() {
  return JSON.parse(readFileSync(new URL('../config/recurring-delivery.json', import.meta.url), 'utf8'));
}

const day = 86400000;
const pad = n => String(n).padStart(2, '0');
const defaults = {
  yearly: '(\\d{4})',
  monthly: '(\\d{4})[-年]?(\\d{1,2})',
  weekly: '(\\d{4})-W(\\d{1,2})',
  daily: '(\\d{4})[-年](\\d{1,2})[-月](\\d{1,2})',
};
const iso = date => date.toISOString().slice(0, 10);
const monday = date => new Date(+date - ((date.getUTCDay() + 6) % 7) * day);
const firstWeek = year => monday(new Date(Date.UTC(year, 0, 4)));

// 暦日の演算はUTCで統一。ISO週は木曜が属する年で数える。
function key(period, date) {
  if (period === 'daily') return iso(date);
  if (period === 'monthly') return iso(date).slice(0, 7);
  if (period === 'yearly') return iso(date).slice(0, 4);
  const start = monday(date);
  const year = new Date(+start + 3 * day).getUTCFullYear();
  return year + '-W' + pad(1 + (start - firstWeek(year)) / (7 * day));
}

function startDate(period, value) {
  if (typeof value !== 'string' || !/^[1-9]\d{3}(?:-W\d{2}|-\d{2}(?:-\d{2})?)?$/.test(value)) return null;
  const date = value.includes('W')
    ? new Date(+firstWeek(+value.slice(0, 4)) + (+value.slice(-2) - 1) * 7 * day)
    : new Date(value + ({ yearly: '-01-01', monthly: '-01' }[period] ?? '') + 'T00:00:00Z');
  if (!Number.isFinite(+date)) return null;
  if (key(period, date) === value) return date;
  if (period === 'weekly' && iso(date) === value) return monday(date);
  return null;
}

// 週番号、週初、台帳に記録された同じ週の初回報告日を照合する。
export function weeklyStartForms(entry) {
  const start = startDate('weekly', entry.coverageStart);
  const dates = new Set([iso(start)]);
  const report = entry.coverageStart.includes('W')
    ? entry.startBasis.evidence.match(/(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)/g) ?? []
    : [entry.coverageStart];
  for (const date of report) {
    if (startDate('weekly', date)?.getTime() === +start) dates.add(date);
  }
  return { week: key('weekly', start), dates };
}

function endDate(entry, now) {
  const end = entry.coverageEnd ?? 'current';
  const date = new Date(+new Date(now) + 9 * 3600000);
  if (!Number.isFinite(+date)) throw Error('基準日が不正です');
  if (end === 'current') return date;
  if (end === 'previous' || end === 'previous-month') {
    // 日本時間で猶予を引き、当期の初日の前日までを検査する。
    date.setUTCDate(date.getUTCDate() - (entry.graceDays ?? 0));
    const period = end === 'previous-month' ? 'monthly' : entry.period;
    if (period === 'monthly') return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 0));
    if (period === 'yearly') return new Date(Date.UTC(date.getUTCFullYear(), 0, 0));
    return new Date(+(period === 'weekly' ? monday(date) : date) - day);
  }
  const month = startDate('monthly', end);
  if (month) return new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0));
  return startDate(entry.period, end);
}

export function expectedPeriods(entry, now = new Date()) {
  const { period, coverageStart } = entry;
  const date = startDate(period, coverageStart);
  const end = endDate(entry, now);
  if (!date || !end || !Object.hasOwn(defaults, period)) throw Error('対象期間が不正です');
  const result = [];
  while (date <= end) {
    result.push(key(period, date));
    if (period === 'monthly') date.setUTCMonth(date.getUTCMonth() + 1);
    else if (period === 'yearly') date.setUTCFullYear(date.getUTCFullYear() + 1);
    else date.setUTCDate(date.getUTCDate() + (period === 'weekly' ? 7 : 1));
  }
  return result;
}

const pattern = e => new RegExp(e.periodPattern ?? defaults[e.period]);

export function observedPeriods(names, entry, items = new Map()) {
  const form = entry.acceptance?.form;
  const exclude = form?.excludePattern && new RegExp(form.excludePattern);
  const itemRe = form?.unit === 'per-item' && new RegExp(form.itemPattern);
  const re = pattern(entry);
  const seen = new Set();
  for (const name of names) {
    if (exclude && exclude.test(name)) continue;
    const item = itemRe && itemRe.exec(name)?.groups?.item;
    if (itemRe && !item) continue;
    const match = re.exec(name);
    if (!match) continue;
    const [, year, part, date] = match;
    let value = year;
    if (entry.period !== 'yearly') value += (entry.period === 'weekly' && !date ? '-W' : '-') + pad(part);
    if (date && ['daily', 'weekly'].includes(entry.period)) value += '-' + pad(date);
    const start = startDate(entry.period, value);
    if (!start) continue;
    const k = key(entry.period, start);
    seen.add(k);
    if (item) {
      if (!items.has(k)) items.set(k, new Set());
      items.get(k).add(item);
    }
  }
  return seen;
}

export function correctionIssue(acceptance) {
  const c = acceptance?.correction;
  if (acceptance?.status === 'correction-requested' && c) {
    return '修正依頼: ' + c.what + '（担当 ' + c.owner + '／期限 ' + c.dueAt + '）';
  }
}

export function coverageGap(entry, names, now) {
  const expected = [...new Set([...expectedPeriods(entry, now), ...(entry.requiredPeriods ?? [])])].sort();
  const items = new Map();
  const seen = observedPeriods(names, entry, items);
  const missing = expected.filter(k => !seen.has(k) && !entry.emptyPeriods?.includes(k));
  const missingItems = Object.entries(entry.requiredItems ?? {}).flatMap(([k, ids]) =>
    ids.filter(id => !items.get(k)?.has(id)).map(id => k + ':' + id));
  const formIssue = correctionIssue(entry.acceptance);
  const result = { id: entry.id, expected, observed: [...seen].sort(), missing, missingItems, formIssue,
    ok: !missing.length && !missingItems.length && entry.acceptance?.status !== 'correction-requested' };
  if (!expected.length && entry.startBasis?.kind !== 'new-from-start') {
    return { ...result, ok: false, error: '期待期間が0件です。起点と終点を確認してください' };
  }
  return result;
}

export const destinationId = d => d?.kind === 'drive-folder' ? d.folderId : d?.address ?? d?.email;
const filled = value => typeof value === 'string' && value.trim() === value && !!value;
const email = /^[\w.+%-]+@[\w-]+(?:\.[\w-]+)+$/;

export function validateEntry(entry) {
  const e = entry ?? {};
  const errors = [];
  for (const field of ['id', 'what', 'recipient', 'owner', 'source']) {
    if (!filled(e[field])) errors.push(field + ' は必須の文字列です');
  }
  const d = e.destination;
  const target = destinationId(d);
  if (!filled(target) || !(d?.kind === 'drive-folder' ? /^[\w-]+$/.test(target)
    : d?.kind === 'mail' && email.test(target) && (!d.sender || email.test(d.sender)))) {
    errors.push('destination の種類または宛先が不正です');
  }
  if (!Object.hasOwn(defaults, e.period)) errors.push('period が不正です');
  if (!startDate(e.period, e.coverageStart)) errors.push('coverageStart は必須です。期間の形式を確認してください');
  if (typeof e.purpose !== 'string' || [...e.purpose.trim()].length < 5) errors.push('purpose に用途を5文字以上で記入してください');
  const a = e.acceptance;
  if (!['pending', 'confirmed', 'correction-requested'].includes(a?.status)) errors.push('acceptance.status が不正です');
  if (typeof a?.evidence !== 'string' || [...a.evidence.trim()].length < 10) errors.push('acceptance.evidence に利用確認の記録を10文字以上で記入してください');
  if (!startDate('daily', a?.checkedAt)) errors.push('acceptance.checkedAt に実在する日付を YYYY-MM-DD で指定してください');
  const f = a?.form;
  const descriptive = v => typeof v === 'string' && [...v.trim()].length >= 5;
  const strings = v => Array.isArray(v) && v.every(filled);
  const periodKey = v => {
    const date = startDate(e.period, v);
    return date && key(e.period, date) === v;
  };
  if (!['per-period', 'per-item'].includes(f?.unit)) errors.push('acceptance.form.unit が不正です');
  if (!descriptive(f?.view)) errors.push('acceptance.form.view は5文字以上です');
  if (f?.directLinks !== undefined && typeof f.directLinks !== 'boolean') errors.push('acceptance.form.directLinks は真偽値です');
  if (e.recipientAddresses !== undefined && !strings(e.recipientAddresses)) errors.push('recipientAddresses はメールまたはIDの配列です');
  for (const field of ['itemPattern', 'excludePattern']) {
    if (f?.[field] === undefined && !(field === 'itemPattern' && f?.unit === 'per-item')) continue;
    try {
      if (!filled(f[field])) throw Error();
      const re = new RegExp(f[field]);
      if (field === 'itemPattern' && !Object.hasOwn(new RegExp('(?:' + re.source + ')|').exec('').groups ?? {}, 'item')) throw Error();
    } catch { errors.push('acceptance.form.' + field + ' の正規表現または名前付きグループが不正です'); }
  }
  if (a?.status === 'confirmed' && !filled(a.confirmedBy)) errors.push('acceptance.confirmedBy に受け手本人の名前が必要です');
  if (a?.status === 'correction-requested') {
    const c = a.correction;
    if (!startDate('daily', c?.requestedAt) || !startDate('daily', c?.dueAt) || !descriptive(c?.what) || !filled(c?.owner))
      errors.push('acceptance.correction に requestedAt・what（5文字以上）・owner・dueAt が必要です');
  }
  if (e.emptyPeriods !== undefined && (!Array.isArray(e.emptyPeriods) || !e.emptyPeriods.every(periodKey))) errors.push('emptyPeriods が不正です');
  const required = e.requiredItems;
  if (required !== undefined && (!required || typeof required !== 'object' || Array.isArray(required) ||
    Object.entries(required).some(([k, ids]) => !periodKey(k) || !strings(ids)))) errors.push('requiredItems が不正です');
  const basis = e.startBasis;
  if (!['recipient-confirmed', 'source-earliest', 'new-from-start'].includes(basis?.kind)) errors.push('startBasis.kind が不正です');
  if (typeof basis?.evidence !== 'string' || [...basis.evidence.trim()].length < 10) errors.push('startBasis.evidence に起点の根拠を10文字以上で記入してください');
  if (!startDate('daily', basis?.checkedAt)) errors.push('startBasis.checkedAt に実在する日付を YYYY-MM-DD で指定してください');
  if (e.requiredPeriods !== undefined && (!Array.isArray(e.requiredPeriods) || e.requiredPeriods.some(value => {
    const date = startDate(e.period, value);
    return !date || key(e.period, date) !== value;
  }))) errors.push('requiredPeriods は period に合う期間の配列で指定してください');
  if (e.graceDays !== undefined && (!Number.isSafeInteger(e.graceDays) || e.graceDays < 0 || e.graceDays > 365)) errors.push('graceDays が不正です');
  if (e.coverageEnd !== undefined && !['current', 'previous', 'previous-month'].includes(e.coverageEnd)) {
    const end = endDate(e, 0);
    if (!end || end < startDate(e.period, e.coverageStart)) errors.push('coverageEnd が不正です');
  }
  try {
    // 空の選択肢でマッチさせ、実データなしで捕捉群の数を調べる。
    const groups = new RegExp('(?:' + pattern(e).source + ')|').exec('').length - 1;
    if (groups < ({ yearly: 1, monthly: 2, weekly: 2, daily: 3 }[e.period] ?? 1)
      || (e.periodPattern !== undefined && !filled(e.periodPattern))) throw Error();
  } catch { errors.push('periodPattern の正規表現または捕捉群が不正です'); }
  return errors;
}

export function entriesOf(ledger, id) {
  const entries = ledger?.entries;
  if (!Array.isArray(entries) || !entries.length) throw Error('台帳の entries が空または不正です');
  const selected = id === undefined ? entries : entries.filter(e => e?.id === id);
  if (!selected.length) throw Error('台帳に未登録のIDです: ' + id);
  if (new Set(selected.map(e => e?.id)).size !== selected.length) throw Error('台帳のIDが重複しています');
  return selected;
}

export async function listDestinationNames(entry, { drive, gmail } = {}) {
  const d = entry.destination;
  const names = [];
  let pageToken;
  do {
    if (d.kind === 'drive-folder') {
      drive ??= (await import('./drive-read.mjs')).run;
      const args = ['--query', "'" + d.folderId + "' in parents and trashed=false"];
      if (pageToken) args.push('--page-token', pageToken);
      const page = await drive(args);
      for (const file of page.files) {
        if (file.mimeType !== 'application/vnd.google-apps.folder') names.push(file.name);
      }
      pageToken = page.nextPageToken;
    } else {
      gmail ??= (await import('./gmail-search.mjs')).searchGmail;
      const page = await gmail({ user: d.sender ?? 'seisaku-team@orgiast.jp',
        query: 'in:sent to:' + destinationId(d), max: 100, pageToken });
      for (const message of page.messages) names.push(message.subject);
      pageToken = page.nextPageToken;
    }
  } while (pageToken);
  return names;
}

export async function check({ ledger = readLedger(), id, now = new Date() } = {}, { listNames = listDestinationNames } = {}) {
  const results = [];
  for (const entry of entriesOf(ledger, id)) {
    const acceptance = entry?.acceptance?.status;
    try {
      const errors = validateEntry(entry);
      if (errors.length) throw Error(errors.join('、'));
      results.push({ ...coverageGap(entry, await listNames(entry), now), acceptance });
    } catch (error) {
      results.push({ id: entry?.id, acceptance, ok: false, error: error.message });
    }
  }
  return results;
}

export function formatResult(entry, result) {
  const d = entry?.destination;
  const status = result.error ? '確認エラー: ' + result.error
    : !result.missing.length ? '期間の欠けなし' : '欠け' + result.missing.length + '件: ' + result.missing.join(', ');
  const details = [result.missingItems?.length && '不足明細: ' + result.missingItems.join(', '), result.formIssue]
    .filter(Boolean).map(value => ' ' + value).join('');
  const note = result.acceptance === 'pending' ? '（受け手が使えたかは未確認）' : '';
  return ('[recurring-delivery] ' + entry?.id + ' ' + status + details + note + ' （届け先 ' + d?.kind + ' ' +
    destinationId(d) + ' / 受け手 ' + entry?.recipient + '）').replace(/[\r\n]+/g, ' ');
}

if (isEntry(import.meta.url)) {
  try {
    const { positionals, values } = parseArgs({ allowPositionals: true, options: { id: { type: 'string' }, json: { type: 'boolean' } } });
    const [command] = positionals;
    if (positionals.length !== 1 || !['check', 'validate', 'list'].includes(command)) throw Error('check / validate / list を指定してください');
    const ledger = readLedger();
    const entries = entriesOf(ledger, values.id);
    const rows = command === 'list' ? entries : command === 'check' ? await check({ ledger, id: values.id })
      : entries.map(e => ({ id: e?.id, errors: validateEntry(e) }));
    if (values.json) console.log(JSON.stringify(rows));
    else rows.forEach((r, i) => console.log(command === 'check' ? formatResult(entries[i], r)
      : '[recurring-delivery] ' + r?.id + ' ' + (command === 'list'
        ? [r?.what, r?.period, r?.coverageStart, r?.coverageEnd ?? 'current', destinationId(r?.destination), r?.recipient].join(' ')
        : r.errors.join('、') || '形式OK')));
    if (rows.some(r => r?.ok === false || r?.errors?.length)) process.exitCode = 1;
  } catch (error) {
    console.error('[recurring-delivery] ' + error.message);
    process.exitCode = 1;
  }
}
