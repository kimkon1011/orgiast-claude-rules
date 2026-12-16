import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import {
  BOOTH_STANDARD_GUIDELINES,
  SAMPLE_EVENTS,
  assembleBoothPrompt,
  runBenchmark,
  validatePromptPlacement,
} from './x0098-shared-prefix-benchmark.mjs';

test('標準ガイドラインは全リクエストの固定先頭、顧客情報は末尾に置く', () => {
  const requests = SAMPLE_EVENTS.map((event) => assembleBoothPrompt(event));
  const validation = validatePromptPlacement(requests);
  assert.equal(validation.valid, true);
  assert.equal(validation.prefixHashes.length, 1);
  for (const request of requests) {
    assert.ok(request.prompt.startsWith(BOOTH_STANDARD_GUIDELINES));
    assert.ok(request.prompt.endsWith(request.dynamicTail));
    assert.ok(!BOOTH_STANDARD_GUIDELINES.includes(request.dynamicTail));
  }
});

test('キャッシュONはOFFより入力トークンを減らしAPIを呼ばない', () => {
  const result = runBenchmark({ repetitions: 4, cachedReadRate: 0.1 });
  assert.equal(result.mode, 'offline-simulation');
  assert.equal(result.requests, 20);
  assert.equal(result.actualApiCalls, 0);
  assert.ok(result.cacheOnInputTokens < result.cacheOffInputTokens);
  assert.ok(result.savedInputTokens > 0);
  assert.ok(result.savingRate > 0.5);
});

test('CLIはJSONで再現可能なON/OFF結果を返す', () => {
  const stdout = execFileSync(process.execPath, ['tools/x0098-shared-prefix-benchmark.mjs', '--json'], { encoding: 'utf8' });
  const result = JSON.parse(stdout);
  assert.equal(result.actualApiCalls, 0);
  assert.ok(result.prefixHash.length === 64);
  assert.ok(result.cacheOffInputTokens > result.cacheOnInputTokens);
});

test('不正なベンチマーク条件を拒否する', () => {
  assert.throws(() => runBenchmark({ repetitions: 0 }), /positive integer/);
  assert.throws(() => runBenchmark({ cachedReadRate: 1.1 }), /between 0 and 1/);
});

