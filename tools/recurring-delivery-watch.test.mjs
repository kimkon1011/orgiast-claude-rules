import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readLedger } from './recurring-delivery-coverage.mjs';
import { watch } from './recurring-delivery-watch.mjs';

const yahoo = readLedger().entries.find(row => row.id === 'yahoo-kantan-monthly-statement');
// 従来の期間単位の検査は、取引指定のない台帳で検証する。
const original = { ...yahoo, requiredPeriods: ['2026-10'], requiredItems: undefined,
  acceptance: { ...yahoo.acceptance, form: { unit: 'per-period', view: '月ごとの明細PDF' } } };
const e = { ...original, acceptance: { ...original.acceptance, checkedAt: '2027-01-06' } };
const dir = mkdtempSync(join(tmpdir(), 'delivery-tests-'));
test.after(() => rmSync(dir, { recursive: true, force: true }));
const complete = ['2026-10', '2026-11', '2026-12'];
function setup() {
  const notices = [];
  const options = {
    ledger: { entries: [e] }, now: new Date('2027-01-10'),
    stateFile: join(mkdtempSync(join(dir, 'delivery-')), 'state.json'),
    listNames: async () => ['2026-12'], notify: async text => notices.push(text),
  };
  return { notices, options };
}

test('欠けなしなら無通知', async () => {
  const { options, notices } = setup();
  assert.equal((await watch({ ...options, listNames: async () => complete })).notified, false);
  assert.deepEqual(notices, []);
});

test('複数の欠けを1件にまとめ、同一の再通知を抑え、解消後の再発は知らせる', async () => {
  const { options, notices } = setup();
  options.ledger.entries.push({ ...e, id: 'second' });
  await watch(options);
  await watch(options);
  assert.equal(notices.length, 1);
  assert.match(notices[0], /2026-10, 2026-11/);
  assert.match(notices[0], /second/);
  await watch({ ...options, listNames: async () => complete });
  await watch(options);
  assert.equal(notices.length, 2);
  await watch({ ...options, listNames: async () => complete.slice(1) });
  assert.equal(notices.length, 3);
});

test('通知失敗は既報にせず、取得エラーで既報を消さない', async () => {
  const { options, notices } = setup();
  await assert.rejects(watch({ ...options, notify: async () => { throw Error('通知失敗'); } }), /通知失敗/);
  await watch(options);
  const report = await watch({ ...options, listNames: async () => { throw Error('取得失敗'); } });
  assert.equal(report.results[0].error, '取得失敗');
  await watch(options);
  assert.equal(notices.length, 1);
});

test('取得エラーは連続2回で1件、3回目は増えず、復旧後は数え直す', async () => {
  const { options, notices } = setup();
  const fail = () => watch({ ...options, listNames: async () => { throw Error('取得失敗'); } });
  assert.equal((await fail()).notified, false);
  assert.equal(notices.length, 0);
  assert.equal((await fail()).notified, true);
  assert.match(notices[0], /yahoo-kantan-monthly-statement.*取得失敗/);
  assert.equal((await fail()).notified, false);
  assert.equal(notices.length, 1);
  await watch({ ...options, listNames: async () => complete });
  await fail();
  assert.equal(notices.length, 1);
  await fail();
  assert.equal(notices.length, 2);
});

test('期待0件と台帳行の不備をID別に数え、通知失敗後に再試行する', async () => {
  const { options, notices } = setup();
  const empty = { ...e, coverageStart: '2027-01', requiredPeriods: [] };
  const invalid = { ...e, id: 'invalid', startBasis: undefined };
  options.ledger.entries = [empty];
  await watch(options);
  options.ledger.entries.push(invalid);
  await assert.rejects(watch({ ...options, notify: async () => { throw Error('通知失敗'); } }), /通知失敗/);
  await watch(options);
  assert.equal(notices.length, 1);
  assert.match(notices[0], /期待期間が0件/);
  assert.doesNotMatch(notices[0], /invalid/);
  await watch(options);
  assert.equal(notices.length, 2);
  assert.match(notices[1], /invalid.*startBasis/);
  assert.doesNotMatch(notices[1], /期待期間/);
});

test('台帳全体の不備も連続2回で知らせ、元の欠けの既報は維持する', async () => {
  const { options, notices } = setup();
  await watch(options);
  const invalid = { ...options, ledger: { entries: [] } };
  await watch(invalid);
  assert.equal(notices.length, 1);
  await watch(invalid);
  assert.match(notices[1], /台帳.*entries/);
  await watch(invalid);
  await watch(options);
  assert.equal(notices.length, 2);
});

test('未確認は日本時間の8日目に一度。確認日の更新で再計算し、confirmedで消す', async () => {
  const { options, notices } = setup();
  options.listNames = async () => complete;
  const run = date => watch({ ...options, now: new Date(date + '+09:00') });
  for (const date of ['2027-01-12T12:00','2027-01-13T23:59']) assert.equal((await run(date)).notified, false);
  await run('2027-01-14T00:00');
  await run('2027-01-15T00:00');
  assert.equal(notices.length, 1);
  assert.match(notices[0], /届いているが、受け手が使えたか未確認/);
  const row = { ...e, acceptance: { ...e.acceptance, checkedAt: '2027-01-14' } };
  options.ledger.entries = [row];
  await run('2027-01-15T00:00');
  assert.equal(notices.length, 1);
  await run('2027-01-22T00:00');
  assert.equal(notices.length, 2);
  row.acceptance.status = 'confirmed';
  row.acceptance.confirmedBy = row.recipient;
  row.acceptance.evidence = '経理から照合に使えたと返信あり';
  await run('2027-01-23T00:00');
  assert.deepEqual(JSON.parse(readFileSync(options.stateFile, 'utf8')), {});
  assert.equal(notices.length, 2);
});

test('利用確認は欠け・取得エラーと独立し、通知失敗後は再試行する', async () => {
  const { options, notices } = setup();
  options.ledger.entries = [original];
  await assert.rejects(watch({ ...options, notify: async () => { throw Error('通知失敗'); } }), /通知失敗/);
  await watch(options);
  assert.match(notices[0], /使えたか未確認/);
  assert.match(notices[0], /欠け2件/);
  assert.doesNotMatch(notices[0], /届いているが/);
  const failed = { ...options, listNames: async () => { throw Error('取得失敗'); } };
  await watch(failed);
  await watch(failed);
  await watch(options);
  assert.equal(notices.length, 2);
  assert.match(notices[1], /取得失敗/);
  assert.doesNotMatch(notices[1], /使えたか未確認/);
});

test('再現C 修正依頼は即時、期限超過は日本時間で毎日1回、確認後は終了', async () => {
  const { options, notices } = setup();
  options.listNames = async () => complete;
  const acceptance = { ...e.acceptance, status: 'correction-requested',
    correction: { requestedAt: '2027-01-09', what: '明細詳細に変更', owner: '018', dueAt: '2027-01-11' } };
  options.ledger.entries = [{ ...e, acceptance }];
  const [gap] = (await watch(options)).results;
  assert.equal(gap.ok, false);
  assert.equal(gap.formIssue, '修正依頼: 明細詳細に変更（担当 018／期限 2027-01-11）');
  assert.match(notices[0], /修正依頼/);
  assert.equal((await watch(options)).notified, false);
  options.now = new Date('2027-01-11T14:59Z');
  assert.equal((await watch(options)).notified, false);
  for (const date of ['2027-01-11T15:00Z', '2027-01-12T15:00Z']) {
    options.now = new Date(date);
    assert.equal((await watch(options)).notified, true);
    assert.match(notices.at(-1), /期限超過/);
    assert.equal((await watch(options)).notified, false);
  }
  acceptance.status = 'confirmed';
  acceptance.confirmedBy = e.recipient;
  options.now = new Date('2027-01-13T15:00Z');
  assert.equal((await watch(options)).notified, false);
  assert.equal(notices.length, 3);
});
