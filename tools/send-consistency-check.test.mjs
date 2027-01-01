import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { collectSendConsistency, isLedger429 } from './send-consistency-check.mjs';
import { checkSendConsistency } from './lib/send-consistency.mjs';

test('台帳取得の429を他のエラーと区別する', () => {
  assert.equal(isLedger429(Error('Sheets GET HTTP 429')), true);
  for (const message of ['HTTP 403', 'HTTP 404', 'network error', 'timeout 1429ms']) {
    assert.equal(isLedger429(Error(message)), false);
  }
});

async function checkLedger(t, statuses) {
  const now = '2027-01-01T12:00:00+09:00';
  const waits = [];
  let calls = 0;
  const stderr = t.mock.method(console, 'error', () => {});
  const data = await collectSendConsistency({
    channel:'gmail', to:'customer@example.com', subject:'お見積り', text:'ご案内します。', now, draftReadAt:now,
  }, {
    home:path.join(os.tmpdir(), randomUUID()), taskCsv:'', followupStore:{items:[]}, sendQueue:{items:{}},
    gmailData:async()=>({sentHistory:[],otherDrafts:[],threadMessages:[],failures:[]}),
    calendarEvents:async()=>[], directives:[], pcMap:{'014':{}},
    fleetSnapshot:{labels:['014'],checkedAt:now,sentHistory:[],scheduledSends:[],otherDrafts:[]},
    wait:async ms => { waits.push(ms); },
    followupRows:async () => {
      const status = statuses[calls++];
      if (status !== 200) throw Error(`Sheets GET HTTP ${status}`);
      return [{id:'remote', task:'別件の連絡', to:'other@example.com'}];
    },
  });
  assert.deepEqual(stderr.mock.calls.map(c => c.arguments), waits.map((_, i) =>
    [`[send-consistency] followupLedger 429: ${i + 1}回目の再試行`]));
  const result = checkSendConsistency(data);
  const unverified = result.findings.some(f => f.code === 'UNVERIFIED_followupLedger');
  return {calls, waits, data, result, unverified};
}

test('429の次に成功したら台帳の行を取り込み、正常な送信を通す', async t => {
  const {calls, waits, data, result, unverified} = await checkLedger(t, [429, 200]);
  assert.equal(calls, 2);
  assert.deepEqual(waits, [1000]);
  assert.ok(data.scheduledSends.some(row => row.where === 'followup:remote'));
  assert.equal(unverified, false);
  assert.equal(result.ok, true, JSON.stringify(result.findings));
});

test('429が4回続いたら照合不能として送信を止める', async t => {
  const {calls, waits, result, unverified} = await checkLedger(t, [429, 429, 429, 429]);
  assert.equal(calls, 4);
  assert.deepEqual(waits, [1000, 2000, 4000]);
  assert.equal(unverified, true);
  assert.equal(result.ok, false);
});

test('403は再試行せず照合不能として送信を止める', async t => {
  const {calls, waits, result, unverified} = await checkLedger(t, [403]);
  assert.equal(calls, 1);
  assert.deepEqual(waits, []);
  assert.equal(unverified, true);
  assert.equal(result.ok, false);
});
