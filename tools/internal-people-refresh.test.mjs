import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildInternalPeople, main, normalizeName, parseDate } from './internal-people-refresh.mjs';
import { internalPeopleFile } from './lib/internal-people.mjs';

const salary = (name, amount = 1000, stop = '') => [name, '', '', '', amount, '', '', stop];
const tab = (title, date, ...data) => ({ title, rows: [[], ['', date], [], ['氏名'], ...data] });
const registration = (date, name, address) => [date, name, '', '', '', '', '', '', address];
function sources() {
  return {
    today: '2026-01-06',
    salaryTabs: [tab('202601', '2026/1/5'), tab('保存202601', 46027),
      tab('202601追加振込', '2026-01-06'), tab('※前倒払い', '2025/12/05')],
    expenses: [['内容', '取引先', '支払・入金', '金額']],
    transfers: [['氏名', '金額', '支払日']],
    assistants: [['登録日時', '氏名']],
    employees: [
      [['番号', '姓', '名'], [1, '架空', '甲'], [2, '架空', '乙'], ['', '無効'], ['X', '無効']],
      [['個人メール', 'Gmail', '会社メール'], ['a@example.com', 'b@example.com', ' C@EXAMPLE.COM ']],
      [['雇用形態'], ['アルバイト']], [['退社年月日'], [], [46000]],
    ],
  };
}

test('空白・異体字・全角接頭辞を統一し、無効日を除く', () => {
  assert.equal(normalizeName(' ＴＲ　髙 﨑 '), '高崎');
  assert.equal(normalizeName('CF 髙﨑'), '高崎');
  for (const raw of [46027, '260105', 260105, '2026/01/05']) {
    assert.equal(parseDate(raw), '2026-01-05');
  }
  for (const raw of ['2026-02-29', 260230, '不明', '', null]) assert.equal(parseDate(raw), null);
});

test('前年同日から当日末まで。うるう日をまたいでも境界を維持', () => {
  const src = sources();
  src.today = '2024-03-01';
  src.transfers.push(['開始', 1, '2023/3/1'], ['前日', 1, '2023/2/28'],
    ['当日', 1, '2024/3/1 23:59:59'], ['未来', 1, '2024-03-02'], ['ゼロ', 0, '2024-03-01']);
  const result = buildInternalPeople(src);
  assert.equal(result.counts.assistantCount, 2);
  assert.deepEqual(result.rows.filter(r => r[0] === 'アシスタント').map(r => r[3]).sort(), ['2023-03-01', '2024-03-01']);
  src.today = '2024-02-29';
  assert.ok(buildInternalPeople(src).rows.some(row => row[1] === '前日'));
});

test('通常・保存・追加・前倒の和集合、除外、閾値、日付不明の区切り', () => {
  const src = sources();
  const [regular, saved, extra, advance] = src.salaryTabs;
  regular.rows.push(salary('通常'), salary('少額', 999), salary('停止', 2000, '停止中'));
  saved.rows.push(salary('保存'), salary('通常'));
  extra.rows.push(salary('追加'));
  advance.rows.push(salary('先頭'), ['対応年月 1'], ['', '2026/01/03'], salary('次区間'),
    ['対応年月 2'], [], ['日付なし', '2026/01/05', '', '', 1000]);
  const result = buildInternalPeople(src);
  assert.equal(result.counts.assistantCount, 5);
  assert.equal(result.counts.totalPayments, 6);
  assert.equal(result.rows.find(row => row[1] === '次区間')[3], '2026-01-03');
  assert.equal(result.rows.find(row => row[1] === '先頭')[3], '2025-12-05');
});

test('在籍優先、退社済みは支払対象、最新の登録日時と期間内の根拠だけを使用', () => {
  const src = sources();
  src.expenses.push(['アシスタント費', 'TR 架空 甲', 260105, 1], ['他', '対象外', 260105, 10],
    ['アシスタント', 'CF 架空乙', '260105', 1], ['アシスタント', 'ゼロ', 260105, 0]);
  src.transfers.push(['架空 乙', 1, 46028], ['未登録', 1, '2025/2/1']);
  src.salaryTabs.push(tab('202602', '2026/02/01', salary('架空乙')));
  src.assistants.push(registration(46027.75, '架空乙', ' NEW@EXAMPLE.COM '),
    registration('2026/1/5 17:59:59', '架空　乙', 'old@example.com'));
  const { rows, counts } = buildInternalPeople(src);
  assert.deepEqual(counts, { employeeCount: 1, assistantCount: 2, emailUnregisteredCount: 1, totalPayments: 4 });
  assert.deepEqual(rows[1].slice(0, 5), ['社員・アルバイト', '架空甲', 'c@example.com', '', 'アルバイト']);
  assert.deepEqual(rows.find(r => r[1] === '架空乙').slice(2, 6),
    ['new@example.com', '2026-01-06', '同名の登録が複数', '経費/振込履歴']);
  assert.equal(rows.find(r => r[1] === '未登録')[4], 'メール未登録');
  assert.equal(rows.filter(r => r[0] === '会社ドメイン').length, 1);
});

function fixture(t, oldCount = 0) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'people-test-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const src = sources();
  for (let i = 0; i < 30; i++) src.transfers.push(['架空' + i, 1, `2025/${i % 12 + 1}/06`]);
  const writes = [], messages = [], notices = [], output = [], reads = [];
  const data = new Map([["'データ'!A1:M", src.expenses], ["'振込履歴'!A1:C", src.transfers],
    ["'アシスタント情報'!A3:I", src.assistants]]);
  for (const { title, rows } of src.salaryTabs) data.set(`'${title}'!A1:H`, rows);
  ['A3:C600', 'K3:M600', 'AB3:AB600', 'AG3:AG600'].forEach((range, i) =>
    data.set("'全ﾃﾞｰﾀ'!" + range, src.employees[i]));
  const previous = [['区分'], ['会社ドメイン'], ...Array.from({ length: oldCount }, () => ['アシスタント'])];
  const client = {
    async metadata(id) {
      const titles = id === 'out' ? (oldCount ? ['一覧'] : []) : [...src.salaryTabs.map(t => t.title), '対象外'];
      return { sheets: titles.map(title => ({ properties: { title } })) };
    },
    async get(id, range) {
      reads.push(range);
      if (range === "'一覧'!A:G") return this.written ?? previous;
      if (!data.has(range)) throw new Error('private@example.com');
      return data.get(range);
    },
    async ensure(id, title) { writes.push([id, title]); },
    async update(id, range, rows) {
      writes.push([id, range, rows]);
      this.written = structuredClone(rows);
    },
    async append(id, range, rows) { writes.push([id, range, rows]); },
  };
  const clock = { now: new Date('2026-01-05T15:01:00Z') };
  const run = (...args) => main(['--sheet', 'out', ...args], {
    client, home, now: clock.now,
    stdout: v => output.push(v), stderr: v => messages.push(v), notify: (_, v) => notices.push(v),
  });
  return { run, clock, previous, client, src, writes, messages, notices, output, reads, data, home };
}

test('月次の公開と照合が成功したときだけ、氏名のない写しを保存する', async t => {
  const f = fixture(t);
  const file = internalPeopleFile(f.home);
  f.src.assistants.push(registration(46027, '架空0', ' Assistant1@EXAMPLE.NET '));
  const append = f.client.append;
  f.client.append = async () => { throw new Error('private@example.net'); };
  assert.equal(await f.run('--monthly'), 1);
  assert.equal(fs.existsSync(file), false);
  f.client.append = append;
  assert.equal(await f.run('--monthly'), 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), {
    version: 1, fetchedAt: f.clock.now.toISOString(), listUpdatedAt: '2026-01-06',
    emails: ['c@example.com', 'assistant1@example.net'],
  });
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.doesNotMatch(JSON.stringify([f.output, f.messages, f.notices]), /@|架空/);
});

test('snapshot-only は一覧だけを読み、最新日と対象区分の一意なメールだけを保存する', async t => {
  const f = fixture(t);
  const file = internalPeopleFile(f.home);
  f.client.metadata = async () => { throw new Error('unexpected metadata'); };
  f.client.written = [
    ['区分', '氏名', 'メール', '最終支払日', '備考', '根拠', '更新日'],
    ['社員・アルバイト', '架空A', ' staff@example.net ', '', '', '', '2026-01-02'],
    ['アシスタント', '架空B', 'Ａ@example.net', '', '', '', '2026-01-05'],
    ['アシスタント', '架空C', 'a@EXAMPLE.NET', '', '', '', '2026-01-01'],
    ['アシスタント', '架空D', ''],
    ['その他', '架空E', 'other@example.net'],
    ['会社ドメイン', '', '@example.net', '', '', '', '2026-01-03'],
  ];
  assert.equal(await f.run('--snapshot-only', '--dry-run'), 0);
  assert.equal(fs.existsSync(file), false);
  assert.equal(await f.run('--snapshot-only'), 0);
  assert.deepEqual(f.reads, ["'一覧'!A:G", "'一覧'!A:G"]);
  assert.deepEqual(f.writes, []);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['internal-people.json']);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), {
    version: 1, fetchedAt: f.clock.now.toISOString(), listUpdatedAt: '2026-01-05',
    emails: ['staff@example.net', 'a@example.net'],
  });
  assert.deepEqual(f.output.map(v => JSON.parse(v)), [{ emailCount: 2 }, { emailCount: 2 }]);
  f.client.written = [['区分', 'メール', '更新日'], ['アシスタント', 'other@example.net', 'invalid']];
  assert.equal(await f.run('--snapshot-only'), 1);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).listUpdatedAt, '2026-01-05');
  assert.doesNotMatch(JSON.stringify([f.output, f.messages, f.notices]), /@|架空/);
});

test('当月なし・前回のちょうど半数は通り、旧行を一括で空にし、件数だけ出力', async t => {
  const f = fixture(t, 62);
  assert.equal(await f.run(), 0);
  assert.ok(f.writes.every(([id]) => id === 'out'));
  assert.equal(f.writes.length, 4);
  assert.equal(f.writes[2][1], "'一覧'!A1:G64");
  assert.equal(f.client.written.length, 64);
  assert.ok(f.client.written.slice(33).every(row => row.length === 7 && row.every(v => v === '')));
  assert.deepEqual(f.writes[3].slice(1), ["'更新記録'!A:E", [['2026-01-06T00:01:00+09:00', 1, 30, 30, '成功']]]);
  assert.deepEqual(JSON.parse(f.output[0]), { employeeCount: 1, assistantCount: 30, emailUnregisteredCount: 30, totalPayments: 30 });
  assert.equal(f.reads.filter(r => r.includes('全ﾃﾞｰﾀ')).length, 4);
});

for (const [name, change] of [
  ['月欠け', f => { for (const row of f.src.transfers.slice(1)) if (row[2] === '2025/2/06') row[2] = '2025/1/06'; }],
  ['在籍者0人', f => { f.src.employees[3][1] = [46000]; }],
  ['29人', f => f.src.transfers.pop()],
  ['半数未満', () => {}],
]) {
  test(name + 'は書かず、明示的な強制実行で通る', async t => {
    const f = fixture(t, name === '半数未満' ? 63 : 0);
    change(f);
    assert.equal(await f.run(), 1);
    assert.equal(f.writes.length, 0);
    assert.equal(await f.run('--force'), 0);
    assert.equal(f.writes.length, 4);
  });
}

test('dry-runは成功・失敗とも通知も状態保存も行わない', async t => {
  const f = fixture(t);
  assert.equal(await f.run('--dry-run'), 0);
  f.src.transfers.pop();
  assert.equal(await f.run('--dry-run'), 1);
  assert.deepEqual([f.writes, f.notices, fs.readdirSync(f.home)], [[], [], []]);
});

test('読取失敗は強制不可。例外の生データを出さず、通知は日ごとに1回、復旧後は再実行', async t => {
  const f = fixture(t);
  for (const row of f.src.transfers.slice(1)) {
    if (row[2] === "2025/1/06") row[2] = "2025/1/07";
  }
  f.data.delete("'データ'!A1:M");
  for (const day of ['06', '06', '07']) {
    f.clock.now = new Date('2026-01-' + day + 'T00:00:00+09:00');
    assert.equal(await f.run('--monthly', '--force'), 1);
  }
  assert.equal(f.notices.length, 2);
  assert.equal(JSON.parse(fs.readFileSync(path.join(f.home, '.claude/state/internal-people-refresh.json'))).lastFailureNoticeDate, '2026-01-07');
  assert.doesNotMatch(JSON.stringify([f.messages, f.notices, f.output]), /example\.com/);
  assert.deepEqual(f.writes, []);
  f.data.set("'データ'!A1:M", f.src.expenses);
  assert.equal(await f.run('--monthly', '--today', '2026-01-07'), 0);
});

test('日本時間6日から実行し成功済みの月は再実行しない', async t => {
  const f = fixture(t);
  f.clock.now = new Date('2026-01-05T14:59:59Z');
  assert.equal(await f.run('--monthly'), 0);
  assert.equal(f.reads.length, 0);
  f.clock.now = new Date('2026-01-05T15:00:00Z');
  assert.equal(await f.run('--monthly'), 0);
  assert.equal(f.client.written[1][6], '2026-01-06');
  const before = f.reads.length;
  assert.equal(await f.run('--monthly'), 0);
  assert.equal(f.reads.length, before);
  assert.equal(f.output.length, 1);
});

test('元シートを出力先に指定しても書かない', async t => {
  const f = fixture(t);
  assert.equal(await f.run('--force', '--sheet', '1fGi4PDYvnTcSHZoTQ5-UjlHmMklD2CkK1CubNTN7nVI'), 1);
  assert.deepEqual(f.writes, []);
  assert.match(f.messages[0], /元シート/);
});

for (const change of [rows => rows.push(['残骸']), rows => rows.pop(), rows => { rows[1][2] = 'different@example.com'; }]) {
  test('読み戻しで行数またはメールが違えば失敗し、成功を記録しない', async t => {
    const f = fixture(t);
    const update = f.client.update.bind(f.client);
    f.client.update = async (...args) => { await update(...args); change(f.client.written); };
    assert.equal(await f.run('--monthly'), 1);
    assert.equal(f.writes.length, 3);
    assert.match(f.messages[0], /不一致/);
    assert.doesNotMatch(f.messages[0], /example\.com/);
    f.client.update = update;
    assert.equal(await f.run('--monthly'), 0);
  });
}

test('前回一覧の読取失敗を初回とみなさず、復旧後は更新できる', async t => {
  const f = fixture(t, 31);
  const get = f.client.get.bind(f.client);
  f.client.get = async (id, range) => {
    if (id === 'out') throw new Error('private@example.com');
    return get(id, range);
  };
  assert.equal(await f.run('--force'), 1);
  assert.deepEqual(f.writes, []);
  assert.doesNotMatch(f.messages[0], /example\.com/);
  f.client.get = get;
  assert.equal(await f.run(), 0);
});

test('名簿が空欄でも対象者を残し、同じメールの表記違いを重複としない', () => {
  const src = sources();
  src.transfers.push(['架空A', 1, 260105], ['架空B', 1, 260105]);
  src.assistants.push(registration(46000, '架空A', 'a@example.com'),
    registration(46001, '架空A', ' A@example.com '), registration(46027, '架空B', ''));
  const { rows, counts } = buildInternalPeople(src);
  assert.equal(counts.emailUnregisteredCount, 1);
  assert.equal(rows.find(row => row[1] === '架空A')[4], '');
  assert.equal(rows.find(row => row[1] === '架空B')[4], 'メール未登録');
});

test('照合では全空白を除き、表示では文字幅と接頭辞を保持する', () => {
  const src = sources();
  src.transfers.push(['A　 01', 1, 260105], ['A01', 1, 260106]);
  src.assistants.push(registration(46027, '  ＴＲ　Ａ  \t 01 ', ''));
  const { rows, counts } = buildInternalPeople(src);
  assert.equal(counts.assistantCount, 1);
  assert.equal(rows[2][1], 'ＴＲ Ａ 01');
});

test('経費と振込履歴の1001行目以降も反映する', async t => {
  const f = fixture(t);
  for (const rows of [f.src.expenses, f.src.transfers]) {
    while (rows.length < 1000) rows.push([]);
  }
  f.src.expenses.push(['アシスタント', 'X01', 260105, 1]);
  f.src.transfers.push(['X02', 1, 260106]);
  assert.equal(await f.run('--dry-run'), 0);
  assert.equal(JSON.parse(f.output[0]).assistantCount, 32);
});

test('退社行が先でも在籍行を優先し、在籍行の空メールを補完する', () => {
  const src = sources();
  const [names, addresses, , exits] = src.employees;
  names.push([3, 'X', '01'], [4, 'X', '01'], [5, 'X', '01']);
  exits[5] = [46000];
  addresses[5] = ['old@example.invalid'];
  addresses[7] = ['active@example.invalid'];
  src.transfers.push(['X 01', 1, 260105]);
  const { rows, counts } = buildInternalPeople(src);
  assert.equal(counts.assistantCount, 0);
  assert.deepEqual(rows.filter(r => r[1] === 'X01').map(r => r[2]), ['active@example.invalid']);
});

test('日本時間の当日末を含み、翌日を除く', () => {
  const src = sources();
  src.transfers.push(['X01', 1, '2026-01-06T14:59:59Z'], ['X02', 1, '2026-01-06T15:00:00Z']);
  assert.deepEqual(buildInternalPeople(src).rows[2].slice(1, 4), ['X01', '', '2026-01-06']);
  assert.equal(buildInternalPeople(src).counts.assistantCount, 1);
});

test('丸ごと含む月だけ検査し、年越しと開始日1日を区別する', () => {
  const src = sources();
  src.today = '2026-12-31';
  const months = Array.from({ length: 11 }, (_, i) => '2026-' + String(i + 1).padStart(2, '0'));
  assert.deepEqual(buildInternalPeople(src).missingMonths, months);
  src.today = '2026-12-01';
  assert.deepEqual(buildInternalPeople(src).missingMonths, ['2025-12', ...months]);
});

test('報酬の支払日がなければ金額がシリアル日付でも使わない', () => {
  const src = sources();
  src.salaryTabs = [tab('202601', '', ['X01', 46027, '', '', 1500])];
  assert.equal(buildInternalPeople(src).counts.totalPayments, 0);
  src.salaryTabs[0].rows[1][1] = 46028;
  assert.equal(buildInternalPeople(src).rows[2][3], '2026-01-06');
});

test('dry-runは状態ファイルを読まず変更もしない', async t => {
  const f = fixture(t);
  const file = path.join(f.home, '.claude/state/internal-people-refresh.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'invalid');
  assert.equal(await f.run('--monthly', '--dry-run'), 0);
  assert.equal(fs.readFileSync(file, 'utf8'), 'invalid');
  assert.deepEqual([f.writes, f.notices], [[], []]);
});

test('新しい空欄で登録メールを消さず、前回メールの補完を備考と集計にも反映する', async t => {
  const f = fixture(t, 1);
  f.previous[2] = ['アシスタント', '架空　0', 'prior@example.invalid'];
  f.src.assistants.push(registration(46027, '架空1', ''), registration(46026, '架空1', 'saved@example.invalid'));
  assert.equal(await f.run(), 0);
  const find = key => f.client.written.find(r => r[1] === key);
  assert.equal(find('架空0')[2], 'prior@example.invalid');
  assert.equal(find('架空0')[4], '');
  assert.equal(find('架空1')[2], 'saved@example.invalid');
  assert.equal(f.writes[3][2][0][3], 28);
});

test('一覧がないときは既定の出力先に作成してから更新する', async t => {
  const f = fixture(t);
  const id = '1xL7VJBhpxmXoWod_GWJKInKzozlCbDbnh3MZPi80l3w';
  const original = process.env.INTERNAL_PEOPLE_SHEET_ID;
  delete process.env.INTERNAL_PEOPLE_SHEET_ID;
  try {
    assert.equal(await main([], { client: f.client, home: f.home, now: f.clock.now,
      stdout() {}, stderr() {}, notify() {} }), 0);
    assert.deepEqual(f.writes[0], [id, '一覧']);
    assert.equal(f.reads.filter(r => r === "'一覧'!A:G").length, 1);
  } finally {
    if (original !== undefined) process.env.INTERNAL_PEOPLE_SHEET_ID = original;
  }
});

test('毎月更新の依頼記録が両ファイルの先頭にある', () => {
  for (const file of ['internal-people-refresh.mjs', 'register-internal-people-refresh.ps1']) {
    const source = fs.readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.match(source.split('\n').slice(0, 2).join('\n'), /REQUESTED-BY: 金さん 2026-12-31（毎月更新）/);
  }
});

test('Sheets更新時に空文字を省略せず、代替経路でも値をクリアする', async () => {
  const { createSheetsClient, rawCellData } = await import('./lib/sheets-dwd.mjs');
  const calls = [];
  const client = createSheetsClient({ getToken: async () => 'mock', fetchImpl: async (url, options) => {
    calls.push([new URL(url).searchParams.get('valueInputOption'), JSON.parse(options.body).values]);
    return Response.json({});
  } });
  await client.update('out', "'一覧'!A1:B1", [['X', '']]);
  assert.deepEqual(calls, [['RAW', [['X', '']]]]);
  assert.deepEqual(rawCellData(''), {});
});

test('状態破損時は更新せずに通知し、状態ファイルを保全する', async t => {
  const f = fixture(t);
  const file = path.join(f.home, '.claude/state/internal-people-refresh.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'invalid');
  assert.equal(await f.run('--monthly'), 1);
  assert.equal(f.notices.length, 1);
  assert.deepEqual(f.writes, []);
  assert.equal(fs.readFileSync(file, 'utf8'), 'invalid');
});

test('引数エラーも同じ日本時間の日付では再通知しない', async t => {
  const f = fixture(t);
  for (let i = 0; i < 2; i++) assert.equal(await f.run('--today', '2026-02-30'), 1);
  assert.equal(f.notices.length, 1);
  assert.equal(await f.run('--monthly'), 0);
});

test('氏名の後ろの「※前倒し払い」は同じ人として扱う', async () => {
  const m = await import('./internal-people-refresh.mjs');
  assert.equal(m.normalizeName('試験 太郎 ※前倒し払い'), m.normalizeName('試験太郎'));
  assert.equal(m.displayName('試験太郎 ※前倒し払い'), '試験太郎');
});
