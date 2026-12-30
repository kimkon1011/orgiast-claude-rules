import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { parseSessionLog, analyzeGaps, analyzeSession, formatReport } from './cache-cliff-audit.mjs';

function makeSessionLog(entries) {
  const lines = [];
  // 先頭にセッション情報
  lines.push(JSON.stringify({ type: 'ai-title', aiTitle: 'テストセッション', sessionId: 'test-session-001' }));
  lines.push(JSON.stringify({ type: 'session-owner', accountUuid: 'test' }));
  for (const entry of entries) {
    lines.push(JSON.stringify(entry));
  }
  return lines.join('\n');
}

function makeAssistantEntry(timestamp, cacheCreated = 0, cacheRead = 0, inputTokens = 100, outputTokens = 50) {
  return {
    type: 'assistant',
    timestamp,
    sessionId: 'test-session-001',
    requestId: `req-${timestamp}`,
    message: {
      usage: {
        input_tokens: inputTokens,
        cache_creation_input_tokens: cacheCreated,
        cache_read_input_tokens: cacheRead,
        output_tokens: outputTokens,
        cache_creation: {
          ephemeral_5m_input_tokens: 0,
          ephemeral_1h_input_tokens: cacheCreated,
        },
      },
    },
  };
}

test('parseSessionLog - empty file', () => {
  const tmpFile = path.join(tmpdir(), 'cache-cliff-test-empty.jsonl');
  fs.writeFileSync(tmpFile, '');
  const result = parseSessionLog(tmpFile);
  assert.equal(result.length, 0);
  fs.unlinkSync(tmpFile);
});

test('parseSessionLog - extracts assistant entries with usage', () => {
  const log = makeSessionLog([
    makeAssistantEntry('2026-12-01T00:00:00Z', 1000, 500),
    makeAssistantEntry('2026-12-01T00:05:00Z', 2000, 1000),
    { type: 'user', timestamp: '2026-12-01T00:01:00Z', message: 'hello' }, // スキップされる
    makeAssistantEntry('2026-12-01T00:10:00Z', 500, 2000), // cache hit
  ]);
  const tmpFile = path.join(tmpdir(), 'cache-cliff-test-parse.jsonl');
  fs.writeFileSync(tmpFile, log);
  const entries = parseSessionLog(tmpFile);
  assert.equal(entries.length, 3);
  assert.equal(entries[0].usage.cache_creation_input_tokens, 1000);
  assert.equal(entries[2].usage.cache_read_input_tokens, 2000);
  fs.unlinkSync(tmpFile);
});

test('analyzeGaps - single entry returns zero gaps', () => {
  const entries = [{ timestamp: 1000, usage: {} }];
  const result = analyzeGaps(entries);
  assert.equal(result.totalResponses, 1);
  assert.equal(result.gaps.length, 0);
  assert.equal(result.categories.under5min, 0);
});

test('analyzeGaps - classifies gaps correctly', () => {
  const base = new Date('2026-12-01T00:00:00Z').getTime();
  const entries = [
    { timestamp: base, usage: {} },
    { timestamp: base + 1 * 60000, usage: { cache_creation_input_tokens: 0, cache_read_input_tokens: 100 } },   // 1分 → under5min
    { timestamp: base + 10 * 60000, usage: { cache_creation_input_tokens: 1000, cache_read_input_tokens: 0 } }, // 9分 → 5to30min
    { timestamp: base + 45 * 60000, usage: { cache_creation_input_tokens: 2000, cache_read_input_tokens: 500 } }, // 35分 → 30to60min
    { timestamp: base + 120 * 60000, usage: { cache_creation_input_tokens: 5000, cache_read_input_tokens: 0 } }, // 75分 → over60min
  ];
  const result = analyzeGaps(entries);
  assert.equal(result.totalResponses, 5);
  assert.equal(result.gaps.length, 4);
  assert.equal(result.categories.under5min, 1);
  assert.equal(result.categories['5to30min'], 1);
  assert.equal(result.categories['30to60min'], 1);
  assert.equal(result.categories.over60min, 1);
});

test('analyzeGaps - detects rewrites (cache miss)', () => {
  const base = new Date('2026-12-01T00:00:00Z').getTime();
  const entries = [
    { timestamp: base, usage: {} },
    // cache miss: created > read
    { timestamp: base + 60000, usage: { cache_creation_input_tokens: 50000, cache_read_input_tokens: 100 } },
    // cache hit: read >= created
    { timestamp: base + 120000, usage: { cache_creation_input_tokens: 100, cache_read_input_tokens: 50000 } },
    // another miss
    { timestamp: base + 180000, usage: { cache_creation_input_tokens: 60000, cache_read_input_tokens: 0 } },
  ];
  const result = analyzeGaps(entries);
  assert.equal(result.rewrites, 2);
  assert.equal(result.rewritesByCategory.under5min, 2);
  assert.equal(result.rewritesByCategory['5to30min'], 0);
});

test('analyzeGaps - all gaps over 60min are rewrites (cache cliff)', () => {
  const base = new Date('2026-12-01T00:00:00Z').getTime();
  const entries = [];
  for (let i = 0; i < 5; i++) {
    entries.push({
      timestamp: base + i * 61 * 60000, // 61分間隔
      usage: { cache_creation_input_tokens: 50000, cache_read_input_tokens: 0 },
    });
  }
  const result = analyzeGaps(entries);
  assert.equal(result.categories.over60min, 4);
  assert.equal(result.rewritesByCategory.over60min, 4);
  assert.equal(result.rewrites, 4);
});

test('analyzeSession - returns session info and cliff gaps', () => {
  const log = makeSessionLog([
    makeAssistantEntry('2026-12-01T00:00:00Z', 1000, 0),
    makeAssistantEntry('2026-12-01T02:00:00Z', 50000, 100), // 2h gap = cliff
  ]);
  const tmpFile = path.join(tmpdir(), 'cache-cliff-test-session.jsonl');
  fs.writeFileSync(tmpFile, log);
  const result = analyzeSession(tmpFile);
  assert.equal(result.title, 'テストセッション');
  assert.equal(result.sessionId, 'test-session-001');
  assert.equal(result.cliffGaps.length, 1);
  assert.equal(result.cliffGaps[0].gapMinutes, 120);
  assert.equal(result.cliffGaps[0].isRewrite, true);
  fs.unlinkSync(tmpFile);
});

test('formatReport - no cliffs', () => {
  const results = [{
    file: '/tmp/test.jsonl',
    sessionId: 's1',
    title: 'テスト',
    totalResponses: 2,
    gaps: [],
    categories: { under5min: 1, '5to30min': 0, '30to60min': 0, over60min: 0 },
    rewrites: 0,
    rewritesByCategory: { under5min: 0, '5to30min': 0, '30to60min': 0, over60min: 0 },
    cliffGaps: [],
  }];
  const report = formatReport(results, 60);
  assert(report.includes('キャッシュ崖: なし'));
  assert(report.includes('解析セッション数: 1'));
});

test('formatReport - with cliffs', () => {
  const results = [{
    file: '/tmp/test.jsonl',
    sessionId: 's1',
    title: '崖セッション',
    totalResponses: 5,
    gaps: [],
    categories: { under5min: 2, '5to30min': 0, '30to60min': 0, over60min: 2 },
    rewrites: 2,
    rewritesByCategory: { under5min: 0, '5to30min': 0, '30to60min': 0, over60min: 2 },
    cliffGaps: [
      { gapMinutes: 120, category: 'over60min', prevTimestamp: 'T1', currTimestamp: 'T2', cacheCreated: 50000, cacheRead: 100, isRewrite: true },
    ],
  }];
  const report = formatReport(results, 60);
  assert(report.includes('キャッシュ崖'));
  assert(report.includes('崖セッション'));
  assert(report.includes('120分間隔'));
});