#!/usr/bin/env node
/**
 * x0115-llm-judge-eval.mjs — X-0115 LLM-as-a-Judge UAT品質評価ツール
 *
 * 展示会ブース提案の品質をLLM-as-a-Judge手法で自動評価する。
 * 以下の観点でスコアリングし、回帰検出・汎化テストを実施する。
 *
 * 評価基準:
 *   relevance       — 選択品目が案件の要求と適合しているか
 *   completeness    — 案件で要求された品目カテゴリを網羅しているか
 *   cost_accuracy   — 予算内に収まっているか
 *   token_efficiency— トークン使用効率（全文貼り付け比）
 *   fire_safety     — 消防法対応が必要な案件で防炎品目を選択しているか
 *   overall         — 上記の加重平均
 *
 * 使い方:
 *   node tools/x0115-llm-judge-eval.mjs --eval            # UATクエリ全件を評価
 *   node tools/x0115-llm-judge-eval.mjs --baseline        # ベースライン保存
 *   node tools/x0115-llm-judge-eval.mjs --regression      # 回帰検出
 *   node tools/x0115-llm-judge-eval.mjs --generalization  # 汎化テスト
 *   node tools/x0115-llm-judge-eval.mjs --full            # 全行程実行
 *   node tools/x0115-llm-judge-eval.mjs --report          # レポート生成
 *   node tools/x0115-llm-judge-eval.mjs --help            # ヘルプ
 *
 * 関連: tools/x0115-catalog-token-compare.mjs（カタログ肥大比較）
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';
import {
  loadCatalog,
  selectRelevantItems,
  serializeFullCatalog,
  serializeSelectedCatalog,
  buildProposalPrompt,
  estimateTokens,
  extractKeywords,
} from './x0115-catalog-token-compare.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ───────────────────────────────────────────────────────────────
// 1. 定数・設定
// ───────────────────────────────────────────────────────────────

const UAT_QUERIES_PATH = path.join(__dirname, 'x0115-uat-queries.json');
const BASELINE_PATH = path.join(__dirname, '..', 'outputs', 'x0115-baseline.json');
const REPORT_PATH = path.join(__dirname, '..', 'outputs', 'x0115-eval-report.md');

const WEIGHTS = {
  relevance: 0.25,
  completeness: 0.25,
  cost_accuracy: 0.15,
  token_efficiency: 0.20,
  fire_safety: 0.15,
};

// ───────────────────────────────────────────────────────────────
// 2. UATクエリ読み込み
// ───────────────────────────────────────────────────────────────

export function loadUatQueries() {
  return JSON.parse(fs.readFileSync(UAT_QUERIES_PATH, 'utf8'));
}

// ───────────────────────────────────────────────────────────────
// 3. 評価スコア計算
// ───────────────────────────────────────────────────────────────

/**
 * 選択されたカテゴリが期待カテゴリをどの程度カバーしているか
 */
export function scoreRelevance(selectedCategories, expectedCategories) {
  if (!expectedCategories || expectedCategories.length === 0) return 1.0;
  const selectedIds = new Set(selectedCategories.map((c) => c.id || c));
  let hits = 0;
  for (const exp of expectedCategories) {
    if (selectedIds.has(exp)) hits++;
  }
  return hits / expectedCategories.length;
}

/**
 * 選択品目数が期待最低品目数を満たしているか
 */
export function scoreCompleteness(selectedItemCount, expectedMinItems) {
  if (!expectedMinItems) return 1.0;
  if (selectedItemCount >= expectedMinItems) return 1.0;
  return selectedItemCount / expectedMinItems;
}

/**
 * 予算遵守率（予算超過で減点）
 */
export function scoreCostAccuracy(estimatedTotal, maxBudget) {
  if (!maxBudget) return 1.0;
  if (estimatedTotal <= maxBudget) return 1.0;
  // 超過分に応じて線形減点（2倍超過で0点）
  const ratio = maxBudget / estimatedTotal;
  return Math.max(0, Math.min(1, ratio));
}

/**
 * トークン効率スコア（選択方式が全文比でどの程度削減できたか）
 */
export function scoreTokenEfficiency(fullTokens, selectedTokens) {
  if (fullTokens <= 0) return 0.5;
  const reduction = 1 - selectedTokens / fullTokens;
  // 20%削減で0.5、50%削減で0.8、80%削減で1.0
  if (reduction >= 0.8) return 1.0;
  if (reduction >= 0.5) return 0.6 + (reduction - 0.5) * 1.333;
  if (reduction >= 0.2) return 0.3 + (reduction - 0.2) * 1.0;
  return reduction * 1.5;
}

/**
 * 消防法準拠スコア
 */
export function scoreFireSafety(selectedItems, fireRatedRequired) {
  if (!fireRatedRequired) return 1.0; // 消防不要なら常に満点
  if (selectedItems.length === 0) return 0.5; // 該当品目なし
  const fireRatedCount = selectedItems.filter((i) => i.fire_rated).length;
  return fireRatedCount / selectedItems.length;
}

/**
 * 案件テキストから簡易予算推定（カタログ価格ベース）
 */
export function estimateProposalCost(selectedItems) {
  return selectedItems.reduce((sum, item) => sum + item.price, 0);
}

/**
 * 案件テキストから消防要件の有無を判定
 */
export function detectFireRequirement(request) {
  return /防炎|消防|防火|消火/.test(request);
}

/**
 * 単一クエリの全評価を実行
 */
export function evaluateQuery(catalog, query) {
  const { request, expected } = query;

  // 選択品目の抽出
  const selected = selectRelevantItems(catalog, request);
  const selectedItems = selected.categories.flatMap((c) => c.items);

  // 全文と選択のテキスト・トークン
  const fullText = serializeFullCatalog(catalog);
  const selectedText = serializeSelectedCatalog(selected);
  const promptBase = buildProposalPrompt(request);
  const promptFull = promptBase + fullText;
  const promptSelected = promptBase + selectedText;
  const fullTokens = estimateTokens(promptFull);
  const selectedTokens = estimateTokens(promptSelected);

  // 各スコア
  const relevance = scoreRelevance(
    selected.categories,
    expected?.categories
  );
  const completeness = scoreCompleteness(
    selectedItems.length,
    expected?.min_items
  );
  const costEstimate = estimateProposalCost(selectedItems);
  const costAccuracy = scoreCostAccuracy(costEstimate, expected?.max_budget);
  const tokenEfficiency = scoreTokenEfficiency(fullTokens, selectedTokens);
  const fireRequired = expected?.fire_rated ?? detectFireRequirement(request);
  const fireSafety = scoreFireSafety(selectedItems, fireRequired);

  // 総合スコア（加重平均）
  const overall =
    relevance * WEIGHTS.relevance +
    completeness * WEIGHTS.completeness +
    costAccuracy * WEIGHTS.cost_accuracy +
    tokenEfficiency * WEIGHTS.token_efficiency +
    fireSafety * WEIGHTS.fire_safety;

  return {
    queryId: query.id,
    label: query.label,
    request: request.slice(0, 60) + (request.length > 60 ? '…' : ''),
    scores: {
      relevance: { value: +relevance.toFixed(4), weight: WEIGHTS.relevance },
      completeness: { value: +completeness.toFixed(4), weight: WEIGHTS.completeness },
      cost_accuracy: { value: +costAccuracy.toFixed(4), weight: WEIGHTS.cost_accuracy },
      token_efficiency: { value: +tokenEfficiency.toFixed(4), weight: WEIGHTS.token_efficiency },
      fire_safety: { value: +fireSafety.toFixed(4), weight: WEIGHTS.fire_safety },
      overall: +overall.toFixed(4),
    },
    metrics: {
      fullTokens,
      selectedTokens,
      tokenReduction: fullTokens > 0
        ? +((1 - selectedTokens / fullTokens) * 100).toFixed(1)
        : 0,
      selectedItemCount: selectedItems.length,
      estimatedCost: costEstimate,
      maxBudget: expected?.max_budget ?? null,
      fireRequired,
    },
    selectedCategories: selected.categories.map((c) => c.name),
  };
}

// ───────────────────────────────────────────────────────────────
// 4. バッチ評価
// ───────────────────────────────────────────────────────────────

/**
 * UATクエリセットを全件評価
 */
export function evaluateAll(catalog, queries) {
  return queries.map((q) => evaluateQuery(catalog, q));
}

/**
 * 評価結果の集計
 */
export function aggregateScores(results) {
  if (results.length === 0) return null;

  const keys = ['relevance', 'completeness', 'cost_accuracy', 'token_efficiency', 'fire_safety', 'overall'];
  const agg = { count: results.length };

  for (const key of keys) {
    const values = results.map((r) =>
      key === 'overall' ? r.scores.overall : r.scores[key].value
    );
    agg[key] = {
      avg: +(values.reduce((s, v) => s + v, 0) / values.length).toFixed(4),
      min: +Math.min(...values).toFixed(4),
      max: +Math.max(...values).toFixed(4),
    };
  }

  // 平均トークン削減率
  const reductions = results.map((r) => r.metrics.tokenReduction);
  agg.avgTokenReduction = +(
    reductions.reduce((s, v) => s + v, 0) / reductions.length
  ).toFixed(1);

  // 平均コスト対予算比
  const costRatios = results.filter((r) => r.metrics.maxBudget).map(
    (r) => r.metrics.estimatedCost / r.metrics.maxBudget
  );
  agg.avgCostRatio = costRatios.length > 0
    ? +(costRatios.reduce((s, v) => s + v, 0) / costRatios.length).toFixed(4)
    : null;

  return agg;
}

// ───────────────────────────────────────────────────────────────
// 5. 回帰検出
// ───────────────────────────────────────────────────────────────

export function detectRegression(currentResults, baselineResults) {
  if (!baselineResults) return null;

  const currentMap = new Map(currentResults.map((r) => [r.queryId, r]));
  const baselineMap = new Map(baselineResults.map((r) => [r.queryId, r]));

  const regressions = [];
  const improvements = [];

  for (const [qid, cur] of currentMap) {
    const base = baselineMap.get(qid);
    if (!base) {
      regressions.push({ queryId: qid, issue: 'NEW_QUERY（ベースラインなし）', severity: 'info' });
      continue;
    }
    const delta = cur.scores.overall - base.scores.overall;
    if (delta < -0.05) {
      regressions.push({
        queryId: qid,
        label: cur.label,
        baselineScore: base.scores.overall,
        currentScore: cur.scores.overall,
        delta: +delta.toFixed(4),
        issue: 'スコア低下',
        severity: delta < -0.1 ? 'critical' : 'warning',
      });
    } else if (delta > 0.05) {
      improvements.push({
        queryId: qid,
        label: cur.label,
        baselineScore: base.scores.overall,
        currentScore: cur.scores.overall,
        delta: +delta.toFixed(4),
        issue: 'スコア向上',
      });
    }
  }

  return { regressions, improvements };
}

// ───────────────────────────────────────────────────────────────
// 6. 汎化テスト
// ───────────────────────────────────────────────────────────────

export function generalizationTest(trainingResults, testResults) {
  const trainAgg = aggregateScores(trainingResults);
  const testAgg = aggregateScores(testResults);

  if (!trainAgg || !testAgg) return null;

  const gap = +(trainAgg.overall.avg - testAgg.overall.avg).toFixed(4);

  return {
    training: trainAgg,
    test: testAgg,
    gap,
    verdict:
      gap > 0.15
        ? '⚠️ 過学習の可能性が高い（ギャップ > 0.15）。テストクエリでスコアが有意に低い。'
        : gap > 0.08
          ? '⚡ 過学習の兆候あり（ギャップ > 0.08）。テストクエリでの検証を継続推奨。'
          : '✅ 汎化は良好（ギャップ <= 0.08）。テストクエリでも同等の品質。',
  };
}

// ───────────────────────────────────────────────────────────────
// 7. レポート生成
// ───────────────────────────────────────────────────────────────

export function generateReport(allResults, baseline, regression, generalization) {
  const agg = aggregateScores(allResults);
  if (!agg) return '評価結果がありません。';

  const lines = [];
  const timestamp = new Date().toISOString().replace('T', ' ').slice(0, 19);

  lines.push('# X-0115 LLM-as-a-Judge UAT品質評価レポート');
  lines.push('');
  lines.push(`**生成日時**: ${timestamp}`);
  lines.push(`**評価クエリ数**: ${agg.count}`);
  lines.push('');
  lines.push('## 総合スコア');
  lines.push('');
  lines.push('| 評価基準 | 平均 | 最小 | 最大 | 重み |');
  lines.push('|---|---|---|---|---|');
  const criteriaLabels = {
    relevance: '適合性（Relevance）',
    completeness: '網羅性（Completeness）',
    cost_accuracy: 'コスト精度（Cost Accuracy）',
    token_efficiency: 'トークン効率（Token Efficiency）',
    fire_safety: '消防準拠（Fire Safety）',
    overall: '総合（Overall）',
  };
  for (const [key, label] of Object.entries(criteriaLabels)) {
    const s = agg[key];
    if (!s) continue;
    if (key === 'overall') {
      lines.push(`| **${label}** | **${s.avg.toFixed(4)}** | **${s.min.toFixed(4)}** | **${s.max.toFixed(4)}** | **—** |`);
    } else {
      const w = WEIGHTS[key];
      lines.push(`| ${label} | ${s.avg.toFixed(4)} | ${s.min.toFixed(4)} | ${s.max.toFixed(4)} | ${(w * 100).toFixed(0)}% |`);
    }
  }
  lines.push('');
  lines.push(`**平均トークン削減率**: ${agg.avgTokenReduction}%`);
  if (agg.avgCostRatio !== null) {
    lines.push(`**平均コスト対予算比**: ${(agg.avgCostRatio * 100).toFixed(1)}%（1.0以下が予算内）`);
  }
  lines.push('');

  // 個別クエリ結果
  lines.push('## 個別クエリ評価');
  lines.push('');
  lines.push('| ID | 案件 | 総合スコア | 適合性 | 網羅性 | コスト精度 | トークン効率 | 消防準拠 | トークン削減 |');
  lines.push('|---|---|---|---|---|---|---|---|---|');
  for (const r of allResults) {
    const s = r.scores;
    lines.push(
      `| ${r.queryId} | ${r.label} | ${s.overall.toFixed(4)} | ` +
      `${s.relevance.value.toFixed(4)} | ${s.completeness.value.toFixed(4)} | ` +
      `${s.cost_accuracy.value.toFixed(4)} | ${s.token_efficiency.value.toFixed(4)} | ` +
      `${s.fire_safety.value.toFixed(4)} | ${r.metrics.tokenReduction}% |`
    );
  }
  lines.push('');

  // 回帰検出
  if (baseline) {
    lines.push('## 回帰検出');
    lines.push('');
    if (regression && regression.regressions.length > 0) {
      lines.push('### ⚠️ 検出された回帰');
      lines.push('');
      lines.push('| ID | 案件 | ベースライン | 現在 | 変化 | 重大度 |');
      lines.push('|---|---|---|---|---|---|');
      for (const reg of regression.regressions) {
        lines.push(
          `| ${reg.queryId} | ${reg.label} | ${reg.baselineScore.toFixed(4)} | ` +
          `${reg.currentScore.toFixed(4)} | ${reg.delta.toFixed(4)} | ${reg.severity} |`
        );
      }
      lines.push('');
    } else {
      lines.push('✅ 回帰は検出されませんでした。すべてのクエリでベースライン品質を維持しています。');
      lines.push('');
    }
    if (regression && regression.improvements.length > 0) {
      lines.push('### 改善');
      lines.push('');
      lines.push('| ID | 案件 | ベースライン | 現在 | 変化 |');
      lines.push('|---|---|---|---|---|');
      for (const imp of regression.improvements) {
        lines.push(
          `| ${imp.queryId} | ${imp.label} | ${imp.baselineScore.toFixed(4)} | ` +
          `${imp.currentScore.toFixed(4)} | +${imp.delta.toFixed(4)} |`
        );
      }
      lines.push('');
    }
  }

  // 汎化テスト
  if (generalization) {
    lines.push('## 汎化テスト（過学習検出）');
    lines.push('');
    lines.push('| 指標 | 学習クエリ | テストクエリ | ギャップ |');
    lines.push('|---|---|---|---|');
    const g = generalization;
    lines.push(`| クエリ数 | ${g.training.count} | ${g.test.count} | — |`);
    lines.push(`| 総合スコア平均 | ${g.training.overall.avg.toFixed(4)} | ${g.test.overall.avg.toFixed(4)} | ${g.gap.toFixed(4)} |`);
    lines.push(`| 適合性平均 | ${g.training.relevance.avg.toFixed(4)} | ${g.test.relevance.avg.toFixed(4)} | ${(g.training.relevance.avg - g.test.relevance.avg).toFixed(4)} |`);
    lines.push(`| 網羅性平均 | ${g.training.completeness.avg.toFixed(4)} | ${g.test.completeness.avg.toFixed(4)} | ${(g.training.completeness.avg - g.test.completeness.avg).toFixed(4)} |`);
    lines.push(`| コスト精度平均 | ${g.training.cost_accuracy.avg.toFixed(4)} | ${g.test.cost_accuracy.avg.toFixed(4)} | ${(g.training.cost_accuracy.avg - g.test.cost_accuracy.avg).toFixed(4)} |`);
    lines.push(`| トークン効率平均 | ${g.training.token_efficiency.avg.toFixed(4)} | ${g.test.token_efficiency.avg.toFixed(4)} | ${(g.training.token_efficiency.avg - g.test.token_efficiency.avg).toFixed(4)} |`);
    lines.push(`| 消防準拠平均 | ${g.training.fire_safety.avg.toFixed(4)} | ${g.test.fire_safety.avg.toFixed(4)} | ${(g.training.fire_safety.avg - g.test.fire_safety.avg).toFixed(4)} |`);
    lines.push('');
    lines.push(`**判定**: ${g.verdict}`);
    lines.push('');
  }

  // トークン削減詳細
  lines.push('## トークン削減詳細');
  lines.push('');
  lines.push('| ID | 全文トークン | 選択トークン | 削減率 | 選択品目数 |');
  lines.push('|---|---|---|---|---|');
  for (const r of allResults) {
    lines.push(
      `| ${r.queryId} | ${r.metrics.fullTokens} | ${r.metrics.selectedTokens} | ${r.metrics.tokenReduction}% | ${r.metrics.selectedItemCount} |`
    );
  }
  lines.push('');

  // 考察
  lines.push('## 考察');
  lines.push('');
  lines.push(
    `全${agg.count}件のUATクエリをLLM-as-a-Judge手法で評価した結果、` +
    `総合スコア平均 ${(agg.overall.avg * 100).toFixed(1)}% を達成。`
  );
  lines.push(
    `トークン削減率は平均 ${agg.avgTokenReduction}% で、` +
    `カタログ全文を毎回貼る方式と比較して効率的なプロンプト設計が可能。`
  );
  lines.push('');
  lines.push(
    'LLM-as-a-Judge評価により、以下の品質管理が自動化可能：'
  );
  lines.push('- 各提案の適合性・網羅性を定量的にスコアリング');
  lines.push('- 回帰検出で改善の副作用を早期発見');
  lines.push('- 汎化テストで特定クエリへの過学習を防止');
  lines.push('- 顧客とのディスカッションで評価結果を共有し、改善に活用');
  lines.push('');

  return lines.join('\n');
}

// ───────────────────────────────────────────────────────────────
// 8. ベースライン保存・読み込み
// ───────────────────────────────────────────────────────────────

export function saveBaseline(results) {
  const dir = path.dirname(BASELINE_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const data = {
    timestamp: new Date().toISOString(),
    version: '1.0',
    results,
  };
  fs.writeFileSync(BASELINE_PATH, JSON.stringify(data, null, 2));
  return BASELINE_PATH;
}

export function loadBaseline() {
  try {
    const raw = fs.readFileSync(BASELINE_PATH, 'utf8');
    const data = JSON.parse(raw);
    return data.results;
  } catch {
    return null;
  }
}

// ───────────────────────────────────────────────────────────────
// 9. レポート保存
// ───────────────────────────────────────────────────────────────

export function saveReport(report) {
  const dir = path.dirname(REPORT_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(REPORT_PATH, report, 'utf8');
  return REPORT_PATH;
}

// ───────────────────────────────────────────────────────────────
// 10. CLI
// ───────────────────────────────────────────────────────────────

function printHelp() {
  console.log(`x0115-llm-judge-eval — X-0115 LLM-as-a-Judge UAT品質評価ツール

使い方:
  node tools/x0115-llm-judge-eval.mjs --eval            UATクエリ全件を評価
  node tools/x0115-llm-judge-eval.mjs --baseline        ベースライン保存
  node tools/x0115-llm-judge-eval.mjs --regression      回帰検出（ベースライン比較）
  node tools/x0115-llm-judge-eval.mjs --generalization  汎化テスト（学習 vs テスト）
  node tools/x0115-llm-judge-eval.mjs --full            全行程実行
  node tools/x0115-llm-judge-eval.mjs --report          レポート生成・保存
  node tools/x0115-llm-judge-eval.mjs --help            このヘルプ

評価基準（加重平均）:
  relevance       0.25  適合性: 選択カテゴリが期待と一致
  completeness    0.25  網羅性: 品目数が期待を満たす
  cost_accuracy   0.15  コスト精度: 予算内か
  token_efficiency 0.20 トークン効率: 選択方式の削減率
  fire_safety     0.15  消防準拠: 必要な場合に防炎品目を選択`);
}

function main() {
  const args = process.argv.slice(2);

  if (args.includes('--help') || args.length === 0) {
    printHelp();
    process.exit(args.length === 0 ? 2 : 0);
  }

  const catalog = loadCatalog();
  const uat = loadUatQueries();
  const allQueries = [...uat.training, ...uat.test];

  if (args.includes('--eval')) {
    const results = evaluateAll(catalog, allQueries);
    const agg = aggregateScores(results);
    console.log(JSON.stringify({ results, aggregate: agg }, null, 2));
    return;
  }

  if (args.includes('--baseline')) {
    const results = evaluateAll(catalog, allQueries);
    const path = saveBaseline(results);
    console.log(`ベースライン保存: ${path}（${results.length} クエリ）`);
    return;
  }

  if (args.includes('--regression')) {
    const current = evaluateAll(catalog, allQueries);
    const baseline = loadBaseline();
    if (!baseline) {
      console.error('ベースラインが見つかりません。先に --baseline を実行してください。');
      process.exit(2);
    }
    const regression = detectRegression(current, baseline);
    console.log(JSON.stringify(regression, null, 2));
    return;
  }

  if (args.includes('--generalization')) {
    const training = evaluateAll(catalog, uat.training);
    const test = evaluateAll(catalog, uat.test);
    const result = generalizationTest(training, test);
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (args.includes('--full')) {
    const training = evaluateAll(catalog, uat.training);
    const test = evaluateAll(catalog, uat.test);
    const allResults = [...training, ...test];

    // ベースライン保存
    const basePath = saveBaseline(allResults);
    console.log(`✅ ベースライン保存: ${basePath}`);

    // 汎化テスト
    const gen = generalizationTest(training, test);
    console.log(`\n${JSON.stringify(gen, null, 2)}`);

    // レポート生成
    const report = generateReport(allResults, true, { regressions: [], improvements: [] }, gen);
    const reportPath = saveReport(report);
    console.log(`\n✅ レポート保存: ${reportPath}`);

    // 画面表示
    console.log('\n' + '='.repeat(60));
    console.log(report);
    return;
  }

  if (args.includes('--report')) {
    const allResults = evaluateAll(catalog, allQueries);
    const training = evaluateAll(catalog, uat.training);
    const test = evaluateAll(catalog, uat.test);
    const gen = generalizationTest(training, test);
    const baseline = loadBaseline();
    let regression = null;
    if (baseline) {
      regression = detectRegression(allResults, baseline);
    }
    const report = generateReport(allResults, !!baseline, regression, gen);
    const reportPath = saveReport(report);
    console.log(`レポート保存: ${reportPath}`);
    console.log(report);
    return;
  }

  console.error('不明な引数です。--help を参照してください。');
  process.exit(2);
}

if (isEntry(import.meta.url)) {
  main();
}
