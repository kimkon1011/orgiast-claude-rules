import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from './watch-core-heartbeat.mjs';

function fixture(expected = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heartbeat-'));
  const orders = [];
  let output;
  const opts = { dir, expected, log: s => { output = JSON.parse(s); }, append: (...args) => orders.push(args) };
  const date = min => new Date(Date.parse('2026-12-01T00:00Z') + min * 60000);
  const record = (min, core) => main(['record', '--job', 'hourly', '--pc', '018',
    '--interval-min', '60', '--core', core, '--reason', '上限|429'], { ...opts, now: date(min) });
  const audit = (min, ...args) => main(['audit', '--json', '--now', date(min).toISOString(), ...args], opts);
  const report = () => fs.readFileSync(path.join(dir, 'ALERTS.md'), 'utf8');
  const types = () => output.map(a => a.type);
  return { record, audit, report, types, orders };
}

test('本体実行と記録の停止を別々に判定する', () => {
  const { record, audit, types, report } = fixture();
  record(0, 'ran');
  assert.equal(audit(120), 0);
  assert.match(report(), /^異常なし/);
  assert.equal(audit(121), 2);
  assert.deepEqual(types(), ['core_stale']);
  audit(181);
  assert.deepEqual(types(), ['core_stale', 'record_stale']);
  assert.match(report(), /018\|hourly\|record_stale\|上限\\\|429\|2026-12-01T00:00/);
});

test('2連続スキップ、本体時刻の保持、実行後のリセット', () => {
  const { record, audit, types, report } = fixture();
  record(0, 'ran');
  record(60, 'skipped');
  record(120, 'skipped');
  assert.equal(audit(120), 2);
  assert.deepEqual(types(), ['consecutive_skips']);
  assert.match(report(), /2026-12-01T00:00/);
  record(121, 'ran');
  assert.equal(audit(122), 0);
});

test('未実行でも古い記録を検出、通知は24時間抑止し復旧後は再通知', () => {
  const { record, audit, orders, types } = fixture();
  const notify = min => audit(min, '--notify-order');
  record(0, 'skipped');
  audit(121);
  assert.deepEqual(types(), ['core_stale']);
  assert.equal(orders.length, 0);
  notify(181);
  assert.equal(path.basename(orders[0][0]), 'order-018.md');
  assert.match(orders[0][1], /指示ID: 20261201-1201-018-watch-core-stale-hourly/);
  assert.match(orders[0][1], /3.0時間.*record/);
  notify(181 + 1439);
  assert.equal(orders.length, 1);
  notify(181 + 1440);
  assert.equal(orders.length, 2);
  record(1622, 'ran');
  audit(1622);
  notify(1803);
  assert.equal(orders.length, 3);
});

test('対象なしと未記録を区別し、初回の記録で復旧する', () => {
  const empty = fixture();
  assert.equal(empty.audit(0), 0);
  assert.match(empty.report(), /監視対象が0件（異常の有無は判定できない）/);
  const f = fixture([{ pc: '018', job: 'hourly', intervalMin: 60 }]);
  assert.equal(f.audit(0, '--notify-order'), 2);
  assert.deepEqual(f.types(), ['never_recorded']);
  assert.match(f.report(), /never_recorded/);
  assert.match(f.orders[0][1], /never_recorded/);
  assert.doesNotMatch(f.orders[0][1], /NaN/);
  f.record(1, 'ran');
  assert.equal(f.audit(2), 0);
  assert.deepEqual(f.types(), []);
});

test('購入・回答未回収の監視は初回記録前から監査対象になり、記録すると未記録が消える', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heartbeat-default-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let output;
  const opts = { dir, log: s => { output = JSON.parse(s); } };
  assert.equal(main(['audit','--json'], opts), 2);
  assert.ok(output.some(a => a.pc === '000' && a.job === 'purchase-watch' && a.type === 'never_recorded'));
  assert.ok(output.some(a => a.pc === '000' && a.job === 'same-route-watch' && a.type === 'never_recorded'));
  assert.ok(output.some(a => a.pc === '000' && a.job === 'outbound-answer-watch' && a.type === 'never_recorded'));
  main(['record','--job','outbound-answer-watch','--pc','000','--interval-min','60','--core','ran'], opts);
  main(['record','--job','purchase-watch','--pc','000','--interval-min','15','--core','ran'], opts);
  main(['record','--job','same-route-watch','--pc','000','--interval-min','15','--core','ran'], opts);
  assert.equal(main(['audit','--json'], opts), 0);
  assert.deepEqual(output, []);
});
