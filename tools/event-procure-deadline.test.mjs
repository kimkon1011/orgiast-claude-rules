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
  assert.equal(row.warning, '固定期限が休日');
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
  assert.deepEqual(result.summary, { total: 7, overdue: 1, within3: 2, within7: 2, unknown: 1, mismatch: 0 });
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
