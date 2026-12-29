// REQUESTED-BY: 金さん 2026-12-24（指示ID 20261224-1320-018-booth-profit-freee-nyukin-to000）
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { reconcile, selectRows, main, payer, fetchFreee, notification, markdown } from './nyukin-reconcile.mjs';

const today = '2026-12-25';
const aliases = {
  'ＡＢＣサンプル株式会社': ['エービーシーサンプル'],
  '株式会社アルファ商会': ['アルファショウカイ'],
  '架空ベータ社': ['ベタ'],
};
const partners = [{ id: 1, name: '（株） ABCサンプル 様' }, { id: 2, name: 'アルファ商会' }];
const missing = 'freeeに請求なし（入金も見当たらない）';
const bank = '入金済み（freee未消込）';
function row(project = '制作', amount = 10000, name = 'ＡＢＣサンプル株式会社', cells = {}) {
  return Object.assign(Array(23).fill(''), { 1: '納品完了', 8: '重複', 9: name, 10: project,
    13: '2026/12/1', 14: '2026/12/20', 15: amount, 21: '◯発行済' }, cells);
}
const advance = row('制作 前金'), balance = row('制作 残金');
const deal = (id, status, description = '', amount = 11000) => ({ id, status, amount, partner_id: 1, issue_date: '2026-12-01',
  details: [{ description }], payments: status === 'settled' ? [{ date: '2026-12-14' }, { date: '2026-12-10' }] : [] });
const txn = (amount = 11000, description = '振込 カ）エービーシーサンプル', date = '2026-12-10', id = 55) =>
  ({ id, amount, description, date, due_amount: amount });
const run = (data, deals = [], walletTxns = []) => reconcile({ rows: [[], ...data], today, partners, aliases, deals, walletTxns });
const statuses = report => report.results.map(r => r.status);

test('a 同額の前金だけ決済済み、日付は最終決済日', () => {
  const r = run([balance, advance], [deal(2, 'unsettled', '残金'), deal(1, 'settled', '前金')]);
  assert.deepEqual(statuses(r), ['入金済み', '未入金']);
  assert.deepEqual(r.results.map(x => [x.row, x.dealId, x.paidDate]), [[3, 1, '2026-12-14'], [2, 2, null]]);
  assert.deepEqual(statuses(run([balance], [deal(1, 'settled', '前金')])), [missing]);
});

test('b 前金の明細を残金に再使用しない', () => {
  const r = run([balance, advance], [deal(2, 'unsettled', '残金')], [txn()]);
  assert.deepEqual(statuses(r), [bank, '未入金']);
  assert.deepEqual(r.results.map(x => [x.dealId, x.walletTxnId]), [[null, 55], [2, null]]);
});

test('c 法人略号・空白・長音を正規化して税込22000円と照合', () => {
  const r = run([row('施工', '¥20,000', '株式会社サンプルサポート')], [], [txn(22000, '振込 カ．サンプル　サポ−ト')]);
  assert.deepEqual(statuses(r), [bank]);
  assert.equal(payer('振込 ﾕ)ﾃ･ｽﾄ.ｼﾞｬﾊﾟﾝ(ｶ'), 'テストジヤパン');
});

test('d 架空ベータ社 3行の合計税込66000円をまとめ払い', () => {
  const rows = [10000, 20000, 30000].map(n => row('制作', n, '架空ベータ社'));
  const r = run(rows, [], [txn(66000, '振込 ド)ベタ')]);
  assert.deepEqual(statuses(r), [bank, bank, bank]);
  assert.ok(r.results.every(x => x.walletTxnId === 55 && x.note === 'まとめ払い'));
  assert.equal(r.summary.find(s => s.status === bank).total, 60000);
  assert.deepEqual(statuses(run(rows, [], [txn(66000, 'ベタサンプル')])), [missing, missing, missing]);
});

test('e 請求なしと同額の別名義1件の注記', () => {
  const r = run([row()]);
  assert.deepEqual(statuses(r), [missing]);
  assert.match(markdown(r), /売上計上漏れの候補（freeeに請求なし）[\s\S]*2行/);
  const other = txn(10000, '別名義');
  const result = run([row()], [], [other]).results[0];
  assert.equal(result.status, missing);
  assert.equal(result.note, '同額の別名義入金あり: 2026-12-10・別名義');
  assert.equal(run([row()], [], [other, { ...other, id: 56 }]).results[0].note, '');
});

test('f 重複コードでも別会社のdealを使わず、同一dealも再使用しない', () => {
  assert.deepEqual(statuses(run([row('別件', 10000, 'アルファ商会'), row(), row()], [deal(1, 'settled')])),
    [missing, '入金済み', missing]);
});

test('g 請求日前・消込済みは除外し当日は許可', () => {
  assert.deepEqual(statuses(run([row()], [], [{ ...txn(), date: '2026-11-30' }, { ...txn(), due_amount: 0 }])), [missing]);
  assert.deepEqual(statuses(run([row()], [], [{ ...txn(), date: '2026-12-01' }])), [bank]);
});

test('h 手数料差引1〜1100円、完全一致が優先', () => {
  for (const n of [9999, 8900]) assert.deepEqual(statuses(run([row()], [deal(1, 'unsettled')], [txn(n)])), ['要確認']);
  assert.deepEqual(statuses(run([row()], [], [txn(8899)])), [missing]);
  assert.deepEqual(statuses(run([row(), row('別件', 9450)], [], [txn(9450)])), [missing, bank]);
});

test('i Excelシリアル値の数値と文字列、経過日数', () => {
  const serial = date => Date.parse(date) / 86400000 + 25569;
  const r = run([row('案件', 10000, 'ABCサンプル', { 13: serial('2026-12-10'), 14: String(serial('2026-12-24')) })], [], [txn()]);
  assert.deepEqual(statuses(r), [bank]);
  assert.equal(r.results[0].days, 1);
  assert.equal(r.results[0].due, '2026-12-24');
});

async function fixture(t) {
  const dir = await mkdtemp(join(process.cwd(), '.nyukin-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const inbox = new Map(), logs = [];
  const deps = { home: dir, aliases, readSheet: async () => [[], row()], getAccessToken: async () => 'dummy',
    listPartners: async () => partners, freeeGet: async (_, path) => path.endsWith('deals') ?
      { deals: [deal(1, 'unsettled')] } : { wallet_txns: [] },
    addItem: async (home, item, opts) => {
      assert.equal(home, dir);
      assert.equal(item.kind, 'info');
      assert.deepEqual(opts, { drain: false, localOnly: true });
      inbox.set(item.dedupeKey, item.text);
    }, log: s => logs.push(s), error: s => logs.push(s) };
  return { deps, dir, logs, inbox, args: ['--date', today, '--out-dir', dir] };
}

const warning = '振込名義の対応表が無いため、カタカナ以外の会社の入金を見落とす可能性があります';

test('対応表なしでもカタカナは照合し、変更の有無を問わず警告する', async t => {
  const { deps, dir, args, logs, inbox } = await fixture(t);
  delete deps.aliases;
  deps.readSheet = async () => [[], row(), row('別件', 20000, '株式会社サンプル')];
  deps.freeeGet = async (_, path) => path.endsWith('deals') ? { deals: [] } :
    { wallet_txns: [txn(), txn(20000, 'カ)サンプル', today, 56)] };
  for (const heading of ['変更行', '変化なし']) {
    assert.equal(await main([...args, '--json'], deps), 0);
    const report = JSON.parse(logs.pop());
    assert.equal(report.aliasesMissing, true);
    assert.deepEqual(statuses(report), [missing, bank]);
    const md = await readFile(join(dir, today + '.md'), 'utf8');
    assert.ok(md.startsWith('# 入金突合 ' + today + '\n\n' + warning));
    assert.ok([...inbox.values()][0].startsWith(warning + '\n入金突合: ' + heading));
  }
});

test('ホームの対応表を読み込み、破損時は案件取得前に設定読込で終了1', async t => {
  const { deps, dir, args, logs, inbox } = await fixture(t);
  delete deps.aliases;
  const folder = join(dir, '.claude', 'nyukin-reconcile');
  await mkdir(folder, { recursive: true });
  const path = join(folder, 'payer-aliases.json');
  await writeFile(path, JSON.stringify(aliases));
  deps.freeeGet = async (_, path) => path.endsWith('deals') ? { deals: [] } : { wallet_txns: [txn()] };
  assert.equal(await main([...args, '--dry-run', '--json'], deps), 0);
  const report = JSON.parse(logs.pop());
  assert.deepEqual(statuses(report), [bank]);
  assert.ok(!report.aliasesMissing);
  deps.readSheet = assert.fail;
  for (const invalid of ['{', 'null', '{"架空社":"サンプル"}']) {
    await writeFile(path, invalid);
    assert.equal(await main(args, deps), 1);
    assert.equal(logs.pop(), '入金突合: 取得失敗（設定読込）');
  }
  assert.equal(inbox.size, 0);
  assert.deepEqual(await readdir(dir), ['.claude']);
});

test('j 取得失敗は終了1、未入金・秘密情報を出さず前回の出力を保護', async t => {
  const { deps, dir, args, logs, inbox } = await fixture(t);
  const fail = async () => { throw Error('secret'); };
  for (const key of ['readSheet', 'getAccessToken', 'listPartners', 'freeeGet']) {
    assert.equal(await main(args, { ...deps, [key]: fail }), 1);
    assert.equal(logs.pop(), '入金突合: 取得失敗（' + (key === 'readSheet' ? '案件一覧' : 'freee') + '）');
  }
  assert.deepEqual(await readdir(dir), []);
  assert.equal(inbox.size, 0);
  assert.equal(await main(args, { ...deps, freeeGet: async () => ({ deals: [] }) }), 1);
  assert.equal(await main(args, { ...deps, freeeGet: async () => ({ deals: [], wallet_txns: [] }) }), 0);
  const report = join(dir, today + '.md');
  const before = await readFile(report, 'utf8');
  assert.equal(await main(args, { ...deps, listPartners: fail }), 1);
  assert.equal(await readFile(report, 'utf8'), before);
  assert.doesNotMatch(before, /未入金1件|\|未入金\|/);
});

test('k dry-runは書込みなし、同日通知は1件、前回との差分を保存', async t => {
  const { deps, dir, args, logs, inbox } = await fixture(t);
  assert.equal(await main([...args, '--dry-run', '--json'], deps), 0);
  assert.equal(JSON.parse(logs.pop()).results[0].status, '未入金');
  assert.deepEqual(await readdir(dir), []);
  assert.equal(inbox.size, 0);
  assert.equal(await main(args, deps), 0);
  assert.match([...inbox.values()][0], /新規 → 未入金[\s\S]*未入金一覧/);
  assert.equal(await main(args, deps), 0);
  assert.equal(inbox.size, 1);
  assert.equal([...inbox.values()][0], '入金突合: 変化なし（未入金1件 合計10,000円）');
  assert.deepEqual((await readdir(dir)).sort(), [today + '.md', 'state.json']);
  const previous = JSON.parse(await readFile(join(dir, 'state.json'), 'utf8'));
  assert.match(notification(run([]), previous).text, /未入金 → 対象外/);
  assert.match(notification(run([row()], [], [txn()]), previous).text, /未入金 → 入金済み/);
});

test('l アプローチリスト・失注・請求ストップ・確認済み・本日予定を除外、空欄は別枠', () => {
  const data = [{ 1: 'アプローチリスト' }, { 1: '失注' }, { 21: '請求ストップ' }, { 22: '済' },
    { 14: today }, { 15: 0 }, { 21: '' }, { 1: '確定', 21: '○' }].map(c => row('案件', 10000, 'アルファ商会', c));
  const groupNames = ['架空企画', 'TestGroup', 'TestGroups', '架空工業'];
  const internal = groupNames.map(name => row('社内', 10000, '株式会社' + name, { 21: '' }));
  const groups = new Set(groupNames.map(name => name.toLowerCase()));
  assert.deepEqual(selectRows([[], ...data, ...internal], today, groups).blanks.map(x => x.row), [8]);
  const r = run(data, [], [txn(10000, 'カ)アルファショウカイ')]);
  assert.deepEqual(statuses(r), [bank]);
  assert.deepEqual(r.blanks.map(x => x.row), [8]);
  assert.match(markdown(r), /## 請求書発行欄が空\n\n- 8行/);
});

test('freee 3系統を並列取得、最古請求日基準の期間で100件ずつ全ページ', async () => {
  const calls = [];
  const data = await fetchFreee([{ issue: null }, { issue: '2026-12-10' }, { issue: '2026-12-01' }], today, {
    getAccessToken: async () => 'dummy',
    listPartners: async () => { calls.push('partners'); return partners; },
    freeeGet: async (_, path, params) => {
      const key = path.split('/').at(-1);
      calls.push(key + params.offset);
      assert.equal(params.company_id, 11975741);
      assert.equal(params.limit, 100);
      if (key === 'deals') {
        assert.equal(params.start_issue_date, '2026-10-02');
        assert.equal(params.type, 'income');
      } else {
        assert.equal(params.start_date, '2026-11-24');
        assert.equal(params.end_date, today);
        assert.equal(params.entry_side, 'income');
      }
      return { [key]: Array(params.offset ? 1 : 100).fill({}) };
    },
  });
  assert.deepEqual(calls.slice(0, 3), ['deals0', 'wallet_txns0', 'partners']);
  assert.equal(data.deals.length, 101);
  assert.equal(data.walletTxns.length, 101);
});

test('不明な引数・不正日付は取得前に終了2', async () => {
  for (const args of [['--unknown'], ['--date', '2026-02-30'], ['--out-dir']]) {
    assert.equal(await main(args, { error() {}, readSheet: assert.fail }), 2);
  }
});

test('請求日不明は明細で断定せず、決済済みdealも要確認', () => {
  const unknown = row('案件', 10000, 'ABCサンプル', { 13: '' });
  assert.deepEqual(statuses(run([unknown], [], [txn()])), [missing]);
  assert.deepEqual(statuses(run([unknown], [deal(1, 'settled')])), ['要確認']);
});

test('税抜・税込切捨て・四捨五入と請求日順、未決済の一部入金は完済日にしない', () => {
  for (const amount of [10009, 11009, 11010]) {
    assert.deepEqual(statuses(run([row('案件', 10009)], [], [txn(amount)])), [bank]);
  }
  const early = row('先行分', 10000, 'ABCサンプル', { 13: '2026-11-30' });
  const partial = { ...deal(2, 'unsettled'), payments: [{ date: '2026-12-10' }] };
  const report = run([advance, early], [deal(1, 'settled'), partial]);
  assert.deepEqual(report.results.map(r => [r.row, r.status, r.paidDate]), [[3, '入金済み', '2026-12-14'], [2, '未入金', null]]);
});

test('毎月同額の確認済み前月分を当月に充当せず、当月の取引・明細を優先する', () => {
  const rows = [row('前月', 10000, 'ABCサンプル', { 13: '2026-11-01', 22: '済' }), row('当月')];
  const old = { ...deal(31, 'settled'), issue_date: '2026-11-01', payments: [{ date: '2026-11-30' }] };
  const report = run(rows, [old]);
  assert.deepEqual(statuses(report), ['要確認']);
  assert.equal(report.results[0].paidDate, null);
  assert.match(markdown(report), /deal 31、過去の同額取引の可能性/);
  assert.deepEqual(statuses(run(rows, [old, deal(32, 'unsettled')])), ['未入金']);
  assert.deepEqual(statuses(run(rows, [old], [txn()])), [bank]);
  const current = run(rows, [old, deal(33, 'settled')]);
  assert.deepEqual(statuses(current), ['入金済み']);
  assert.equal(current.results[0].dealId, 33);
});

test('まとめ払いは全行で60日前と請求日当日を含み、範囲外・日付欠落は要確認', () => {
  const rows = [row(), row('翌日分', 10000, 'ABCサンプル', { 13: '2026-12-02' })];
  const group = { ...deal(9, 'settled', '', 22000), issue_date: '2026-10-03', payments: [{ date: '2026-12-02' }] };
  assert.deepEqual(statuses(run(rows, [group])), ['入金済み', '入金済み']);
  for (const change of [{ issue_date: '2026-10-02' }, { payments: [{ date: '2026-12-01' }] },
    { issue_date: null }, { payments: [] }]) {
    assert.deepEqual(statuses(run(rows, [{ ...group, ...change }])), ['要確認', '要確認']);
  }
});

test('失敗時は段階と安全な種別だけ表示し、出力失敗ではHTTPも伏せる', async t => {
  const { deps, args, logs } = await fixture(t);
  const fail = code => () => { throw Object.assign(Error('https://secret?token=hidden HTTP 401 postgres://private'), { code }); };
  for (const [overrides, expected] of [
    [{ get aliases() { return fail('ENOENT')(); } }, '取得失敗（設定読込: ENOENT）'],
    [{ readSheet: fail('EACCES') }, '取得失敗（案件一覧: EACCES）'],
    [{ freeeGet: fail() }, '取得失敗（freee: HTTP 401）'],
    [{ getAccessToken: fail('ERR_MODULE_NOT_FOUND') }, '取得失敗（freee: ERR_MODULE_NOT_FOUND）'],
    [{ addItem: fail('ENOSPC') }, '出力失敗（ENOSPC）'],
    [{ addItem: fail('https://secret') }, '出力失敗'],
  ]) {
    assert.equal(await main(args, Object.create(deps, Object.getOwnPropertyDescriptors(overrides))), 1);
    assert.equal(logs.pop(), '入金突合: ' + expected);
  }
  assert.equal(await main([...args, '--json'], { ...deps, freeeGet: fail() }), 1);
  assert.deepEqual(JSON.parse(logs.pop()), { error: '取得失敗', stage: 'freee', reason: 'HTTP 401' });
  assert.deepEqual(logs, []);
});
