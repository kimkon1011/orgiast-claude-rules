import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readLedger } from './recurring-delivery-coverage.mjs';
import { watch } from './recurring-delivery-watch.mjs';

const e = readLedger().entries.find(row => row.id === 'yahoo-kantan-monthly-statement');
const complete = ['2026-10', '2026-11', '2026-12'];
function setup() {
  const notices = [];
  const options = {
    ledger: { entries: [e] }, now: new Date('2027-01-10'),
    stateFile: join(mkdtempSync(join(tmpdir(), 'delivery-')), 'state.json'),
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
