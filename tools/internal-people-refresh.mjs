#!/usr/bin/env node
// REQUESTED-BY: 金さん 2026-12-31（毎月更新）
import { parseArgs } from 'node:util';
import { writeJsonDurableSync } from './lib/durable-write.mjs';
import { internalPeopleFile, normalizePeopleEmail } from './lib/internal-people.mjs';
// 社内の相手一覧を毎月作り直し、非公開 Google シートへ書く。
// 氏名・メールをコード・テスト・ログ・標準出力に絶対に書かない（件数だけ出力）。
import { createSheetsClient } from './lib/sheets-dwd.mjs';
import { isEntry } from './is-entry.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// ---- Sheet IDs ----
const SALARY_SHEET_ID = '1fGi4PDYvnTcSHZoTQ5-UjlHmMklD2CkK1CubNTN7nVI';
const EXPENSE_SHEET_ID = '12AQtHBv8aBZ-yydDQ8tmYALs0AXsqm2QDXYz9H4w4po';
const TRANSFER_SHEET_ID = '1Sn5uxXtZOxKQ8f4eCe2Midn6mRUIo3-_Jrxb8h_PvNg';
const EMPLOYEE_SHEET_ID = '1auyUKnwxprFqlOE142ZrE3JaWQ_f4qE4vldaEZ9tX3w';
const DEFAULT_SHEET_ID = '1xL7VJBhpxmXoWod_GWJKInKzozlCbDbnh3MZPi80l3w';
const OUTPUT_TAB = '一覧';
const LOG_TAB = '更新記録';
const OUTPUT_HEADER = ['区分', '氏名', 'メール', '最終支払日', '備考', '根拠', '更新日'];
const LOG_HEADER = ['日時', '社員・アルバイト人数', 'アシスタント人数', 'メール未登録人数', '結果'];
const SOURCE_IDS = new Set([SALARY_SHEET_ID, EXPENSE_SHEET_ID, TRANSFER_SHEET_ID, EMPLOYEE_SHEET_ID]);
const OUTPUT_RANGE = "'一覧'!A:G";
const text = value => String(value ?? '').trim();
const email = value => text(value).toLowerCase();
const amount = value => Number(text(value).replaceAll(',', ''));
const dayMs = 86400000;
const tokyo = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Tokyo', dateStyle: 'short', timeStyle: 'medium', hourCycle: 'h23',
});
const jstTimestamp = now => tokyo.format(now).replace(' ', 'T') + '+09:00';

// 照合キー：途中の空白（全角含む）を全部除去、TR/CF 接頭辞除去、異体字統一
export function normalizeName(value) {
  return text(value).normalize('NFKC').replace(/※.*$/u, '').replace(/\s+/gu, '').replace(/^(?:TR|CF)/i, '')
    .replaceAll('﨑', '崎').replaceAll('髙', '高');
}

// 表示では接頭辞・文字幅・異体字を保持する。
export function displayName(value) {
  return text(value).replace(/\s*※.*$/u, '').replace(/\s+/gu, ' ');
}

// 登録の新旧判定だけは同日内の時刻も保持する。
function parseTimestamp(value) {
  if (typeof value === 'number' && value > 0 && value < 100000) {
    return new Date(Date.UTC(1899, 11, 30) + Math.round(value * dayMs)).toISOString().slice(0, 23);
  }
  const raw = text(value).replace(/^(\d{2})(\d{2})(\d{2})$/, '20$1-$2-$3');
  const match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d\d:\d\d)?)?$/.exec(raw);
  if (!match) return null;
  const [, year, month, day, hour = '0', minute = '0', second = '0', fraction = '', zone] = match;
  const date = new Date(Date.UTC(+year, month - 1, +day, +hour, +minute, +second, +fraction.padEnd(3, '0').slice(0, 3)));
  if (date.getUTCFullYear() !== +year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== +day ||
      +hour > 23 || +minute > 59 || +second > 59) return null;
  if (!zone) return date.toISOString().slice(0, 23);
  const instant = Date.parse(date.toISOString().slice(0, -1) + zone);
  if (!Number.isFinite(instant)) return null;
  const local = new Date(instant);
  return jstTimestamp(local).slice(0, 19) + '.' + String(local.getUTCMilliseconds()).padStart(3, '0');
}

export function parseDate(value) {
  return parseTimestamp(value)?.slice(0, 10) ?? null;
}

class RefreshError extends Error {}
function requireData(condition, reason) {
  if (!condition) throw new RefreshError(reason);
}

function columns(rows, names, source) {
  return names.map(name => {
    const index = rows[0]?.findIndex(cell => text(cell) === name) ?? -1;
    requireData(index >= 0, source + 'の見出しが不足');
    return index;
  });
}

function registrations(rows) {
  const map = new Map();
  for (const row of rows.slice(1)) {
    const name = normalizeName(row[1]);
    if (!name) continue;
    const entry = map.get(name) ?? { at: '', addressAt: '', emails: new Set(), address: '', displayName: '' };
    const address = email(row[8]);
    const at = parseTimestamp(row[0]) ?? '';
    if (address) {
      entry.emails.add(address);
      if (at >= entry.addressAt) {
        entry.addressAt = at;
        entry.address = address;
      }
    }
    if (at >= entry.at) {
      entry.at = at;
      entry.displayName = displayName(row[1]);
    }
    map.set(name, entry);
  }
  return map;
}

export function buildInternalPeople({ today, salaryTabs, expenses, transfers, assistants, employees }) {
  requireData(/^\d{4}-\d\d-\d\d$/.test(today) && parseDate(today) === today, '基準日が不正');
  const [y, m, d] = today.split('-').map(Number);
  // 期間開始：1年前の同じ日（暦）。うるう日は2/28に調整
  const startDate = new Date(Date.UTC(y - 1, m - 1, d));
  if (startDate.getUTCMonth() !== m - 1) startDate.setUTCDate(0);
  const startYear = startDate.getUTCFullYear();
  const startMonth = startDate.getUTCMonth() + 1;
  const startDay = startDate.getUTCDate();
  const startStr = `${startYear}-${String(startMonth).padStart(2, '0')}-${String(startDay).padStart(2, '0')}`;

  const months = new Set();
  const payments = new Map();
  let totalPayments = 0;
  function addPayment(rawName, day, source) {
    const name = normalizeName(rawName);
    const disp = displayName(rawName);
    if (!name || !day || day < startStr || day > today) return;
    months.add(day.slice(0, 7));
    totalPayments++;
    const entry = payments.get(name) ?? { last: day, sources: new Set(), display: '' };
    if (day > entry.last) entry.last = day;
    entry.sources.add(source);
    if (!entry.display) entry.display = disp;
    payments.set(name, entry);
  }

  for (const { title, rows } of salaryTabs) {
    let date = parseDate(rows[1]?.[1]);
    for (let i = 4; i < rows.length; i++) {
      const row = rows[i];
      if (title === '※前倒払い' && text(row[0]).startsWith('対応年月')) {
        date = parseDate(rows[++i]?.[1]);
        continue;
      }
      if (amount(row[4]) >= 1000 && !text(row[7])) addPayment(row[0], date, '報酬');
    }
  }
  const [cost, paid, content, vendor] = columns(expenses, ['金額', '支払・入金', '内容', '取引先'], '経費');
  for (const row of expenses.slice(1)) {
    if (text(row[content]).includes('アシスタント') && amount(row[cost]) >= 1) {
      addPayment(row[vendor], parseDate(row[paid]), '経費');
    }
  }
  const [date, person, sum] = columns(transfers, ['支払日', '氏名', '金額'], '振込履歴');
  for (const row of transfers.slice(1)) {
    if (amount(row[sum]) >= 1) addPayment(row[person], parseDate(row[date]), '振込履歴');
  }

  // 月の欠け：期間に丸ごと入る暦月だけ（開始日が1日でなければ翌月から、today の当月は除く）
  const missingMonths = [];
  let cursorYear = startYear;
  let cursorMonth = startDay > 1 ? startMonth + 1 : startMonth;
  if (cursorMonth > 12) { cursorYear++; cursorMonth = 1; }
  const endMonthStr = `${y}-${String(m).padStart(2, '0')}`;
  while (true) {
    const month = `${cursorYear}-${String(cursorMonth).padStart(2, '0')}`;
    if (month >= endMonthStr) break;
    if (!months.has(month)) missingMonths.push(month);
    cursorMonth++;
    if (cursorMonth > 12) { cursorYear++; cursorMonth = 1; }
  }

  const [names, addresses, types, exits] = employees;
  const active = new Map();
  const staff = [];
  for (let i = 1; i < names.length; i++) {
    const [number, last, first] = names[i];
    const name = normalizeName(text(last) + text(first));
    if (!name || !text(number) || !Number.isFinite(Number(number)) || text(exits[i]?.[0])) continue;
    const [personal, gmail, company] = addresses[i] ?? [];
    const address = email(company) || email(gmail) || email(personal);
    const existing = active.get(name);
    if (existing) {
      existing[2] ||= address;
      continue;
    }
    const row = ['社員・アルバイト', displayName(text(last) + text(first)), address,
      '', text(types[i]?.[0]), '社員名簿', today];
    active.set(name, row);
    staff.push(row);
  }
  const registry = registrations(assistants);
  const paidPeople = [];
  for (const [name, payment] of payments) {
    if (active.has(name)) continue;
    const entry = registry.get(name);
    const notes = [];
    if (!entry?.address) notes.push('メール未登録');
    if (entry?.emails.size > 1) notes.push('同名の登録が複数');
    const display = entry?.displayName || payment.display || name;
    paidPeople.push(['アシスタント', display, entry?.address ?? '', payment.last,
      notes.join('、'), [...payment.sources].join('/'), today]);
  }
  const byName = (a, b) => a[1].localeCompare(b[1], 'ja');
  const people = [...staff.sort(byName), ...paidPeople.sort(byName)];
  const rows = [[...OUTPUT_HEADER], ...people, ['会社ドメイン', 'orgiast.jp のアドレス全員', '@orgiast.jp', '', '', '固定', today]];
  return { rows, missingMonths, counts: {
    employeeCount: staff.length, assistantCount: paidPeople.length,
    emailUnregisteredCount: people.filter(row => !row[2]).length, totalPayments,
  } };
}

async function readSources(client) {
  const meta = await client.metadata(SALARY_SHEET_ID);
  const titles = meta.sheets.map(sheet => sheet.properties.title);
  const regular = titles.filter(title => /^保存\d{6}$|^\d{6}(追加振込)?$/.test(title));
  requireData(regular.length && titles.includes('※前倒払い'), '報酬集計の対象タブが不足');
  const salaryTabs = [];
  for (const title of [...regular, '※前倒払い']) {
    const rows = await client.get(SALARY_SHEET_ID, `'${title}'!A1:H`);
    salaryTabs.push({ title, rows });
  }
  const expenses = await client.get(EXPENSE_SHEET_ID, "'データ'!A1:M");
  const transfers = await client.get(TRANSFER_SHEET_ID, "'振込履歴'!A1:C");
  const assistants = await client.get(SALARY_SHEET_ID, "'アシスタント情報'!A3:I");
  const employees = await Promise.all(['A3:C600', 'K3:M600', 'AB3:AB600', 'AG3:AG600']
    .map(range => client.get(EMPLOYEE_SHEET_ID, "'全ﾃﾞｰﾀ'!" + range)));
  requireData(assistants[0]?.length && employees.every(part => part[0]?.length), '名簿の見出しが不足');
  return { salaryTabs, expenses, transfers, assistants, employees };
}

function checkCounts({ counts, missingMonths }, previousCount) {
  const { employeeCount, assistantCount } = counts;
  const errors = [];
  if (missingMonths.length) errors.push('支払い記録がない月 ' + missingMonths.join(', '));
  if (!employeeCount) errors.push('在籍者0人');
  if (assistantCount < 30) errors.push(`アシスタント${assistantCount}人（30人未満）`);
  if ((employeeCount + assistantCount) * 2 < previousCount) errors.push('件数急減（前回の半分未満）');
  requireData(!errors.length, errors.join('、'));
}

function trimTrailingEmpty(rows) {
  let length = rows.length;
  while (length && !rows[length - 1].some(text)) length--;
  return rows.slice(0, length);
}

async function publish(client, sheetId, result, previousLength, timestamp) {
  const { rows, counts } = result;
  const values = rows.slice();
  while (values.length < previousLength) values.push(Array(7).fill(''));
  await client.ensure(sheetId, OUTPUT_TAB, OUTPUT_HEADER);
  await client.ensure(sheetId, LOG_TAB, LOG_HEADER);
  await client.update(sheetId, `'一覧'!A1:G${values.length}`, values);
  const written = trimTrailingEmpty(await client.get(sheetId, OUTPUT_RANGE));
  requireData(written.length === rows.length, '読み戻しの行数不一致');
  requireData(rows.every((row, i) => row[2] === (written[i][2] ?? '')), '読み戻しのメール不一致');
  await client.append(sheetId, "'更新記録'!A:E", [[timestamp, counts.employeeCount,
    counts.assistantCount, counts.emailUnregisteredCount, '成功']]);
}

function snapshotFromRows(rows, now) {
  const [type, address, updated] = columns(rows, ['区分', 'メール', '更新日'], OUTPUT_TAB);
  const emails = new Set();
  let listUpdatedAt = '';
  for (const row of rows.slice(1)) {
    const day = parseDate(row[updated]);
    if (day && day > listUpdatedAt) listUpdatedAt = day;
    if (!['社員・アルバイト', 'アシスタント'].includes(text(row[type]))) continue;
    const value = normalizePeopleEmail(row[address]);
    if (value) emails.add(value);
  }
  requireData(listUpdatedAt, '一覧の更新日が不正');
  return { version: 1, listUpdatedAt, fetchedAt: now.toISOString(), emails: [...emails] };
}

function saveSnapshot(home, snapshot) {
  const file = internalPeopleFile(home);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeJsonDurableSync(file, snapshot, { mode: 0o600 });
}

function notifyFailure(home, message, day) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'internal-people-'));
  try {
    const file = path.join(temp, 'body.txt');
    fs.writeFileSync(file, message, { mode: 0o600 });
    execFileSync(process.execPath, [
      fileURLToPath(new URL('./kim-inbox.mjs', import.meta.url)), '--add', 'info',
      '--body-file', file, '--source', 'internal-people-refresh',
      '--dedupe-key', 'internal-people-refresh-' + day,
    ], { timeout: 60000, windowsHide: true, stdio: 'ignore', env: { ...process.env, ORGIAST_HOME: home } });
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

export async function main(args = process.argv.slice(2), {
  stdout = console.log, stderr = console.error, home = os.homedir(), now = new Date(),
  notify = notifyFailure, client,
} = {}) {
  const file = path.join(home, '.claude', 'state', 'internal-people-refresh.json');
  const timestamp = jstTimestamp(now);
  const jstDay = timestamp.slice(0, 10);
  let today = jstDay;
  const dryRun = args.includes('--dry-run');
  let state = {};
  let stateLoaded = false;
  function loadState() {
    if (stateLoaded) return;
    try { state = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    stateLoaded = true;
  }
  function save(patch) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeJsonDurableSync(file, { ...state, ...patch }, { mode: 0o600 });
  }
  // API例外や引数には個人情報が含まれ得るため、固定の工程名のみを外に出す。
  let stage = '引数の解析';
  try {
    const { values } = parseArgs({ args, options: {
      sheet: { type: 'string' }, today: { type: 'string' }, monthly: { type: 'boolean' },
      force: { type: 'boolean' }, 'dry-run': { type: 'boolean' },
      'snapshot-only': { type: 'boolean' },
    } });
    if (values.today !== undefined) {
      requireData(/^\d{4}-\d\d-\d\d$/.test(values.today) && parseDate(values.today), '基準日が不正');
      today = values.today;
    }
    const snapshotOnly = values['snapshot-only'];
    const month = jstDay.slice(0, 7);
    if (!snapshotOnly && values.monthly && +jstDay.slice(8) < 6) return 0;
    stage = '月次状態の読み込み';
    if (!snapshotOnly && !dryRun) {
      loadState();
      if (values.monthly && state.lastSuccessMonth === month) return 0;
    }

    const id = text(values.sheet ?? process.env.INTERNAL_PEOPLE_SHEET_ID ?? DEFAULT_SHEET_ID);
    requireData(/^[\w-]+$/.test(id), '出力先の --sheet または INTERNAL_PEOPLE_SHEET_ID を確認してください');
    requireData(!SOURCE_IDS.has(id), '元シートへの書き込みは禁止');
    stage = snapshotOnly ? '一覧の読み取り' : '元データの読み取り';
    client ??= createSheetsClient({ totalTimeoutMs: 100000 });
    if (snapshotOnly) {
      const snapshot = snapshotFromRows(await client.get(id, OUTPUT_RANGE), now);
      stage = '写しの保存';
      if (!dryRun) saveSnapshot(home, snapshot);
      stdout(JSON.stringify({ emailCount: snapshot.emails.length }));
      return 0;
    }
    const result = buildInternalPeople({ ...await readSources(client), today });
    stage = '前回一覧の読み取り';
    const meta = await client.metadata(id);
    const exists = meta.sheets.some(sheet => sheet.properties.title === OUTPUT_TAB);
    const previous = exists ? await client.get(id, OUTPUT_RANGE) : [];
    const oldPeople = previous.slice(1).filter(row => text(row[0]) && row[0] !== '会社ドメイン');
    // 名簿のメール：空のメールで上書きしない（前回の値があれば引き継ぐ）
    const priorEmails = new Map();
    for (const row of oldPeople) {
      if (text(row[2])) priorEmails.set(normalizeName(row[1]), text(row[2]));
    }
    for (const row of result.rows.slice(1, -1)) {
      const prior = priorEmails.get(normalizeName(row[1]));
      if (!row[2] && prior) {
        row[2] = prior;
        if (row[0] === 'アシスタント') row[4] = row[4].replace(/^メール未登録、?/, '');
        result.counts.emailUnregisteredCount--;
      }
    }
    if (!values.force) checkCounts(result, oldPeople.length);
    if (!dryRun) {
      stage = '一覧の更新・照合または更新記録の追記';
      await publish(client, id, result, previous.length, timestamp);
      stage = '写しの保存';
      saveSnapshot(home, snapshotFromRows(result.rows, now));
      stage = '月次状態の保存';
      save({ lastSuccessMonth: month });
    }
    stdout(JSON.stringify(result.counts));
    return 0;
  } catch (error) {
    const reason = error instanceof RefreshError ? error.message : stage + 'に失敗';
    const message = '社内の相手一覧の更新失敗：' + reason;
    stderr(message);
    if (!dryRun) {
      try {
        // 状態を読めない場合は既存ファイルを保全し、通知側の日別キーで重複を防ぐ。
        try { loadState(); } catch { stateLoaded = false; }
        if ((state?.lastFailureNoticeDate ?? state?.lastFailureNoticeDay) === jstDay) return 1;
        await notify(home, message, jstDay);
        if (stateLoaded) save({ lastFailureNoticeDate: jstDay });
      } catch { stderr('失敗通知の登録または通知日の保存に失敗'); }
    }
    return 1;
  }
}

if (isEntry(import.meta.url)) process.exitCode = await main();
