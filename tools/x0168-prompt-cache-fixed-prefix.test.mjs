// tools/x0168-prompt-cache-fixed-prefix.test.mjs
// X-0168 プロンプトキャッシュ先頭固定 テスト

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzePrompt,
  findDynamicPatterns,
  computeStableRatio,
  estimateTokens,
  suggestRecomposition,
  estimateCacheSavings,
  validatePrefix,
  formatReport,
  parseArgs,
} from './x0168-prompt-cache-fixed-prefix.mjs';

// ========== analyzePrompt ==========

test('analyzePrompt: 空文字を渡すと空配列を返す', () => {
  assert.deepEqual(analyzePrompt(''), []);
  assert.deepEqual(analyzePrompt(null), []);
  assert.deepEqual(analyzePrompt(undefined), []);
});

test('analyzePrompt: 見出しの無い単一セクション', () => {
  const result = analyzePrompt('これはテストプロンプトです。');
  assert.equal(result.length, 1);
  assert.equal(result[0].title, '(先頭)');
  assert.ok(result[0].tokens > 0);
});

test('analyzePrompt: Markdown見出しで分割', () => {
  const text = '# 役割定義\nあなたはアシスタントです。\n## 制約\n簡潔に答えてください。';
  const result = analyzePrompt(text);
  assert.equal(result.length, 2);
  assert.equal(result[0].title, '役割定義');
  assert.equal(result[1].title, '制約');
});

test('analyzePrompt: 安定セクションの検出', () => {
  const text = '# 固定ルール\n常に日本語で回答してください。\n# 変数情報\n現在時刻: ${current_time}\nイベント日: 2026-12-17';
  const result = analyzePrompt(text);
  assert.equal(result.length, 2);
  assert.equal(result[0].isStable, true);
  assert.equal(result[1].isStable, false);
});

// ========== findDynamicPatterns ==========

test('findDynamicPatterns: テンプレート変数を検出', () => {
  const patterns = findDynamicPatterns('こんにちは ${user_name} さん');
  assert.ok(patterns.includes('templateVar'));
});

test('findDynamicPatterns: 日付パターンを検出', () => {
  const patterns = findDynamicPatterns('今日は 2026-12-17 です');
  assert.ok(patterns.includes('datePattern'));
});

test('findDynamicPatterns: 時刻パターンを検出', () => {
  const patterns = findDynamicPatterns('現在 14:30 です');
  assert.ok(patterns.includes('timePattern'));
});

test('findDynamicPatterns: ISO 8601 を検出', () => {
  const patterns = findDynamicPatterns('生成時刻: 2026-12-17T14:30:00.000Z');
  assert.ok(patterns.includes('dateTimeISO'));
});

test('findDynamicPatterns: new Date() を検出', () => {
  const patterns = findDynamicPatterns('const now = new Date();');
  assert.ok(patterns.includes('jsDateNew'));
});

test('findDynamicPatterns: 動的パターンが無いテキストは空配列', () => {
  const patterns = findDynamicPatterns('これは完全に固定されたテキストです。');
  assert.deepEqual(patterns, []);
});

test('findDynamicPatterns: 複数パターンの同時検出', () => {
  const patterns = findDynamicPatterns('${client} 様、2026-12-17 のイベント at 14:30');
  assert.ok(patterns.includes('templateVar'));
  assert.ok(patterns.includes('datePattern'));
  assert.ok(patterns.includes('timePattern'));
});

// ========== computeStableRatio ==========

test('computeStableRatio: 完全固定テキストは 1.0', () => {
  assert.equal(computeStableRatio('固定テキストのみ'), 1.0);
});

test('computeStableRatio: 空文字は 1.0', () => {
  assert.equal(computeStableRatio(''), 1.0);
});

test('computeStableRatio: テンプレート変数を含むと 1.0 未満', () => {
  const ratio = computeStableRatio('固定部分 ${variable} も固定');
  assert.ok(ratio < 1.0);
  assert.ok(ratio > 0.3);
});

test('computeStableRatio: 日付のみのテキスト', () => {
  const ratio = computeStableRatio('2026-12-17');
  assert.ok(ratio < 0.5);
});

// ========== estimateTokens ==========

test('estimateTokens: 空文字は 0', () => {
  assert.equal(estimateTokens(''), 0);
  assert.equal(estimateTokens(null), 0);
});

test('estimateTokens: 日本語テキストのトークン概算', () => {
  // "こんにちは世界" は8文字、8/3 = 2.67 → ceil 3
  assert.equal(estimateTokens('こんにちは世界'), 3);
});

test('estimateTokens: 英語テキストのトークン概算', () => {
  // 13文字 / 3 = 4.33 → ceil 5
  assert.equal(estimateTokens('Hello World!!!'), 5);
});

// ========== suggestRecomposition ==========

test('suggestRecomposition: 空のセクション', () => {
  const result = suggestRecomposition([]);
  assert.equal(result.prefix, '');
  assert.equal(result.suffix, '');
  assert.equal(result.prefixTokens, 0);
});

test('suggestRecomposition: 安定セクションのみ', () => {
  const sections = [
    { title: '固定', content: '固定テキスト', tokens: 5, isStable: true, dynamicPatterns: [], startLine: 1, stableRatio: 1.0 },
  ];
  const result = suggestRecomposition(sections);
  assert.equal(result.sections.stable.length, 1);
  assert.equal(result.sections.dynamic.length, 0);
  assert.ok(result.prefixTokens > 0);
  assert.equal(result.suffixTokens, 0);
});

test('suggestRecomposition: 安定+動的セクションの分割', () => {
  const sections = [
    { title: '固定ルール', content: '常に日本語で', tokens: 5, isStable: true, dynamicPatterns: [], startLine: 1, stableRatio: 1.0 },
    { title: '変数情報', content: '現在時刻: ${time}', tokens: 5, isStable: false, dynamicPatterns: ['templateVar'], startLine: 2, stableRatio: 0.5 },
  ];
  const result = suggestRecomposition(sections);
  assert.equal(result.sections.stable.length, 1);
  assert.equal(result.sections.dynamic.length, 1);
  assert.ok(result.prefix.includes('常に日本語'));
  assert.ok(result.suffix.includes('現在時刻'));
});

// ========== estimateCacheSavings ==========

test('estimateCacheSavings: ゼロトークンは節約0', () => {
  const result = estimateCacheSavings({ prefixTokens: 0, suffixTokens: 0 });
  assert.equal(result.savings, 0);
  assert.equal(result.savingsPercent, 0);
});

test('estimateCacheSavings: 固定prefixがある場合の節約', () => {
  // 7000 prefix + 800 suffix、20回呼び出し
  const result = estimateCacheSavings({ prefixTokens: 7000, suffixTokens: 800, numCalls: 20 });
  assert.ok(result.savings > 0);
  assert.ok(result.savingsPercent > 50);
  assert.ok(result.hitRate > 50);
  // withCache < withoutCache であるべき
  assert.ok(result.withCache < result.withoutCache);
});

test('estimateCacheSavings: 呼び出し回数が増えると節約率が向上', () => {
  const r1 = estimateCacheSavings({ prefixTokens: 5000, suffixTokens: 500, numCalls: 5 });
  const r2 = estimateCacheSavings({ prefixTokens: 5000, suffixTokens: 500, numCalls: 20 });
  assert.ok(r2.savingsPercent >= r1.savingsPercent);
});

test('estimateCacheSavings: 固定prefixが大きいほどヒット率が高い', () => {
  const r1 = estimateCacheSavings({ prefixTokens: 1000, suffixTokens: 9000, numCalls: 20 });
  const r2 = estimateCacheSavings({ prefixTokens: 9000, suffixTokens: 1000, numCalls: 20 });
  assert.ok(r2.hitRate >= r1.hitRate);
});

// ========== validatePrefix ==========

test('validatePrefix: 空文字は安定 (警告付き)', () => {
  const result = validatePrefix('');
  assert.equal(result.isStable, true);
  assert.ok(result.warnings.length > 0);
});

test('validatePrefix: 固定テキストは安定', () => {
  const result = validatePrefix('これは完全に固定されたブランドガイドラインです。');
  assert.equal(result.isStable, true);
  assert.equal(result.warnings.length, 0);
});

test('validatePrefix: テンプレート変数を含むprefixは不安定', () => {
  const result = validatePrefix('${client_name} 様向けブース提案');
  assert.equal(result.isStable, false);
  assert.ok(result.warnings.some((w) => w.includes('テンプレート変数')));
});

test('validatePrefix: 日付を含むprefixは不安定', () => {
  const result = validatePrefix('イベント日: 2026-12-17');
  assert.equal(result.isStable, false);
  assert.ok(result.warnings.some((w) => w.includes('日付')));
});

test('validatePrefix: new Date() を含むprefixは不安定', () => {
  const result = validatePrefix('const now = new Date();');
  assert.equal(result.isStable, false);
  assert.ok(result.warnings.some((w) => w.includes('new Date')));
});

// ========== formatReport ==========

test('formatReport: 空の結果でもエラーにならない', () => {
  const report = formatReport({});
  assert.ok(typeof report === 'string');
  assert.ok(report.includes('プロンプトキャッシュ構造分析'));
});

test('formatReport: 分析結果を含むレポート', () => {
  const report = formatReport({
    analysis: [{ title: '固定ルール', content: 'test', tokens: 100, isStable: true, dynamicPatterns: [], startLine: 1, stableRatio: 1.0 }],
    recomposition: {
      prefix: '固定ルール\ntest', suffix: '', prefixTokens: 100, suffixTokens: 0,
      sections: { stable: [{ title: '固定ルール', tokens: 100 }], dynamic: [] },
    },
    savings: { withCache: 100, withoutCache: 1000, savings: 900, savingsPercent: 90, hitRate: 90, details: { prefixTokens: 100, suffixTokens: 0, totalTokensPerCall: 100, numCalls: 20, outputTokens: 1000, cacheReadCalls: 19, freshInputPerCall: 0 } },
    validation: { isStable: true, warnings: [], stableRatio: 1.0 },
  });
  assert.ok(report.includes('固定ルール'));
  assert.ok(report.includes('90%'));
});

// ========== parseArgs ==========

test('parseArgs: デフォルト値', () => {
  const opts = parseArgs([]);
  assert.equal(opts.file, null);
  assert.equal(opts.json, false);
  assert.equal(opts.estimateOnly, false);
  assert.equal(opts.numCalls, 20);
  assert.equal(opts.help, false);
});

test('parseArgs: ファイルパスの解析', () => {
  const opts = parseArgs(['prompt.txt']);
  assert.equal(opts.file, 'prompt.txt');
});

test('parseArgs: フラグの解析', () => {
  const opts = parseArgs(['--json', '--estimate-only', '--num-calls', '10', 'prompt.txt']);
  assert.equal(opts.json, true);
  assert.equal(opts.estimateOnly, true);
  assert.equal(opts.numCalls, 10);
  assert.equal(opts.file, 'prompt.txt');
});

test('parseArgs: --help', () => {
  const opts = parseArgs(['--help']);
  assert.equal(opts.help, true);
});