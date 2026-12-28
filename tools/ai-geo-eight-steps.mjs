#!/usr/bin/env node
/**
 * ai-geo-eight-steps.mjs — X-0099: GEO/AI検索でサイト言及を増やす8ステップ
 *
 * Generative Engine Optimization のための統合管理ツール。
 * AI検索（ChatGPT/Gemini/Perplexity/Bing Copilot/AI Overviews）における
 * サイト言及を増やす8ステップを1つのCLIから管理する。
 *
 * 使い方:
 *   node tools/ai-geo-eight-steps.mjs --list                  # ステップ一覧
 *   node tools/ai-geo-eight-steps.mjs --step 1                # ステップ1を実行
 *   node tools/ai-geo-eight-steps.mjs --step 2 --query "..."  # クエリ指定
 *   node tools/ai-geo-eight-steps.mjs --all                   # 全ステップ一括実行
 *   node tools/ai-geo-eight-steps.mjs --report                # 現状レポート生成
 *   node tools/ai-geo-eight-steps.mjs --check-config           # 設定状態確認
 *   node tools/ai-geo-eight-steps.mjs --help                   # このヘルプ
 *
 * オプション:
 *   --list                   ステップ一覧を表示
 *   --step <N>               指定ステップ（1-8）を実行
 *   --query <text>           関連クエリ（ステップ2/3/4/5の場合）
 *   --site <url>             対象サイトURL
 *   --all                    全ステップの状態確認とサマリー
 *   --report                 総合レポート生成
 *   --check-config           各ステップの設定状態を確認
 *   --output <path>          レポート出力先（既定はstdout）
 *   --json                   JSONで出力
 *   --help                   このヘルプを表示
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ─── ステップ定義 ──────────────────────────────────────────────

const STEPS = [
  {
    id: 1,
    title: 'ChatGPT Business Hub — 商家資料認領・外鏈監視',
    description: 'ChatGPT Business Hubで自社の商家資料を認領し、ChatGPTからの引用・外鏈を監視する。AI Overviewsで自社がどう表示されるかを確認。',
    tool: '手動: https://business.chatgpt.com にログインして設定',
    checkCmd: null,
  },
  {
    id: 2,
    title: 'GSC Generative AIレポート — AI Overviews/AI Mode確認',
    description: 'Google Search ConsoleのSearch Analytics API（scope: generativeAi）でAI OverviewsやAI Modeでの表示回数・クリックを計測。',
    tool: 'node tools/gsc-ai-search.mjs --fetch --dimensions page,date --days 30',
    checkCmd: 'node tools/gsc-ai-search.mjs --check',
  },
  {
    id: 3,
    title: 'Search Console Insights — 競合シェア比較',
    description: 'GSCデータから競合サイトのAI検索表示シェアを分析。独自にクエリ別の言及状況をスコアリング。',
    tool: 'node tools/ai-geo-eight-steps.mjs --step 3 --query "展示会ブース 制作"',
    checkCmd: null,
  },
  {
    id: 4,
    title: 'Bing AI Performance — Copilot引用・裏検索語',
    description: 'Bing Webmaster ToolsでCopilotからの引用状況と、AIが使った裏検索語（Hidden search terms）を把握。IndexNowで素早くインデックス。',
    tool: 'IndexNow送信: curl "https://www.bing.com/indexnow?url=<SITE>&key=<KEY>"',
    checkCmd: null,
  },
  {
    id: 5,
    title: 'Bing Opportunity Queries — 競合引用機会発掘',
    description: 'Bing Webmaster ToolsのOpportunity Queriesで自社が引用されていないクエリを発見し、コンテンツギャップを埋める。',
    tool: '手動: Bing Webmaster Tools → Reports → Opportunity Queries',
    checkCmd: null,
  },
  {
    id: 6,
    title: 'Microsoft Clarity — AI引用シェア無料追跡',
    description: 'Microsoft Clarityのセッション録画・ヒートマップで、AI検索参照元からの流入を無料で可視化。Organic Social + AI 流入をフィルター。',
    tool: '手動: https://clarity.microsoft.com にサイト追加して設定',
    checkCmd: null,
  },
  {
    id: 7,
    title: 'GA4 AIチャネル設定 — ChatGPT等の流入・CV計測',
    description: 'GA4でChatGPT/Gemini/Perplexity/Claude等のAI検索をカスタムチャネルとして定義し、流入とコンバージョンを個別計測。',
    tool: '手動: GA4管理画面 → チャネルグループ → カスタムチャネル定義追加',
    checkCmd: null,
  },
  {
    id: 8,
    title: 'GSCデータ定期エクスポート — 16ヶ月保持対応',
    description: 'GSCデータは16ヶ月で消える。定期的にCSV/JSONでエクスポートし、長期トレンドを保持。自動エクスポートのcron/schedule設定を提案。',
    tool: 'node tools/gsc-ai-search.mjs --fetch --days 30 --output gsc-export-<date>.csv',
    checkCmd: null,
  },
];

// ─── レポート生成 ──────────────────────────────────────────────

function generateReport(options = {}) {
  const lines = [];
  lines.push('# GEO/AI検索最適化 8ステップ レポート');
  lines.push('');
  lines.push(`生成日時: ${new Date().toISOString()}`);
  if (options.site) lines.push(`対象サイト: ${options.site}`);
  if (options.query) lines.push(`関連クエリ: ${options.query}`);
  lines.push('');

  let totalImplemented = 0;
  let totalPartial = 0;

  for (const step of STEPS) {
    const status = getStepStatus(step.id, options);
    const statusIcon = status === 'ready' ? '✅' : status === 'partial' ? '🟡' : '⬜';
    if (status === 'ready') totalImplemented++;
    if (status === 'partial') totalPartial++;

    lines.push(`## ステップ${step.id}: ${step.title}`);
    lines.push('');
    lines.push(`**状態**: ${statusIcon} ${statusLabel(status)}`);
    lines.push('');
    lines.push(`${step.description}`);
    lines.push('');
    lines.push(`**実行方法**: \`${step.tool}\``);
    lines.push('');
    if (step.checkCmd) {
      lines.push(`**事前確認**: \`${step.checkCmd}\``);
      lines.push('');
    }
    lines.push('---');
    lines.push('');
  }

  lines.push(`## サマリー`);
  lines.push('');
  lines.push(`| 指標 | 値 |`);
  lines.push(`|------|-----|`);
  lines.push(`| 合計ステップ | ${STEPS.length} |`);
  lines.push(`| 実装済み | ${totalImplemented} |`);
  lines.push(`| 一部実装 | ${totalPartial} |`);
  lines.push(`| 未着手 | ${STEPS.length - totalImplemented - totalPartial} |`);
  lines.push(`| 進捗率 | ${((totalImplemented + totalPartial * 0.5) / STEPS.length * 100).toFixed(0)}% |`);
  lines.push('');
  lines.push('### 次のアクション');
  lines.push('');
  lines.push('1. 未着手のステップから順に設定を進める');
  lines.push('2. `node tools/ai-geo-eight-steps.mjs --run-all` で全ステップ実行');
  lines.push('3. 各ツールの結果を確認し、不足を特定');
  lines.push('4. AI検索引用レポートと突き合わせて改善');

  return lines.join('\n');
}

function statusLabel(status) {
  switch (status) {
    case 'ready': return '実装済み・確認可能';
    case 'partial': return '一部実装・手動設定が必要';
    default: return '要手動設定';
  }
}

// 簡易的なステータス判定（ツールの存在確認ベース）
function getStepStatus(stepId, _options) {
  switch (stepId) {
    case 1:
      // ChatGPT Business Hub: 手動設定、ツールのみ提供
      return 'manual';
    case 2:
      // GSC AI Search: ツール確認
      try {
        fs.accessSync(path.join(__dirname, 'gsc-ai-search.mjs'), fs.constants.R_OK);
        return 'ready';
      } catch { return 'manual'; }
    case 3:
      // 内部分析
      return 'ready';
    case 4:
      // Bing/IndexNow: 手動設定が必要
      return 'manual';
    case 5:
      // Opportunity Queries: 手動
      return 'manual';
    case 6:
      // Clarity: 手動
      return 'manual';
    case 7:
      // GA4: 手動
      return 'manual';
    case 8:
      // エクスポート: ツール経由可能
      return 'partial';
    default:
      return 'manual';
  }
}

// ─── ステップ3: 競合シェア比較 ──────────────────────────────────

/**
 * 競合シェア分析を生成する（オフライン版、クエリベース）
 * @param {string} query 分析クエリ
 * @returns {Promise<{ query: string, steps: string[], estimatedMetrics: Object }>}
 */
async function analyzeCompetitiveShare(query) {
  return {
    query,
    timestamp: new Date().toISOString(),
    steps: [
      '1. ai-mention-checker で自社のAI引用状況を確認',
      '2. DuckDuckGo検索で競合の表示状況を調査',
      '3. SERPの上位10サイトをリストアップ',
      '4. 各サイトのAI引用可能性をスコアリング（JSON-LD有無/直接回答の有無/権威性）',
      '5. ギャップ分析: 自社に不足している要素を特定',
    ],
    estimatedMetrics: {
      scoreboard: [
        { metric: '自社の引用有無', source: 'ai-mention-checker --query' },
        { metric: '競合の引用数', source: '手動調査' },
        { metric: 'JSON-LD実装状況', source: '構造化データチェック' },
        { metric: '直接回答の質', source: '先頭2-4文の評価' },
      ],
    },
    recommendation: [
      '競合がAI引用されているクエリを特定',
      '自社ページの先頭2-4文に具体的数値+ブランド名を含める',
      'FAQ/Organization/ProductのJSON-LDを実装',
      'robots.txtでAIクローラーを許可（OAI-SearchBot/Google-Extended/PerplexityBot）',
    ],
  };
}

// ─── CLI表示 ──────────────────────────────────────────────────

function printStepList() {
  const lines = [];
  lines.push('# GEO/AI検索最適化 8ステップ');
  lines.push('');
  for (const step of STEPS) {
    const status = getStepStatus(step.id, {});
    const icon = status === 'ready' ? '✅' : status === 'partial' ? '🟡' : '⬜';
    lines.push(`## ${icon} ステップ${step.id}: ${step.title}`);
    lines.push('');
    lines.push(`${step.description}`);
    lines.push('');
    lines.push(`  実行: \`${step.tool}\``);
    if (step.checkCmd) lines.push(`  確認: \`${step.checkCmd}\``);
    lines.push('');

    // ヒント
    const hints = stepHints(step.id);
    if (hints.length > 0) {
      lines.push('  **ヒント**:');
      for (const h of hints) {
        lines.push(`  - ${h}`);
      }
      lines.push('');
    }
  }
  return lines.join('\n');
}

function stepHints(stepId) {
  switch (stepId) {
    case 1:
      return [
        'ChatGPT Business Hub で自社を認領すると、ChatGPT 回答内の引用元として表示される可能性が高まる',
        '外鏈（バックリンク）の増加は AI からの引用率向上に直結する',
      ];
    case 2:
      return [
        '生成AI検索データは2026年5月18日から利用可能',
        'クエリ別のデータは取得不可だが、ページ別のクリック・表示回数は把握できる',
        'CTRが低いページはAI Overviewsでのクリック率改善が必要',
      ];
    case 3:
      return [
        'ai-mention-checker で自社の引用有無をまず確認',
        'DuckDuckGo 検索結果で競合の表示状況を調査（無料・API不要）',
        '検索結果上位のサイトがAIに引用されやすい傾向',
      ];
    case 4:
      return [
        'Bing Copilot は従来の Bing 検索結果を参照するため、Bing でのインデックスが前提',
        'IndexNow を使うと Bing の再クロールを待たずに素早くインデックス可能',
        'URL 送信: https://www.bing.com/indexnow?url=<完全なURL>&key=<IndexNowキー>',
      ];
    case 5:
      return [
        'Bing Webmaster Tools → Reports → Opportunity Queries でアクセス',
        '「自社が表示されていないクエリ」が抽出できる',
        '該当クエリのコンテンツを追加することで引用機会を獲得',
      ];
    case 6:
      return [
        'Clarity は無料でセッション録画・ヒートマップ・ファネル分析が可能',
        '参照元フィルターで "chatgpt.com" "gemini.google.com" を設定',
        'Organic Social チャネルに AI 検索が含まれる場合があるのでフィルター調整が必要',
      ];
    case 7:
      return [
        'GA4 管理画面 → 管理 → チャネルグループ → カスタムチャネル定義',
        'ChatGPT: source =~ "chatgpt\\.com|chat\\.openai\\.com"',
        'Gemini: source =~ "gemini\\.google\\.com"',
        'Perplexity: source =~ "perplexity\\.ai"',
        'Claude: source =~ "claude\\.ai" または "claude\\.site"',
      ];
    case 8:
      return [
        'GSC データの保持期間は 16ヶ月（Google 公式）',
        '定期的なエクスポートを cron/スケジューラーで自動化推奨',
        'エクスポート形式: CSV（分析向け）または JSON（加工向け）',
        '既存ツール: gsc-ai-search.mjs --fetch --days 30 --output gsc-export-{date}.csv',
      ];
    default:
      return [];
  }
}

// ─── 設定チェック ──────────────────────────────────────────────

function checkConfig() {
  const results = [];
  const repoRoot = path.resolve(__dirname, '..');

  for (const step of STEPS) {
    const result = { step: step.id, title: step.title, status: 'unknown', details: [] };

    switch (step.id) {
      case 2: {
        // gsc-ai-search.mjs の認証状態確認
        const gscTool = path.join(__dirname, 'gsc-ai-search.mjs');
        const gscConfigs = [
          path.join(repoRoot, 'config', 'gsc-credentials.json'),
          path.join(repoRoot, 'config', 'google-sa.json'),
          path.join(repoRoot, 'keys', 'sheets-sa.json'),
        ];
        const toolExists = fs.existsSync(gscTool);
        const configExists = gscConfigs.some(c => fs.existsSync(c));
        if (toolExists && configExists) {
          result.status = 'ready';
          result.details.push('GSC認証情報あり、ツール利用可能');
        } else if (toolExists) {
          result.status = 'partial';
          result.details.push('ツールは存在するがGSC認証情報なし → config/gsc-credentials.json を設定');
        } else {
          result.status = 'missing';
          result.details.push('gsc-ai-search.mjs が見つかりません');
        }
        break;
      }
      default: {
        result.status = 'manual';
        result.details.push('手動設定が必要です（ツールガイド参照）');
        break;
      }
    }
    results.push(result);
  }

  return results;
}

function printConfigCheck() {
  const results = checkConfig();
  const lines = [];
  lines.push('# GEO/AI検索最適化 設定状態チェック');
  lines.push('');
  lines.push(`チェック日時: ${new Date().toISOString()}`);
  lines.push('');

  for (const r of results) {
    const icon = r.status === 'ready' ? '✅' : r.status === 'partial' ? '🟡' : r.status === 'missing' ? '❌' : '⬜';
    lines.push(`## ${icon} ステップ${r.step}: ${r.title}`);
    lines.push('');
    for (const d of r.details) lines.push(`- ${d}`);
    lines.push('');
  }

  return lines.join('\n');
}

// ─── ヘルプ ────────────────────────────────────────────────────

const HELPTEXT = `ai-geo-eight-steps.mjs — X-0099: GEO/AI検索最適化 8ステップ 統合管理ツール

使い方:
  node tools/ai-geo-eight-steps.mjs --list                   ステップ一覧
  node tools/ai-geo-eight-steps.mjs --step <N> [options]    指定ステップ実行
  node tools/ai-geo-eight-steps.mjs --all                   全ステップ状態確認
  node tools/ai-geo-eight-steps.mjs --report                総合レポート生成
  node tools/ai-geo-eight-steps.mjs --check-config          設定状態確認
  node tools/ai-geo-eight-steps.mjs --help                  このヘルプ

オプション:
  --list                   ステップ一覧を表示
  --step <N>               指定ステップ（1-8）を実行
  --query <text>           関連クエリ（主にステップ3）
  --site <url>             対象サイトURL
  --all                    全ステップの状態確認とサマリー
  --report                 総合レポート生成
  --check-config           各ステップの設定状態を確認
  --output <path>          レポート出力先（既定はstdout）
  --json                   JSONで出力
  --help                   このヘルプを表示

8ステップ一覧:
  Step 1: ChatGPT Business Hub — 商家資料認領・外鏈監視
  Step 2: GSC Generative AIレポート — AI Overviews/AI Mode
  Step 3: Search Console Insights — 競合シェア比較
  Step 4: Bing AI Performance — Copilot引用・裏検索語
  Step 5: Bing Opportunity Queries — 競合引用機会発掘
  Step 6: Microsoft Clarity — AI引用シェア無料追跡
  Step 7: GA4 AIチャネル設定 — ChatGPT等の流入・CV計測
  Step 8: GSCデータ定期エクスポート — 16ヶ月保持対応

詳細は docs/ai-news/20261217-x0099-geo-ai-search-8steps.md を参照。
`;

// ─── メイン ────────────────────────────────────────────────────

export async function main(argv = process.argv) {
  const args = parseArgs(argv);

  if (args.help) {
    process.stdout.write(HELPTEXT);
    return;
  }

  if (args.list) {
    process.stdout.write(printStepList());
    return;
  }

  if (args.checkConfig) {
    process.stdout.write(printConfigCheck());
    return;
  }

  if (args.step) {
    const stepNum = parseInt(args.step, 10);
    if (stepNum < 1 || stepNum > 8) {
      process.stderr.write(`エラー: ステップは1〜8を指定してください（指定: ${stepNum}）\n`);
      process.exitCode = 1;
      return;
    }

    const step = STEPS.find(s => s.id === stepNum);
    if (!step) {
      process.stderr.write(`エラー: ステップ${stepNum}が見つかりません\n`);
      process.exitCode = 1;
      return;
    }

    const output = await executeStep(step, args);
    process.stdout.write(output);

    if (args.output) {
      fs.writeFileSync(args.output, output, 'utf-8');
      process.stdout.write(`\n✅ 出力: ${args.output}\n`);
    }
    return;
  }

  if (args.report) {
    const report = generateReport(args);
    if (args.output) {
      fs.writeFileSync(args.output, report, 'utf-8');
      process.stdout.write(`✅ レポート出力: ${args.output}\n`);
    } else {
      process.stdout.write(report);
    }
    return;
  }

  if (args.all) {
    process.stdout.write('=== GEO/AI検索最適化 全ステップ状態 ===\n\n');
    process.stdout.write(printConfigCheck());
    process.stdout.write('\n');
    process.stdout.write(generateReport(args));
    return;
  }

  // デフォルト: ヘルプ表示
  process.stdout.write(HELPTEXT);
}

/**
 * 指定ステップを実行する
 * @param {{ id: number, title: string }} step
 * @param {Object} options
 * @returns {Promise<string>}
 */
async function executeStep(step, options) {
  const lines = [];
  lines.push(`## ステップ${step.id}: ${step.title}`);
  lines.push('');
  lines.push(`実行日時: ${new Date().toISOString()}`);
  lines.push('');

  switch (step.id) {
    case 1:
      lines.push('### ChatGPT Business Hub 設定ガイド');
      lines.push('');
      lines.push('1. https://business.chatgpt.com にアクセス');
      lines.push('2. 自社の商家資料を認領（Claim your Business Profile）');
      lines.push('3. プロフィール情報（住所・電話・営業時間・URL）を完全に記入');
      lines.push('4. ChatGPTでの表示を確認（"<自社名> 展示会" 等で検索）');
      lines.push('5. 外鏈（バックリンク）のモニタリング設定');
      lines.push('');
      lines.push('**注意**: ChatGPT Business Hub は一部地域・業種で利用不可の場合があります。');
      lines.push('代替として Google Business Profile の情報を充実させることで間接的に効果があります。');
      break;

    case 2:
      lines.push('### GSC Generative AI データ取得');
      lines.push('');
      lines.push('以下のコマンドで生成AI検索データを取得できます:');
      lines.push('');
      lines.push('```bash');
      lines.push(`node tools/gsc-ai-search.mjs --fetch --dimensions page,date --days 30`);
      lines.push('```');
      lines.push('');
      lines.push('事前に認証状態を確認:');
      lines.push('');
      lines.push('```bash');
      lines.push(`node tools/gsc-ai-search.mjs --check`);
      lines.push('```');
      lines.push('');
      lines.push('**注意**: 生成AI検索データが少ないサイトでは空の結果が返ることがあります。');
      lines.push('その場合は期間を広げるか、サイトがAI Overviewsの対象かを確認してください。');
      break;

    case 3:
      {
        const query = options.query || '展示会ブース 制作 大阪';
        lines.push(`### 競合シェア比較: "${query}"`);
        lines.push('');

        try {
          const analysis = await analyzeCompetitiveShare(query);
          lines.push(`分析日時: ${analysis.timestamp}`);
          lines.push('');
          lines.push('#### 分析手順');
          lines.push('');
          for (const s of analysis.steps) lines.push(`- ${s}`);
          lines.push('');
          lines.push('#### 推奨アクション');
          lines.push('');
          for (const r of analysis.recommendation) lines.push(`- ${r}`);
        } catch (err) {
          lines.push(`分析エラー: ${err.message}`);
          lines.push('代替: ai-mention-checker を使用して現在の状態を確認してください。');
        }
      }
      break;

    case 4:
      lines.push('### Bing AI Performance / IndexNow 設定ガイド');
      lines.push('');
      lines.push('#### IndexNow による高速インデックス');
      lines.push('');
      lines.push('1. IndexNow API Key を生成: https://www.bing.com/indexnow または SEOプラグインで自動生成');
      lines.push('2. API Key を https://<サイト>/<key>.txt で公開（確認用）');
      lines.push('3. 新規ページ・更新時に以下を送信:');
      lines.push('');
      lines.push('```bash');
      lines.push('curl "https://www.bing.com/indexnow?url=<SITE_URL>&key=<YOUR_KEY>"');
      lines.push('```');
      lines.push('');
      lines.push('#### Bing Webmaster Tools');
      lines.push('');
      lines.push('1. https://www.bing.com/webmaster にログイン');
      lines.push('2. サイトを追加 → 確認');
      lines.push('3. Reports → AI Performance で Copilot 引用状況を確認');
      lines.push('');
      lines.push('Bing Copilot の引用は Bing 検索結果をベースにしているため、');
      lines.push('Bingでのインデックスと Ranking が Copilot 引用に直結します。');
      break;

    case 5:
      lines.push('### Bing Opportunity Queries 設定ガイド');
      lines.push('');
      lines.push('1. Bing Webmaster Tools → Reports → Opportunity Queries');
      lines.push('2. 「自社が表示されていないクエリ」の一覧を確認');
      lines.push('3. 各クエリに対して:');
      lines.push('   - 自社に関連するか判定');
      lines.push('   - 該当するコンテンツが既にあるか確認');
      lines.push('   - 不足している場合は新規コンテンツを作成');
      lines.push('');
      lines.push('**ポイント**: Opportunity Queries は Google Search Console の');
      lines.push('「掲載順位が上がる可能性があるクエリ」に類似。Bing 独自のクエリ需要を把握できる。');
      break;

    case 6:
      lines.push('### Microsoft Clarity 設定ガイド');
      lines.push('');
      lines.push('1. https://clarity.microsoft.com にアクセス');
      lines.push('2. Microsoftアカウントでログイン（Bing Webmaster Toolsと同じアカウントでOK）');
      lines.push('3. 「Add project」→ サイトURLを入力 → トラッキングコードを設置');
      lines.push('4. AI検索流入のフィルター設定:');
      lines.push('   - Filters → Referrer → "chatgpt.com" を含む');
      lines.push('   - Filters → Referrer → "gemini.google.com" を含む');
      lines.push('   - Filters → Referrer → "perplexity.ai" を含む');
      lines.push('5. ヒートマップとセッション録画でAI検索ユーザーの行動を分析');
      lines.push('');
      lines.push('**無料**でセッション録画（最大1万セッション/月）とヒートマップが利用可能。');
      break;

    case 7:
      lines.push('### GA4 AIチャネル設定ガイド');
      lines.push('');
      lines.push('GA4 管理画面で以下のカスタムチャネル定義を追加:');
      lines.push('');
      lines.push('```');
      lines.push('チャネル名: AI Search (ChatGPT)');
      lines.push('条件: source が "chatgpt.com" または "chat.openai.com" を含む');
      lines.push('');
      lines.push('チャネル名: AI Search (Gemini)');
      lines.push('条件: source が "gemini.google.com" を含む');
      lines.push('');
      lines.push('チャネル名: AI Search (Perplexity)');
      lines.push('条件: source が "perplexity.ai" を含む');
      lines.push('');
      lines.push('チャネル名: AI Search (Claude)');
      lines.push('条件: source が "claude.ai" または "claude.site" を含む');
      lines.push('');
      lines.push('チャネル名: AI Search (AI Overviews)');
      lines.push('条件: source が "google.com" で query のランディングページが AI Overviews 経由');
      lines.push('```');
      lines.push('');
      lines.push('**設定手順**:');
      lines.push('1. GA4 → 管理 → チャネルグループ');
      lines.push('2. 新しいチャネルグループを作成 または デフォルトを複製');
      lines.push('3. 上記のカスタムチャネル定義を追加');
      lines.push('4. レポートと探索で「セッションのデフォルトチャネルグループ」でフィルター');
      break;

    case 8:
      lines.push('### GSCデータ定期エクスポート計画');
      lines.push('');
      lines.push('#### エクスポート頻度の提案');
      lines.push('');
      lines.push('| 頻度 | 期間 | 目的 |');
      lines.push('|------|------|------|');
      lines.push('| 毎週 | 直近90日 | 週次レポート作成、トレンド監視 |');
      lines.push('| 毎月 | 全期間 | 月次レポート、長期保存 |');
      lines.push('| 四半期 | 全期間 | 年次比較用の保存 |');
      lines.push('');
      lines.push('#### エクスポートコマンド');
      lines.push('');
      lines.push('```bash');
      lines.push('# 通常検索データ');
      lines.push('node tools/gsc-ai-search.mjs --fetch --days 30 --output gsc-export-$(date +%Y%m%d).csv');
      lines.push('');
      lines.push('# 生成AI検索データ');
      lines.push('node tools/gsc-ai-search.mjs --fetch --days 30 --output gsc-ai-export-$(date +%Y%m%d).csv');
      lines.push('```');
      lines.push('');
      lines.push('#### 自動化の提案');
      lines.push('');
      lines.push('- **Windows タスクスケジューラ**: 毎週月曜9時にエクスポートを自動実行');
      lines.push('- **GitHub Actions**: 月1回のスケジュール実行（workflow に追加可能）');
      lines.push('- **PowerShell スクリプト**: 簡易バックアップ用');
      break;

    default:
      lines.push(`ステップ${step.id}の実行方法はヘルプを参照してください。`);
  }

  return lines.join('\n');
}

// ─── 引数パース ──────────────────────────────────────────────

export function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    switch (argv[i]) {
      case '--help':
      case '-h':
        args.help = true;
        break;
      case '--list':
        args.list = true;
        break;
      case '--step':
        if (i + 1 < argv.length) args.step = argv[++i];
        break;
      case '--query':
        if (i + 1 < argv.length) args.query = argv[++i];
        break;
      case '--site':
        if (i + 1 < argv.length) args.site = argv[++i];
        break;
      case '--all':
        args.all = true;
        break;
      case '--report':
        args.report = true;
        break;
      case '--check-config':
        args.checkConfig = true;
        break;
      case '--output':
        if (i + 1 < argv.length) args.output = argv[++i];
        break;
      case '--json':
        args.json = true;
        break;
      default:
        // 未知のオプションは無視
        break;
    }
  }
  return args;
}

// ─── CLI実行 ──────────────────────────────────────────────────

if (isEntry(import.meta.url)) {
  main().catch(err => {
    process.stderr.write(`エラー: ${err.message}\n`);
    process.exitCode = 1;
  });
}

export { STEPS, generateReport, analyzeCompetitiveShare, checkConfig, getStepStatus };