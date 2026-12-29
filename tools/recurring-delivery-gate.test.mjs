import test from 'node:test';
import assert from 'node:assert/strict';
import { readLedger } from './recurring-delivery-coverage.mjs';
import { declaresRecurringDelivery, gateVerdict, runGate } from './recurring-delivery-gate.mjs';

const e = readLedger().entries.find(row => row.id === 'yahoo-kantan-monthly-statement');
const ledger = { entries: [e] };
const text = '毎月明細を置きます。https://drive.google.com/drive/folders/' + e.destination.folderId;
const good = [{ id: e.id, ok: true, missing: [] }];

test('宣言語と通常の完了報告を区別し、通常報告は実測不要', async () => {
  for (const line of ['毎月入れます', '毎週報告します', '定期的に共有します', '今後は送ります', '定期ジョブ', '定期便', '毎月５日']) {
    assert.ok(declaresRecurringDelivery(line), line);
  }
  for (const line of ['資料を置きました。完了です。', '毎月の集計が完了しました。別件を送ります。', '今後は気をつけます']) {
    assert.equal((await runGate(line, { listNames: assert.fail })).ok, true);
  }
});

test('Driveで登録・起点・実測・網羅を全て要求し、正常なら通す', () => {
  assert.equal(gateVerdict(text, ledger, good).ok, true);
  assert.equal(gateVerdict(text + 'x', ledger, good).ok, false);
  assert.equal(gateVerdict(text, { entries: [{ ...e, coverageStart: undefined }] }, good).ok, false);
  assert.equal(gateVerdict(text, ledger, []).ok, false);
  assert.equal(gateVerdict(text, ledger, [{ id: e.id, ok: false, missing: ['2026-10'] }]).ok, false);
});

test('メール未登録や複数宛先の一部未登録を止め、登録済みは通す', () => {
  const mail = '毎週 reports@example.org に送ります';
  assert.equal(gateVerdict(mail, ledger, good).ok, false);
  assert.equal(gateVerdict(text + '\n' + mail, ledger, good).ok, false);
  const registered = { entries: [{ ...e, destination: { kind: 'mail', email: 'reports@example.org' } }] };
  assert.equal(gateVerdict(mail, registered, good).ok, true);
});

test('該当先だけを実測し、取得失敗は保留', async () => {
  const other = { ...e, id: 'other', destination: { kind: 'drive-folder', folderId: 'other' } };
  const options = { ledger: { entries: [e, other] }, now: new Date('2027-01-10') };
  const seen = [];
  const verdict = await runGate(text, { ...options, listNames: async row => {
    seen.push(row.id);
    return ['2026-10', '2026-11', '2026-12'];
  } });
  assert.equal(verdict.ok, true);
  assert.deepEqual(seen, [e.id]);
  assert.equal((await runGate(text, { ...options, listNames: async () => { throw Error('取得失敗'); } })).ok, false);
});
