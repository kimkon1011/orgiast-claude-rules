import test from 'node:test';
import assert from 'node:assert/strict';
import { readLedger, validateEntry, expectedPeriods, observedPeriods, coverageGap, check, listDestinationNames } from './recurring-delivery-coverage.mjs';

const entry = readLedger().entries.find(e => e.id === 'yahoo-kantan-monthly-statement');
const now = new Date('2027-01-06T00:00:00+09:00');

test('12月分だけ配置しても10月と11月が欠ける', async () => {
  const [gap] = await check({ ledger: { entries: [entry] }, id: entry.id, now },
    { listNames: async () => ['Yahoo!かんたん決済 2026年12月.pdf'] });
  assert.deepEqual(gap, { id: entry.id, expected: ['2026-10', '2026-11', '2026-12'],
    observed: ['2026-12'], missing: ['2026-10', '2026-11'], ok: false });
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
