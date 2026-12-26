#!/usr/bin/env node
/**
 * gsc-ai-search-low-ctr.mjs — X-0140: GSC生成AI検索の低CTRページ分析
 *
 * gsc-ai-search.mjs の出力（JSON）を読み込み、表示回数が多いのにCTRが低いページを
 * 特定する。特に展示会ブース・イベント関連ページに焦点を当てる。
 *
 * 使い方:
 *   # gsc-ai-search.mjs でデータを先に取得
 *   node tools/gsc-ai-search.mjs --fetch --days 30 --json --output seo/data/gsc-ai-30d.json
 *
 *   # そのデータを分析
 *   node tools/gsc-ai-search-low-ctr.mjs --input seo/data/gsc-ai-30d.json
 *   node tools/gsc-ai-search-low-ctr.mjs --input seo/data/gsc-ai-30d.json --json
 *   node tools/gsc-ai-search-low-ctr.mjs --input seo/data/gsc-ai-30d.json --output report.md
 *
 * オプション:
 *   --input <path>        gsc-ai-search.mjs のJSON出力（必須）
 *   --min-impressions <n> 低CTR判定の表示回数下限（デフォルト: 50）
 *   --max-ctr <n>         低CTR判定のCTR上限% (デフォルト: 3.0)
 *   --json                JSON出力（既定は人が読むレポート）
 *   --output <path>       出力先（stdout以外）
 *   --help                このヘルプ
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const USAGE = `使い方:
  node tools/gsc-ai-search-low-ctr.mjs --input <gsc-ai.json> [オプション]

オプション:
  --input <path>        gsc-ai-search.mjs のJSON出力（必須）
  --min-impressions <n> 低CTR判定の表示回数下限（デフォルト: 50）
  --max-ctr <n>         低CTR判定のCTR上限% (デフォルト: 3.0)
  --json                JSON出力（既定は人が読むレポート）
  --output <path>       出力先（stdout以外）
  --help                このヘルプ
`;

// 展示会ブース・イベント関連ページの判定パターン
const BOOTH_EVENT_PATTERNS = [
  /\/booth\b/i,
  /\/event\b/i,
  /\/exhibition\b/i,
  /\/case\b/i,
  /\/works\b/i,
  /\/service\//i,
  /rebooth/i,
  /展示会/i,
  /ブース/i,
  /イベント/i,
  /施工事例/i,
  /実績/i,
];

function isBoothOrEventPage(url) {
  return BOOTH_EVENT_PATTERNS.some(p => p.test(url));
}

function classifyPage(url) {
  if (isBoothOrEventPage(url)) return 'booth_event';
  return 'other';
}

/**
 * ページ別に集計（ディメンションに page が含まれている前提）
 */
function aggregateByPage(rows) {
  const map = new Map();
  for (const row of rows) {
    const page = row.page;
    if (!page) continue;
    const prev = map.get(page);
    if (!prev) {
      map.set(page, {
        page,
        category: classifyPage(page),
        clicks: row.clicks || 0,
        impressions: row.impressions || 0,
        weightedCtr: 0,
        dateCount: row.date ? 1 : 0,
      });
    } else {
      prev.clicks += row.clicks || 0;
      prev.impressions += row.impressions || 0;
      if (row.date) prev.dateCount++;
    }
  }

  const results = [];
  for (const entry of map.values()) {
    entry.ctr = entry.impressions > 0
      ? Number.parseFloat((entry.clicks / entry.impressions * 100).toFixed(2))
      : 0;
    results.push(entry);
  }
  return results;
}

function analyzeLowCtr(pages, options = {}) {
  const minImpressions = options.minImpressions || 50;
  const maxCtr = options.maxCtr || 3.0;

  const lowCtrPages = pages
    .filter(p => p.impressions >= minImpressions && p.ctr <= maxCtr)
    .sort((a, b) => b.impressions - a.impressions);

  const boothEventPages = pages.filter(p => p.category === 'booth_event');
  const boothEventLowCtr = lowCtrPages.filter(p => p.category === 'booth_event');

  const totalImpressions = pages.reduce((s, p) => s + p.impressions, 0);
  const totalClicks = pages.reduce((s, p) => s + p.clicks, 0);
  const overallCtr = totalImpressions > 0
    ? (totalClicks / totalImpressions * 100).toFixed(2)
    : '0.00';

  return {
    meta: {
      totalPages: pages.length,
      totalImpressions,
      totalClicks,
      overallCtr: Number.parseFloat(overallCtr),
      minImpressions,
      maxCtr,
      analysisDate: new Date().toISOString(),
    },
    lowCtrPages: {
      total: lowCtrPages.length,
      pages: lowCtrPages,
    },
    boothEvent: {
      total: boothEventPages.length,
      totalImpressions: boothEventPages.reduce((s, p) => s + p.impressions, 0),
      totalClicks: boothEventPages.reduce((s, p) => s + p.clicks, 0),
      ctr: boothEventPages.reduce((s, p) => s + p.impressions, 0) > 0
        ? (boothEventPages.reduce((s, p) => s + p.clicks, 0) /
           boothEventPages.reduce((s, p) => s + p.impressions, 0) * 100).toFixed(2)
        : '0.00',
      lowCtrCount: boothEventLowCtr.length,
      lowCtrPages: boothEventLowCtr,
    },
  };
}

function formatReport(analysis) {
  const lines = [];
  const { meta, lowCtrPages, boothEvent } = analysis;

  lines.push('# GSC生成AI検索 低CTRページ分析レポート');
  lines.push('');
  lines.push(`**分析日:** ${meta.analysisDate.split('T')[0]}`);
  lines.push(`**条件:** 表示回数 ${meta.minImpressions}以上 かつ CTR ${meta.maxCtr}%以下`);
  lines.push('');
  lines.push('## 全体サマリ');
  lines.push('');
  lines.push(`| 指標 | 値 |`);
  lines.push(`|------|---:|`);
  lines.push(`| 総ページ数 | ${meta.totalPages} |`);
  lines.push(`| 総表示回数 | ${meta.totalImpressions.toLocaleString()} |`);
  lines.push(`| 総クリック数 | ${meta.totalClicks.toLocaleString()} |`);
  lines.push(`| 総合CTR | ${meta.overallCtr}% |`);
  lines.push(`| 低CTRページ数 | ${lowCtrPages.total} |`);
  lines.push('');
  lines.push('## 展示会ブース・イベント関連ページ');
  lines.push('');
  const beCtr = boothEvent.total > 0 ? boothEvent.ctr : 'N/A';
  lines.push(`| 指標 | 値 |`);
  lines.push(`|------|---:|`);
  lines.push(`| 該当ページ数 | ${boothEvent.total} |`);
  lines.push(`| 総表示回数 | ${boothEvent.totalImpressions.toLocaleString()} |`);
  lines.push(`| 総クリック数 | ${boothEvent.totalClicks.toLocaleString()} |`);
  lines.push(`| CTR | ${beCtr}% |`);
  lines.push(`| 低CTRページ数 | ${boothEvent.lowCtrCount} |`);
  lines.push('');

  if (boothEvent.lowCtrCount > 0) {
    lines.push('### 改善が必要な展示会ブース・イベント関連ページ');
    lines.push('');
    lines.push('| URL | 表示回数 | クリック | CTR | 推定機会損失 |');
    lines.push('|-----|---------:|--------:|----:|------------:|');
    for (const p of boothEvent.lowCtrPages) {
      const opportunityLoss = Math.round(p.impressions * (3.0 - p.ctr) / 100);
      lines.push(`| ${p.page} | ${p.impressions.toLocaleString()} | ${p.clicks} | ${p.ctr}% | ${opportunityLoss} |`);
    }
    lines.push('');
  } else {
    lines.push('展示会ブース・イベント関連ページで低CTRのものはありません。');
    lines.push('');
  }

  if (lowCtrPages.pages.length > 0) {
    lines.push('## 全低CTRページ（表示回数降順）');
    lines.push('');
    lines.push('| URL | カテゴリ | 表示回数 | クリック | CTR |');
    lines.push('|-----|---------|---------:|--------:|----:|');
    for (const p of lowCtrPages.pages.slice(0, 50)) {
      lines.push(`| ${p.page} | ${p.category} | ${p.impressions.toLocaleString()} | ${p.clicks} | ${p.ctr}% |`);
    }
    if (lowCtrPages.pages.length > 50) {
      lines.push(`| …他 ${lowCtrPages.pages.length - 50} ページ |`);
    }
    lines.push('');
  }

  lines.push('## 推奨アクション');
  lines.push('');
  lines.push('### 優先度: 高');
  lines.push('1. **低CTRページのタイトルとメタディスクリプションを改善** — AI検索結果に表示されるタイトルがクリックを誘導できていない');
  lines.push('2. **冒頭50-100文字で核心を直接回答** — AIが引用しやすい冒頭文に「このページは何か」を明確に書く');
  lines.push('3. **FAQセクションの追加** — FAQPageスキーマ付きのQ&Aを各ページに設置（引用率約41%に向上）');
  lines.push('');
  lines.push('### 優先度: 中');
  lines.push('4. **構造化データの実装** — Organization / Service / Event / FAQPage スキーマを追加');
  lines.push('5. **数値実績の明示** — 施工面積・制作実績社数など具体的な数字をテキストで記載');
  lines.push('6. **画像内テキストのテキスト化** — AIは画像内テキストを読めないため、重要な情報はHTMLテキストとしても提供');
  lines.push('');
  lines.push('### 優先度: 低');
  lines.push('7. **内部リンクの最適化** — 低CTRページへの導線を強化');
  lines.push('8. **定期的なリライト** — 3ヶ月以上未更新のページを最新情報に更新');
  lines.push('');
  lines.push('---');
  lines.push(`*分析ツール: tools/gsc-ai-search-low-ctr.mjs`);
  lines.push(`*データ元: gsc-ai-search.mjs の generativeAi スコープ出力`);
  lines.push(`*条件: impressions >= ${meta.minImpressions} AND ctr <= ${meta.maxCtr}%`);

  return lines.join('\n');
}

function main() {
  const args = process.argv.slice(2);

  if (args.includes('--help') || args.includes('-h') || args.length === 0) {
    process.stdout.write(USAGE);
    return 0;
  }

  const inputIdx = args.indexOf('--input');
  if (inputIdx < 0) {
    process.stderr.write('❌ --input が必要です\n');
    process.stderr.write(USAGE);
    return 1;
  }
  const inputPath = path.resolve(args[inputIdx + 1]);
  if (!fs.existsSync(inputPath)) {
    process.stderr.write(`❌ 入力ファイルが見つかりません: ${inputPath}\n`);
    return 1;
  }

  const minImpIdx = args.indexOf('--min-impressions');
  const minImpressions = minImpIdx >= 0 ? parseInt(args[minImpIdx + 1], 10) : 50;

  const maxCtrIdx = args.indexOf('--max-ctr');
  const maxCtr = maxCtrIdx >= 0 ? parseFloat(args[maxCtrIdx + 1]) : 3.0;

  const asJson = args.includes('--json');

  const outIdx = args.indexOf('--output');
  const outputPath = outIdx >= 0 ? args[outIdx + 1] : null;

  // データ読み込み
  const raw = JSON.parse(fs.readFileSync(inputPath, 'utf-8'));
  const rows = raw.rows || [];
  if (rows.length === 0) {
    process.stdout.write('データなし（rows が空です）\n');
    return 0;
  }

  // ページ別集計
  const pages = aggregateByPage(rows);
  const analysis = analyzeLowCtr(pages, { minImpressions, maxCtr });

  if (asJson) {
    const jsonStr = JSON.stringify(analysis, null, 2);
    if (outputPath) {
      fs.writeFileSync(outputPath, jsonStr, 'utf-8');
      process.stdout.write(`✅ JSON出力: ${outputPath}\n`);
    } else {
      process.stdout.write(`${jsonStr}\n`);
    }
  } else {
    const report = formatReport(analysis);
    if (outputPath) {
      fs.writeFileSync(outputPath, report, 'utf-8');
      process.stdout.write(`✅ レポート出力: ${outputPath}\n`);
    } else {
      process.stdout.write(`${report}\n`);
    }
  }

  return 0;
}

if (isEntry(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (err) {
    process.stderr.write(`エラー: ${err.message}\n`);
    process.exitCode = 1;
  }
}

export { aggregateByPage, analyzeLowCtr, formatReport, isBoothOrEventPage, classifyPage };
