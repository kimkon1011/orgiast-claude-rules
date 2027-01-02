import test from 'node:test';
import assert from 'node:assert/strict';
import { readLedger, validateEntry, expectedPeriods, observedPeriods, coverageGap, check, formatResult, listDestinationNames } from './recurring-delivery-coverage.mjs';

const yahoo = readLedger().entries.find(e => e.id === 'yahoo-kantan-monthly-statement');
// 従来の期間単位の検査は、取引指定のない台帳で検証する。
const entry = { ...yahoo, requiredPeriods: ['2026-10'], requiredItems: undefined,
  acceptance: { ...yahoo.acceptance, form: { unit: 'per-period', view: '月ごとの明細PDF' } } };
const now = new Date('2027-01-06T00:00:00+09:00');

test('12月分だけ配置しても10月と11月が欠ける', async () => {
  const [gap] = await check({ ledger: { entries: [entry] }, id: entry.id, now },
    { listNames: async () => ['Yahoo!かんたん決済 2026年12月.pdf'] });
  assert.deepEqual(gap, { id: entry.id, acceptance: 'pending', expected: ['2026-10', '2026-11', '2026-12'],
    observed: ['2026-12'], missingItems: [], formIssue: undefined, missing: ['2026-10', '2026-11'], ok: false });
});

test('補完後の10〜12月は合格、無関係な名前や不正月は数えない', () => {
  const gap = coverageGap(entry, ['2026-10.pdf', '202611.pdf', '2026年12月.pdf', '明細.pdf', '2026-13.pdf'], now);
  assert.deepEqual(gap.observed, gap.expected);
  assert.deepEqual(gap.missing, []);
  assert.equal(gap.ok, true);
  assert.deepEqual([...observedPeriods(['明細.pdf', '2026-9', '2026-09'], entry)], ['2026-09']);
});

test('起点を含む必須項目の欠落、範囲逆転、不正な暦や正規表現を拒否', () => {
  assert.deepEqual(validateEntry(entry), []);
  for (const field of ['id', 'what', 'recipient', 'destination', 'period', 'coverageStart', 'owner', 'source']) {
    assert.ok(validateEntry({ ...entry, [field]: undefined }).some(s => s.includes(field)));
  }
  for (const patch of [{ period: 'other' }, { coverageStart: '2026-13' }, { coverageEnd: '2026-09' },
    { periodPattern: '[' }, { periodPattern: '(.*)' }, { graceDays: -1 }, { destination: { kind: 'mail' } }]) {
    assert.ok(validateEntry({ ...entry, ...patch }).length);
  }
});

test('日本時間の猶予最終日、固定終点、当月', () => {
  assert.deepEqual(expectedPeriods(entry, new Date(+now - 1)), ['2026-10', '2026-11']);
  assert.deepEqual(expectedPeriods({ ...entry, coverageEnd: '2026-10' }, now), ['2026-10']);
  assert.equal(expectedPeriods({ ...entry, coverageEnd: 'current' }, now).at(-1), '2027-01');
});

test('ISO週の年越し、年次、うるう日', () => {
  const week = { period: 'weekly', coverageStart: '2020-W52', coverageEnd: '2021-01-04' };
  assert.deepEqual(expectedPeriods(week), ['2020-W52', '2020-W53', '2021-W01']);
  assert.deepEqual([...observedPeriods(['週報2021-W1'], week)], ['2021-W01']);
  assert.deepEqual(expectedPeriods({ period: 'yearly', coverageStart: '2024', coverageEnd: '2026-12' }), ['2024', '2025', '2026']);
  const daily = { period: 'daily', coverageStart: '2024-02-28', coverageEnd: '2024-03-01' };
  assert.deepEqual(expectedPeriods(daily), ['2024-02-28', '2024-02-29', '2024-03-01']);
  assert.deepEqual([...observedPeriods(['2024-2-29', '2024-2-30'], daily)], ['2024-02-29']);
});

test('Driveの全ページを読み、フォルダを除外する', async () => {
  const args = ['--query', "'" + entry.destination.folderId + "' in parents and trashed=false"];
  let count = 0;
  const names = await listDestinationNames(entry, { drive: async actual => {
    assert.deepEqual(actual, count ? [...args, '--page-token', 'next'] : args);
    return count++ ? { files: [{ name: '11月' }] } : { files: [
      { name: '10月' }, { name: '12月', mimeType: 'application/vnd.google-apps.folder' }], nextPageToken: 'next' };
  } });
  assert.deepEqual(names, ['10月', '11月']);
});

test('メールは対象宛先の送信済み件名を使う', async () => {
  const destination = { kind: 'mail', address: 'a@example.org', sender: 'b@example.org' };
  assert.deepEqual(await listDestinationNames({ destination }, { gmail: async ({ user, query }) => {
    assert.equal(user, destination.sender);
    assert.equal(query, 'in:sent to:a@example.org');
    return { messages: [{ subject: '2026-11' }] };
  } }), ['2026-11']);
});

test('未登録IDは成功扱いしない', async () => {
  await assert.rejects(check({ ledger: { entries: [entry] }, id: 'unknown' }, { listNames: async () => [] }), /未登録/);
});

test('起点を12月と誤登録し12月分だけ置いた場合は期待0件で止め、新規配送だけ通す', async () => {
  const row = { ...entry, coverageStart: '2026-12', requiredPeriods: undefined };
  const inspect = async kind => {
    const ledger = { entries: [{ ...row, startBasis: { ...row.startBasis, kind } }] };
    const [gap] = await check({ ledger, now: new Date('2026-12-28T13:26+09:00') },
      { listNames: async () => ['明細2026-12.pdf'] });
    return gap;
  };
  for (const kind of ['recipient-confirmed', 'source-earliest']) {
    const gap = await inspect(kind);
    assert.equal(gap.ok, false);
    assert.deepEqual(gap.expected, []);
    assert.match(gap.error, /期待期間が0件.*起点と終点/);
    assert.match(formatResult(row, gap), /期待期間が0件/);
  }
  assert.equal((await inspect('new-from-start')).ok, true);
});

test('名指しの期間は起点・終点の外でも含め、昇順で重複を除く', () => {
  const row = { ...entry, coverageStart: '2026-12' };
  const gap = coverageGap(row, ['2026-12'], new Date('2026-12-28T13:26+09:00'));
  assert.equal(gap.ok, false);
  assert.deepEqual(gap.missing, ['2026-10']);
  const range = { ...row, requiredPeriods: ['2027-02', '2026-12', '2026-10', '2027-02'] };
  assert.deepEqual(coverageGap(range, [], now).expected, ['2026-10', '2026-12', '2027-02']);
});

test('起点の根拠と実在日、周期に対応する名指し期間を検証する', () => {
  const basis = entry.startBasis;
  for (const startBasis of [undefined, null, { ...basis, kind: 'other' }, { ...basis, evidence: ' 123456789 ' },
    { ...basis, evidence: 1234567890 }, { ...basis, checkedAt: '2026-02-29' }, { ...basis, checkedAt: '2026-12' }]) {
    assert.ok(validateEntry({ ...entry, startBasis }).some(s => s.includes('startBasis')));
  }
  assert.deepEqual(validateEntry({ ...entry, startBasis: { ...basis, evidence: ' 1234567890 ', checkedAt: '2024-02-29' } }), []);
  for (const requiredPeriods of [null, '2026-10', [202610], ['2026-13'], ['2026-10-01'], ['2026-1']]) {
    assert.ok(validateEntry({ ...entry, requiredPeriods }).some(s => s.includes('requiredPeriods')));
  }
});

for (const [what, period, periods, destination] of [
  ['週次レポートのメール', 'weekly', ['2026-W01', '2026-W02', '2026-W03'], { kind: 'mail', address: 'reports@example.org' }],
  ['日次データのフォルダ配置', 'daily', ['2026-10-31', '2026-11-01', '2026-11-02'], entry.destination],
  ['年次書類', 'yearly', ['2024', '2025', '2026'], entry.destination],
]) {
  test(what + 'の途中1件の欠けと補完を検出する', async () => {
    const row = { ...entry, what, period, destination, coverageStart: periods[0], coverageEnd: periods[2],
      periodPattern: undefined, requiredPeriods: undefined };
    const inspect = async keys => {
      const [gap] = await check({ ledger: { entries: [row] } }, { listNames: e => listDestinationNames(e, {
        gmail: async () => ({ messages: keys.map(key => ({ subject: '週次レポート ' + key })) }),
        drive: async () => ({ files: keys.map(key => ({ name: what + key + '.pdf' })) }),
      }) });
      return gap;
    };
    const gap = await inspect([periods[0], periods[2]]);
    assert.equal(gap.ok, false);
    assert.deepEqual(gap.missing, [periods[1]]);
    assert.equal((await inspect(periods)).ok, true);
  });
}

for (const [period, start, previous, boundary, graceDays] of [
  ['daily', '2024-02-28', '2024-02-29', '2024-03-01', 1],
  ['weekly', '2020-W52', '2020-W53', '2021-01-04', 2],
  ['monthly', '2026-11', '2026-12', '2027-01-01', 5],
  ['yearly', '2025', '2026', '2027-01-01', 3],
]) {
  test(period + ' の previous は日本時間の期首から猶予日数後に前期までを含める', () => {
    const row = { period, coverageStart: start, coverageEnd: 'previous' };
    const midnight = Date.parse(boundary + 'T00:00:00+09:00');
    for (const days of [0, graceDays]) {
      const cutoff = midnight + days * 86400000;
      const target = { ...row, graceDays: days };
      assert.deepEqual(expectedPeriods(target, cutoff - 1), [start]);
      assert.deepEqual(expectedPeriods(target, cutoff), [start, previous]);
    }
  });
}

test('ラハイナ週次は当週未着なら通り、途中の未着は該当週だけを報告する', () => {
  const weekly = readLedger().entries.find(e => e.id === 'lahaina-weekly-report');
  const asOf = new Date('2026-10-28T12:00:00+09:00');
  const names = ['週次レポート_2026-10-08', '週次レポート_2026-10-22', '月次レビュー_2026-10-15'];
  const gap = coverageGap(weekly, names, asOf);
  assert.equal(gap.ok, false);
  assert.deepEqual(gap.missing, ['2026-W42']);
  const complete = coverageGap(weekly, [...names, '週次レポート_2026-10-15'], asOf);
  assert.deepEqual(complete.expected, ['2026-W41', '2026-W42', '2026-W43']);
  assert.equal(complete.ok, true);
});

test('用途・利用確認の欠落や文字数不足、不正な状態・日付を拒否する', () => {
  for (const purpose of [undefined, 12345, ' １２３４ ']) {
    assert.match(validateEntry({ ...entry, purpose }).join(), /purpose/);
  }
  const a = entry.acceptance;
  for (const acceptance of [undefined, null, {}, { ...a, status: 'done' }, { ...a, evidence: ' 123456789 ' },
    { ...a, evidence: 1234567890 }, { ...a, checkedAt: '2026-02-29' }, { ...a, checkedAt: '2026-12' }]) {
    assert.match(validateEntry({ ...entry, acceptance }).join(), /acceptance/);
  }
});

test('欠けなしなら利用未確認でも合格し、確認済みと表示を区別する', async () => {
  for (const status of ['pending', 'confirmed']) {
    const row = { ...entry, purpose: '経理照合用', acceptance: { ...entry.acceptance, confirmedBy: entry.recipient, status, checkedAt: '2026-12-29',
      evidence: status === 'confirmed' ? '受け手から照合完了の返信あり' : '1234567890' } };
    const [gap] = await check({ ledger: { entries: [row] }, now }, { listNames: async () => ['202610','202611','202612'] });
    assert.equal(gap.ok, true);
    assert.equal(gap.acceptance, status);
    assert.equal(formatResult(row, gap).includes('欠けなし（受け手が使えたかは未確認）'), status === 'pending');
  }
});

const lists = [10, 11, 12].map(m => 'Yahoo!かんたん決済_支払明細_2026年' + m + '月.pdf');
const details = ['39900円_z685588140', '50000円_z674035576'].map(id =>
  'Yahoo!かんたん決済_明細詳細_2026年10月_' + id + '.pdf');
const jan2 = new Date('2027-01-02T08:33+09:00');

test('再現A 旧版で合格した一覧3件を全て欠けとする', () => {
  const gap = coverageGap(yahoo, lists, jan2);
  assert.equal(gap.ok, false);
  assert.deepEqual(gap.missing, ['2026-10', '2026-11', '2026-12']);
  assert.deepEqual(gap.missingItems, ['2026-10:z685588140', '2026-10:z674035576']);
  assert.match(formatResult(yahoo, gap), /2026-10:z674035576/);
});

test('再現B 10月詳細2件と取引なしの明示、同一明細の重複', () => {
  const names = [...lists, ...details];
  const gap = coverageGap(yahoo, names, jan2);
  assert.equal(gap.ok, false);
  assert.deepEqual(gap.missing, ['2026-11', '2026-12']);
  assert.deepEqual(gap.missingItems, []);
  const row = { ...yahoo, emptyPeriods: gap.missing };
  assert.equal(coverageGap(row, names, jan2).ok, true);
  assert.deepEqual(coverageGap(row, [details[0], details[0]], jan2).missingItems, ['2026-10:z674035576']);
});

test('形式・確認者・修正記録・期間キーを検査する', () => {
  const a = yahoo.acceptance;
  for (const patch of [{ form: undefined }, { status: 'confirmed' }, { status: 'correction-requested' },
    ...[{ itemPattern: undefined }, { itemPattern: '(abc)' }, { itemPattern: '[' }, { excludePattern: '[' },
      { view: '短い' }, { directLinks: 'true' }].map(values => ({ form: { ...a.form, ...values } }))]) {
    assert.ok(validateEntry({ ...yahoo, acceptance: { ...a, ...patch } }).length);
  }
  for (const patch of [{ emptyPeriods: ['2026-13'] }, { requiredItems: { '2026': ['x'] } }, { recipientAddresses: 'x' }])
    assert.ok(validateEntry({ ...yahoo, ...patch }).length);
});

test('メール件名の取引IDを期間別に数え、期間単位でも除外する', async () => {
  const row = { ...yahoo, destination: { kind: 'mail', address: 'test@example.org' },
    requiredItems: { '2026-10': ['a'], '2026-11': ['a'] }, emptyPeriods: ['2026-12'],
    acceptance: { ...yahoo.acceptance, form: { unit: 'per-item', view: '取引ごとの件名', itemPattern: 'ID=(?<item>[a-z])' } } };
  const [gap] = await check({ ledger: { entries: [row] }, now: jan2 }, {
    listNames: e => listDestinationNames(e, { gmail: async () => ({ messages: [{ subject: '2026-10 ID=a' }, { subject: '2026-11 ID=b' }] }) }) });
  assert.deepEqual(gap.missingItems, ['2026-11:a']);
  assert.equal(observedPeriods(lists, { ...entry, acceptance: { form: { unit: 'per-period', excludePattern: '支払明細' } } }).size, 0);
});
