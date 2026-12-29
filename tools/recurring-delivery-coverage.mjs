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

function endDate(entry, now) {
  const end = entry.coverageEnd ?? 'current';
  const date = new Date(+new Date(now) + 9 * 3600000);
  if (!Number.isFinite(+date)) throw Error('基準日が不正です');
  if (end === 'current') return date;
  if (end === 'previous-month') {
    // 日本時間の月初に猶予を設け、古い欠けはその間も検査する。
    date.setUTCDate(date.getUTCDate() - (entry.graceDays ?? 0));
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 0));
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

export function observedPeriods(names, entry) {
  const re = pattern(entry);
  const seen = new Set();
  for (const name of names) {
    const match = re.exec(name);
    if (!match) continue;
    const [, year, part, date] = match;
    let value = year;
    if (entry.period !== 'yearly') value += (entry.period === 'weekly' && !date ? '-W' : '-') + pad(part);
    if (date && ['daily', 'weekly'].includes(entry.period)) value += '-' + pad(date);
    const start = startDate(entry.period, value);
    if (start) seen.add(key(entry.period, start));
  }
  return seen;
}

export function coverageGap(entry, names, now) {
  const expected = expectedPeriods(entry, now);
  const seen = observedPeriods(names, entry);
  const missing = expected.filter(k => !seen.has(k));
  return { id: entry.id, expected, observed: [...seen].sort(), missing, ok: !missing.length };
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
  if (e.graceDays !== undefined && (!Number.isSafeInteger(e.graceDays) || e.graceDays < 0 || e.graceDays > 365)) errors.push('graceDays が不正です');
  if (e.coverageEnd !== undefined && !['current', 'previous-month'].includes(e.coverageEnd)) {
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
    try {
      const errors = validateEntry(entry);
      if (errors.length) throw Error(errors.join('、'));
      results.push(coverageGap(entry, await listNames(entry), now));
    } catch (error) {
      results.push({ id: entry?.id, ok: false, error: error.message });
    }
  }
  return results;
}

export function formatResult(entry, result) {
  const d = entry?.destination;
  const status = result.error ? '確認エラー: ' + result.error
    : result.ok ? '欠けなし' : '欠け' + result.missing.length + '件: ' + result.missing.join(', ');
  return ('[recurring-delivery] ' + entry?.id + ' ' + status + ' （届け先 ' + d?.kind + ' ' +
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
