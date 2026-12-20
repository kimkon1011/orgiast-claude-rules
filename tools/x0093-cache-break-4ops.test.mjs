import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  CONSTANTS,
  simulateOp1,
  simulateOp2,
  simulateOp3,
  simulateOp4,
  runAll,
} from './x0093-cache-break-4ops.mjs';

const M = 1_000_000;
const roundMoney = (v) => Math.round(v * 100_000_000) / 100_000_000;

test('CONSTANTSの構造が正しい', () => {
  assert.ok(CONSTANTS.tokens.SYSTEM > 0);
  assert.ok(CONSTANTS.tokens.SHARED_DOCS > 0);
  assert.ok(CONSTANTS.tokens.TOOLS > 0);
  assert.ok(CONSTANTS.tokens.TURN_TOKENS > 0);
  assert.ok(CONSTANTS.rates.CACHE_WRITE > CONSTANTS.rates.CACHE_READ);
  assert.equal(CONSTANTS.DEFAULT_TURNS, 10);
});

test('Op1: 悪い習慣が良い習慣より高コスト', () => {
  const r = simulateOp1({ turns: 10, sessions: 2 });
  assert.ok(r.bad.totalCost > r.good.totalCost, 'bad > good');
  assert.ok(r.savingsPct > 0, '削減率が正');
  assert.match(r.name, /時刻/);
});

test('Op2: 悪い習慣が良い習慣より高コスト', () => {
  const r = simulateOp2({ turns: 10 });
  assert.ok(r.bad.totalCost > r.good.totalCost, 'bad > good');
  assert.ok(r.savingsPct > 0, '削減率が正');
  assert.match(r.name, /Tools|JSON/);
});

test('Op3: 悪い習慣が良い習慣より高コスト', () => {
  const r = simulateOp3({ turns: 10, compressAfter: 5 });
  assert.ok(r.bad.totalCost > r.good.totalCost, 'bad > good');
  assert.ok(r.savingsPct > 0, '削減率が正');
  assert.match(r.name, /履歴/);
});

test('Op4: 悪い習慣が良い習慣より高コスト', () => {
  const r = simulateOp4({ turns: 10 });
  assert.ok(r.bad.totalCost > r.good.totalCost, 'bad > good');
  assert.ok(r.savingsPct > 0, '削減率が正');
  assert.match(r.name, /間隔|TTL/);
});

test('runAllが4つのOpを返す', () => {
  const r = runAll({ turns: 10 });
  assert.equal(Object.keys(r).length, 4);
  assert.ok('op1' in r);
  assert.ok('op2' in r);
  assert.ok('op3' in r);
  assert.ok('op4' in r);
  // 各Opにnameが存在
  for (const key of Object.keys(r)) {
    assert.ok(typeof r[key].name === 'string');
    assert.ok(typeof r[key].bad.totalCost === 'number');
    assert.ok(typeof r[key].good.totalCost === 'number');
    assert.ok(r[key].bad.totalCost > r[key].good.totalCost);
  }
});

test('Op1: セッション数1ならbad==good（同一セッション内では差が出ない）', () => {
  const r = simulateOp1({ turns: 5, sessions: 1 });
  assert.equal(r.bad.totalCost, r.good.totalCost, '1 session: same cost');
  assert.equal(r.savingsPct, 0);
});

test('Op3: compressAfterを指定しなければ中央ターン', () => {
  const r = simulateOp3({ turns: 10 });
  assert.equal(r.compressAfter, 5);
});

test('Op3: compressAfterを先頭付近にするとほぼ全ターン書込', () => {
  const r = simulateOp3({ turns: 10, compressAfter: 1 });
  assert.ok(r.bad.totalCost > r.good.totalCost);
  // 圧縮が早いほど悪影響大
  const rLate = simulateOp3({ turns: 10, compressAfter: 9 });
  assert.ok(r.savingsPct > rLate.savingsPct, '早い圧縮ほど削減率大');
});

test('Op4: 10ターン全てCACHE_WRITE（bad）と読取継続（good）の差', () => {
  const r = simulateOp4({ turns: 10 });
  assert.equal(r.bad.inputRead, 0, 'bad: 読取ゼロ');
  assert.ok(r.good.inputRead > 0, 'good: 読取あり');
  assert.ok(r.good.inputWrite < r.bad.inputWrite, 'good: 書込削減');
});

test('--jsonが有効なJSONを出力する', () => {
  const cli = fileURLToPath(new URL('./x0093-cache-break-4ops.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [cli, '--json'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const parsed = JSON.parse(result.stdout);
  assert.ok('op1' in parsed);
  assert.ok('op2' in parsed);
  assert.ok('op3' in parsed);
  assert.ok('op4' in parsed);
});

test('--turns 5 でターン数が反映される', () => {
  const d5 = simulateOp4({ turns: 5 });
  const d10 = simulateOp4({ turns: 10 });
  assert.ok(d5.bad.totalCost < d10.bad.totalCost, '5 < 10 turns');
});

test('不正なturns値でRangeError', () => {
  assert.throws(() => simulateOp2({ turns: 0 }), RangeError);
  assert.throws(() => simulateOp2({ turns: 101 }), RangeError);
  assert.throws(() => simulateOp2({ turns: 1.5 }), RangeError);
});
