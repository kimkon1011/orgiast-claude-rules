#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { parseArgs } from 'node:util';
import { isEntry } from './is-entry.mjs';

const DAY = 86400000;
const UNKNOWN = '未確認';
// 国民の祝日・休日（振替休日、祝日に挟まれた休日を含む）。年末年始は別判定。
const holidays = new Set(Object.entries({
  2026: '01-01 01-12 02-11 02-23 03-20 04-29 05-03 05-04 05-05 05-06 07-20 08-11 09-21 09-22 09-23 10-12 11-03 11-23',
  2027: '01-01 01-11 02-11 02-23 03-21 03-22 04-29 05-03 05-04 05-05 07-19 08-11 09-20 09-23 10-11 11-03 11-23',
  2028: '01-01 01-10 02-11 02-23 03-20 04-29 05-03 05-04 05-05 07-17 08-11 09-18 09-22 10-09 11-03 11-23',
}).flatMap(([year, days]) => days.split(' ').map(day => year + '-' + day)));

function closed(date) {
  const md = date.slice(5);
  return md >= '12-29' || md <= '01-03' || holidays.has(date)
    || [0, 6].includes(new Date(date).getUTCDay());
}

const iso = ms => new Date(ms).toISOString().slice(0, 10);
const text = value => String(value ?? '').trim();
function dateOf(value) {
  const match = /^(\d{4})([/-])(\d{1,2})\2(\d{1,2})$/.exec(text(value));
  if (!match) return null;
  const date = [match[1], match[3].padStart(2, '0'), match[4].padStart(2, '0')].join('-');
  return Number.isFinite(Date.parse(date)) && iso(Date.parse(date)) === date ? date : null;
}

function optionalDate(value, name) {
  if (['', '未定', '—', UNKNOWN].includes(text(value))) return null;
  const date = dateOf(value);
  if (!date) throw new Error(name + 'の日付が不正です');
  return date;
}

function bucket(days) {
  if (days === null) return UNKNOWN;
  if (days < 0) return '超過';
  if (days <= 3) return '3日以内';
  return days <= 7 ? '7日以内' : 'それ以降';
}

function calculate(record, today, shift) {
  const item = text(record?.品目 ?? record?.item);
  if (!item) throw new Error('品目が必要です');
  const needDate = dateOf(record.必要日 ?? record.needDate);
  const lt = text(record.手配日数 ?? record.LT ?? record.leadDays);
  const leadDays = /^\d+$/.test(lt) && Number.isSafeInteger(+lt) ? +lt : null;
  const category = text(record.区分 ?? record.category);
  const milestone = category === '契約' || category === '会場';
  const fixed = optionalDate(record.固定期限 ?? record.fixedDeadline, '固定期限') ?? (milestone ? needDate : null);
  const given = optionalDate(record.発注期限 ?? record.deadline, '発注期限');
  const row = { item, needDate, leadDays, deadline: UNKNOWN, basis: 'unknown', reason: null, given };
  const status = record.状態 ?? record.status;
  if (status != null) row.status = text(status);
  if (category) row.category = category;
  if (fixed) {
    row.basis = 'fixed';
    row.deadline = fixed;
    if (closed(fixed)) {
      row.warning = '固定期限が休日';
      if (shift) {
        let ms = Date.parse(fixed);
        do {
          ms -= DAY;
          row.workDeadline = iso(ms);
        } while (closed(row.workDeadline));
        row.warning += '（社内の実行日 ' + row.workDeadline + '）';
      }
    }
  } else if (milestone) {
    row.reason = '必要日なし';
  } else if (!needDate || leadDays === null) {
    row.reason = [!needDate && '必要日なし', leadDays === null && '手配日数なし'].filter(Boolean).join('／');
  } else {
    row.basis = 'formula';
    let ms = Date.parse(needDate) - (leadDays + 7) * DAY;
    if (ms < Date.parse('0001-01-01')) throw new Error('手配日数が範囲外です');
    row.deadline = iso(ms);
    if (shift && closed(row.deadline)) {
      row.rawDeadline = row.deadline;
      row.shifted = true;
      do {
        ms -= DAY;
        row.deadline = iso(ms);
      } while (closed(row.deadline));
      if (given === row.rawDeadline) row.reason = '休日の前倒し漏れ';
    }
  }
  row.daysLeft = row.deadline === UNKNOWN ? null : (Date.parse(row.deadline) - Date.parse(today)) / DAY;
  row.bucket = bucket(row.daysLeft);
  row.mismatch = given !== null && given !== row.deadline;
  return row;
}

export function report(records, { today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(), shift = true } = {}) {
  if (!dateOf(today) || dateOf(today) !== today) throw new Error('--today は YYYY-MM-DD で指定してください');
  const rows = records.map((record, i) => {
    try { return calculate(record, today, shift); }
    catch (error) { throw new Error(`データ${i + 1}件目: ${error.message}`); }
  });
  const count = label => rows.filter(row => row.bucket === label).length;
  const summary = {
    total: rows.length, overdue: count('超過'), within3: count('3日以内'),
    within7: count('7日以内'), unknown: count(UNKNOWN), mismatch: rows.filter(row => row.mismatch).length,
    workShifted: rows.filter(row => row.workDeadline).length,
  };
  if (summary.total !== records.length || rows.filter(Boolean).length !== records.length) {
    throw Object.assign(new Error('入力と出力の件数が一致しません'), { exitCode: 1 });
  }
  return { today, rows, summary };
}

// 引用符内の区切り文字・改行・二重引用符を保持する。
function delimited(source, sep) {
  const records = [];
  let fields = [], value = '', quoted = false, ended = false;
  for (let i = 0; i <= source.length; i++) {
    const c = source[i];
    if (quoted) {
      if (c === undefined) throw new Error('引用符が閉じていません');
      if (c !== '"') value += c;
      else if (source[i + 1] === '"') { value += '"'; i++; }
      else { quoted = false; ended = true; }
    } else if (c === sep || c === '\n' || c === undefined) {
      if (c !== sep && !fields.length && !value && !ended) continue;
      fields.push(value.trim());
      value = '';
      ended = false;
      if (c !== sep) { records.push(fields); fields = []; }
    } else if (ended) throw new Error('引用符の後に不正な文字があります');
    else if (c === '"' && !value) quoted = true;
    else value += c;
  }
  return records;
}

export function parseInput(source, ext) {
  source = source.replace(/^\uFEFF/, '');
  if (ext === '.json') {
    let data;
    try { data = JSON.parse(source); } catch { throw new Error('JSONの書式が不正です'); }
    if (!Array.isArray(data)) throw new Error('JSONは配列で指定してください');
    return data;
  }
  if (!['.csv', '.tsv'].includes(ext)) throw new Error('入力は .json、.csv、.tsv に対応しています');
  const [headers, ...data] = delimited(source.replace(/\r\n?/g, '\n'), ext === '.csv' ? ',' : '\t');
  if (!headers?.some(h => h === '品目' || h === 'item')) throw new Error('品目列が必要です');
  if (new Set(headers).size !== headers.length) throw new Error('見出しが重複しています');
  return data.map((fields, i) => {
    if (fields.length > headers.length) throw new Error(`データ${i + 1}件目の列が多すぎます`);
    return Object.fromEntries(headers.map((h, j) => [h, fields[j] ?? '']));
  });
}

export function formatReport(result, format) {
  if (format === 'json') return JSON.stringify(result, null, 2);
  const md = format === 'md';
  if (!md && format !== 'tsv') throw new Error('--format は json、tsv、md から選んでください');
  const columns = { item: '品目', needDate: '必要日', leadDays: '手配日数', rawDeadline: '前倒し前',
    deadline: '発注期限', ...(result.rows.some(r => r.workDeadline) ? { workDeadline: '社内の実行日' } : {}),
    daysLeft: '残日数', bucket: '状況', given: '記載期限', mismatch: 'mismatch', reason: '理由・警告' };
  if (result.rows.some(r => r.status)) columns.status = '状態';
  if (result.rows.some(r => r.category)) columns.category = '区分';
  const line = cells => md ? '| ' + cells.map(v => v.replaceAll('|', '\\|').replaceAll('\n', '<br>')).join(' | ') + ' |'
    : cells.map(v => /["\t\r\n]/.test(v) ? '"' + v.replaceAll('"', '""') + '"' : v).join('\t');
  const lines = [line(Object.values(columns))];
  if (md) lines.push(line(Object.keys(columns).map(() => '---')));
  for (const row of [...result.rows].sort((a, b) => (a.daysLeft ?? Infinity) - (b.daysLeft ?? Infinity))) {
    const fields = { ...row, mismatch: row.mismatch ? 'true' : '', reason: row.reason ?? row.warning };
    lines.push(line(Object.keys(columns).map(key => text(fields[key]))));
  }
  return lines.join('\n');
}

if (isEntry(import.meta.url)) {
  try {
    const { values } = parseArgs({ options: {
      in: { type: 'string' }, today: { type: 'string' }, format: { type: 'string', default: 'json' },
      'no-shift': { type: 'boolean' },
    } });
    if (!values.in) throw new Error('--in で入力ファイルを指定してください');
    const records = parseInput(readFileSync(values.in, 'utf8'), extname(values.in).toLowerCase());
    console.log(formatReport(report(records, { today: values.today, shift: !values['no-shift'] }), values.format));
  } catch (error) {
    console.error('調達期限の処理エラー: ' + error.message);
    process.exitCode = error.exitCode ?? 2;
  }
}
