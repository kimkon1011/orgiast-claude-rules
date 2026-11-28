#!/usr/bin/env node
/**
 * AI Question Converter — X-0034
 *
 * 既存キーワードを4型のAI質問（おすすめ/評判/比較/競合比較）に変換し、
 * 実際のAIに質問して自社（オージャスト）が出現するか記録する。
 *
 * Usage:
 *   node tools/ai-question-converter.mjs                         # 既定キーワードで実行
 *   node tools/ai-question-converter.mjs --keywords "展示会ブース 制作,イベント ブース デザイン"
 *   node tools/ai-question-converter.mjs --keywords-file ./kw.txt
 *   node tools/ai-question-converter.mjs --provider gemini       # プロバイダ指定
 *   node tools/ai-question-converter.mjs --dry-run               # 質問生成のみ（API呼ばない）
 *   node tools/ai-question-converter.mjs --output ./report.json  # 出力先指定
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// ============================================================
// 設定
// ============================================================

const DEFAULT_KEYWORDS = [
  '展示会ブース 制作',
  'イベント ブース デザイン',
];

// 自社名（出現チェック対象）
const OUR_COMPANY = 'オージャスト';
const OUR_COMPANY_EN = 'orgiast';

// 自社で決めた競合名（AIに勝手な社名を足させない）
const COMPETITOR_NAMES = [
  '乃村工藝社',
  '博展',
  'ムラヤマ',
  '丹青社',
  'スペース',
];

// 既定プロバイダ（料金が安い方から）
const DEFAULT_PROVIDER = 'deepseek';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// LLM-ask のパス（このスクリプトからの相対パス）
const LLM_ASK = path.resolve(__dirname, 'llm-ask.mjs');

// 出力先
const OUTPUT_DIR = path.resolve(__dirname, '..', 'outputs', 'X-0034');

// リポジトリルート
const REPO_ROOT = path.resolve(__dirname, '..');

// ============================================================
// 4型質問生成
// ============================================================

/**
 * キーワードから4型の質問文を生成する
 * 競合名は自社で決めた社名だけ入れ、AIに勝手な社名を足させない
 */
function generateQuestions(keyword) {
  const kw = keyword.trim();
  return [
    {
      type: 'おすすめ',
      question: `${kw}でおすすめの会社は？`,
      description: `おすすめの会社を聞く`,
    },
    {
      type: '評判',
      question: `${kw}の評判は？`,
      description: `${kw}の評判を聞く`,
    },
    {
      type: '比較',
      question: `${kw} 会社 比較`,
      description: `${kw}の会社同士の比較を聞く`,
    },
    {
      type: '競合比較',
      // 競合名は自社で決めた社名だけ入れる
      question: `${OUR_COMPANY}と${COMPETITOR_NAMES[0]}の違いは？`,
      description: `${OUR_COMPANY}と競合の違いを聞く`,
    },
  ];
}

// ============================================================
// LLM呼び出し
// ============================================================

function askLLM(question, provider) {
  try {
    const result = spawnSync('node', [
      LLM_ASK,
      '--provider', provider,
      question,
      '--max', '2000',
      '--no-persist',
    ], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      timeout: 120_000,
      maxBuffer: 16 * 1024 * 1024,
      shell: true, // Windows では shell 経由の方が確実
    });

    if (result.error) {
      return `[ERROR] ${result.error.message}`;
    }
    if (result.status !== 0) {
      const stderr = (result.stderr || '').trim();
      return `[ERROR] exit ${result.status}: ${stderr.slice(0, 200)}`;
    }
    return (result.stdout || '').trim();
  } catch (err) {
    return `[ERROR] ${err.message || 'LLM呼び出し失敗'}`;
  }
}

// ============================================================
// 自社出現チェック
// ============================================================

/**
 * レスポンス内に自社名が出現するかチェックする
 */
function checkOurCompany(response) {
  if (!response || response.startsWith('[ERROR]')) return { found: false, method: 'error' };

  const foundJa = response.includes(OUR_COMPANY);
  const foundEn = response.toLowerCase().includes(OUR_COMPANY_EN.toLowerCase());

  // 出現箇所の抜粋（最初の100文字程度）
  let excerpt = '';
  if (foundJa || foundEn) {
    const keywords = [OUR_COMPANY, OUR_COMPANY_EN];
    for (const kw of keywords) {
      const idx = response.toLowerCase().indexOf(kw.toLowerCase());
      if (idx >= 0) {
        const start = Math.max(0, idx - 20);
        const end = Math.min(response.length, idx + kw.length + 40);
        excerpt = response.slice(start, end).replace(/\n/g, ' ');
        break;
      }
    }
  }

  return { found: foundJa || foundEn, excerpt, responseLength: response.length };
}

// ============================================================
// レポート出力
// ============================================================

function formatReport(results, provider) {
  const lines = [];
  lines.push(`# AI質問変換レポート X-0034`);
  lines.push(`実行日時: ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`);
  lines.push(`プロバイダ: ${provider}`);
  lines.push('');

  // 集計
  const total = results.length;
  const found = results.filter(r => r.found).length;
  lines.push(`## サマリ`);
  lines.push(`- 質問数: ${total}`);
  lines.push(`- 「${OUR_COMPANY}」出現: ${found}/${total} (${(found / total * 100).toFixed(0)}%)`);
  lines.push(`- 出現しなかった質問: ${total - found}`);
  lines.push('');

  // 各質問の結果
  lines.push(`## 詳細結果`);
  lines.push('');
  for (const r of results) {
    const status = r.found ? '✅ 出現' : '❌ 未出現';
    lines.push(`### ${r.type}: ${r.question}`);
    lines.push(`- ステータス: ${status}`);
    lines.push(`- キーワード: ${r.keyword}`);
    if (r.excerpt) {
      lines.push(`- 出現箇所: ${r.excerpt}`);
    }
    if (r.responseLength) {
      lines.push(`- 応答長: ${r.responseLength}文字`);
    }
    lines.push('');
    lines.push('```');
    lines.push(r.response.slice(0, 600) + (r.response.length > 600 ? '\n...[以降省略]...' : ''));
    lines.push('```');
    lines.push('');
  }

  // 出てこない質問の対策案
  const missing = results.filter(r => !r.found);
  if (missing.length > 0) {
    lines.push(`## 対策が必要な質問（${OUR_COMPANY}が出現しなかったもの）`);
    lines.push('');
    for (const m of missing) {
      lines.push(`### ❌ ${m.type}: ${m.question}`);
      lines.push(`- 対象キーワード: ${m.keyword}`);
      lines.push('- 改善案:');
      lines.push(`  - 「${m.keyword}」に関連する施工事例ページを充実させる`);
      lines.push(`  - 該当キーワードでSEO対策したサービスページを作成する`);
      lines.push(`  - 競合比較ページを作成し、${OUR_COMPANY}の強みを具体的なデータで示す`);
      lines.push('');
    }
  }

  return lines.join('\n');
}

// ============================================================
// メイン
// ============================================================

async function main() {
  const args = process.argv.slice(2);
  const isDryRun = args.includes('--dry-run');
  const outputPath = (() => {
    const i = args.indexOf('--output');
    return i >= 0 && args[i + 1] ? path.resolve(args[i + 1]) : null;
  })();
  const provider = (() => {
    const i = args.indexOf('--provider');
    return i >= 0 && args[i + 1] ? args[i + 1] : DEFAULT_PROVIDER;
  })();

  // キーワード取得
  let keywords;
  const kwIdx = args.indexOf('--keywords');
  if (kwIdx >= 0 && args[kwIdx + 1]) {
    keywords = args[kwIdx + 1].split(',').map(s => s.trim()).filter(Boolean);
  } else {
    const kwFileIdx = args.indexOf('--keywords-file');
    if (kwFileIdx >= 0 && args[kwFileIdx + 1]) {
      const content = fs.readFileSync(args[kwFileIdx + 1], 'utf8');
      keywords = content.split('\n').map(s => s.trim()).filter(Boolean);
    } else {
      keywords = [...DEFAULT_KEYWORDS];
    }
  }

  console.error(`[X-0034] キーワード: ${keywords.join(', ')}`);
  console.error(`[X-0034] プロバイダ: ${provider}`);
  console.error(`[X-0034] ドライラン: ${isDryRun}`);
  console.error('');

  // 質問生成
  const allQuestions = [];
  for (const kw of keywords) {
    const qs = generateQuestions(kw);
    allQuestions.push(...qs);
  }

  console.error(`[X-0034] 生成した質問: ${allQuestions.length}件`);
  for (const q of allQuestions) {
    console.error(`  [${q.type}] ${q.question}`);
  }
  console.error('');

  if (isDryRun) {
    console.log(JSON.stringify(allQuestions, null, 2));
    return;
  }

  // LLM実行
  const results = [];
  for (let i = 0; i < allQuestions.length; i++) {
    const q = allQuestions[i];
    console.error(`[${i + 1}/${allQuestions.length}] ${q.type}: ${q.question}`);
    const response = askLLM(q.question, provider);
    const check = checkOurCompany(response);
    results.push({
      keyword: keywords.find(kw => q.question.includes(kw.replace(/ .*$/, ''))) || keywords[0],
      type: q.type,
      question: q.question,
      response,
      found: check.found,
      excerpt: check.excerpt,
      responseLength: check.responseLength,
    });
    console.error(`  → ${check.found ? '✅ 出現' : '❌ 未出現'} (${check.responseLength}文字)`);
    // レート制限に優しい間隔
    if (i < allQuestions.length - 1) {
      const delay = 2000;
      console.error(`  ${delay}ms待機...`);
      await new Promise(r => setTimeout(r, delay));
    }
  }

  // レポート生成
  const report = formatReport(results, provider);
  const summary = {
    executedAt: new Date().toISOString(),
    provider,
    totalQuestions: results.length,
    foundCount: results.filter(r => r.found).length,
    missingCount: results.filter(r => !r.found).length,
    companyName: OUR_COMPANY,
    keywords,
    details: results.map(r => ({
      keyword: r.keyword,
      type: r.type,
      question: r.question,
      found: r.found,
      excerpt: r.excerpt,
    })),
  };

  // 出力
  if (outputPath) {
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, JSON.stringify(summary, null, 2), 'utf8');
    console.error(`[X-0034] JSON結果を出力: ${outputPath}`);
  }

  // 規定の出力ディレクトリにも保存
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const reportPath = path.join(OUTPUT_DIR, 'report.md');
  fs.writeFileSync(reportPath, report, 'utf8');
  console.error(`[X-0034] レポートを出力: ${reportPath}`);

  const jsonPath = path.join(OUTPUT_DIR, 'result.json');
  fs.writeFileSync(jsonPath, JSON.stringify(summary, null, 2), 'utf8');
  console.error(`[X-0034] JSON結果を出力: ${jsonPath}`);

  // 標準出力にも結果を表示
  console.log(report);
}

main().catch(err => {
  console.error('[X-0034] エラー:', err.message);
  process.exit(1);
});