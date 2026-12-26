import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractFunction,
  extractFunctionWithSignature,
  analyzeTimings,
  testCorrectness,
  generateDiff,
  createOptimizedCountKeywords,
  createOptimizedScoreFromHits,
} from './ai-code-optimization-proof.mjs';

describe('ai-code-optimization-proof', () => {
  describe('extractFunction', () => {
    it('should extract a regular function from source', () => {
      const source = `
function countKeywords(text, keywords) {
  const lower = text.toLowerCase();
  return keywords.filter((kw) => lower.includes(kw.toLowerCase())).length;
}
`;
      const result = extractFunction(source, 'countKeywords');
      assert.ok(result, 'function should be extracted');
      assert.ok(result.full.includes('countKeywords'), 'full match should contain function name');
      assert.ok(result.body.includes('toLowerCase'), 'body should contain function logic');
    });

    it('should extract a TypeScript function', () => {
      const source = `
function countKeywords(text: string, keywords: string[]): number {
  const lower = text.toLowerCase();
  return keywords.filter((kw) => lower.includes(kw.toLowerCase())).length;
}
`;
      const result = extractFunction(source, 'countKeywords');
      assert.ok(result, 'TypeScript function should be extracted');
    });

    it('should return null for non-existent function', () => {
      const result = extractFunction('const a = 1;', 'nonExistent');
      assert.equal(result, null);
    });
  });

  describe('extractFunctionWithSignature', () => {
    it('should extract function with signature', () => {
      const source = `
function countKeywords(text: string, keywords: string[]): number {
  const lower = text.toLowerCase();
  return keywords.filter((kw) => lower.includes(kw.toLowerCase())).length;
}
`;
      const result = extractFunctionWithSignature(source, 'countKeywords');
      assert.ok(result, 'function with signature should be extracted');
      assert.ok(result.full.includes('function countKeywords'), 'full match should include signature');
      assert.ok(result.body, 'body should be present');
    });
  });

  describe('createOptimizedCountKeywords', () => {
    it('should produce a valid function that matches original behavior', () => {
      const original = `function countKeywords(text, keywords) {
  const lower = text.toLowerCase();
  return keywords.filter((kw) => lower.includes(kw.toLowerCase())).length;
}`;
      const optimized = createOptimizedCountKeywords();

      const testCases = [
        { text: 'hello world test', keywords: ['hello', 'missing'] },
        { text: '', keywords: ['a', 'b'] },
        { text: 'ALL CAPS TEXT', keywords: ['all', 'caps'] },
      ];

      for (const tc of testCases) {
        const origFn = new Function('text', 'keywords', `return (${original})(text, keywords)`);
        const optFn = new Function('text', 'keywords', `return (${optimized})(text, keywords)`);
        assert.equal(
          optFn(tc.text, tc.keywords),
          origFn(tc.text, tc.keywords),
          `Mismatch for text="${tc.text}", keywords=${JSON.stringify(tc.keywords)}`
        );
      }
    });
  });

  describe('createOptimizedScoreFromHits', () => {
    it('should match original behavior for all inputs', () => {
      const original = `function scoreFromHits(hits) {
  if (hits === 0) return 2;
  if (hits === 1) return 5;
  if (hits === 2) return 7;
  if (hits === 3) return 9;
  return 10;
}`;
      const optimized = createOptimizedScoreFromHits();

      for (let hits = 0; hits <= 5; hits++) {
        const origFn = new Function('hits', `return (${original})(hits)`);
        const optFn = new Function('hits', `return (${optimized})(hits)`);
        assert.equal(
          optFn(hits),
          origFn(hits),
          `Mismatch for hits=${hits}`
        );
      }
    });
  });

  describe('analyzeTimings', () => {
    it('should compute correct statistics', () => {
      const timings = [100, 200, 300, 400, 500];
      const result = analyzeTimings(timings);
      assert.equal(result.min, 100);
      assert.equal(result.max, 500);
      assert.equal(result.avg, 300);
      assert.equal(result.median, 300);
      assert.equal(result.p95, 500);
      assert.equal(result.samples, 5);
    });

    it('should handle single sample', () => {
      const result = analyzeTimings([42]);
      assert.equal(result.min, 42);
      assert.equal(result.max, 42);
      assert.equal(result.avg, 42);
    });

    it('should handle even number of samples', () => {
      const timings = [10, 20, 30, 40];
      const result = analyzeTimings(timings);
      assert.equal(result.median, 25);
      assert.equal(result.min, 10);
      assert.equal(result.max, 40);
    });
  });

  describe('testCorrectness', () => {
    it('should detect matching implementations', () => {
      const original = `function fn(text, keywords) { return 1; }`;
      const optimized = `function fn(text, keywords) { return 1; }`;
      const testCases = [
        { label: 'test1', text: 'hello', keywords: ['a'] },
      ];

      const results = testCorrectness(original, optimized, 'fn', testCases);
      assert.equal(results.length, 1);
      assert.ok(results[0].match);
    });

    it('should detect mismatching implementations', () => {
      const original = `function fn(text, keywords) { return 1; }`;
      const optimized = `function fn(text, keywords) { return 2; }`;
      const testCases = [
        { label: 'test1', text: 'hello', keywords: ['a'] },
      ];

      const results = testCorrectness(original, optimized, 'fn', testCases);
      assert.equal(results.length, 1);
      assert.equal(results[0].match, false);
    });
  });

  describe('generateDiff', () => {
    it('should generate diff between original and optimized', () => {
      const original = 'function a() { return 1; }';
      const optimized = 'function a() { return 2; }';
      const diff = generateDiff(original, optimized, 'testFn');

      assert.ok(diff.includes('--- original: testFn'));
      assert.ok(diff.includes('+++ optimized: testFn'));
      assert.ok(diff.includes('-function a() { return 1; }'));
      assert.ok(diff.includes('+function a() { return 2; }'));
    });
  });
});