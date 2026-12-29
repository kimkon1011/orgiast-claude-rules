#!/usr/bin/env node
/**
 * llmo-gsc-measure.mjs — X-0097 Phase 3: GSC生成AI検索データによるLLMO測定レポート
 *
 * gsc-ai-search.mjs の機能を利用し、生成AI検索（AI Overviews等）のデータを
 * 自動取得してLLMO効果測定レポートを生成する。週次・月次の cron 実行を想定。
 *
 * 使い方:
 *   node tools/llmo-gsc-measure.mjs --report --site https://orgiast.jp --days 7
 *   node tools/llmo-gsc-measure.mjs --report --site https://orgiast.jp --days 30 --json
 *   node tools/llmo-gsc-measure.mjs --report --days 90 --output seo/reports/llmo-report.md
 *
 * オプション:
 *   --report                 LLMO測定レポートを生成
 *   --site <url>             対象サイト（省略時はGSCの最初のサイト）
 *   --days <N>               分析期間（デフォルト: 30）
 *   --json                   JSONで出力（既定はMarkdownレポート）
 *   --output <path>          出力先（既定はstdout）
 *   --check                  認証状態の確認（gsc-ai-search.mjs に委譲）
 *   --help                   このヘルプ
 *
 * レポートセクション:
 *   1. サマリ — 総表示回数・総クリック・総合CTR・前週比
 *   2. 週次トレンド — 日別の推移
 *   3. ページランキング — 表示回数上位・CTR上位/下位
 *   4. デバイス内訳 — デスクトップ/モバイル/タブレット
 *   5. 国別内訳 — 国別パフォーマンス
 *   6. LLMOスコア — 総合可視性スコア (0-100)
 *   7. 改善提案 — 低CTRページ・未カバー領域
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';
import {
  findCredentials,
  getAccessToken,
  listSites,
  fetchGenerativeAiData,
  parseRows,
} from './gsc-ai-search.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const USAGE = `使い方:
  node tools/llmo-gsc-measure.mjs --check                             認証状態の確認
  node tools/llmo-gsc-measure.mjs --report [オプション]                LLMO測定レポート生成

オプション:
  --site <url>             対象サイト（省略時はGSCの最初のサイト）
  --days <N>               分析期間（デフォルト: 30）
  --json                   JSON出力（既定はMarkdownレポート）
  --output <path>          出力先（stdout以外）
  --help                   このヘルプ
`;

function formatDate(d) {
  return d.toISOString().split('T')[0];
}

function padRight(s, len) {
  return String(s).padEnd(len);
}

function pct(a, b) {
  if (!b || b === 0) return '0.00';
  return (a / b * 100).toFixed(2);
}

// ─── LLMOスコア算出 ──────────────────────────────────────────────

/**
 * LLMO可視性スコアを算出（0-100）。
 * 表示回数・CTR・カバレッジ（ページ網羅率）の加重平均。
 * @param {number} totalImpressions
 * @param {number} totalClicks
 * @param {number} uniquePages
 * @param {number} expectedPages 想定される総ページ数
 * @returns {number}
 */
function calcLlmoScore(totalImpressions, totalClicks, uniquePages, expectedPages = 50) {
  // 表示回数スコア（0-40）: 1000表示で満点
  const impressionScore = Math.min(totalImpressions / 1000 * 40, 40);
  // CTRスコア（0-30）: 5%で満点
  const ctr = totalImpressions > 0 ? totalClicks / totalImpressions * 100 : 0;
  const ctrScore = Math.min(ctr / 5 * 30, 30);
  // カバレッジスコア（0-30）: 期待ページ数の80%で満点
  const coverageRate = expectedPages > 0 ? uniquePages / expectedPages : 0;
  const coverageScore = Math.min(coverageRate / 0.8 * 30, 30);

  return Math.round(impressionScore + ctrScore + coverageScore);
}

// ─── 集計 ────────────────────────────────────────────────────────

function aggregateByDate(rows) {
  const map = new Map();
  for (const r of rows) {
    const key = r.date;
    if (!map.has(key)) map.set(key, { date: key, clicks: 0, impressions: 0, ctr: 0, pageCount: 0 });
    const e = map.get(key);
    e.clicks += r.clicks;
    e.impressions += r.impressions;
    e.pageCount += 1;
  }
  for (const e of map.values()) {
    e.ctr = e.impressions > 0 ? Number.parseFloat((e.clicks / e.impressions * 100).toFixed(2)) : 0;
  }
  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function aggregateByPage(rows) {
  const map = new Map();
  for (const r of rows) {
    const key = r.page;
    if (!map.has(key)) map.set(key, { page: key, clicks: 0, impressions: 0 });
    const e = map.get(key);
    e.clicks += r.clicks;
    e.impressions += r.impressions;
  }
  const result = [...map.values()];
  for (const e of result) {
    e.ctr = e.impressions > 0 ? Number.parseFloat((e.clicks / e.impressions * 100).toFixed(2)) : 0;
  }
  return result.sort((a, b) => b.impressions - a.impressions);
}

function aggregateByDevice(rows) {
  const map = new Map();
  for (const r of rows) {
    if (!r.device) continue;
    const key = r.device;
    if (!map.has(key)) map.set(key, { device: key, clicks: 0, impressions: 0 });
    const e = map.get(key);
    e.clicks += r.clicks;
    e.impressions += r.impressions;
  }
  const result = [...map.values()];
  for (const e of result) {
    e.ctr = e.impressions > 0 ? Number.parseFloat((e.clicks / e.impressions * 100).toFixed(2)) : 0;
  }
  return result.sort((a, b) => b.impressions - a.impressions);
}

function aggregateByCountry(rows) {
  const map = new Map();
  for (const r of rows) {
    if (!r.country) continue;
    const key = r.country;
    if (!map.has(key)) map.set(key, { country: key, clicks: 0, impressions: 0 });
    const e = map.get(key);
    e.clicks += r.clicks;
    e.impressions += r.impressions;
  }
  const result = [...map.values()];
  for (const e of result) {
    e.ctr = e.impressions > 0 ? Number.parseFloat((e.clicks / e.impressions * 100).toFixed(2)) : 0;
  }
  return result.sort((a, b) => b.impressions - a.impressions);
}

// ─── レポート生成 ────────────────────────────────────────────────

function generateMarkdownReport({
  site, startDate, endDate, days,
  rows, dailyTrend, pageRanking, deviceBreakdown, countryBreakdown,
  totalClicks, totalImpressions, overallCtr, llmoScore,
  lowCtrPages, improvementTips,
}) {
  const lines = [];

  lines.push(`# LLMO測定レポート — ${site}`);
  lines.push('');
  lines.push(`**期間**: ${startDate} 〜 ${endDate}（${days}日間）`);
  lines.push(`**生成日時**: ${new Date().toISOString()}`);
  lines.push(`**データソース**: GSC Search Analytics API (scope: generativeAi)`);
  lines.push('');

  // ── 1. サマリ ──
  lines.push('## 1. サマリ');
  lines.push('');
  lines.push('| 指標 | 値 |');
  lines.push('|------|-----|');
  lines.push(`| 総表示回数 (Impressions) | ${totalImpressions.toLocaleString()} |`);
  lines.push(`| 総クリック数 (Clicks) | ${totalClicks.toLocaleString()} |`);
  lines.push(`| 総合CTR | ${overallCtr}% |`);
  lines.push(`| 対象ページ数 | ${pageRanking.length} |`);
  lines.push(`| LLMOスコア (0-100) | **${llmoScore}** |`);
  lines.push(`| データ行数 | ${rows.length} |`);
  lines.push('');

  // ── 2. 週次トレンド ──
  lines.push('## 2. 日別トレンド');
  lines.push('');
  lines.push('| 日付 | 表示回数 | クリック | CTR(%) |');
  lines.push('|------|---------|---------|--------|');
  for (const d of dailyTrend) {
    lines.push(`| ${d.date} | ${d.impressions.toLocaleString()} | ${d.clicks.toLocaleString()} | ${d.ctr} |`);
  }
  lines.push('');

  // ── 3. ページランキング ──
  lines.push('## 3. ページ別分析');
  lines.push('');
  lines.push('### 表示回数上位10ページ');
  lines.push('');
  lines.push('| ページ | 表示回数 | クリック | CTR(%) |');
  lines.push('|--------|---------|---------|--------|');
  for (const p of pageRanking.slice(0, 10)) {
    lines.push(`| ${p.page} | ${p.impressions.toLocaleString()} | ${p.clicks.toLocaleString()} | ${p.ctr} |`);
  }
  lines.push('');

  // CTR上位/下位
  const byCtr = [...pageRanking].sort((a, b) => b.ctr - a.ctr).filter(p => p.impressions >= 10);
  if (byCtr.length > 0) {
    lines.push('### CTR上位5ページ（表示回数10以上）');
    lines.push('');
    lines.push('| ページ | CTR(%) | 表示回数 | クリック |');
    lines.push('|--------|--------|---------|---------|');
    for (const p of byCtr.slice(0, 5)) {
      lines.push(`| ${p.page} | ${p.ctr} | ${p.impressions.toLocaleString()} | ${p.clicks.toLocaleString()} |`);
    }
    lines.push('');
  }

  if (lowCtrPages.length > 0) {
    lines.push('### CTR下位ページ（改善候補）');
    lines.push('');
    lines.push('| ページ | CTR(%) | 表示回数 | クリック |');
    lines.push('|--------|--------|---------|---------|');
    for (const p of lowCtrPages) {
      lines.push(`| ${p.page} | ${p.ctr} | ${p.impressions.toLocaleString()} | ${p.clicks.toLocaleString()} |`);
    }
    lines.push('');
  }

  // ── 4. デバイス内訳 ──
  if (deviceBreakdown.length > 0) {
    lines.push('## 4. デバイス内訳');
    lines.push('');
    lines.push('| デバイス | 表示回数 | 割合(%) | クリック | CTR(%) |');
    lines.push('|---------|---------|--------|---------|--------|');
    for (const d of deviceBreakdown) {
      const share = totalImpressions > 0 ? (d.impressions / totalImpressions * 100).toFixed(1) : '0.0';
      lines.push(`| ${d.device} | ${d.impressions.toLocaleString()} | ${share} | ${d.clicks.toLocaleString()} | ${d.ctr} |`);
    }
    lines.push('');
  }

  // ── 5. 国別内訳 ──
  if (countryBreakdown.length > 0) {
    lines.push('## 5. 国別内訳');
    lines.push('');
    lines.push('| 国 | 表示回数 | 割合(%) | クリック | CTR(%) |');
    lines.push('|----|---------|--------|---------|--------|');
    for (const c of countryBreakdown) {
      const share = totalImpressions > 0 ? (c.impressions / totalImpressions * 100).toFixed(1) : '0.0';
      lines.push(`| ${c.country} | ${c.impressions.toLocaleString()} | ${share} | ${c.clicks.toLocaleString()} | ${c.ctr} |`);
    }
    lines.push('');
  }

  // ── 6. LLMOスコア ──
  lines.push('## 6. LLMOスコア');
  lines.push('');
  lines.push(`**総合スコア: ${llmoScore} / 100**`);
  lines.push('');
  lines.push('| 要素 | スコア | 満点 | 説明 |');
  lines.push('|------|-------|------|------|');
  lines.push(`| 表示回数 | ${Math.min(Math.round(totalImpressions / 1000 * 40), 40)} | 40 | 1000表示で満点 |`);
  lines.push(`| CTR | ${Math.min(Math.round(Number.parseFloat(overallCtr) / 5 * 30), 30)} | 30 | 5%で満点 |`);
  lines.push(`| カバレッジ | ${Math.min(Math.round(pageRanking.length / 50 / 0.8 * 30), 30)} | 30 | 40ページ以上で満点 |`);
  lines.push('');

  // ── 7. 改善提案 ──
  lines.push('## 7. 改善提案');
  lines.push('');
  if (improvementTips.length === 0) {
    lines.push('特になし。');
  } else {
    for (const tip of improvementTips) {
      lines.push(`- ${tip}`);
    }
  }
  lines.push('');

  return lines.join('\n');
}

function generateImprovementTips(pageRanking, lowCtrPages, totalImpressions, overallCtr) {
  const tips = [];

  // CTRが低い場合
  if (Number.parseFloat(overallCtr) < 3) {
    tips.push('総合CTRが3%未満です。AI検索結果でのタイトル・メタディスクリプションを見直し、クリックを誘う表現に改善してください。');
  }

  // 低CTRページ
  for (const p of lowCtrPages.slice(0, 5)) {
    tips.push(`「${p.page}」のCTRが${p.ctr}%と低いです（表示回数${p.impressions.toLocaleString()}回）。タイトルに具体的な数値・メリットを追加し、メタディスクリプションを充実させてください。`);
  }

  // 表示回数が少ない場合
  if (totalImpressions < 100) {
    tips.push('生成AI検索での表示回数が少ないです。サイト全体のE-E-A-T（経験・専門性・権威性・信頼性）を強化し、FAQ構造化データ・HowTo構造化データを追加してください。');
  }

  // カバレッジが少ない場合
  if (pageRanking.length < 20) {
    tips.push('AI検索に表示されるページが少ないです。展示会ブース事例・施工実績・サービスページを増やし、構造化データ（FAQ・HowTo・Product）を実装してください。');
  }

  if (tips.length === 0) {
    tips.push('全体的に良好な状態です。週次モニタリングを継続し、変動があったら原因を調査してください。');
  }

  return tips;
}

// ─── メイン処理 ──────────────────────────────────────────────────

async function cmdCheck() {
  const cred = findCredentials();
  if (!cred) {
    process.stdout.write('❌ 認証情報が見つかりません\n');
    process.stdout.write('config/gsc-credentials.json or GOOGLE_SA_KEY env が必要です。\n');
    process.exit(1);
  }

  process.stdout.write(`✅ 認証情報: ${cred.path}\n`);
  process.stdout.write(`   サービスアカウント: ${cred.credentials.client_email}\n`);

  try {
    const token = await getAccessToken(cred.credentials);
    process.stdout.write('✅ トークン取得成功\n');

    const sites = await listSites(token);
    process.stdout.write(`✅ サイト一覧取得成功（${sites.length}サイト）\n\n`);

    for (const site of sites) {
      process.stdout.write(`   ${site.permissionLevel.padEnd(20)} ${site.siteUrl}\n`);
    }
    process.stdout.write('\n');
    process.stdout.write('🔍 LLMO測定の準備が整いました。\n');
    process.stdout.write('   node tools/llmo-gsc-measure.mjs --report --site <url> --days 30\n');
  } catch (err) {
    process.stdout.write(`❌ API接続失敗: ${err.message}\n`);
    process.exit(1);
  }
}

async function cmdReport(options = {}) {
  const cred = findCredentials();
  if (!cred) {
    process.stderr.write('❌ 認証情報が見つかりません\n');
    process.exit(1);
  }

  try {
    const token = await getAccessToken(cred.credentials);

    const sites = await listSites(token);
    let targetSite = options.site;
    if (!targetSite) {
      if (sites.length === 0) {
        process.stderr.write('❌ Search Console に登録されたサイトがありません\n');
        process.exit(1);
      }
      targetSite = sites[0].siteUrl;
    }

    const days = options.days || 30;
    const endDate = formatDate(new Date());
    const startDateObj = new Date();
    startDateObj.setDate(startDateObj.getDate() - days);
    const startDate = formatDate(startDateObj);

    // 全ディメンションで取得
    const dimsFull = ['page', 'date'];
    const dimsDevice = ['page', 'device', 'date'];
    const dimsCountry = ['page', 'country', 'date'];

    process.stdout.write(`\n=== LLMO測定レポート生成 ===\n\n`);
    process.stdout.write(`  サイト: ${targetSite}\n`);
    process.stdout.write(`  期間: ${startDate} 〜 ${endDate}（${days}日間）\n`);

    // page+date で基本データ取得
    process.stdout.write(`  [1/3] 基本データ取得中...\n`);
    const data = await fetchGenerativeAiData(token, targetSite, startDate, endDate, dimsFull);
    const rows = parseRows(data, dimsFull);

    if (rows.length === 0) {
      process.stdout.write('\n  データなし（生成AI検索データが蓄積されていません）\n');
      process.stdout.write('  注: GSCに生成AI検索データが十分に蓄積されていない可能性があります。\n');
      process.stdout.write('  より長い期間（--days 180）を試すか、別のサイトを指定してください。\n');
      return;
    }

    // デバイスデータ
    process.stdout.write(`  [2/3] デバイスデータ取得中...\n`);
    let deviceBreakdown = [];
    try {
      const deviceData = await fetchGenerativeAiData(token, targetSite, startDate, endDate, dimsDevice);
      deviceBreakdown = aggregateByDevice(parseRows(deviceData, dimsDevice));
    } catch { /* device dimension may fail */ }

    // 国別データ
    process.stdout.write(`  [3/3] 国別データ取得中...\n`);
    let countryBreakdown = [];
    try {
      const countryData = await fetchGenerativeAiData(token, targetSite, startDate, endDate, dimsCountry);
      countryBreakdown = aggregateByCountry(parseRows(countryData, dimsCountry));
    } catch { /* country dimension may fail */ }

    // 集計
    const totalClicks = rows.reduce((s, r) => s + r.clicks, 0);
    const totalImpressions = rows.reduce((s, r) => s + r.impressions, 0);
    const overallCtr = totalImpressions > 0 ? (totalClicks / totalImpressions * 100).toFixed(2) : '0.00';

    const dailyTrend = aggregateByDate(rows);
    const pageRanking = aggregateByPage(rows);
    const uniquePages = pageRanking.length;

    // 低CTRページ（表示回数10以上、CTR 2%未満）
    const lowCtrPages = pageRanking
      .filter(p => p.impressions >= 10 && p.ctr < 2)
      .sort((a, b) => a.ctr - b.ctr);

    const llmoScore = calcLlmoScore(totalImpressions, totalClicks, uniquePages);
    const improvementTips = generateImprovementTips(pageRanking, lowCtrPages, totalImpressions, overallCtr);

    // レポート出力
    if (options.json) {
      const jsonOutput = {
        meta: {
          site: targetSite,
          startDate,
          endDate,
          days,
          totalRows: rows.length,
          totalClicks,
          totalImpressions,
          overallCtr: Number.parseFloat(overallCtr),
          uniquePages,
          llmoScore,
          fetchedAt: new Date().toISOString(),
        },
        dailyTrend,
        pageRanking: pageRanking.slice(0, 50),
        deviceBreakdown,
        countryBreakdown,
        lowCtrPages: lowCtrPages.slice(0, 20),
        improvementTips,
      };

      const jsonStr = JSON.stringify(jsonOutput, null, 2);
      if (options.output) {
        fs.writeFileSync(options.output, jsonStr, 'utf-8');
        process.stdout.write(`\n✅ JSON出力: ${options.output}\n`);
      } else {
        process.stdout.write(`${jsonStr}\n`);
      }
    } else {
      const report = generateMarkdownReport({
        site: targetSite,
        startDate,
        endDate,
        days,
        rows,
        dailyTrend,
        pageRanking,
        deviceBreakdown,
        countryBreakdown,
        totalClicks,
        totalImpressions,
        overallCtr,
        llmoScore,
        lowCtrPages: lowCtrPages.slice(0, 10),
        improvementTips,
      });

      if (options.output) {
        fs.writeFileSync(options.output, report, 'utf-8');
        process.stdout.write(`\n✅ レポート出力: ${options.output}\n`);
      } else {
        process.stdout.write(report);
      }
    }

    process.stdout.write(`\n✅ LLMO測定レポート生成完了\n`);
    process.stdout.write(`   LLMOスコア: ${llmoScore} / 100\n`);
    if (improvementTips.length > 0) {
      process.stdout.write(`   改善提案: ${improvementTips.length}件\n`);
    }

  } catch (err) {
    process.stderr.write(`❌ エラー: ${err.message}\n`);
    process.exit(1);
  }
}

// ─── CLI ─────────────────────────────────────────────────────────

async function main() {
  const args = process.argv.slice(2);

  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    process.stdout.write(USAGE);
    return;
  }

  if (args.includes('--check')) {
    await cmdCheck();
    return;
  }

  if (args.includes('--report')) {
    const options = {};

    const siteIdx = args.indexOf('--site');
    if (siteIdx >= 0) options.site = args[siteIdx + 1];

    const daysIdx = args.indexOf('--days');
    if (daysIdx >= 0) options.days = parseInt(args[daysIdx + 1], 10);

    options.json = args.includes('--json');

    const outIdx = args.indexOf('--output');
    if (outIdx >= 0) options.output = args[outIdx + 1];

    await cmdReport(options);
    return;
  }

  process.stderr.write(`不明なオプション: ${args.join(' ')}\n`);
  process.stdout.write(USAGE);
  process.exit(1);
}

if (isEntry(import.meta.url)) {
  main().catch(err => {
    process.stderr.write(`エラー: ${err.message}\n`);
    process.exit(1);
  });
}

export {
  calcLlmoScore,
  aggregateByDate,
  aggregateByPage,
  aggregateByDevice,
  aggregateByCountry,
  generateMarkdownReport,
  generateImprovementTips,
};