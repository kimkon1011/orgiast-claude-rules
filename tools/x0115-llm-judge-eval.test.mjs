#!/usr/bin/env node
/**
 * x0115-llm-judge-eval.test.mjs — X-0115 LLM-as-a-Judge UAT評価ツールのテスト
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

import {
  loadUatQueries,
  scoreRelevance,
  scoreCompleteness,
  scoreCostAccuracy,
  scoreTokenEfficiency,
  scoreFireSafety,
  estimateProposalCost,
  detectFireRequirement,
  evaluateQuery,
  evaluateAll,
  aggregateScores,
  detectRegression,
  generalizationTest,
  generateReport,
  saveBaseline,
  loadBaseline,
  saveReport,
} from './x0115-llm-judge-eval.mjs';
import { loadCatalog } from './x0115-catalog-token-compare.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const TOOL = path.join(__dirname, 'x0115-llm-judge-eval.mjs');

function runTool(...args) {
  const nodeExe = process.argv[0] || 'node';
  return execFileSync(nodeExe, [TOOL, ...args], { encoding: 'utf8' });
}

// ── Setup ──
const catalog = loadCatalog();
const uat = loadUatQueries();

// ───────────────────────────────────────────────────────────────
// 1. UATクエリ読み込み
// ───────────────────────────────────────────────────────────────
assert.ok(uat.meta, 'meta がある');
assert.ok(Array.isArray(uat.training), 'training が配列');
assert.ok(Array.isArray(uat.test), 'test が配列');
assert.ok(uat.training.length >= 6, `training クエリ数 ${uat.training.length}（>=6）`);
assert.ok(uat.test.length >= 3, `test クエリ数 ${uat.test.length}（>=3）`);
console.log(
  `[PASS] loadUatQueries: training=${uat.training.length}, test=${uat.test.length}`
);

// ───────────────────────────────────────────────────────────────
// 2. スコア関数
// ───────────────────────────────────────────────────────────────
// 2a. scoreRelevance
assert.equal(scoreRelevance([{ id: 'panel' }, { id: 'lighting' }], ['panel', 'lighting']), 1.0, '完全一致');
assert.equal(scoreRelevance([{ id: 'panel' }], ['panel', 'lighting']), 0.5, '半分一致');
assert.equal(scoreRelevance([{ id: 'floor' }], ['panel', 'lighting']), 0.0, '不一致');
assert.equal(scoreRelevance([], ['panel']), 0.0, '空選択');
assert.equal(scoreRelevance([{ id: 'panel' }], []), 1.0, '期待空は満点');
// 文字列配列でも動作
assert.equal(scoreRelevance(['panel', 'lighting'], ['panel', 'lighting']), 1.0, '文字列配列で完全一致');
console.log('[PASS] scoreRelevance');

// 2b. scoreCompleteness
assert.equal(scoreCompleteness(10, 5), 1.0, '期待以上');
assert.equal(scoreCompleteness(5, 10), 0.5, '期待の半分');
assert.equal(scoreCompleteness(0, 10), 0.0, '0品目');
assert.equal(scoreCompleteness(5, 0), 1.0, '期待0は満点');
assert.equal(scoreCompleteness(5, undefined), 1.0, '期待なしは満点');
console.log('[PASS] scoreCompleteness');

// 2c. scoreCostAccuracy
assert.equal(scoreCostAccuracy(100000, 100000), 1.0, '予算ピッタリ');
assert.equal(scoreCostAccuracy(80000, 100000), 1.0, '予算内');
assert.ok(Math.abs(scoreCostAccuracy(150000, 100000) - 100000 / 150000) < 0.001, '超過');
assert.equal(scoreCostAccuracy(200000, 100000), 0.5, '2倍超過で0.5');
assert.ok(Math.abs(scoreCostAccuracy(300000, 100000) - 100000 / 300000) < 0.001, '3倍超過で1/3（線形減衰）');
assert.equal(scoreCostAccuracy(100000, 0), 1.0, '予算0は満点（制約なし扱い）');
assert.equal(scoreCostAccuracy(100000, null), 1.0, '予算nullは満点');
console.log('[PASS] scoreCostAccuracy');

// 2d. scoreTokenEfficiency
assert.ok(scoreTokenEfficiency(1000, 500) > scoreTokenEfficiency(1000, 900), '削減率高いほど高スコア');
assert.ok(scoreTokenEfficiency(1000, 200) >= 0.9, '80%削減で高スコア');
assert.ok(scoreTokenEfficiency(0, 0) >= 0, 'ゼロ除算対応');
console.log('[PASS] scoreTokenEfficiency');

// 2e. scoreFireSafety
assert.equal(scoreFireSafety([{ fire_rated: true }, { fire_rated: true }], true), 1.0, '全品目防炎');
assert.equal(scoreFireSafety([{ fire_rated: false }], true), 0.0, '非防炎品目');
assert.equal(scoreFireSafety([], true), 0.5, '該当品目なしは中間');
assert.equal(scoreFireSafety([{ fire_rated: true }], false), 1.0, '消防不要なら満点');
console.log('[PASS] scoreFireSafety');

// 2f. detectFireRequirement
assert.equal(detectFireRequirement('防炎素材使用'), true, '防炎あり');
assert.equal(detectFireRequirement('消防法対応'), true, '消防あり');
assert.equal(detectFireRequirement('通常ブース'), false, '消防なし');
console.log('[PASS] detectFireRequirement');

// ───────────────────────────────────────────────────────────────
// 3. クエリ評価
// ───────────────────────────────────────────────────────────────
const firstQuery = uat.training[0];
const evalResult = evaluateQuery(catalog, firstQuery);

assert.ok(evalResult.queryId, 'queryId がある');
assert.ok(evalResult.scores, 'scores がある');
assert.ok(evalResult.scores.overall > 0, '総合スコア > 0');
assert.ok(evalResult.scores.overall <= 1, '総合スコア <= 1');
assert.ok(evalResult.metrics.fullTokens > 0, 'fullTokens > 0');
assert.ok(evalResult.metrics.selectedTokens > 0, 'selectedTokens > 0');
assert.ok(
  evalResult.metrics.selectedTokens < evalResult.metrics.fullTokens,
  'selectedTokens < fullTokens'
);
assert.ok(evalResult.metrics.tokenReduction > 0, 'tokenReduction > 0%');
assert.ok(evalResult.metrics.selectedItemCount > 0, '選択品目数 > 0');
assert.ok(Array.isArray(evalResult.selectedCategories), 'selectedCategories が配列');
console.log(
  `[PASS] evaluateQuery: ${evalResult.queryId} overall=${evalResult.scores.overall.toFixed(4)} ` +
  `tokens=${evalResult.metrics.selectedTokens}/${evalResult.metrics.fullTokens} ` +
  `(${evalResult.metrics.tokenReduction}%削減)`
);

// 消防必須クエリでの評価
const fireQuery = uat.training.find((q) => q.expected?.fire_rated);
if (fireQuery) {
  const fireResult = evaluateQuery(catalog, fireQuery);
  assert.ok(fireResult.scores.fire_safety.value >= 0, '消防スコア >= 0');
  console.log(
    `[PASS] evaluateQuery (fire): ${fireQuery.id} fire_safety=${fireResult.scores.fire_safety.value.toFixed(4)}`
  );
}

// ───────────────────────────────────────────────────────────────
// 4. バッチ評価
// ───────────────────────────────────────────────────────────────
const trainingResults = evaluateAll(catalog, uat.training);
assert.equal(trainingResults.length, uat.training.length, 'training 結果数一致');
const testResults = evaluateAll(catalog, uat.test);
assert.equal(testResults.length, uat.test.length, 'test 結果数一致');
console.log(`[PASS] evaluateAll: training=${trainingResults.length}, test=${testResults.length}`);

// ───────────────────────────────────────────────────────────────
// 5. 集計
// ───────────────────────────────────────────────────────────────
const agg = aggregateScores(trainingResults);
assert.ok(agg, 'aggregate がある');
assert.equal(agg.count, trainingResults.length, '集計件数一致');
assert.ok(agg.overall.avg > 0, '平均総合スコア > 0');
assert.ok(agg.overall.min <= agg.overall.avg, '最小 <= 平均');
assert.ok(agg.overall.max >= agg.overall.avg, '最大 >= 平均');
assert.ok(agg.avgTokenReduction > 0, '平均トークン削減率 > 0');
console.log(
  `[PASS] aggregateScores: avg_overall=${agg.overall.avg.toFixed(4)}, ` +
  `avg_reduction=${agg.avgTokenReduction}%`
);

// ───────────────────────────────────────────────────────────────
// 6. 回帰検出
// ───────────────────────────────────────────────────────────────
const regression = detectRegression(trainingResults, trainingResults); // 同一データで回帰なし
assert.ok(regression, 'regression がある');
assert.equal(regression.regressions.length, 0, '同一データで回帰なし');
assert.equal(regression.improvements.length, 0, '同一データで改善なし');
console.log('[PASS] detectRegression: 同一データで回帰なし');

// 人為的にスコアを下げたデータで回帰検出
const degradedResults = trainingResults.map((r) => ({
  ...r,
  scores: { ...r.scores, overall: r.scores.overall - 0.1 },
}));
const degradedRegression = detectRegression(degradedResults, trainingResults);
assert.ok(degradedRegression.regressions.length > 0, '低下データで回帰検出');
console.log(`[PASS] detectRegression: 低下データで ${degradedRegression.regressions.length} 件の回帰検出`);

// ───────────────────────────────────────────────────────────────
// 7. 汎化テスト
// ───────────────────────────────────────────────────────────────
const gen = generalizationTest(trainingResults, testResults);
assert.ok(gen, 'generalization がある');
assert.ok(gen.training.count > 0, 'training カウント');
assert.ok(gen.test.count > 0, 'test カウント');
assert.ok(typeof gen.gap === 'number', 'gap が数値');
assert.ok(gen.verdict, 'verdict がある');
console.log(
  `[PASS] generalizationTest: gap=${gen.gap.toFixed(4)}, verdict="${gen.verdict.slice(0, 40)}..."`
);

// ───────────────────────────────────────────────────────────────
// 8. レポート生成
// ───────────────────────────────────────────────────────────────
const allResults = [...trainingResults, ...testResults];
const report = generateReport(allResults, false, null, gen);
assert.ok(report.includes('X-0115'), 'タイトルを含む');
assert.ok(report.includes('総合スコア'), '総合スコアセクション');
assert.ok(report.includes('個別クエリ評価'), '個別クエリセクション');
assert.ok(report.includes('汎化テスト'), '汎化テストセクション');
assert.ok(report.includes('トークン削減詳細'), 'トークン削減詳細');
assert.ok(report.includes('考察'), '考察');
assert.ok(report.includes(gen.verdict), '判定を含む');
console.log('[PASS] generateReport');

// 回帰ありのレポート
const reg = detectRegression(trainingResults, trainingResults);
const reportWithReg = generateReport(trainingResults, true, reg, gen);
assert.ok(reportWithReg.includes('回帰'), '回帰セクションを含む');
assert.ok(reportWithReg.includes('✅'), '回帰なしのマークを含む');
console.log('[PASS] generateReport (with regression)');

// ───────────────────────────────────────────────────────────────
// 9. ベースライン保存・読み込み
// ───────────────────────────────────────────────────────────────
const saved = saveBaseline(trainingResults);
assert.ok(fs.existsSync(saved), 'ベースラインファイルが存在');
const loaded = loadBaseline();
assert.ok(loaded, 'ベースライン読み込み成功');
assert.equal(loaded.length, trainingResults.length, '読み込み件数一致');
console.log(`[PASS] saveBaseline/loadBaseline: ${loaded.length} 件`);

// ───────────────────────────────────────────────────────────────
// 10. レポート保存
// ───────────────────────────────────────────────────────────────
const reportPath = saveReport(report);
assert.ok(fs.existsSync(reportPath), 'レポートファイルが存在');
console.log(`[PASS] saveReport: ${reportPath}`);

// ───────────────────────────────────────────────────────────────
// 11. CLI: --help
// ───────────────────────────────────────────────────────────────
const help = runTool('--help');
assert.ok(help.includes('--eval'));
assert.ok(help.includes('--baseline'));
assert.ok(help.includes('--regression'));
assert.ok(help.includes('--generalization'));
assert.ok(help.includes('--full'));
assert.ok(help.includes('--report'));
console.log('[PASS] --help');

// ───────────────────────────────────────────────────────────────
// 12. CLI: 引数なし → exit 2
// ───────────────────────────────────────────────────────────────
try {
  runTool();
  assert.fail('引数なしがエラーにならなかった');
} catch (e) {
  assert.equal(e.status, 2);
}
console.log('[PASS] 引数なし → exit 2');

// ───────────────────────────────────────────────────────────────
// 13. CLI: --eval
// ───────────────────────────────────────────────────────────────
const evalOut = runTool('--eval');
const evalParsed = JSON.parse(evalOut);
assert.ok(evalParsed.results, 'results がある');
assert.ok(evalParsed.aggregate, 'aggregate がある');
assert.ok(
  evalParsed.results.length === uat.training.length + uat.test.length,
  '全件評価'
);
console.log('[PASS] --eval');

// ───────────────────────────────────────────────────────────────
// 14. CLI: --baseline
// ───────────────────────────────────────────────────────────────
const baseOut = runTool('--baseline');
assert.ok(baseOut.includes('ベースライン保存'));
console.log('[PASS] --baseline');

// ───────────────────────────────────────────────────────────────
// 15. CLI: --regression（baseline直後なので回帰なし）
// ───────────────────────────────────────────────────────────────
const regOut = runTool('--regression');
const regParsed = JSON.parse(regOut);
assert.ok(Array.isArray(regParsed.regressions));
assert.ok(Array.isArray(regParsed.improvements));
console.log('[PASS] --regression');

// ───────────────────────────────────────────────────────────────
// 16. CLI: --generalization
// ───────────────────────────────────────────────────────────────
const genOut = runTool('--generalization');
const genParsed = JSON.parse(genOut);
assert.ok(genParsed.training, 'training 集計');
assert.ok(genParsed.test, 'test 集計');
assert.ok(genParsed.verdict, 'verdict');
console.log(`[PASS] --generalization: gap=${genParsed.gap.toFixed(4)}`);

// ───────────────────────────────────────────────────────────────
// 17. CLI: --report
// ───────────────────────────────────────────────────────────────
const reportOut = runTool('--report');
assert.ok(reportOut.includes('X-0115'));
assert.ok(reportOut.includes('レポート保存'));
console.log('[PASS] --report');

// ───────────────────────────────────────────────────────────────
// 18. CLI: --full（全行程）
// ───────────────────────────────────────────────────────────────
const fullOut = runTool('--full');
assert.ok(fullOut.includes('ベースライン保存'));
assert.ok(fullOut.includes('レポート保存'));
assert.ok(fullOut.includes('X-0115'));
console.log('[PASS] --full');

console.log('\n✅ 全てのテストが通りました');
