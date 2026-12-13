import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  CONSTANTS,
  buildRequestStream,
  runAllModes,
  simulateJob,
} from './x0094-shared-history-first.mjs';

const M = 1_000_000;
const money = (value) => Math.round(value * 100_000_000) / 100_000_000;

test('10コールの4モードを独立算術の期待値どおりに計算する', () => {
  const { tokens, rates, CALL_PLAN } = CONSTANTS;
  const calls = CALL_PLAN.length;
  const turn = tokens.QUESTION + tokens.ANSWER;
  const outputTokens = calls * tokens.ANSWER;
  const allInputTokens = Array.from(
    { length: calls },
    (_, index) => tokens.SYSTEM + tokens.SHARED_DOCS + tokens.QUESTION + index * turn,
  ).reduce((sum, value) => sum + value, 0);
  const firstWrite = tokens.SYSTEM + tokens.SHARED_DOCS + tokens.QUESTION;
  const laterWrites = (calls - 1) * turn;
  const cacheReads = Array.from(
    { length: calls - 1 },
    (_, index) => tokens.SYSTEM + tokens.SHARED_DOCS + (index + 1) * turn,
  ).reduce((sum, value) => sum + value, 0);
  const outputCost = outputTokens * rates.OUTPUT / M;

  const expectedBefore = allInputTokens * rates.INPUT / M + outputCost;
  const expectedOrderOnly = allInputTokens * rates.CACHE_WRITE / M + outputCost;
  const expectedAfter = (
    firstWrite * rates.CACHE_WRITE / M
    + cacheReads * rates.CACHE_READ / M
    + laterWrites * rates.CACHE_WRITE / M
    + outputCost
  );
  const expectedReduction = (1 - expectedAfter / expectedBefore) * 100;
  const result = runAllModes({ calls });

  assert.equal(allInputTokens, 824_000);
  assert.equal(cacheReads, 765_000);
  assert.equal(laterWrites, 61_200);
  assert.equal(result.before.totalCost, money(expectedBefore));
  assert.equal(result.before.totalCost, 3.372);
  assert.equal(result.orderOnly.totalCost, money(expectedOrderOnly));
  assert.equal(result.orderOnly.totalCost, 3.99);
  assert.equal(result.warmOnly.totalCost, money(expectedBefore));
  assert.equal(result.after.totalCost, money(expectedAfter));
  assert.equal(result.after.totalCost, 1.55325);
  assert.ok(Math.abs(result.reductionPct - expectedReduction) < 1e-12);
  assert.ok(Math.abs(result.reductionPct - 53.93683274021353) < 1e-12);
  assert.match(result.verdict, /投稿と同等以上/);
});

test('2コールの4モードを独立算術の期待値どおりに計算する', () => {
  const { tokens, rates } = CONSTANTS;
  const turn = tokens.QUESTION + tokens.ANSWER;
  const firstInput = tokens.SYSTEM + tokens.SHARED_DOCS + tokens.QUESTION;
  const secondInput = firstInput + turn;
  const outputCost = 2 * tokens.ANSWER * rates.OUTPUT / M;
  const before = (firstInput + secondInput) * rates.INPUT / M + outputCost;
  const orderOnly = (firstInput + secondInput) * rates.CACHE_WRITE / M + outputCost;
  const after = (
    firstInput * rates.CACHE_WRITE / M
    + (tokens.SYSTEM + tokens.SHARED_DOCS + turn) * rates.CACHE_READ / M
    + turn * rates.CACHE_WRITE / M
    + outputCost
  );
  const result = runAllModes({ calls: 2 });

  assert.equal(result.before.totalCost, money(before));
  assert.equal(result.before.totalCost, 0.5112);
  assert.equal(result.orderOnly.totalCost, money(orderOnly));
  assert.equal(result.orderOnly.totalCost, 0.594);
  assert.equal(result.warmOnly.totalCost, money(before));
  assert.equal(result.after.totalCost, money(after));
  assert.equal(result.after.totalCost, 0.41709);
});

test('共有履歴の配置順をラベルで表現する', () => {
  const ordered = buildRequestStream(2, 'ordered').map(({ label }) => label);
  const misordered = buildRequestStream(2, 'misordered').map(({ label }) => label);

  assert.deepEqual(ordered.slice(0, 2), ['system', 'shared_docs']);
  assert.equal(misordered.at(-1), 'shared_docs');
});

test('ordered+warmだけが2コール目以降に読取と追記を書き込む', () => {
  const orderedWarm = simulateJob({ ordering: 'ordered', warmth: 'warm', calls: 2 });
  const misorderedWarm = simulateJob({ ordering: 'misordered', warmth: 'warm', calls: 2 });

  assert.ok(orderedWarm.calls[1].cacheReadTokens > 0);
  assert.ok(orderedWarm.calls[1].cacheWriteTokens > 0);
  assert.equal(misorderedWarm.cacheReadTokens, 0);
});

test('--jsonは解析可能で主要な比較値を含む', () => {
  const cli = fileURLToPath(new URL('./x0094-shared-history-first.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [cli, '--json'], { encoding: 'utf8' });

  assert.equal(result.status, 0, result.stderr);
  const parsed = JSON.parse(result.stdout);
  assert.ok('before' in parsed);
  assert.ok('after' in parsed);
  assert.ok('reductionPct' in parsed);
});
