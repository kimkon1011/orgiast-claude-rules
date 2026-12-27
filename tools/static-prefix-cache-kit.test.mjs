// Tests for static-prefix-cache-kit.mjs (X-0139)
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STATIC_TOOL_SCHEMAS,
  COMPANY_POLICY,
  canonicalJson,
  computePrefixHash,
  buildStaticPrefix,
  assemblePrompt,
  verifyPrefixStability,
  fromAnthropicUsage,
  fromOpenAIUsage,
  summarizeTraces,
  DEFAULT_GOLDEN_SET,
  scoreOutput,
  evaluateGoldenSet,
  compareModelChange,
} from './static-prefix-cache-kit.mjs';

// ---------- canonicalJson ----------

test('canonicalJson is stable regardless of key order', () => {
  const a = { b: 1, a: { d: 2, c: 3 } };
  const b = { a: { c: 3, d: 2 }, b: 1 };
  assert.equal(canonicalJson(a), canonicalJson(b));
});

test('canonicalJson handles arrays and primitives', () => {
  assert.equal(canonicalJson([{ z: 1, a: 2 }]), '[{"a":2,"z":1}]');
  assert.equal(canonicalJson('x'), '"x"');
  assert.equal(canonicalJson(null), 'null');
});

// ---------- buildStaticPrefix / hash ----------

test('static prefix contains tools, policy, and booth specs in fixed order', () => {
  const prefix = buildStaticPrefix();
  const toolsAt = prefix.indexOf('ツールスキーマ');
  const policyAt = prefix.indexOf('会社ポリシー');
  const boothAt = prefix.indexOf('標準小間仕様');
  assert.ok(toolsAt >= 0 && policyAt > toolsAt && boothAt > policyAt, 'order must be tools -> policy -> booth');
  assert.ok(prefix.includes('2.7m'));
  assert.ok(prefix.includes('安全基準'));
  assert.ok(prefix.includes('株式会社オージャスト'));
});

test('static prefix is deterministic and hash reflects content', () => {
  const a = buildStaticPrefix();
  const b = buildStaticPrefix();
  assert.equal(a, b);
  assert.equal(computePrefixHash(a), computePrefixHash(b));
  assert.notEqual(computePrefixHash(a), computePrefixHash(a + 'x'));
});

test('tool schema block is unchanged when schema object key order changes', () => {
  const reordered = STATIC_TOOL_SCHEMAS.map((t) => ({
    parameters: t.parameters,
    description: t.description,
    name: t.name,
  }));
  assert.equal(computePrefixHash(buildStaticPrefix({ toolSchemas: reordered })), computePrefixHash(buildStaticPrefix()));
});

test('static prefix does not contain dates, times, or case data', () => {
  const prefix = buildStaticPrefix();
  assert.ok(!/\d{4}[-/年]\d{1,2}[-/月]\d{1,2}/.test(prefix), 'no dates in static prefix');
  assert.ok(!/\d{1,2}:\d{2}/.test(prefix), 'no clock times in static prefix');
  assert.ok(!prefix.includes('株式会社サンプル'));
});

// ---------- assemblePrompt ----------

test('assemblePrompt places case data and timestamp only in the tail', () => {
  const req = assemblePrompt({
    caseData: { company: '株式会社A', venue: '東京ビッグサイト', dates: '2027-01-10' },
    generatedAt: '2026-12-15T00:00:00.000Z',
  });
  assert.ok(req.system.includes('2.7m'));
  assert.ok(!req.system.includes('株式会社A'));
  assert.ok(!req.system.includes('2026-12-15T00:00:00.000Z'));
  assert.ok(req.user.includes('株式会社A'));
  assert.ok(req.user.includes('2026-12-15T00:00:00.000Z'));
  assert.ok(req.prompt.startsWith(req.system));
  assert.ok(req.prompt.endsWith(req.user));
});

test('assemblePrompt prefix_hash is unchanged across different cases', () => {
  const a = assemblePrompt({ caseData: { company: 'A社' }, generatedAt: '2026-12-15T00:00:00.000Z' });
  const b = assemblePrompt({ caseData: { company: 'B社' }, generatedAt: '2026-12-15T09:30:00.000Z' });
  assert.equal(a.prefixHash, b.prefixHash, 'case data and timestamps must not affect prefix hash');
  assert.notEqual(a.user, b.user);
});

test('assemblePrompt flags prefixes below the minimum cacheable token guide', () => {
  const short = assemblePrompt({ staticPrefix: '短いプレフィックス', minCacheableTokens: 1024 });
  assert.equal(short.cacheEligible, false);
  const long = assemblePrompt({ staticPrefix: 'x'.repeat(5000), minCacheableTokens: 1024 });
  assert.equal(long.cacheEligible, true);
  assert.equal(long.prefixTokens, 1250);
});

test('booth proposal static prefix meets minimum cacheable tokens', () => {
  const req = assemblePrompt({ caseData: { company: 'テスト' }, generatedAt: '2026-12-17T00:00:00.000Z' });
  assert.equal(req.cacheEligible, true, `prefix tokens = ${req.prefixTokens}, need >= ${req.minCacheableTokens}`);
  assert.ok(req.prefixTokens >= 1024, `prefixTokens = ${req.prefixTokens}`);
});

test('assemblePrompt reports static share', () => {
  const req = assemblePrompt({ caseData: { company: 'A' }, generatedAt: '2026-12-15T00:00:00.000Z' });
  assert.ok(req.staticSharePct > 90, `static share = ${req.staticSharePct}`);
  assert.equal(req.prefixChars, req.system.length);
  assert.equal(req.dynamicChars, req.user.length);
});

// ---------- verifyPrefixStability ----------

test('verifyPrefixStability passes when prefix hashes match', () => {
  const reqA = assemblePrompt({ caseData: { company: 'A' }, generatedAt: '2026-12-15T00:00:00.000Z' });
  const reqB = assemblePrompt({ caseData: { company: 'B' }, generatedAt: '2026-12-15T00:00:05.000Z' });
  const result = verifyPrefixStability([reqA, reqB]);
  assert.equal(result.ok, true);
  assert.equal(result.stable, true);
  assert.equal(result.uniqueHashCount, 1);
});

test('verifyPrefixStability detects a stray timestamp in the static part', () => {
  const prefix = `${buildStaticPrefix()}\n生成日時: 2026-12-15T00:00:00Z`;
  const result = verifyPrefixStability([{ system: prefix }, { system: buildStaticPrefix() }]);
  assert.equal(result.ok, false);
  assert.equal(result.stable, false);
  assert.ok(result.violations.some((v) => v.includes('ISOタイムスタンプ') || v.includes('キャッシュミス')));
});

test('verifyPrefixStability checks expected hash', () => {
  const req = assemblePrompt({ caseData: { company: 'A' }, generatedAt: '2026-12-15T00:00:00.000Z' });
  const good = verifyPrefixStability([req], { expectedHash: req.prefixHash });
  assert.equal(good.ok, true);
  const bad = verifyPrefixStability([req], { expectedHash: 'deadbeef' });
  assert.equal(bad.ok, false);
});

test('verifyPrefixStability handles string requests and empty input', () => {
  assert.equal(verifyPrefixStability([]).ok, true);
  const result = verifyPrefixStability([buildStaticPrefix(), buildStaticPrefix()]);
  assert.equal(result.stable, true);
});

// ---------- usage adapters ----------

test('fromAnthropicUsage separates cached and uncached tokens', () => {
  const r = fromAnthropicUsage({
    input_tokens: 100,
    cache_read_input_tokens: 8000,
    cache_creation_input_tokens: 500,
    output_tokens: 300,
  });
  assert.equal(r.inputTokens, 100);
  assert.equal(r.cacheReadTokens, 8000);
  assert.equal(r.cacheWriteTokens, 500);
  assert.equal(r.outputTokens, 300);
});

test('fromOpenAIUsage treats cached tokens as part of prompt_tokens', () => {
  const r = fromOpenAIUsage({ prompt_tokens: 10000, completion_tokens: 200, prompt_tokens_details: { cached_tokens: 9000 } });
  assert.equal(r.inputTokens, 1000);
  assert.equal(r.cacheReadTokens, 9000);
  assert.equal(r.outputTokens, 200);
});

// ---------- summarizeTraces ----------

const PRICING = {
  'model-a': { inputPerM: 3, cacheReadPerM: 0.3, cacheWritePerM: 3.75, outputPerM: 15 },
};

test('summarizeTraces computes cache hit rate and USD cost', () => {
  const traces = [
    { model: 'model-a', inputTokens: 1000, cacheReadTokens: 0, cacheWriteTokens: 9000, outputTokens: 500 },
    { model: 'model-a', inputTokens: 1000, cacheReadTokens: 9000, cacheWriteTokens: 0, outputTokens: 500 },
  ];
  const r = summarizeTraces(traces, { pricing: PRICING });
  assert.equal(r.requestCount, 2);
  assert.equal(r.totalPromptTokens, 20000);
  assert.equal(r.cachedTokens, 9000);
  assert.equal(r.cacheHitPct, 45);
  assert.equal(r.unpricedCount, 0);
  // 1回目: 1000*3 + 9000*3.75 + 500*15 = 3000+33750+7500 = $0.04425
  // 2回目: 1000*3 + 9000*0.3 + 500*15 = 3000+2700+7500 = $0.0132
  assert.equal(r.totalCostUsd, 0.05745);
  assert.equal(r.ok, false, '45% hit rate is below the 80% target');
  assert.ok(r.warnings.some((w) => w.includes('キャッシュヒット率')));
});

test('summarizeTraces passes at or above target hit rate', () => {
  const traces = Array.from({ length: 10 }, (_, i) => ({
    model: 'model-a',
    inputTokens: 1000,
    cacheReadTokens: i === 0 ? 0 : 9000,
    cacheWriteTokens: i === 0 ? 9000 : 0,
    outputTokens: 500,
    costUsd: 0.01,
  }));
  const r = summarizeTraces(traces, { pricing: PRICING });
  // 初回はキャッシュ書込（9000）でヒット扱いにならないため 81000/100000 = 81%
  assert.equal(r.cacheHitPct, 81);
  assert.equal(r.ok, true);
  assert.equal(r.totalCostUsd, 0.1);
});

test('summarizeTraces marks records without pricing as unpriced', () => {
  const r = summarizeTraces([{ model: 'unknown-model', inputTokens: 100, cacheReadTokens: 900, outputTokens: 10 }]);
  assert.equal(r.unpricedCount, 1);
  assert.equal(r.totalCostUsd, 0);
  assert.ok(r.warnings.some((w) => w.includes('料金が未確定')));
});

test('summarizeTraces reports empty traces', () => {
  const r = summarizeTraces([]);
  assert.equal(r.requestCount, 0);
  assert.equal(r.cacheHitRate, 0);
  assert.ok(r.warnings.includes('トレースが空です'));
});

// ---------- golden set ----------

test('scoreOutput checks include and exclude keywords', () => {
  const exp = { id: 'x', mustInclude: ['A', 'B'], mustNotInclude: ['C'] };
  assert.equal(scoreOutput('A B', exp).passed, true);
  const missing = scoreOutput('A', exp);
  assert.equal(missing.passed, false);
  assert.deepEqual(missing.missing, ['B']);
  const forbidden = scoreOutput('A B C', exp);
  assert.equal(forbidden.passed, false);
  assert.deepEqual(forbidden.forbidden, ['C']);
});

test('evaluateGoldenSet does not fake a pass without outputs', () => {
  const r = evaluateGoldenSet();
  assert.equal(r.evaluated, false);
  assert.equal(r.passed, false);
  assert.equal(r.averageScore, null);
});

test('evaluateGoldenSet scores provided outputs', () => {
  const outputs = {
    'booth-standard-1koma': '2.7m アルミフレーム 安全基準を満たします',
    'booth-safety-flame': '計画届出と養生が必要です',
  };
  const r = evaluateGoldenSet({ outputs, model: 'model-a' });
  assert.equal(r.evaluated, true);
  assert.equal(r.goldenSetSize, DEFAULT_GOLDEN_SET.length);
  assert.equal(r.averageScore, 1);
  assert.equal(r.passed, true);
});

test('compareModelChange detects regressions and model change', () => {
  const baseline = { model: 'old', passed: true, averageScore: 1, cases: [{ id: 'a', score: 1 }, { id: 'b', score: 1 }] };
  const current = { model: 'new', passed: false, averageScore: 0.75, cases: [{ id: 'a', score: 1 }, { id: 'b', score: 0.5 }] };
  const r = compareModelChange(baseline, current);
  assert.equal(r.modelChanged, true);
  assert.equal(r.deltaAverage, -0.25);
  assert.deepEqual(r.regressions, [{ id: 'b', delta: -0.5 }]);
  assert.equal(r.ok, false);
});

test('compareModelChange is ok when quality is preserved', () => {
  const baseline = { model: 'old', averageScore: 1, cases: [{ id: 'a', score: 1 }] };
  const current = { model: 'new', passed: true, averageScore: 1, cases: [{ id: 'a', score: 1 }] };
  const r = compareModelChange(baseline, current);
  assert.equal(r.modelChanged, true);
  assert.equal(r.ok, true);
});
