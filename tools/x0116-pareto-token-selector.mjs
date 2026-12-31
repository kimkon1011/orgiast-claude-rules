#!/usr/bin/env node
/**
 * x0116-pareto-token-selector.mjs — X-0116 5組み合わせのパレートで最安トークンを選ぶ
 *
 * 投稿の手順: 5通りを比較し 95% 精度で最安トークンのものを選ぶ。
 * オージャストでは「過去のブース提案」を採点用データにし、短い指示〜詳細指示の
 * 5パターンで生成した提案を、人が「寸法の正確さ」「法規の正確さ」で採点する。
 * 本ツールは 5 パターンの生成・トークン/コスト記録・人の採点の取り込み・
 * パレート最前線の算出・「精度 95% 以上で最安トークン」の自動選択までを行う。
 *
 * 使い方:
 *   node tools/x0116-pareto-token-selector.mjs --help
 *   node tools/x0116-pareto-token-selector.mjs --plan              # 5パターンの指示文を出力
 *   node tools/x0116-pareto-token-selector.mjs --mock              # 合成データで全工程を実演
 *   node tools/x0116-pareto-token-selector.mjs --score scores.csv  # 採点CSVを読みパレート選択
 *   node tools/x0116-pareto-token-selector.mjs --run --cases cases.json \
 *       --provider deepseek --category booth-proposal --out results.json
 *
 * 採点CSV の列（--score）:
 *   caseId,pattern,dimension,legal,tokens,cost
 *   - dimension / legal: 0〜100 の正確さスコア（人が採点）
 *   - tokens: そのケース生成で使った入出力トークン合計
 *   - cost:   上記トークンの実コスト（USD, 小数可）
 *
 * 判定:
 *   - 1ケースの合格 = dimension >= pass-threshold かつ legal >= pass-threshold
 *   - パターンの精度 = 合格ケース数 / 全ケース数
 *   - 採用 = 精度 >= min-accuracy(既定 0.95) を満たす中でコスト最安のパターン
 *   - パレート最前線 = 精度が高くコストが安い点に支配されないパターン
 *
 * 新規 Claude API は使わない。実生成は llm-ask（他AI）に委譲する。
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ───────────────────────────────────────────────────────────────
// 1. 5 パターンの指示文（短い指示 → 詳細指示 → 構造化）
//    同じ入力ケースで生成比較できるよう、寸法・法規のチェック項目だけを変える。
// ───────────────────────────────────────────────────────────────
export const PROMPT_VARIANTS = [
  {
    id: 'minimal',
    label: '最小指示',
    detailLevel: 1,
    instruction: '展示会ブースの提案を作成してください。',
    checks: [],
  },
  {
    id: 'short',
    label: '短い指示',
    detailLevel: 2,
    instruction: '展示会ブースの提案を作成してください。寸法・消防法・費用の3点を明記してください。',
    checks: ['dimensions', 'fire_code', 'cost'],
  },
  {
    id: 'standard',
    label: '標準指示',
    detailLevel: 3,
    instruction:
      '展示会ブースの提案を作成してください。小間寸法・高さ制限・消防法（防炎・退避経路）・電気容量・費用概算を明記し、各項目を簡潔に説明してください。',
    checks: ['dimensions', 'height_limit', 'fire_code', 'electric', 'cost'],
  },
  {
    id: 'detailed',
    label: '詳細指示',
    detailLevel: 4,
    instruction:
      '展示会ブースの提案を作成してください。以下をすべて明記してください: 小間寸法と有効面積、天井高さ制限、消防法（防炎素材・消火器・避難経路幅）、電気容量と分電盤位置、搬入出経路と荷重、構造計算の要否、費用概算（製作・設営・撤去）。数値は根拠とともに示してください。',
    checks: ['dimensions', 'height_limit', 'fire_code', 'electric', 'logistics', 'cost'],
  },
  {
    id: 'structured',
    label: '構造化指示',
    detailLevel: 5,
    instruction:
      '展示会ブースの提案を作成してください。次の見出しで章立てし、各章に数値根拠を添えてください。\n1. 小間寸法・有効面積\n2. 高さ・構造・荷重\n3. 消防法（防炎・消火器・避難経路）\n4. 電気容量・分電盤\n5. 搬入出・設営撤去\n6. 費用概算\n最後に「寸法・法規の自己チェック表」を付け、各項目の適合を○/×で示してください。',
    checks: ['dimensions', 'height_limit', 'fire_code', 'electric', 'logistics', 'cost', 'self_check'],
  },
];

// ケース入力から実際のプロンプトを組み立てる。
export function buildPrompt(variant, caseSpec) {
  const lines = [variant.instruction];
  if (caseSpec && caseSpec.brief) lines.push('', '【案件概要】', caseSpec.brief);
  if (caseSpec && caseSpec.constraints) lines.push('', '【制約】', caseSpec.constraints);
  return lines.join('\n');
}

// ───────────────────────────────────────────────────────────────
// 2. 採点とパレート計算（純粋関数）
// ───────────────────────────────────────────────────────────────

// 採点レコードからパターン別の精度を求める。
// records: [{ caseId, pattern, dimension, legal, tokens, cost }]
export function computePatternStats(records, passThreshold = 90) {
  const byPattern = new Map();
  for (const r of records) {
    if (!byPattern.has(r.pattern)) {
      byPattern.set(r.pattern, { pattern: r.pattern, passed: 0, total: 0, tokens: 0, cost: 0 });
    }
    const s = byPattern.get(r.pattern);
    s.total += 1;
    const ok = Number(r.dimension) >= passThreshold && Number(r.legal) >= passThreshold;
    if (ok) s.passed += 1;
    s.tokens += Number(r.tokens) || 0;
    s.cost += Number(r.cost) || 0;
  }
  return [...byPattern.values()].map((s) => ({
    ...s,
    accuracy: s.total > 0 ? s.passed / s.total : 0,
    avgTokens: s.total > 0 ? s.tokens / s.total : 0,
    avgCost: s.total > 0 ? s.cost / s.total : 0,
  }));
}

// a が b を支配するか（精度が同じ以上 かつ コストが同じ以下、少なくとも一方は厳密）。
export function dominates(a, b) {
  return a.accuracy >= b.accuracy && a.cost <= b.cost && (a.accuracy > b.accuracy || a.cost < b.cost);
}

// パレート最前線（支配されない点）を返す。
export function paretoFrontier(points) {
  return points.filter((p) => !points.some((q) => q !== p && dominates(q, p)));
}

// 精度 minAccuracy 以上でコスト最安のパターンを選ぶ。同コストならトークン少ない方。
export function selectCheapest(points, minAccuracy = 0.95) {
  const eligible = points.filter((p) => p.accuracy >= minAccuracy);
  if (eligible.length === 0) return null;
  eligible.sort((a, b) => a.cost - b.cost || a.tokens - b.tokens || a.pattern.localeCompare(b.pattern));
  return eligible[0];
}

// コストをトークン単価から計算する（採点CSVに cost が無い場合の補助）。
export function costFromTokens(tokens, pricePerMillion) {
  return (Number(tokens) || 0) / 1_000_000 * (Number(pricePerMillion) || 0);
}

// ───────────────────────────────────────────────────────────────
// 3. 採点CSV のパース
// ───────────────────────────────────────────────────────────────
export function parseCsv(text) {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map((h) => h.trim());
  const idx = (name) => headers.indexOf(name);
  const need = ['caseId', 'pattern', 'dimension', 'legal'];
  for (const n of need) {
    if (idx(n) < 0) throw new Error(`採点CSVに列 ${n} がありません`);
  }
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const cols = lines[i].split(',');
    rows.push({
      caseId: cols[idx('caseId')]?.trim(),
      pattern: cols[idx('pattern')]?.trim(),
      dimension: Number(cols[idx('dimension')]),
      legal: Number(cols[idx('legal')]),
      tokens: idx('tokens') >= 0 ? Number(cols[idx('tokens')]) : 0,
      cost: idx('cost') >= 0 ? Number(cols[idx('cost')]) : 0,
    });
  }
  return rows;
}

// ───────────────────────────────────────────────────────────────
// 4. 合成データ（--mock）。パレート選択の挙動を検証するための標本。
//    structured が detailed を支配する（精度が高くコストが安い）例を含める。
// ───────────────────────────────────────────────────────────────
export function buildMockRecords(cases = 20) {
  // [pattern, dimensionPassRate, legalPassRate, tokensPerCase, pricePerMillion]
  const spec = [
    ['minimal', 0.55, 0.50, 400, 0.6],
    ['short', 0.96, 0.95, 900, 0.6],
    ['standard', 0.98, 0.97, 1500, 0.6],
    ['detailed', 0.99, 0.99, 2600, 0.6],
    ['structured', 1.0, 1.0, 2200, 0.6], // detailed より安く高精度 → detailed を支配
  ];
  const records = [];
  for (const [pattern, dRate, lRate, tokens, price] of spec) {
    const dPass = Math.round(cases * dRate);
    const lPass = Math.round(cases * lRate);
    for (let i = 0; i < cases; i++) {
      // 合格ケースは 90 以上、不合格は 60 台に置く（人が採点した想定）。
      const dim = i < dPass ? 90 + (i % 10) : 60 + (i % 10);
      const legal = i < lPass ? 90 + ((i + 3) % 10) : 60 + ((i + 3) % 10);
      records.push({
        caseId: `case-${i + 1}`,
        pattern,
        dimension: dim,
        legal,
        tokens,
        cost: costFromTokens(tokens, price),
      });
    }
  }
  return records;
}

// ───────────────────────────────────────────────────────────────
// 5. 表示（markdown / json）
// ───────────────────────────────────────────────────────────────
export function formatMarkdown(stats, frontier, recommendation, opts = {}) {
  const inFrontier = new Set(frontier.map((p) => p.pattern));
  const lines = [];
  lines.push('# X-0116 5パターン比較 — 精度 × トークン/コスト');
  lines.push('');
  lines.push(`合格基準: 寸法 >= ${opts.passThreshold ?? 90} かつ 法規 >= ${opts.passThreshold ?? 90}（0-100）`);
  lines.push(`採用基準: 精度 >= ${((opts.minAccuracy ?? 0.95) * 100).toFixed(0)}% の中で最安コスト`);
  lines.push('');
  lines.push('| パターン | 精度 | 合格/全 | 平均トークン | 平均コスト(USD) | パレート |');
  lines.push('|---|---|---|---|---|---|');
  const sorted = [...stats].sort((a, b) => a.cost - b.cost);
  for (const s of sorted) {
    const flag = s.pattern === recommendation?.pattern ? ' ← 採用' : '';
    lines.push(
      `| ${s.pattern}${flag} | ${(s.accuracy * 100).toFixed(1)}% | ${s.passed}/${s.total} | ${Math.round(s.avgTokens)} | ${s.avgCost.toFixed(5)} | ${inFrontier.has(s.pattern) ? '○' : '×'} |`
    );
  }
  lines.push('');
  if (recommendation) {
    lines.push(
      `## 採用: ${recommendation.pattern}（精度 ${(recommendation.accuracy * 100).toFixed(1)}%、平均 ${Math.round(recommendation.avgTokens)} トークン、平均 $${recommendation.avgCost.toFixed(5)}/件）`
    );
  } else {
    lines.push('## 採用: なし（精度基準を満たすパターンがありません。指示を強化するか基準を見直してください）');
  }
  if (frontier.length) {
    lines.push('');
    lines.push(`パレート最前線: ${frontier.map((p) => p.pattern).join(' → ')}`);
  }
  return lines.join('\n');
}

export function formatJson(stats, frontier, recommendation, opts = {}) {
  return JSON.stringify(
    {
      passThreshold: opts.passThreshold ?? 90,
      minAccuracy: opts.minAccuracy ?? 0.95,
      patterns: stats,
      paretoFrontier: frontier.map((p) => p.pattern),
      recommended: recommendation ? recommendation.pattern : null,
    },
    null,
    2
  );
}

// ───────────────────────────────────────────────────────────────
// 6. 実生成（--run）: llm-ask に各パターン×ケースを投げ、usage を記録する。
//    人の採点は後段（--score）で行うため、ここでは生成物とトークンのみ残す。
// ───────────────────────────────────────────────────────────────
export function runGeneration(cases, provider, category, opts = {}) {
  const llmAsk = path.join(__dirname, 'llm-ask.mjs');
  const results = [];
  for (const variant of PROMPT_VARIANTS) {
    for (const c of cases) {
      const prompt = buildPrompt(variant, c);
      const usageFile = path.join(os.tmpdir(), `x0116-${variant.id}-${c.id}-${process.pid}.jsonl`);
      let output = '';
      let err = null;
      try {
        output = execFileSync(
          process.execPath,
          [llmAsk, '--provider', provider, '--category', category, '--usage-file', usageFile, prompt],
          { env: { ...process.env, ORGIAST_CALLER: 'x0116-pareto-token-selector.mjs' }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: opts.timeoutMs || 120000, windowsHide: true }
        );
      } catch (e) {
        err = e.message || String(e);
      }
      let tokens = 0;
      let cost = 0;
      try {
        const journal = fs.readFileSync(usageFile, 'utf8');
        for (const line of journal.split(/\r?\n/)) {
          if (!line.trim()) continue;
          const rec = JSON.parse(line);
          tokens += (Number(rec.in) || 0) + (Number(rec.out) || 0);
          cost += Number(rec.cost) || Number(rec.costUsd) || 0;
        }
      } catch {
        /* usage-file が無ければ 0 のまま */
      }
      results.push({ caseId: c.id, pattern: variant.id, tokens, cost, output, error: err });
    }
  }
  return results;
}

// ───────────────────────────────────────────────────────────────
// 7. CLI
// ───────────────────────────────────────────────────────────────
function printHelp() {
  console.log(`x0116-pareto-token-selector — X-0116 5パターンのパレート選択

使い方:
  node tools/x0116-pareto-token-selector.mjs --plan
  node tools/x0116-pareto-token-selector.mjs --mock [--format json|markdown]
  node tools/x0116-pareto-token-selector.mjs --score <scores.csv> [--min-accuracy 0.95] [--pass-threshold 90]
  node tools/x0116-pareto-token-selector.mjs --run --cases <cases.json> --provider <p> --category <c> [--out results.json]

オプション:
  --min-accuracy    採用に必要な精度（既定 0.95）
  --pass-threshold  1ケース合格のしきい値（寸法・法規とも、既定 90）
  --format          markdown | json（既定 markdown）
  --help            このヘルプ

採点CSVの列: caseId,pattern,dimension,legal,tokens,cost`);
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function analyze(records, opts) {
  const stats = computePatternStats(records, opts.passThreshold);
  const frontier = paretoFrontier(stats);
  const recommendation = selectCheapest(stats, opts.minAccuracy);
  return { stats, frontier, recommendation };
}

function main() {
  const args = process.argv.slice(2);
  const opt = (name, def) => {
    const i = args.indexOf(name);
    return i >= 0 && args[i + 1] ? args[i + 1] : def;
  };
  if (args.includes('--help') || args.length === 0) {
    printHelp();
    process.exit(args.length === 0 ? 2 : 0);
  }
  const opts = {
    minAccuracy: Number(opt('--min-accuracy', '0.95')),
    passThreshold: Number(opt('--pass-threshold', '90')),
    format: opt('--format', 'markdown'),
  };

  if (args.includes('--plan')) {
    for (const v of PROMPT_VARIANTS) {
      console.log(`## ${v.id}（${v.label}, 詳細度 ${v.detailLevel}）`);
      console.log(v.instruction);
      console.log(`チェック項目: ${v.checks.length ? v.checks.join(', ') : '（なし）'}`);
      console.log('');
    }
    return;
  }

  if (args.includes('--mock')) {
    const records = buildMockRecords();
    const { stats, frontier, recommendation } = analyze(records, opts);
    console.log(opts.format === 'json' ? formatJson(stats, frontier, recommendation, opts) : formatMarkdown(stats, frontier, recommendation, opts));
    return;
  }

  const scoreFile = opt('--score', '');
  if (scoreFile) {
    const records = parseCsv(fs.readFileSync(scoreFile, 'utf8'));
    const { stats, frontier, recommendation } = analyze(records, opts);
    console.log(opts.format === 'json' ? formatJson(stats, frontier, recommendation, opts) : formatMarkdown(stats, frontier, recommendation, opts));
    return;
  }

  if (args.includes('--run')) {
    const casesFile = opt('--cases', '');
    if (!casesFile) {
      console.error('--run には --cases <cases.json> が必要です');
      process.exit(2);
    }
    const provider = opt('--provider', 'deepseek');
    const category = opt('--category', 'booth-proposal');
    const cases = readJson(casesFile);
    const results = runGeneration(cases, provider, category);
    const out = opt('--out', '');
    const text = JSON.stringify(results, null, 2);
    if (out) {
      fs.writeFileSync(out, text);
      console.error(`生成結果を書き出しました: ${out}`);
    } else {
      console.log(text);
    }
    return;
  }

  console.error('不明な引数です。--help を参照してください。');
  process.exit(2);
}

if (isEntry(import.meta.url)) {
  main();
}