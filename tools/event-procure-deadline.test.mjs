import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseInput, report, formatReport } from './event-procure-deadline.mjs';

const today = '2027-01-02';
const one = (fields, shift = true) => report([{ item: '品', ...fields }], { today, shift }).rows[0];

test('逆算・月またぎ・うるう年', () => {
  for (const [needDate, LT, expected] of [
    ['2027/01/20', 3, '2027-01-10'], ['2027/1/13', 0, '2027-01-06'],
    ['2027/01/19', 3, '2027-01-09'], ['2028/03/01', 0, '2028-02-23'],
  ]) assert.equal(one({ needDate, LT }, false).deadline, expected);
  assert.equal(one({ needDate: '2028-03-01', LT: 0 }).deadline, '2028-02-22');
});

test('土日・成人の日・年末年始・振替休日・国民の休日', () => {
  for (const [needDate, raw, expected] of [
    ['2027-01-19', '2027-01-09', '2027-01-08'],
    ['2027-01-20', '2027-01-10', '2027-01-08'],
    ['2027-01-21', '2027-01-11', '2027-01-08'],
    ['2027-01-12', '2027-01-02', '2026-12-28'],
    ['2027-04-01', '2027-03-22', '2027-03-19'],
    ['2026-10-02', '2026-09-22', '2026-09-18'],
  ]) {
    const row = one({ needDate, leadDays: 3, deadline: raw });
    assert.deepEqual([row.rawDeadline, row.deadline, row.shifted], [raw, expected, true]);
    assert.equal(row.mismatch, true);
    assert.equal(row.reason, '休日の前倒し漏れ');
  }
  const normal = one({ needDate: '2027-01-14', LT: 3 });
  assert.equal(normal.deadline, '2027-01-04');
  assert.equal(normal.shifted, undefined);
});

test('固定期限優先・休日警告・通常の食い違い', () => {
  const row = one({ needDate: '2027/1/13', LT: 0, fixedDeadline: '2027/1/11', deadline: '2027/1/6' });
  assert.equal(row.basis, 'fixed');
  assert.equal(row.deadline, '2027-01-11');
  assert.equal(row.warning, '固定期限が休日（社内の実行日 2027-01-08）');
  assert.equal(row.shifted, undefined);
  assert.equal(row.mismatch, true);
  assert.equal(one({ 固定期限: '2027/1/8', 発注期限: '2027-01-08' }).mismatch, false);
});

test('未確認の理由と不正な日付', () => {
  assert.equal(one({ LT: 0, needDate: '2027/2/29' }).reason, '必要日なし');
  for (const LT of ['', '未定', '—', 'abc', -1]) {
    const row = one({ LT, needDate: '2027/1/20' });
    assert.equal(row.reason, '手配日数なし');
    assert.equal(row.deadline, '未確認');
    assert.equal(row.daysLeft, null);
  }
  assert.equal(one({}).reason, '必要日なし／手配日数なし');
});

test('日本語TSV・残日数の境界・全行照合・表の順序', () => {
  const records = parseInput('\uFEFF品目\t必要日\t手配日数\t発注期限\t状態\r\n音源\t2027/1/19\t3\t2027/1/9\t準備中\r\n', '.tsv');
  const row = report(records, { today }).rows[0];
  assert.deepEqual([row.item, row.status, row.daysLeft, row.bucket], ['音源', '準備中', 6, '7日以内']);
  const result = report([null, 10, 1, 2, 5, 6, 9].map(day => ({
    item: day ? '品' + day : '未定品', fixedDeadline: day && '2027/1/' + day,
  })), { today });
  assert.deepEqual(result.summary, { total: 7, overdue: 1, within3: 2, within7: 2, unknown: 1, mismatch: 0, workShifted: 4 });
  assert.deepEqual(result.rows.map(r => r.daysLeft), [null, 8, -1, 0, 3, 4, 7]);
  assert.deepEqual(formatReport(result, 'tsv').split('\n').slice(1).map(s => s.split('\t')[0]),
    ['品1', '品2', '品5', '品6', '品9', '品10', '未定品']);
  assert.throws(() => report(Array(1), { today }), { exitCode: 1 });
});

test('英語CSVの引用符と改行・JSON・書式エラー', () => {
  const data = parseInput('item,needDate,LT\n"A,""B""\nC",2027/1/13,0', '.csv');
  assert.equal(data[0].item, 'A,"B"\nC');
  assert.deepEqual(parseInput(JSON.stringify(data), '.json'), data);
  assert.throws(() => parseInput('日付\n1', '.tsv'), /品目/);
  assert.throws(() => parseInput('{}', '.json'), /配列/);
  assert.throws(() => parseInput('item\n"abc', '.csv'), /引用符/);
});

test('区分 契約が固定期限になる', () => {
  assert.equal(one({ 区分: '契約', needDate: '2027-01-20', LT: 0 }).deadline, '2027-01-20');
  assert.equal(one({ 区分: '契約', needDate: '2027-01-20', LT: 3 }).deadline, '2027-01-20', '手配日数は無視');
  assert.equal(one({ 区分: '契約', needDate: '2027-01-20', LT: 0 }).basis, 'fixed');
});

test('区分 会場が固定期限になる', () => {
  assert.equal(one({ 区分: '会場', needDate: '2027-02-01', LT: 0 }).deadline, '2027-02-01');
  assert.equal(one({ 区分: '会場', needDate: '2027-02-01', LT: 5 }).deadline, '2027-02-01');
  assert.equal(one({ 区分: '会場', needDate: '2027-02-01', LT: 5 }).basis, 'fixed');
});

test('契約・会場は固定期限を優先し、必要日もなければ未確認', () => {
  for (const 区分 of ['契約', '会場']) {
    const row = one({ 区分, 必要日: '2027-01-20', 固定期限: '2027-01-25' });
    assert.equal(row.deadline, '2027-01-25');
    assert.equal(row.basis, 'fixed');
    const missing = one({ 区分, 必要日: '', 固定期限: '' });
    assert.equal(missing.deadline, '未確認');
    assert.equal(missing.reason, '必要日なし');
  }
});

test('区分 契約で休日なら warning', () => {
  const row = one({ 区分: '契約', needDate: '2027-01-03', LT: 0 });
  assert.equal(row.deadline, '2027-01-03');
  assert.equal(row.warning, '固定期限が休日（社内の実行日 2026-12-28）');
});

test('休日の固定期限を残し、社内の実行日だけ前の営業日にする', () => {
  for (const [固定期限, expected] of [
    ['2027-01-10', '2027-01-08'],
    ['2027-01-09', '2027-01-08'],
    ['2027-01-03', '2026-12-28'],
  ]) {
    const row = one({ 区分: '会場', 固定期限 });
    assert.equal(row.deadline, 固定期限);
    assert.equal(row.workDeadline, expected);
    assert.equal(row.warning, '固定期限が休日（社内の実行日 ' + expected + '）');
  }
});

test('営業日の固定期限は警告なし、前倒し無効の休日は警告のみ', () => {
  for (const 固定期限 of ['2027-01-06', '2027-01-04']) {
    const row = one({ 固定期限 });
    assert.equal('workDeadline' in row, false);
    assert.equal('warning' in row, false);
  }
  const row = one({ 固定期限: '2027-01-10' }, false);
  assert.equal(row.deadline, '2027-01-10');
  assert.equal('workDeadline' in row, false);
  assert.equal(row.warning, '固定期限が休日');
});

test('社内の実行日は固定期限の前倒しだけを数え、対象があれば発注期限の直後に表示', () => {
  const records = [
    { item: '逆算', needDate: '2027-01-20', LT: 3 },
    { item: '平日', 固定期限: '2027-01-06' },
  ];
  const normal = report(records, { today });
  assert.equal('workDeadline' in normal.rows[0], false);
  assert.equal(normal.summary.workShifted, 0);
  const mixed = report([...records, { item: '音源', 固定期限: '2027-01-09' },
    { item: '宿泊', 固定期限: '2027-01-10' }], { today });
  assert.equal(mixed.summary.workShifted, 2);
  for (const format of ['md', 'tsv']) {
    const sep = format === 'md' ? ' | ' : '\t';
    const header = formatReport(mixed, format).split('\n')[0].split(sep);
    assert.equal(header[header.indexOf('発注期限') + 1], '社内の実行日');
    assert.doesNotMatch(formatReport(normal, format), /社内の実行日/);
  }
});

test('区分なしは従来どおり逆算（休日あり）', () => {
  const row = one({ needDate: '2027-01-20', LT: 3 });
  assert.equal('category' in row, false);
  assert.equal(row.deadline, '2027-01-08');
  assert.equal(row.basis, 'formula');
  assert.equal(row.shifted, true);
});

test('ほかの区分は従来どおり逆算（休日あり）', () => {
  const row = one({ 区分: '物品', needDate: '2027-01-20', LT: 3 });
  assert.equal(row.deadline, '2027-01-08');
  assert.equal(row.basis, 'formula');
  assert.equal(row.shifted, true);
});

test('区分のある行が1行でもあるとmd/tsvに出る', () => {
  const result = report([
    { item: 'A', category: '契約', needDate: '2027-01-20' },
    { item: 'B', needDate: '2027-01-20', LT: 3 },
  ], { today });
  assert.equal(result.rows[0].category, '契約');
  assert.equal(result.rows[0].deadline, '2027-01-20');
  const md = formatReport(result, 'md');
  assert.match(md, /\| 区分 \|/);
  assert.match(md, /\| 契約 \|/);
  const tsv = formatReport(result, 'tsv');
  assert.match(tsv.split('\n')[0], /区分/);
  const empty = report([{ item: 'C', 区分: ' ' }], { today });
  for (const format of ['md', 'tsv']) assert.doesNotMatch(formatReport(empty, format), /区分/);
});

test('CLI --no-shift と終了コード', () => {
  const cli = fileURLToPath(new URL('./event-procure-deadline.mjs', import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  assert.equal(run().status, 2);
  assert.equal(run('--in', 'package.json').status, 2);
  const args = ['--in', 'data.tsv', '--today', today];
  // ファイルを作らず CLI の読み込みだけを差し替える。
  const mock = "import fs from 'node:fs';import {syncBuiltinESMExports} from 'node:module';" +
    "const read=fs.readFileSync;fs.readFileSync=(p,...a)=>p==='data.tsv'?'item,needDate,LT\\nA,2027/1/20,3'.replaceAll(',', '\\t'):read(p,...a);syncBuiltinESMExports()";
  const result = spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(mock),
    cli, ...args, '--no-shift'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).rows[0].deadline, '2027-01-10');
});
