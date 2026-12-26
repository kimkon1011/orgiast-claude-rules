#!/usr/bin/env node
/**
 * pareto-cost-analysis.mjs — モデル×プロンプト組み合わせのパレート曲線分析
 *
 * AIニュース提案 X-0122「パレート曲線でモデル組み合わせのコスト最適化」
 *
 * 評価結果（eval-harness.mjs の出力形式）を受け取り、モデル・プロンプト戦略の
 * 組み合わせごとにコスト対精度のパレートフロントを計算する。
 * 95%精度を最低コストで達成する組み合わせを選択する。
 *
 * 使い方:
 *   node tools/pareto-cost-analysis.mjs < results.jsonl              # stdin
 *   node tools/pareto-cost-analysis.mjs --file eval-results.jsonl     # ファイル指定
 *   node tools/pareto-cost-analysis.mjs --quick                       # ダミーデータで簡易実行
 *   node tools/pareto-cost-analysis.mjs --full                        # 本番評価を実行
 *
 * 出力: stdout に JSON（結果表 + パレートフロント + 推奨組み合わせ）
 */

import { isEntry } from './is-entry.mjs';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const HOME = process.env.ORGIAST_HOME || os.homedir();
const HERE = path.dirname(fileURLToPath(import.meta.url));
const EVAL_RESULTS = path.join(HOME, '.claude', 'eval-results.jsonl');

// === モデル単価（USD/token） ===
// OpenRouter 経由の実勢価格ベース
const MODEL_RATES = {
  'anthropic/claude-haiku-5.5':      { in: 0.25e-6,  out: 1.25e-6 },
  'anthropic/claude-sonnet-5.5':     { in: 3.00e-6,  out: 15.00e-6 },
  'anthropic/claude-opus-5.5':       { in: 15.00e-6, out: 75.00e-6 },
  'gemini/gemini-3.6-flash':          { in: 0.075e-6, out: 0.30e-6 },
  'gemini/gemini-3.6-pro':            { in: 1.25e-6,  out: 5.00e-6 },
  'deepseek/deepseek-chat':           { in: 0.14e-6,  out: 0.28e-6 },
  'deepseek/deepseek-reasoner':       { in: 0.55e-6,  out: 2.19e-6 },
  'openai/gpt-4o-mini':               { in: 0.15e-6,  out: 0.60e-6 },
  'openai/gpt-4o':                    { in: 2.50e-6,  out: 10.00e-6 },
};

/** デフォルト単価（対応外のモデル用） */
const FALLBACK_RATES = { in: 3e-6, out: 15e-6 };

/**
 * 文字列渡しでもモデル名のパターンで単価を解決
 */
function resolveRate(modelName) {
  const clean = String(modelName || '').replace(/^[^/]+\//, m => m.toLowerCase());
  for (const [key, rates] of Object.entries(MODEL_RATES)) {
    if (clean.includes(key.split('/')[1]) || clean === key) return rates;
  }
  return FALLBACK_RATES;
}

/**
 * 単一評価結果のコスト計算
 */
function calcCost(inTok, outTok, modelName) {
  const r = resolveRate(modelName);
  return (inTok || 0) * r.in + (outTok || 0) * r.out;
}

// === 評価結果のパース ===

/**
 * 1行のJSONLから評価1件をパース
 */
function parseEvalLine(line) {
  try {
    const obj = JSON.parse(line);
    if (!obj || typeof obj !== 'object') return null;
    return {
      id: obj.id || obj.task_id || '',
      model: obj.model || obj.provider || '',
      promptStrategy: obj.prompt_strategy || obj.promptStrategy || 'default',
      passed: Number(obj.passed ?? obj.success ?? 0),
      input_tokens: Number(obj.input_tokens ?? obj.inTok ?? obj.usage?.inTok ?? 0),
      output_tokens: Number(obj.output_tokens ?? obj.outTok ?? obj.usage?.outTok ?? 0),
      cost: Number(obj.cost ?? obj.usd ?? 0),
      category: obj.category || '',
    };
  } catch { return null; }
}

/**
 * stdin またはファイルから評価結果を読み込む
 */
function loadResults(inputLines) {
  const results = [];
  for (const line of inputLines) {
    const trimmed = String(line).trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const parsed = parseEvalLine(trimmed);
    if (parsed && parsed.model) results.push(parsed);
  }
  return results;
}

// === パレート分析 ===

/**
 * 組み合わせキー（model × promptStrategy）でグループ化
 */
function groupByCombo(results) {
  const groups = new Map();
  for (const r of results) {
    const key = `${r.model}||${r.promptStrategy}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  return groups;
}

/**
 * 各組み合わせの集計（精度・平均コスト・トークン数）
 */
function aggregateGroups(groups) {
  const combos = [];
  for (const [key, items] of groups) {
    const [model, strategy] = key.split('||');
    const total = items.length;
    if (total === 0) continue;
    const passed = items.filter(i => i.passed).length;
    const accuracy = passed / total;
    const totalCost = items.reduce((s, i) => s + (i.cost > 0 ? i.cost : calcCost(i.input_tokens, i.output_tokens, model)), 0);
    const avgCost = totalCost / total;
    const totalIn = items.reduce((s, i) => s + i.input_tokens, 0);
    const totalOut = items.reduce((s, i) => s + i.output_tokens, 0);

    combos.push({
      model,
      strategy,
      n: total,
      passed,
      accuracy,
      avgCost,
      totalCost,
      totalIn,
      totalOut,
    });
  }
  return combos;
}

/**
 * パレートフロントを計算する
 *
 * 定義: 他のどの組み合わせにも「精度が同じか高く、かつコストが同じか低い」で
 * 劣後しない組み合わせがパレート最適。
 *
 * コスト最小化・精度最大化の2目的最適化。
 */
function computeParetoFront(combos) {
  const sorted = [...combos].sort((a, b) => b.accuracy - a.accuracy || a.avgCost - b.avgCost);
  const front = [];
  let minCostSoFar = Infinity;

  for (const combo of sorted) {
    // 精度が高い順に見て、これまでよりコストが安いものだけがパレート最適
    if (combo.avgCost < minCostSoFar) {
      front.push(combo);
      minCostSoFar = combo.avgCost;
    }
  }

  return front;
}

/**
 * 95%精度を最低コストで達成する組み合わせを選択
 */
function selectOptimalCombo(combos, targetAccuracy = 0.95) {
  const candidates = combos
    .filter(c => c.accuracy >= targetAccuracy)
    .sort((a, b) => a.avgCost - b.avgCost);

  if (candidates.length === 0) {
    // 目標精度に達する組み合わせがない場合、最も精度の高いものを返す
    const best = combos.sort((a, b) => b.accuracy - a.accuracy)[0];
    return { ...best, targetNotMet: true, note: `目標精度${(targetAccuracy * 100).toFixed(0)}%に達する組み合わせなし。最高精度: ${(best.accuracy * 100).toFixed(1)}%` };
  }

  return { ...candidates[0], targetNotMet: false, note: `コスト最適` };
}

/**
 * コスト削減試算（従来の全高精度モデルとの比較）
 */
function computeSavings(optimal, combos, targetAccuracy = 0.95) {
  const highCostBaselines = combos.filter(c =>
    c.accuracy >= targetAccuracy &&
    (c.model.includes('opus') || c.model.includes('sonnet'))
  );
  if (highCostBaselines.length === 0) return null;

  const baselineCost = Math.min(...highCostBaselines.map(c => c.avgCost));
  const savings = baselineCost - optimal.avgCost;
  const savingsPct = baselineCost > 0 ? (savings / baselineCost * 100).toFixed(1) : 0;

  return {
    baselineCombo: highCostBaselines.sort((a, b) => a.avgCost - b.avgCost)[0],
    baselineCost,
    optimalCost: optimal.avgCost,
    savingsPerTask: savings,
    savingsPct: `${savingsPct}%`,
  };
}

// === 出力フォーマット ===

function formatTable(combos) {
  const lines = [];
  lines.push('\n=== モデル×プロンプト組み合わせ 評価結果 ===\n');
  lines.push('モデル | プロンプト戦略 | N | pass | 精度 | 平均コスト($) | InTok | OutTok');
  lines.push('---');

  const sorted = [...combos].sort((a, b) => b.accuracy - a.accuracy || a.avgCost - b.avgCost);
  for (const c of sorted) {
    lines.push(`${c.model} | ${c.strategy} | ${c.n} | ${c.passed}/${c.n} | ${(c.accuracy * 100).toFixed(1)}% | $${c.avgCost.toFixed(6)} | ${c.totalIn} | ${c.totalOut}`);
  }
  return lines.join('\n');
}

function formatParetoFront(front) {
  const lines = [];
  lines.push('\n=== パレートフロント（コスト最小 × 精度最大の最適フロンティア）===\n');
  lines.push('モデル | プロンプト戦略 | 精度 | 平均コスト($)');
  lines.push('---');
  for (const c of front) {
    const marker = c.targetNotMet ? ' ⚠️' : '';
    lines.push(`${c.model} | ${c.strategy} | ${(c.accuracy * 100).toFixed(1)}% | $${c.avgCost.toFixed(6)}${marker}`);
  }
  return lines.join('\n');
}

function formatOptimal(optimal, savings) {
  const lines = [];
  lines.push('\n=== 推奨組み合わせ ===\n');
  lines.push(`モデル: ${optimal.model}`);
  lines.push(`プロンプト戦略: ${optimal.strategy}`);
  lines.push(`精度: ${(optimal.accuracy * 100).toFixed(1)}% (${optimal.passed}/${optimal.n})`);
  lines.push(`1タスクあたりコスト: $${optimal.avgCost.toFixed(6)}`);
  if (optimal.targetNotMet) {
    lines.push(`⚠️ ${optimal.note}`);
  } else {
    lines.push(`目標精度${Math.round((optimal.targetAccuracy || 0.95) * 100)}%以上を達成 ✅`);
  }

  if (savings) {
    lines.push('\n--- コスト削減効果（従来の高精度モデル比） ---');
    lines.push(`ベースライン: ${savings.baselineCombo.model} / ${savings.baselineCombo.strategy} @ $${savings.baselineCost.toFixed(6)}/task`);
    lines.push(`最適: $${savings.optimalCost.toFixed(6)}/task`);
    lines.push(`削減額: $${savings.savingsPerTask.toFixed(6)}/task (${savings.savingsPct})`);
  }

  return lines.join('\n');
}

// === ダミーデータ生成（--quick 用） ===

function generateDummyData() {
  const models = [
    'anthropic/claude-haiku-5.5',
    'anthropic/claude-sonnet-5.5',
    'anthropic/claude-opus-5.5',
    'gemini/gemini-3.6-flash',
    'deepseek/deepseek-chat',
  ];
  const strategies = ['default', 'detailed_prompt', 'few_shot', 'chain_of_thought'];
  const results = [];

  for (const model of models) {
    for (const strategy of strategies) {
      const n = 30;
      // モデルごとにベース精度を設定
      const baseAccuracy = model.includes('opus') ? 0.97 :
        model.includes('sonnet') ? 0.92 :
        model.includes('haiku') ? 0.78 :
        model.includes('gemini') ? 0.83 :
        model.includes('deepseek') ? 0.85 : 0.80;

      // 戦略ごとの補正
      const stratBonus = strategy === 'default' ? 0 :
        strategy === 'detailed_prompt' ? 0.03 :
        strategy === 'few_shot' ? 0.05 :
        strategy === 'chain_of_thought' ? 0.08 : 0;

      // 精度はベース + 戦略補正 + ノイズ
      const accuracy = Math.min(1, Math.max(0, baseAccuracy + stratBonus + (Math.random() - 0.5) * 0.06));

      for (let i = 0; i < n; i++) {
        const passed = Math.random() < accuracy ? 1 : 0;
        const inTok = 200 + Math.floor(Math.random() * 300);
        const outTok = 100 + Math.floor(Math.random() * 200);
        const cost = calcCost(inTok, outTok, model);
        results.push(JSON.stringify({
          id: `dummy-${model.split('/')[1]}-${strategy}-${i}`,
          model,
          promptStrategy: strategy,
          passed,
          input_tokens: inTok,
          output_tokens: outTok,
          cost,
          category: 'booth_design',
        }));
      }
    }
  }
  return results;
}

// === メイン処理 ===

export function analyze(results) {
  const groups = groupByCombo(results);
  const combos = aggregateGroups(groups);
  const front = computeParetoFront(combos);

  return { combos, front };
}

export { computeParetoFront, selectOptimalCombo };

export function formatOutput({ combos, front }, targetAccuracy = 0.95) {
  const optimal = selectOptimalCombo(combos, targetAccuracy);
  optimal.targetAccuracy = targetAccuracy;
  const savings = computeSavings(optimal, combos, targetAccuracy);

  const parts = [];
  parts.push(formatTable(combos));
  parts.push(formatParetoFront(front));
  parts.push(formatOptimal(optimal, savings));

  return parts.join('\n');
}

if (isEntry(import.meta.url)) {
  const args = process.argv.slice(2);
  const isQuick = args.includes('--quick');
  const filePath = args.includes('--file') ? args[args.indexOf('--file') + 1] : null;
  const targetAccuracy = args.includes('--target') ? parseFloat(args[args.indexOf('--target') + 1]) : 0.95;

  let lines;
  if (isQuick) {
    const dummy = generateDummyData();
    lines = dummy;
    process.stderr.write(`[pareto] ダミーデータ生成: ${dummy.length}件\n`);
  } else if (filePath) {
    const content = fs.readFileSync(filePath, 'utf-8');
    lines = content.split('\n').filter(l => l.trim());
  } else {
    // stdin
    const stdinContent = fs.readFileSync('/dev/stdin', 'utf-8');
    lines = stdinContent.split('\n').filter(l => l.trim());
  }

  const results = loadResults(lines);
  if (results.length === 0) {
    process.stderr.write('[pareto] 評価結果が読み込めませんでした。--quick でダミーデータを試すか、--file でファイルを指定してください。\n');
    process.exit(1);
  }

  process.stderr.write(`[pareto] 読み込み: ${results.length}件\n`);

  const analysis = analyze(results);

  // JSON 形式での出力
  if (args.includes('--json')) {
    process.stdout.write(JSON.stringify(analysis, null, 2));
  } else {
    process.stdout.write(formatOutput(analysis, targetAccuracy));
  }

  process.stderr.write('\n[pareto] 完了\n');
}