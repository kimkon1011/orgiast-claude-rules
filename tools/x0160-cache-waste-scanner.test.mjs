// X-0160: 長ポーズによるプロンプトキャッシュ破壊の浪費監査 — テスト
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSessionLog, calculateWaste, generateReport, CACHE_TTL_MS } from './x0160-cache-waste-scanner.mjs';

const TTL_5MIN = CACHE_TTL_MS;
const BASE_NOW = 1700000000000;

function makeEntry(overrides = {}) {
  return {
    timestamp: BASE_NOW,
    inputTokens: 5000,
    cachedInputTokens: 4500,
    outputTokens: 200,
    model: 'claude-sonnet-5-5',
    label: 'テストリクエスト',
    ...overrides
  };
}

test('parseSessionLog: parses valid JSONL', () => {
  const log = [
    JSON.stringify(makeEntry({ timestamp: BASE_NOW })),
    JSON.stringify(makeEntry({ timestamp: BASE_NOW + 1000 })),
    JSON.stringify(makeEntry({ timestamp: BASE_NOW + 2000 })),
  ].join('\n');

  const entries = parseSessionLog(log);
  assert.equal(entries.length, 3);
  assert.equal(entries[0].inputTokens, 5000);
});

test('parseSessionLog: skips empty lines', () => {
  const log = [
    JSON.stringify(makeEntry({ timestamp: BASE_NOW })),
    '',
    JSON.stringify(makeEntry({ timestamp: BASE_NOW + 1000 })),
  ].join('\n');

  const entries = parseSessionLog(log);
  assert.equal(entries.length, 2);
});

test('parseSessionLog: skips malformed lines', () => {
  const log = [
    JSON.stringify(makeEntry({ timestamp: BASE_NOW })),
    'not-json',
    JSON.stringify(makeEntry({ timestamp: BASE_NOW + 1000 })),
  ].join('\n');

  const entries = parseSessionLog(log);
  assert.equal(entries.length, 2);
});

test('calculateWaste: empty entries returns zeros', () => {
  const result = calculateWaste([]);
  assert.equal(result.totalInputTokens, 0);
  assert.equal(result.wasteTokens, 0);
  assert.equal(result.pauseEvents.length, 0);
});

test('calculateWaste: single entry has no waste', () => {
  const entries = [makeEntry({ timestamp: BASE_NOW })];
  const result = calculateWaste(entries);
  assert.equal(result.totalInputTokens, 5000);
  assert.equal(result.wasteTokens, 0);
  assert.equal(result.pauseEvents.length, 0);
});

test('calculateWaste: rapid requests within TTL have no waste', () => {
  const entries = [
    makeEntry({ timestamp: BASE_NOW }),
    makeEntry({ timestamp: BASE_NOW + 60_000 }),   // 1分後
    makeEntry({ timestamp: BASE_NOW + 120_000 }),  // 2分後
    makeEntry({ timestamp: BASE_NOW + 180_000 }),  // 3分後
  ];
  const result = calculateWaste(entries);
  assert.equal(result.wasteTokens, 0);
  assert.equal(result.pauseEvents.length, 0);
});

test('calculateWaste: pause over TTL detects waste', () => {
  const entries = [
    makeEntry({ timestamp: BASE_NOW, inputTokens: 5000 }),
    makeEntry({ timestamp: BASE_NOW + TTL_5MIN + 10_000, inputTokens: 8000 }), // 5分10秒後
  ];
  const result = calculateWaste(entries, { ttlMs: TTL_5MIN });
  assert.equal(result.pauseEvents.length, 1);
  assert.equal(result.wasteTokens, 8000); // 2回目の全額が浪費
  assert.equal(result.pauseEvents[0].pauseMin, 5.2);
});

test('calculateWaste: multiple pause events accumulate waste', () => {
  const entries = [
    makeEntry({ timestamp: BASE_NOW, inputTokens: 5000 }),
    makeEntry({ timestamp: BASE_NOW + TTL_5MIN + 10_000, inputTokens: 3000 }), // 1回目のポーズ
    // 2回目のポーズ: 前回からさらにTTL超
    makeEntry({ timestamp: BASE_NOW + 2 * TTL_5MIN + 20_000, inputTokens: 4000 }),
  ];
  const result = calculateWaste(entries, { ttlMs: TTL_5MIN });
  assert.equal(result.pauseEvents.length, 2);
  assert.equal(result.wasteTokens, 3000 + 4000);
});

test('calculateWaste: mixed fast and slow requests', () => {
  const entries = [
    makeEntry({ timestamp: BASE_NOW, inputTokens: 5000 }),
    makeEntry({ timestamp: BASE_NOW + 60_000, inputTokens: 3000 }),    // 1分後: HIT
    makeEntry({ timestamp: BASE_NOW + 120_000, inputTokens: 2000 }),   // 2分後: HIT
    // 8分後: MISS（前回から6分超 → ポーズ）
    makeEntry({ timestamp: BASE_NOW + 8 * 60_000, inputTokens: 6000 }),
    // 9分後: HIT（前回から1分 → キャッシュ継続）
    makeEntry({ timestamp: BASE_NOW + 9 * 60_000, inputTokens: 4000, cachedInputTokens: 3600 }),
  ];
  const result = calculateWaste(entries, { ttlMs: TTL_5MIN });
  assert.equal(result.pauseEvents.length, 1);
  assert.equal(result.wasteTokens, 6000);
  assert(result.stats.cacheHitRate >= 40);
});

test('calculateWaste: sorts entries by timestamp', () => {
  const entries = [
    makeEntry({ timestamp: BASE_NOW + 120_000, inputTokens: 2000 }),
    makeEntry({ timestamp: BASE_NOW + 60_000, inputTokens: 3000 }),
    makeEntry({ timestamp: BASE_NOW, inputTokens: 5000 }),
  ];
  const result = calculateWaste(entries, { ttlMs: TTL_5MIN });
  assert.equal(result.pauseEvents.length, 0);
  assert.equal(result.totalInputTokens, 10000);
});

test('generateReport: includes key metrics', () => {
  const entries = [
    makeEntry({ timestamp: BASE_NOW, inputTokens: 5000 }),
    makeEntry({ timestamp: BASE_NOW + TTL_5MIN + 10_000, inputTokens: 3000, label: '遅延リクエスト' }),
  ];
  const result = calculateWaste(entries);
  const report = generateReport(result, { title: 'テストレポート', source: 'test-log.jsonl' });

  assert(report.includes('テストレポート'));
  assert(report.includes('test-log.jsonl'));
  assert(report.includes('8,000')); // 総入力トークン
  assert(report.includes('3,000')); // 浪費トークン
  assert(report.includes('1'));     // 長ポーズ回数
  assert(report.includes('キープアライブ導入'));
  assert(report.includes('改善提案'));
});

test('generateReport: no pause events shows success message', () => {
  const entries = [
    makeEntry({ timestamp: BASE_NOW }),
    makeEntry({ timestamp: BASE_NOW + 60_000 }),
  ];
  const result = calculateWaste(entries);
  const report = generateReport(result);
  assert(report.includes('長ポーズは検出されませんでした'));
  assert(!report.includes('キープアライブ導入'));
});

test('generateReport: with custom TTL', () => {
  const entries = [
    makeEntry({ timestamp: BASE_NOW, inputTokens: 5000 }),
    makeEntry({ timestamp: BASE_NOW + 120_000, inputTokens: 3000 }), // 2分後（通常TTL内だがカスタムTTLでは超過）
  ];
  const result = calculateWaste(entries, { ttlMs: 60_000 }); // 1分TTL
  assert.equal(result.pauseEvents.length, 1);
  assert.equal(result.wasteTokens, 3000);
});

test('stats.idealCostUsd reflects base price', () => {
  const entries = [
    makeEntry({ timestamp: BASE_NOW, inputTokens: 5000 }),
    makeEntry({ timestamp: BASE_NOW + 60_000, inputTokens: 3000, cachedInputTokens: 2700 }),
  ];
  const result = calculateWaste(entries);
  assert(result.stats.idealCostUsd > 0);
  assert(result.stats.actualCostUsd > 0);
});

test('stats.wasteRate is percentage', () => {
  const entries = [
    makeEntry({ timestamp: BASE_NOW, inputTokens: 1000 }),
    makeEntry({ timestamp: BASE_NOW + TTL_5MIN + 10_000, inputTokens: 1000 }),
  ];
  const result = calculateWaste(entries);
  assert.equal(result.stats.wasteRate, 50); // 2000中1000が浪費 = 50%
});

test('stats.totalPauseMinutes aggregates correctly', () => {
  const entries = [
    makeEntry({ timestamp: BASE_NOW, inputTokens: 1000 }),
    makeEntry({ timestamp: BASE_NOW + TTL_5MIN + 60_000, inputTokens: 1000 }),  // 6分
    makeEntry({ timestamp: BASE_NOW + 2 * TTL_5MIN + 120_000, inputTokens: 1000 }), // 12分
  ];
  const result = calculateWaste(entries);
  // 2回のポーズ: 6分 + 6分
  assert(result.stats.totalPauseMinutes >= 11 && result.stats.totalPauseMinutes <= 13);
});