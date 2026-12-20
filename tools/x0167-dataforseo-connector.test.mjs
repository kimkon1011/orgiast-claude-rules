// tools/x0167-dataforseo-connector.test.mjs
// Tests for X-0167 DataForSEO connector

import assert from 'node:assert/strict';
import test from 'node:test';

const {
  getSearchVolume,
  getSuggestions,
  describeCompetition,
  describeVolume,
  estimateCost,
  formatMarkdown,
  formatJSON,
  EXPO_KEYWORDS,
  MOCK_SEARCH_VOLUME,
} = await import('./x0167-dataforseo-connector.mjs');

// ---------- describeCompetition ----------

test('describeCompetition returns correct level for high competition', () => {
  const result = describeCompetition(0.85);
  assert.ok(result.includes('高競合'));
});

test('describeCompetition returns correct level for medium competition', () => {
  const result = describeCompetition(0.55);
  assert.ok(result.includes('中競合'));
});

test('describeCompetition returns correct level for low competition', () => {
  const result = describeCompetition(0.25);
  assert.ok(result.includes('低競合'));
});

test('describeCompetition handles boundary at 0.7', () => {
  assert.ok(describeCompetition(0.7).includes('高競合'));
  assert.ok(describeCompetition(0.69).includes('中競合'));
});

test('describeCompetition handles boundary at 0.4', () => {
  assert.ok(describeCompetition(0.4).includes('中競合'));
  assert.ok(describeCompetition(0.39).includes('低競合'));
});

// ---------- describeVolume ----------

test('describeVolume returns correct level for high volume', () => {
  assert.equal(describeVolume(2500), '高需要');
});

test('describeVolume returns correct level for medium volume', () => {
  assert.equal(describeVolume(1000), '中需要');
});

test('describeVolume returns correct level for low volume', () => {
  assert.equal(describeVolume(500), '低需要');
});

test('describeVolume returns correct level for very low volume', () => {
  assert.equal(describeVolume(100), '超低需要 (ロングテール)');
});

test('describeVolume handles boundary at 2000', () => {
  assert.equal(describeVolume(2000), '高需要');
  assert.equal(describeVolume(1999), '中需要');
});

test('describeVolume handles boundary at 800', () => {
  assert.equal(describeVolume(800), '中需要');
  assert.equal(describeVolume(799), '低需要');
});

test('describeVolume handles boundary at 300', () => {
  assert.equal(describeVolume(300), '低需要');
  assert.equal(describeVolume(299), '超低需要 (ロングテール)');
});

// ---------- estimateCost ----------

test('estimateCost returns correct cost for 1000 keywords', () => {
  const cost = estimateCost(1000);
  assert.equal(cost.keywords, 1000);
  assert.equal(cost.costUSD, 0.09);
  assert.equal(cost.ratePerThousand, 0.09);
});

test('estimateCost returns correct cost for 500 keywords', () => {
  const cost = estimateCost(500);
  assert.equal(cost.keywords, 500);
  assert.equal(cost.costUSD, 0.045);
});

test('estimateCost returns correct cost for 20 keywords (expo set)', () => {
  const cost = estimateCost(20);
  assert.equal(cost.keywords, 20);
  assert.equal(cost.costUSD, 0.0018);
});

test('estimateCost returns costJPY conversion', () => {
  const cost = estimateCost(1000);
  assert.equal(cost.costJPY, 13.5); // 0.09 * 150
});

test('estimateCost handles single keyword', () => {
  const cost = estimateCost(1);
  assert.equal(cost.keywords, 1);
  assert.equal(cost.costUSD, 0.00009);
});

// ---------- getSearchVolume (mock) ----------

test('getSearchVolume mock returns data for known keywords', async () => {
  const data = await getSearchVolume(['展示会 ブース 制作'], true);
  assert.equal(data.length, 1);
  assert.equal(data[0].keyword, '展示会 ブース 制作');
  assert.equal(data[0].search_volume, 2400);
  assert.equal(data[0].source, 'mock');
});

test('getSearchVolume mock returns data for multiple keywords', async () => {
  const data = await getSearchVolume(['展示会 ブース 制作', '展示会 ブース デザイン'], true);
  assert.equal(data.length, 2);
});

test('getSearchVolume mock handles unknown keywords', async () => {
  const data = await getSearchVolume(['存在しないキーワード'], true);
  assert.equal(data.length, 1);
  assert.ok(typeof data[0].search_volume === 'number');
  assert.ok(data[0].search_volume >= 100);
});

test('getSearchVolume mock sorts by keyword order (input order preserved)', async () => {
  const data = await getSearchVolume(['展示会 ブース 費用', '展示会 ブース 制作'], true);
  assert.equal(data[0].keyword, '展示会 ブース 費用');
  assert.equal(data[1].keyword, '展示会 ブース 制作');
});

// ---------- getSuggestions (mock) ----------

test('getSuggestions mock returns suggestions for known keyword', async () => {
  const suggestions = await getSuggestions('展示会 ブース', true);
  assert.ok(suggestions.length > 0);
  assert.ok(suggestions.some(s => s.includes('展示会 ブース')));
});

test('getSuggestions mock returns fallback suggestions for unknown keyword', async () => {
  const suggestions = await getSuggestions('未知のキーワード', true);
  assert.equal(suggestions.length, 4);
  assert.ok(suggestions[0].includes('未知のキーワード'));
});

// ---------- EXPO_KEYWORDS ----------

test('EXPO_KEYWORDS has 20 predefined keywords', () => {
  assert.equal(EXPO_KEYWORDS.length, 20);
});

test('EXPO_KEYWORDS includes exhibition-related terms', () => {
  assert.ok(EXPO_KEYWORDS.some(k => k.includes('展示会')));
  assert.ok(EXPO_KEYWORDS.some(k => k.includes('ブース')));
  assert.ok(EXPO_KEYWORDS.some(k => k.includes('イベント')));
});

// ---------- MOCK_SEARCH_VOLUME ----------

test('MOCK_SEARCH_VOLUME covers all EXPO_KEYWORDS', () => {
  for (const kw of EXPO_KEYWORDS) {
    assert.ok(MOCK_SEARCH_VOLUME[kw], `Missing mock data for: ${kw}`);
  }
});

test('MOCK_SEARCH_VOLUME has valid data structure', () => {
  for (const [kw, data] of Object.entries(MOCK_SEARCH_VOLUME)) {
    assert.ok(typeof data.volume === 'number', `${kw}: volume must be number`);
    assert.ok(typeof data.cpc === 'number', `${kw}: cpc must be number`);
    assert.ok(typeof data.competition === 'number', `${kw}: competition must be number`);
    assert.ok(data.volume > 0, `${kw}: volume must be positive`);
    assert.ok(data.cpc > 0, `${kw}: cpc must be positive`);
    assert.ok(data.competition >= 0 && data.competition <= 1, `${kw}: competition must be 0-1`);
  }
});

// ---------- formatMarkdown ----------

test('formatMarkdown produces valid markdown table', () => {
  const data = [
    { keyword: 'テストKW', search_volume: 1000, cpc: 500, competition: 0.5, source: 'mock' },
  ];
  const md = formatMarkdown(data);
  assert.ok(md.includes('# DataForSEO キーワードリサーチ結果'));
  assert.ok(md.includes('テストKW'));
  assert.ok(md.includes('1,000'));
  assert.ok(md.includes('キーワード分析'));
  assert.ok(md.includes('推奨アクション'));
});

test('formatMarkdown includes source label', () => {
  const data = [
    { keyword: 'test', search_volume: 100, cpc: 100, competition: 0.1, source: 'mock' },
  ];
  const md = formatMarkdown(data);
  assert.ok(md.includes('モックデータ'));
});

test('formatMarkdown includes cost info when provided', () => {
  const data = [
    { keyword: 'test', search_volume: 100, cpc: 100, competition: 0.1, source: 'mock' },
  ];
  const cost = estimateCost(1);
  const md = formatMarkdown(data, cost);
  assert.ok(md.includes('コスト'));
  assert.ok(md.includes('$0.00009'));
});

test('formatMarkdown sorts by volume descending', () => {
  const data = [
    { keyword: 'low', search_volume: 100, cpc: 100, competition: 0.1, source: 'mock' },
    { keyword: 'high', search_volume: 5000, cpc: 100, competition: 0.1, source: 'mock' },
  ];
  const md = formatMarkdown(data);
  const highIdx = md.indexOf('high');
  const lowIdx = md.indexOf('low');
  assert.ok(highIdx < lowIdx, 'high should appear before low');
});

// ---------- formatJSON ----------

test('formatJSON produces valid JSON with correct structure', () => {
  const data = [
    { keyword: 'test', search_volume: 1000, cpc: 500, competition: 0.5, source: 'mock' },
  ];
  const jsonStr = formatJSON(data);
  const parsed = JSON.parse(jsonStr);
  assert.ok(parsed.generatedAt);
  assert.equal(parsed.source, 'mock');
  assert.equal(parsed.keywords.length, 1);
  assert.ok(parsed.summary);
  assert.equal(parsed.summary.totalKeywords, 1);
});

test('formatJSON includes cost when provided', () => {
  const data = [
    { keyword: 'test', search_volume: 100, cpc: 100, competition: 0.1, source: 'mock' },
  ];
  const cost = estimateCost(1);
  const jsonStr = formatJSON(data, cost);
  const parsed = JSON.parse(jsonStr);
  assert.ok(parsed.cost);
  assert.equal(parsed.cost.keywords, 1);
});

test('formatJSON summary includes avgVolume and avgCompetition', () => {
  const data = [
    { keyword: 'a', search_volume: 100, cpc: 100, competition: 0.2, source: 'mock' },
    { keyword: 'b', search_volume: 200, cpc: 100, competition: 0.4, source: 'mock' },
  ];
  const jsonStr = formatJSON(data);
  const parsed = JSON.parse(jsonStr);
  assert.equal(parsed.summary.avgVolume, 150);
  assert.equal(parsed.summary.avgCompetition, 0.3);
});

// ---------- Integration: CLI without API (mock mode) ----------

test('CLI with --expo-keywords outputs markdown by default', async () => {
  // Run the CLI tool
  const { execSync } = await import('node:child_process');
  const result = execSync(
    `node tools/x0167-dataforseo-connector.mjs --expo-keywords --mock`,
    { encoding: 'utf-8', cwd: import.meta.dirname ? undefined : process.cwd() }
  );
  // stdout should contain markdown
  assert.ok(result.includes('DataForSEO キーワードリサーチ結果'));
  assert.ok(result.includes('展示会 ブース 制作'));
  assert.ok(result.includes('2,400'));
});

test('CLI with --json --expo-keywords outputs JSON', async () => {
  const { execSync } = await import('node:child_process');
  const result = execSync(
    `node tools/x0167-dataforseo-connector.mjs --json --expo-keywords --mock`,
    { encoding: 'utf-8', cwd: import.meta.dirname ? undefined : process.cwd() }
  );
  const parsed = JSON.parse(result);
  assert.ok(parsed.keywords.length > 0);
  assert.equal(parsed.source, 'mock');
});

test('CLI with --suggest returns suggestions', async () => {
  const { execSync } = await import('node:child_process');
  const result = execSync(
    `node tools/x0167-dataforseo-connector.mjs --suggest "展示会 ブース" --mock`,
    { encoding: 'utf-8', cwd: import.meta.dirname ? undefined : process.cwd() }
  );
  assert.ok(result.includes('展示会 ブース 制作 会社'));
});

test('CLI with single keyword argument works', async () => {
  const { execSync } = await import('node:child_process');
  const result = execSync(
    `node tools/x0167-dataforseo-connector.mjs --mock "展示会 ブース 制作"`,
    { encoding: 'utf-8', cwd: import.meta.dirname ? undefined : process.cwd() }
  );
  assert.ok(result.includes('展示会 ブース 制作'));
});
