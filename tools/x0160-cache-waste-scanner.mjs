#!/usr/bin/env node
// X-0160: 長ポーズによるプロンプトキャッシュ破壊の浪費監査
// セッションログを解析し、5分超のポーズによるキャッシュ破壊と浪費トークンを算出する
//
// 使用法:
//   node tools/x0160-cache-waste-scanner.mjs --log <path> [--out <path>] [--ttl <秒>]
//
// 入力形式 (JSONL):
//   {"timestamp": 1700000000000, "inputTokens": 5000, "cachedInputTokens": 4500, "outputTokens": 200, "model": "claude-sonnet-5-5", "label": "リクエスト説明"}
//
// 出力: Markdownレポート（既定は stdout）

import fs from 'node:fs';
import path from 'node:path';

const CACHE_TTL_MS = 5 * 60 * 1000; // Anthropic プロンプトキャッシュ TTL: 5分
const CACHE_READ_RATIO = 0.1;       // キャッシュ読取は基本入力の10分の1
const CACHE_WRITE_RATIO = 1.25;     // キャッシュ書込は基本入力の1.25倍
const BASE_INPUT_PRICE = 3.0;       // Sonnet 5.5 $3/M input tokens

export function parseSessionLog(content) {
  const entries = [];
  for (const line of content.trim().split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      entries.push(JSON.parse(trimmed));
    } catch (e) {
      console.warn(`Skipping malformed line: ${trimmed.slice(0, 80)}`);
    }
  }
  return entries;
}

export function calculateWaste(entries, { ttlMs = CACHE_TTL_MS } = {}) {
  if (!entries || entries.length === 0) {
    return { totalInputTokens: 0, cachedInputTokens: 0, wasteTokens: 0, pauseEvents: [], stats: {} };
  }

  // タイムスタンプでソート
  const sorted = [...entries].sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));

  let totalInputTokens = 0;
  let totalCachedInputTokens = 0;
  let wasteTokens = 0;
  const pauseEvents = [];
  let cacheValid = false;
  let lastTimestamp = null;
  let cacheContribution = 0;

  for (let i = 0; i < sorted.length; i++) {
    const entry = sorted[i];
    const inputTokens = entry.inputTokens || 0;
    const cachedInputTokens = entry.cachedInputTokens || 0;

    totalInputTokens += inputTokens;
    totalCachedInputTokens += cachedInputTokens;

    if (i === 0) {
      // 初回リクエスト: キャッシュ書込料金
      cacheContribution += inputTokens * CACHE_WRITE_RATIO;
      lastTimestamp = entry.timestamp;
      cacheValid = true;
      continue;
    }

    const pauseMs = entry.timestamp - lastTimestamp;
    const pauseMin = pauseMs / 60000;

    if (pauseMs > ttlMs) {
      // キャッシュ破壊!
      cacheValid = false;
      const waste = inputTokens; // 全額課金された差分
      wasteTokens += waste;
      pauseEvents.push({
        pauseMs,
        pauseMin: Math.round(pauseMin * 10) / 10,
        wasteTokens: waste,
        timestamp: entry.timestamp,
        label: entry.label || `Request #${i + 1}`,
        model: entry.model || 'unknown',
        actualCached: cachedInputTokens,
        expectedCached: inputTokens // キャッシュが生きていれば全額割引対象
      });
      cacheContribution += inputTokens; // 全額
    } else if (cacheValid && cachedInputTokens > 0) {
      // キャッシュヒット
      const cacheSaved = inputTokens - cachedInputTokens;
      cacheContribution += cachedInputTokens * CACHE_READ_RATIO + cacheSaved;
    } else if (cacheValid) {
      // キャッシュ有効だがヒット情報なし → 控えめに全額
      cacheContribution += inputTokens;
    } else {
      // キャッシュ無効（以前のポーズから回復していない）
      cacheContribution += inputTokens;
    }

    lastTimestamp = entry.timestamp;
    cacheValid = true; // リクエスト成功でキャッシュ再書込
  }

  // 統計
  const cacheHitEntries = sorted.filter(e => (e.cachedInputTokens || 0) > 0);
  const cacheHitRate = sorted.length > 1 ? (cacheHitEntries.length / (sorted.length - 1)) * 100 : 0;
  const totalWasteRate = totalInputTokens > 0 ? (wasteTokens / totalInputTokens) * 100 : 0;

  // 理想コスト: 初回書込 + 以降すべてキャッシュ読取
  const firstTokens = sorted[0]?.inputTokens || 0;
  const restTokens = totalInputTokens - firstTokens;
  const idealCost = ((firstTokens * CACHE_WRITE_RATIO + restTokens * CACHE_READ_RATIO) / 1_000_000) * BASE_INPUT_PRICE;

  // 実コスト: 実際の支払い（キャッシュContributionベース）
  const actualCost = (cacheContribution / 1_000_000) * BASE_INPUT_PRICE;

  return {
    totalInputTokens,
    totalCachedInputTokens,
    wasteTokens,
    pauseEvents,
    stats: {
      totalRequests: sorted.length,
      cacheHitEntries: cacheHitEntries.length,
      cacheHitRate: Math.round(cacheHitRate * 10) / 10,
      wasteRate: Math.round(totalWasteRate * 10) / 10,
      totalPauseEvents: pauseEvents.length,
      totalPauseMinutes: Math.round(pauseEvents.reduce((s, e) => s + e.pauseMin, 0) * 10) / 10,
      idealCostUsd: Math.round(idealCost * 10000) / 10000,
      actualCostUsd: Math.round(actualCost * 10000) / 10000,
      wastedCostUsd: Math.round((actualCost - idealCost) * 10000) / 10000,
      baseInputPricePerM: BASE_INPUT_PRICE
    }
  };
}

export function generateReport(result, { title = 'キャッシュ浪費監査レポート', source = '' } = {}) {
  const { stats, pauseEvents, totalInputTokens, totalCachedInputTokens, wasteTokens } = result;
  const lines = [];

  lines.push(`# ${title}`);
  lines.push('');
  if (source) lines.push(`> **ソース**: ${source}`);
  lines.push(`> **生成**: ${new Date().toISOString().slice(0, 10)}`);
  lines.push('');

  lines.push('## サマリ');
  lines.push('');
  lines.push(`| 指標 | 値 |`);
  lines.push(`|------|-----|`);
  lines.push(`| 総リクエスト数 | ${stats.totalRequests} |`);
  lines.push(`| 総入力トークン | ${totalInputTokens.toLocaleString()} |`);
  lines.push(`| うちキャッシュ読取トークン | ${totalCachedInputTokens.toLocaleString()} |`);
  lines.push(`| 浪費トークン（長ポーズ） | ${wasteTokens.toLocaleString()} |`);
  lines.push(`| 浪費率 | ${stats.wasteRate}% |`);
  lines.push(`| キャッシュヒット率 | ${stats.cacheHitRate}% |`);
  lines.push(`| 長ポーズ回数 | ${stats.totalPauseEvents} |`);
  lines.push(`| 総ポーズ時間 | ${stats.totalPauseMinutes}分 |`);
  lines.push(`| 理想コスト（全キャッシュHIT時） | $${stats.idealCostUsd} |`);
  lines.push(`| 実コスト | $${stats.actualCostUsd} |`);
  lines.push(`| 浪費コスト | $${stats.wastedCostUsd} |`);
  lines.push('');

  if (pauseEvents.length > 0) {
    lines.push('## 長ポーズイベント詳細');
    lines.push('');
    lines.push('| # | 発生日時 | ポーズ時間(分) | モデル | ラベル | 浪費トークン |');
    lines.push('|---|---------|:-------------:|--------|--------|:-----------:|');
    pauseEvents.forEach((e, i) => {
      const date = new Date(e.timestamp).toISOString().slice(0, 19).replace('T', ' ');
      lines.push(`| ${i + 1} | ${date} | ${e.pauseMin} | ${e.model} | ${e.label} | ${e.wasteTokens.toLocaleString()} |`);
    });
    lines.push('');

    lines.push('### 浪費内訳');
    lines.push('');
    const totalWaste = pauseEvents.reduce((s, e) => s + e.wasteTokens, 0);
    pauseEvents.forEach((e, i) => {
      const pct = totalWaste > 0 ? ((e.wasteTokens / totalWaste) * 100).toFixed(1) : 0;
      lines.push(`- **イベント #${i + 1}**: ${e.wasteTokens.toLocaleString()} tokens (${pct}%) — ${e.label}`);
    });
    lines.push('');
  }

  lines.push('## 改善提案');
  lines.push('');
  if (stats.totalPauseEvents === 0) {
    lines.push('✅ 長ポーズは検出されませんでした。現在のキャッシュ運用は適切です。');
  } else {
    lines.push(`### 即効対策`);
    lines.push('');
    lines.push(`1. **キープアライブ導入**: ${stats.totalPauseEvents}回の長ポーズを回避するため、4分間隔の軽量リクエストを検討`);
    lines.push(`2. **セッション分割**: ${stats.totalPauseMinutes}分以上の中断がある場合は、セッションを分割して開始時にキャッシュミスを前提とする`);
    lines.push(`3. **一括処理**: 中断前に独立サブタスクを一括実行してから休止する`);
    lines.push('');
    lines.push('### 構造的対策');
    lines.push('');
    lines.push(`4. **プレフィックス固定**: システムプロンプト・ツール定義を先頭に固定し、可変値は末尾に集約する`);
    lines.push(`5. **テンプレート分割**: 用途ごとに独立したテンプレートを持ち、混在を避ける`);
    lines.push(`6. **キャッシュ可視化**: キャッシュ状態（HOT/WARM/COLD）をユーザーに表示する`);
    lines.push('');
    lines.push('### 期待効果');
    lines.push('');
    const estSavedTokens = Math.round(wasteTokens * 0.89); // 89%削減想定
    const estSavedCost = Math.round((estSavedTokens / 1_000_000) * stats.baseInputPricePerM * 10000) / 10000;
    lines.push(`- 浪費トークン削減見込: ${wasteTokens.toLocaleString()} → ${estSavedTokens.toLocaleString()} (89%減)`);
    lines.push(`- コスト削減見込: $${stats.wastedCostUsd} → $${estSavedCost} (年間換算: $${Math.round(estSavedCost * 365 * 10) / 10})`);
  }

  lines.push('');
  lines.push('---');
  lines.push('*Generated by X-0160 Cache Waste Scanner*');

  return lines.join('\n');
}

// CLI
function main() {
  const args = process.argv.slice(2);
  let logPath = '';
  let outPath = '';
  let ttlMs = CACHE_TTL_MS;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--log' && i + 1 < args.length) logPath = args[++i];
    else if (args[i] === '--out' && i + 1 < args.length) outPath = args[++i];
    else if (args[i] === '--ttl' && i + 1 < args.length) ttlMs = parseInt(args[++i], 10) * 1000;
    else if (args[i] === '--help' || args[i] === '-h') {
      console.log(`X-0160 Cache Waste Scanner

使用法:
  node tools/x0160-cache-waste-scanner.mjs --log <path> [options]

オプション:
  --log <path>     セッションログファイル（JSONL形式、必須）
  --out <path>     出力ファイル（省略時はstdout）
  --ttl <秒>       キャッシュTTL（既定: 300秒=5分）
  --help, -h       このヘルプを表示

入力形式（JSONL）:
  {"timestamp": 1700000000000, "inputTokens": 5000, "cachedInputTokens": 4500, "outputTokens": 200, "model": "claude-sonnet-5-5", "label": "説明"}
`);
      process.exit(0);
    }
  }

  if (!logPath) {
    console.error('エラー: --log は必須です。--help で使用方法を確認。');
    process.exit(1);
  }

  if (!fs.existsSync(logPath)) {
    console.error(`エラー: ファイルが見つかりません: ${logPath}`);
    process.exit(1);
  }

  const content = fs.readFileSync(logPath, 'utf-8');
  const entries = parseSessionLog(content);
  if (entries.length === 0) {
    console.error('エラー: 有効なエントリがありません。');
    process.exit(1);
  }

  const result = calculateWaste(entries, { ttlMs });
  const report = generateReport(result, {
    title: `キャッシュ浪費監査レポート (${path.basename(logPath)})`,
    source: logPath
  });

  if (outPath) {
    const outDir = path.dirname(outPath);
    if (!fs.existsSync(outDir)) {
      fs.mkdirSync(outDir, { recursive: true });
    }
    fs.writeFileSync(outPath, report, 'utf-8');
    console.log(`レポートを出力しました: ${outPath}`);
  } else {
    console.log(report);
  }
}

if (process.argv[1] && (process.argv[1].endsWith('x0160-cache-waste-scanner.mjs') || process.argv[1].endsWith('x0160-cache-waste-scanner'))) {
  main();
}

export { CACHE_TTL_MS, CACHE_READ_RATIO, CACHE_WRITE_RATIO, BASE_INPUT_PRICE };