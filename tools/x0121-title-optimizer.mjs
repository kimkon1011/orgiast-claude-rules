#!/usr/bin/env node
/**
 * x0121-title-optimizer.mjs — X-0121 タイトル最適化ツール
 *
 * GSCデータから「1ページ目で押されない記事」を特定し、
 * 実際のクエリをタイトル前半に組み込む改善提案を生成する。
 *
 * 使い方:
 *   node tools/x0121-title-optimizer.mjs [--gsc-csv <path>] [--pages-csv <path>]
 *   node tools/x0121-title-optimizer.mjs --mock              # モックデータでテスト
 *   node tools/x0121-title-optimizer.mjs --mock --limit 10
 *   node tools/x0121-title-optimizer.mjs --mock --format json
 *   node tools/x0121-title-optimizer.mjs --help
 *
 * GSC CSV 想定列（export-search-console.mjs 出力互換）:
 *   Queries.csv:  query,impressions,clicks,ctr,position
 *   Pages.csv:    page,impressions,clicks,ctr,position
 *
 * 出力:
 *   - 改善候補一覧（表示20回以上、順位1〜3位、低CTR）
 *   - タイトル改善案（32字前後にクエリを前方配置）
 *   - 13日後比較用テンプレート
 *
 * ブロッカー: GSC API の呼出には googleapis パッケージと
 *   SA鍵の Search Console 権限付与が必要。
 *   データ取得は export-search-console.mjs に委譲し、
 *   本ツールは CSV 入力を処理する。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ─── 設定 ───
const DEFAULTS = {
  minImpressions: 20,
  maxPosition: 3,
  maxCtr: 0.5,       // 50%（高CTRを除外しない場合は緩めに）
  titleLimit: 32,    // スマホ切れ対策
  limit: 50,
  format: 'markdown',
};

// ─── GSC CSV 読込 ───
function parseCsv(text) {
  const lines = text.trim().split('\n');
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map(h => h.trim().toLowerCase());
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',');
    const row = {};
    headers.forEach((h, j) => { row[h] = cols[j]?.trim() || ''; });
    row.impressions = parseInt(row.impressions) || 0;
    row.clicks = parseInt(row.clicks) || 0;
    row.ctr = parseFloat(row.ctr) || 0;
    row.position = parseFloat(row.position) || 0;
    rows.push(row);
  }
  return rows;
}

// ─── モックデータ生成 ───
function generateMockData() {
  return {
    queries: [
      // ブース費用ページ向けクエリ
      { query: '展示会 ブース 費用 相場', page: 'https://www.orgiast.jp/booth/price/', impressions: 320, clicks: 12, ctr: 0.038, position: 2.1 },
      { query: '展示ブース 制作 費用 安い', page: 'https://www.orgiast.jp/booth/price/', impressions: 185, clicks: 8, ctr: 0.043, position: 1.8 },
      { query: 'イベント ブース レンタル 料金', page: 'https://www.orgiast.jp/booth/price/', impressions: 95, clicks: 19, ctr: 0.200, position: 1.2 },
      { query: '展示会 小間 装飾 費用', page: 'https://www.orgiast.jp/booth/price/', impressions: 150, clicks: 6, ctr: 0.040, position: 2.5 },
      { query: 'ブース 施工 見積もり', page: 'https://www.orgiast.jp/booth/price/', impressions: 210, clicks: 10, ctr: 0.048, position: 1.5 },
      // 施工事例ページ向けクエリ
      { query: '展示会 ブース 施工事例', page: 'https://www.orgiast.jp/booth/cases/', impressions: 280, clicks: 22, ctr: 0.079, position: 1.3 },
      { query: 'ブース デザイン 事例 画像', page: 'https://www.orgiast.jp/booth/cases/', impressions: 170, clicks: 9, ctr: 0.053, position: 2.2 },
      { query: '展示会 出展 ブース 写真', page: 'https://www.orgiast.jp/booth/cases/', impressions: 130, clicks: 25, ctr: 0.192, position: 1.1 },
      { query: 'コスパ 良い 展示ブース', page: 'https://www.orgiast.jp/booth/cases/', impressions: 45, clicks: 2, ctr: 0.044, position: 3.0 },
      { query: '展示ブース 納期 どのくらい', page: 'https://www.orgiast.jp/booth/cases/', impressions: 35, clicks: 1, ctr: 0.029, position: 2.8 },
      // 施工実績ページ
      { query: '展示会 ブース 制作会社 実績', page: 'https://www.orgiast.jp/company/achievements/', impressions: 200, clicks: 15, ctr: 0.075, position: 1.7 },
      { query: 'ブース 設営 業者 おすすめ', page: 'https://www.orgiast.jp/company/achievements/', impressions: 120, clicks: 5, ctr: 0.042, position: 2.4 },
      { query: '展示会 装飾 会社 評判', page: 'https://www.orgiast.jp/company/achievements/', impressions: 80, clicks: 3, ctr: 0.038, position: 3.0 },
      { query: 'リブース 料金 プラン', page: 'https://www.orgiast.jp/rebooth/price/', impressions: 60, clicks: 12, ctr: 0.200, position: 1.0 },
      { query: 'リブース 申し込み 方法', page: 'https://www.orgiast.jp/rebooth/price/', impressions: 55, clicks: 3, ctr: 0.055, position: 2.0 },
    ],
  };
}

// ─── 分析ロジック ───
function findOpportunities(queries, pages, options) {
  const { minImpressions, maxPosition, maxCtr, titleLimit } = options;

  // クエリをページごとにグループ化
  const pageMap = {};
  for (const q of queries) {
    if (q.impressions < minImpressions) continue;
    if (q.position > maxPosition) continue;
    if (q.ctr > maxCtr) continue;
    const page = q.page || '（不明）';
    if (!pageMap[page]) pageMap[page] = { page, queries: [], totalImpressions: 0, totalClicks: 0 };
    pageMap[page].queries.push(q);
    pageMap[page].totalImpressions += q.impressions;
    pageMap[page].totalClicks += q.clicks;
  }

  // 各ページの改善候補を生成
  const opportunities = [];
  for (const [pageUrl, data] of Object.entries(pageMap)) {
    // クエリをIMP降順
    data.queries.sort((a, b) => b.impressions - a.impressions);

    const topQuery = data.queries[0];
    const currentCtr = data.totalImpressions > 0 ? data.totalClicks / data.totalImpressions : 0;

    // タイトル改善案生成
    const improvement = generateTitleSuggestion(pageUrl, topQuery, data.queries, titleLimit);

    opportunities.push({
      page: pageUrl,
      topQuery: topQuery.query,
      topQueryPosition: topQuery.position,
      totalImpressions: data.totalImpressions,
      totalClicks: data.totalClicks,
      currentCtr: currentCtr,
      relatedQueries: data.queries.slice(0, 5).map(q => q.query),
      suggestedTitle: improvement.suggestedTitle,
      improvementNote: improvement.note,
      // 改善後CTR目標（経験則: タイトル改善でCTR 1.5〜3倍が目安）
      estimatedCtrGain: Math.round(currentCtr * 100 * 100) / 100,  // 現状維持（影響測定用）
    });
  }

  // 改善余地スコア順（IMP×（1-CTR）の降順）
  opportunities.sort((a, b) => {
    const scoreA = a.totalImpressions * (1 - a.currentCtr);
    const scoreB = b.totalImpressions * (1 - b.currentCtr);
    return scoreB - scoreA;
  });

  return opportunities;
}

function generateTitleSuggestion(pageUrl, topQuery, allQueries, charLimit) {
  // ページ種別を判定
  const pageType = detectPageType(pageUrl);

  // 現在のタイトルを推定（実際のタイトルはCSVに含まれないため、パターンマッチ）
  const currentTitle = guessCurrentTitle(pageUrl, pageType);

  // タイトル改善案を生成
  const keyword = topQuery.query;
  const shortKeyword = truncateKeyword(keyword, charLimit - 5); // 「【2026年】」等の余裕

  let suggestedTitle;
  let note;

  switch (pageType) {
    case 'price':
      suggestedTitle = `${shortKeyword}【2026年】展示会ブースの費用相場と料金プラン`;
      note = `「${keyword}」を先頭に配置。現在は「展示会ブース費用・料金プラン」など。`;
      break;
    case 'cases':
      suggestedTitle = `${shortKeyword}【2026年】展示会ブース施工事例とデザイン実績`;
      note = `「${keyword}」を先頭に配置。現在は「展示会ブース施工事例・デザイン実績」など。`;
      break;
    case 'achievements':
      suggestedTitle = `${shortKeyword}【2026年】展示会ブース制作会社の実績・評判`;
      note = `「${keyword}」を先頭に配置。現在は「制作実績」など。`;
      break;
    case 'rebooth':
      suggestedTitle = `${shortKeyword}【2026年】リブースの料金プランと申し込み`;
      note = `「${keyword}」を先頭に配置。現在は「Reブース（リブース）料金・予約」など。`;
      break;
    default:
      suggestedTitle = `${shortKeyword} | ${currentTitle}`;
      note = `「${keyword}」を先頭に追加。`;
  }

  // 32字制限（スマホ切れ対策）
  if (suggestedTitle.length > charLimit + 20) {
    suggestedTitle = suggestedTitle.slice(0, charLimit + 5) + '…';
    note += ' スマホ表示の32字超過のため短縮。';
  } else if (suggestedTitle.length > charLimit) {
    note += ` タイトル長${suggestedTitle.length}字（${charLimit}字推奨を超過）.`;
  } else {
    note += ` タイトル長${suggestedTitle.length}字（${charLimit}字以内）。`;
  }

  return { suggestedTitle, note };
}

function detectPageType(url) {
  if (/booth.*price|price.*booth|booth.*cost/i.test(url)) return 'price';
  if (/booth.*case|case.*booth/i.test(url)) return 'cases';
  if (/company.*achiev|achiev|jisseki|実績/i.test(url)) return 'achievements';
  if (/rebooth/i.test(url)) return 'rebooth';
  if (/booth|展示会|ブース/i.test(url)) return 'booth';
  if (/price|ryokin|料金|費用/i.test(url)) return 'price';
  return 'other';
}

function guessCurrentTitle(pageUrl, pageType) {
  const patterns = {
    price: '展示会ブースの費用・料金プラン',
    cases: '展示会ブース施工事例・デザイン実績',
    achievements: '制作実績・施工事例',
    rebooth: 'Reブース（リブース）料金・予約',
    booth: '展示会ブース制作',
  };
  return patterns[pageType] || 'オージャスト';
}

function truncateKeyword(keyword, maxLen) {
  if (keyword.length <= maxLen) return keyword;
  // 重要語（費用・料金・事例・実績など）を優先して残す
  const keepWords = ['費用', '料金', '事例', '実績', 'ブース', '展示会', 'コスパ', '納期'];
  const words = keyword.split(/[\s　]+/);
  let result = '';
  for (const w of words) {
    if ((result + w).length > maxLen) break;
    result += (result ? ' ' : '') + w;
  }
  return result.length > 0 ? result : keyword.slice(0, maxLen);
}

// ─── フォーマッタ ───
function formatMarkdown(opportunities, options) {
  const now = new Date();
  const future13 = new Date(now.getTime() + 13 * 24 * 60 * 60 * 1000);

  const lines = [
    `# X-0121 タイトル改善候補`,
    ``,
    `| 項目 | 値 |`,
    `|------|-----|`,
    `| 分析日 | ${now.toISOString().split('T')[0]} |`,
    `| 条件 | IMP≥${options.minImpressions} / 順位≤${options.maxPosition}位 / CTR≤${(options.maxCtr * 100).toFixed(0)}% |`,
    `| 候補数 | ${opportunities.length}件 |`,
    `| 比較予定日 | ${future13.toISOString().split('T')[0]}（13日後） |`,
    ``,
    `## 改善候補一覧`,
    ``,
    `| # | ページ | トップクエリ（順位） | IMP | 現行CTR | 改善案タイトル | 備考 |`,
    `|---|--------|---------------------:|----:|--------:|---------------|------|`,
  ];

  opportunities.slice(0, options.limit).forEach((opp, i) => {
    const ctrPct = `${(opp.currentCtr * 100).toFixed(1)}%`;
    lines.push(
      `| ${i + 1} | ${opp.page} | ${opp.topQuery}（${opp.topQueryPosition.toFixed(1)}位） | ${opp.totalImpressions} | ${ctrPct} | ${opp.suggestedTitle} | ${opp.improvementNote} |`
    );
  });

  lines.push(``);
  lines.push(`## 測定テンプレート（13日後比較用）`);
  lines.push(``);
  lines.push(`測定日: ___月___日（実施から13日後）`);
  lines.push(``);
  lines.push(`| # | ページ | 変更前CTR | 変更後CTR | 変化 | 備考 |`);
  lines.push(`|---|--------|----------:|----------:|-----:|------|`);
  opportunities.slice(0, options.limit).forEach((opp, i) => {
    lines.push(`| ${i + 1} | ${opp.page} | ${(opp.currentCtr * 100).toFixed(1)}% | ___% | ___pt | |`);
  });
  lines.push(``);
  lines.push(`> 注: GSCデータは export-search-console.mjs で取得（SA鍵の GSC 権限付与が必要）`);

  return lines.join('\n');
}

function formatJson(opportunities, options) {
  return JSON.stringify({
    generatedAt: new Date().toISOString(),
    options,
    opportunities: opportunities.slice(0, options.limit),
    comparisonTemplate: {
      measurementDate: '___',
      rows: opportunities.slice(0, options.limit).map(o => ({
        page: o.page,
        beforeCtr: o.currentCtr,
        afterCtr: null,
        change: null,
      })),
    },
  }, null, 2);
}

// ─── CLI ───
function parseArgs() {
  const args = process.argv.slice(2);
  const opts = { ...DEFAULTS, mock: false, gscCsv: null, pagesCsv: null };
  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '--gsc-csv': opts.gscCsv = args[++i]; break;
      case '--pages-csv': opts.pagesCsv = args[++i]; break;
      case '--mock': opts.mock = true; break;
      case '--limit': opts.limit = parseInt(args[++i]); break;
      case '--format': opts.format = args[++i]; break;
      case '--help':
        console.log(`使い方: node tools/x0121-title-optimizer.mjs [options]
  --gsc-csv <path>   GSCクエリCSV（export-search-console.mjs 出力互換）
  --pages-csv <path> GSCページCSV（同上）
  --mock              モックデータでテスト実行
  --limit <n>         出力件数 (default: ${DEFAULTS.limit})
  --format <format>   出力形式 (markdown|json, default: ${DEFAULTS.format})
  --help              このヘルプ`);
        process.exit(0);
    }
  }
  if (!opts.gscCsv && !opts.pagesCsv && !opts.mock) {
    console.error('データファイルまたは --mock が必要です。node tools/x0121-title-optimizer.mjs --help');
    process.exit(2);
  }
  return opts;
}

async function main() {
  const options = parseArgs();

  let queries = [];
  let pages = [];

  if (options.mock) {
    console.error('📊 モックデータで実行');
    const mock = generateMockData();
    queries = mock.queries;
  } else {
    if (options.gscCsv && fs.existsSync(options.gscCsv)) {
      const text = fs.readFileSync(options.gscCsv, 'utf8');
      queries = parseCsv(text);
      console.error(`📊 クエリデータ読込: ${queries.length}件`);
    }
    if (options.pagesCsv && fs.existsSync(options.pagesCsv)) {
      const text = fs.readFileSync(options.pagesCsv, 'utf8');
      pages = parseCsv(text);
      console.error(`📊 ページデータ読込: ${pages.length}件`);
    }
  }

  if (queries.length === 0 && pages.length === 0) {
    console.error('❌ データがありません');
    process.exit(1);
  }

  console.error('🔍 タイトル改善候補を分析中...');
  const opportunities = findOpportunities(queries, pages, options);
  console.error(`  候補件数: ${opportunities.length}`);

  switch (options.format) {
    case 'json':
      console.log(formatJson(opportunities, options));
      break;
    case 'markdown':
    default:
      console.log(formatMarkdown(opportunities, options));
      break;
  }

  console.error(`\n✅ 完了 (${new Date().toISOString()})`);
}

main().catch(err => {
  console.error('❌ エラー:', err.message);
  process.exit(1);
});
