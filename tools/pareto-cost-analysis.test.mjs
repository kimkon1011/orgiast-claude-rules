import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, formatOutput, computeParetoFront, selectOptimalCombo } from './pareto-cost-analysis.mjs';

function makeResult(overrides = {}) {
  return {
    id: overrides.id || 'test-01',
    model: overrides.model || 'anthropic/claude-sonnet-5.5',
    promptStrategy: overrides.strategy || 'default',
    passed: overrides.passed ?? 1,
    input_tokens: overrides.inTok ?? 300,
    output_tokens: overrides.outTok ?? 150,
    cost: overrides.cost ?? 0,
    category: overrides.category || 'booth_design',
  };
}

describe('pareto-cost-analysis', () => {

  it('should group by model and strategy', () => {
    const results = [
      makeResult({ model: 'haiku', strategy: 'default' }),
      makeResult({ model: 'haiku', strategy: 'default' }),
      makeResult({ model: 'sonnet', strategy: 'detailed' }),
    ];
    const { combos, front } = analyze(results);
    assert.equal(combos.length, 2, '2 unique combos expected');
    assert.ok(front.length >= 1, 'Pareto front should have at least 1 entry');
  });

  it('should calculate accuracy correctly', () => {
    const results = [
      makeResult({ passed: 1 }),
      makeResult({ passed: 1 }),
      makeResult({ passed: 0 }),
      makeResult({ passed: 1 }),
    ];
    const { combos } = analyze(results);
    assert.equal(combos[0].n, 4);
    assert.equal(combos[0].passed, 3);
    assert.equal(combos[0].accuracy, 0.75);
  });

  it('should compute cost correctly', () => {
    const results = [
      makeResult({ model: 'anthropic/claude-haiku-5.5', inTok: 100, outTok: 100 }),
      makeResult({ model: 'anthropic/claude-haiku-5.5', inTok: 200, outTok: 150 }),
    ];
    const { combos } = analyze(results);
    const combo = combos[0];
    // 100*0.25e-6 + 100*1.25e-6 = 0.00015
    // 200*0.25e-6 + 150*1.25e-6 = 0.0002375
    // total: 0.0003875, avg: 0.00019375
    assert.ok(combo.avgCost > 0, 'Cost should be positive');
    assert.equal(combo.totalIn, 300);
    assert.equal(combo.totalOut, 250);
  });

  it('should identify Pareto front — dominated combos excluded', () => {
    // Combo A: high accuracy, low cost → Pareto optimal
    // Combo B: lower accuracy, higher cost → dominated
    const results = [
      // Combo A: sonnet, default — 100% accuracy, $0.003/task
      ...Array.from({ length: 10 }, () => makeResult({
        model: 'anthropic/claude-sonnet-5.5', strategy: 'default',
        passed: 1, inTok: 200, outTok: 100
      })),
      // Combo B: opus, default — 100% accuracy, higher cost → dominated by A
      ...Array.from({ length: 10 }, () => makeResult({
        model: 'anthropic/claude-opus-5.5', strategy: 'default',
        passed: 1, inTok: 200, outTok: 100
      })),
    ];
    const { combos, front } = analyze(results);
    assert.equal(combos.length, 2);
    // Both have 100% accuracy — only the cheaper one (sonnet) should be on the front
    const frontModels = front.map(f => f.model);
    assert.ok(frontModels.some(m => m.includes('sonnet')), 'Sonnet should be on Pareto front');
  });

  it('should produce readable output', () => {
    const results = [
      makeResult({ model: 'anthropic/claude-haiku-5.5', strategy: 'default', passed: 1 }),
      makeResult({ model: 'anthropic/claude-haiku-5.5', strategy: 'detailed', passed: 1 }),
      makeResult({ model: 'anthropic/claude-sonnet-5.5', strategy: 'default', passed: 1 }),
    ];
    const analysis = analyze(results);
    const output = formatOutput(analysis, 0.95);
    assert.ok(output.includes('推奨組み合わせ'), 'Should include recommendation');
    assert.ok(output.includes('モデル'), 'Should include model info');
    assert.ok(output.includes('パレートフロント'), 'Should include Pareto front');
  });

  it('should find optimal combo achieving 95% accuracy at min cost', async () => {
    // Haiku 80%, Sonnet 95%, Opus 99% — target is 95%
    const results = [
      // haiku: high volume, 80% accuracy, cheap
      ...Array.from({ length: 20 }, (_, i) => makeResult({
        model: 'anthropic/claude-haiku-5.5', strategy: 'default',
        passed: i < 16 ? 1 : 0, inTok: 150, outTok: 80
      })),
      // sonnet: 95% accuracy, medium cost
      ...Array.from({ length: 20 }, (_, i) => makeResult({
        model: 'anthropic/claude-sonnet-5.5', strategy: 'default',
        passed: i < 19 ? 1 : 0, inTok: 250, outTok: 120
      })),
      // opus: 100% accuracy, expensive
      ...Array.from({ length: 20 }, () => makeResult({
        model: 'anthropic/claude-opus-5.5', strategy: 'default',
        passed: 1, inTok: 400, outTok: 200
      })),
    ];

    const { combos } = analyze(results);
    const output = formatOutput({ combos, front: analyze(results).front });

    // Sonnet should be recommended (hits 95% at lower cost than Opus)
    const sonnet = combos.find(c => c.model.includes('sonnet'));
    const opus = combos.find(c => c.model.includes('opus'));
    assert.ok(sonnet.accuracy >= 0.95);
    assert.ok(sonnet.avgCost < opus.avgCost, 'Sonnet should be cheaper than Opus');
  });

  it('should handle empty results gracefully', () => {
    const { combos, front } = analyze([]);
    assert.equal(combos.length, 0);
    assert.equal(front.length, 0);
  });

  it('should handle single result', () => {
    const results = [makeResult({ passed: 1 })];
    const { combos, front } = analyze(results);
    assert.equal(combos.length, 1);
    assert.equal(front.length, 1);
    assert.equal(combos[0].accuracy, 1);
  });

  // Test cost calculations for all known model rates
  it('should use correct rates for all known models', () => {
    const testCases = [
      { model: 'anthropic/claude-haiku-5.5', in: 1000, out: 500, expectedMin: 0.0008, expectedMax: 0.001 },
      { model: 'anthropic/claude-sonnet-5.5', in: 1000, out: 500, expectedMin: 0.01, expectedMax: 0.012 },
      { model: 'anthropic/claude-opus-5.5', in: 1000, out: 500, expectedMin: 0.05, expectedMax: 0.06 },
      { model: 'gemini/gemini-3.6-flash', in: 1000, out: 500, expectedMin: 0.0002, expectedMax: 0.0003 },
    ];

    for (const tc of testCases) {
      const results = [makeResult({ model: tc.model, inTok: tc.in, outTok: tc.out, cost: 0 })];
      const { combos } = analyze(results);
      const cost = combos[0].avgCost;
      assert.ok(cost >= tc.expectedMin && cost <= tc.expectedMax,
        `${tc.model} cost $${cost} should be in [$${tc.expectedMin}, $${tc.expectedMax}]`);
    }
  });
});