import assert from 'node:assert/strict';
import test from 'node:test';
import { cost, runBenchmark } from './x0191-token-efficiency-cost.mjs';

test('cached input and batch discount reduce the same request cost', () => {
  const baseline = cost({ inputTokens: 5_500, outputTokens: 200, model: 'astra' });
  const optimized = cost({
    inputTokens: 5_500,
    cachedTokens: 5_000,
    outputTokens: 200,
    model: 'astra',
    batch: true,
  });
  assert.ok(optimized < baseline);
});

test('100-request replay is deterministic and performs no external calls', () => {
  const result = runBenchmark();
  assert.equal(result.requests, 100);
  assert.equal(result.mix.simple + result.mix.complex, 100);
  assert.equal(result.externalCalls, 0);
  assert.ok(result.costs.savingsPercent > 50);
  assert.ok(result.costs.costRatio > 2);
  assert.equal(result.contextEvidence.reductionPercent, 84.18);
});

test('invalid cache size is rejected', () => {
  assert.throws(() => cost({
    inputTokens: 100,
    cachedTokens: 101,
    outputTokens: 1,
    model: 'luna',
  }), /must not exceed/);
});
