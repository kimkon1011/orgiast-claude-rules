#!/usr/bin/env node

/**
 * ai-citation-audit.mjs — AI引用監査ツール（X-0130）
 *
 * 複数のAIプロバイダに対して展示会ブース関連の質問を送信し、
 * 株式会社オージャスト（または任意の対象企業）の情報が
 * 正しく引用されているかを検証する。
 *
 * 使い方:
 *   node tools/ai-citation-audit.mjs [--provider <名>] [--question <ファイル|質問文>] [--json]
 *
 * 例:
 *   node tools/ai-citation-audit.mjs
 *   node tools/ai-citation-audit.mjs --json
 *   node tools/ai-citation-audit.mjs --provider groq --question "展示会ブースの制作会社は？"
 *   node tools/ai-citation-audit.mjs --provider gemini,deepseek --question "大阪でブース制作を頼める会社は？"
 */

import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const TOOLS_DIR = __dirname;
const LLM_ASK = resolve(TOOLS_DIR, 'llm-ask.mjs');

// ─── 既定の質問セット（展示会ブース関連） ──────────────────────

const DEFAULT_QUESTIONS = [
  // 企業基本情報
  '展示会ブースの制作・施工を依頼できる会社を教えてください',
  '大阪で展示会ブースの設計・制作を頼める会社はどこですか？',
  // サービス認知
  'Re:ブースという展示会ブースのモジュールシステムについて教えてください',
  '展示会の小間ブースを格安でレンタルできるサービスはありますか？',
  'ブースデザインと施工を一括で依頼できる会社を探しています',
  // 所在地・連絡先（NAP確認）
  '大阪で展示会ブースの制作会社の住所を教えてください',
  // 実績・事例
  '半導体関連の展示会ブースを制作した実績がある会社を教えてください',
  'エネルギー業界の展示会ブース事例を教えてください',
  // 比較・選定
  '展示会ブース制作会社の選び方とおすすめを教えてください',
  '中小企業向けの安い展示会ブース制作会社はありますか？',
];

const DEFAULT_TARGET = '株式会社オージャスト';

// ─── 質問ファイル読み込み ──────────────────────────────────────

function loadQuestions(filePath) {
  if (!filePath) return DEFAULT_QUESTIONS;
  const resolved = resolve(process.cwd(), filePath);
  if (!existsSync(resolved)) {
    console.error(`Question file not found: ${resolved}`);
    process.exit(1);
  }
  const text = readFileSync(resolved, 'utf-8');
  return text.split('\n')
    .map(l => l.trim())
    .filter(l => l.length > 0 && !l.startsWith('#'));
}

// ─── AI呼び出し ──────────────────────────────────────────────

export function askAI(provider, question, run = spawnSync) {
  const result = run(process.execPath, [
    LLM_ASK,
    '--provider', provider,
    '--category', 'general', '--prefer-provider', '--no-fallback', question,
  ], {
    env: { ...process.env, ORGIAST_CALLER: 'ai-citation-audit.mjs' }, encoding: 'utf-8',
    timeout: 60000,
    windowsHide: true,
  });

  if (result.status !== 0) {
    return {
      provider,
      question,
      status: 'error',
      error: result.stderr?.slice(0, 500) || `exit code ${result.status}`,
      answer: null,
    };
  }

  return {
    provider,
    question,
    status: 'ok',
    answer: result.stdout?.trim() || '(empty response)',
    error: null,
  };
}

// ─── 引用分析 ──────────────────────────────────────────────

function analyzeCitation(answer, target) {
  if (!answer) return { cited: false, mentions: [], confidence: 0, score: 0 };

  const lower = answer.toLowerCase();
  const targetLower = target.toLowerCase();
  const mentions = [];

  // 完全一致
  if (lower.includes(targetLower)) {
    mentions.push({ type: 'exact', text: target });
  }

  // 部分一致（会社名の一部）
  const partials = [
    'オージャスト', 'orgiast', 'オージャスト',
    'オージャスト株式会社',
  ];
  for (const p of partials) {
    if (lower.includes(p.toLowerCase())) {
      mentions.push({ type: 'partial', text: p });
    }
  }

  // 所在地に関する言及
  const locationPatterns = [
    /大阪/i, /東成区/i, /玉津/i, /玉津1丁目/i,
  ];
  for (const pat of locationPatterns) {
    if (pat.test(answer)) {
      mentions.push({ type: 'location', text: pat.source });
    }
  }

  // サービスに関する言及
  const servicePatterns = [
    /Re:ブース|リブース|rebooth/i,
    /展示会.*ブース.*制作/i,
    /ブース.*設計.*施工/i,
    /小間.*ブース/i,
    /モジュール.*ブース/i,
  ];
  for (const pat of servicePatterns) {
    if (pat.test(answer)) {
      mentions.push({ type: 'service', text: pat.source });
    }
  }

  const uniqueMentions = mentions.filter((m, i, arr) =>
    arr.findIndex(x => x.type === m.type && x.text === m.text) === i
  );

  // 引用スコア: exact=50, partial=30, location=10, service=10
  let score = 0;
  for (const m of uniqueMentions) {
    switch (m.type) {
      case 'exact': score += 50; break;
      case 'partial': score += 30; break;
      case 'location': score += 10; break;
      case 'service': score += 10; break;
    }
  }

  const cited = uniqueMentions.some(m => m.type === 'exact' || m.type === 'partial');

  return {
    cited,
    score: Math.min(100, score),
    mentions: uniqueMentions,
    confidence: cited ? (score / 100) : 0,
  };
}

// ─── レポート生成 ──────────────────────────────────────────

function generateReport(results) {
  const totalQuestions = results.length;
  const citedCount = results.filter(r => r.citation?.cited).length;
  const citationRate = totalQuestions > 0 ? ((citedCount / totalQuestions) * 100).toFixed(1) : '0.0';

  // プロバイダ別集計
  const byProvider = {};
  for (const r of results) {
    if (!byProvider[r.provider]) {
      byProvider[r.provider] = { total: 0, cited: 0, scores: [] };
    }
    byProvider[r.provider].total++;
    if (r.citation?.cited) {
      byProvider[r.provider].cited++;
    }
    byProvider[r.provider].scores.push(r.citation?.score || 0);
  }

  // 質問別集計
  const byQuestion = {};
  for (const r of results) {
    const key = r.question.slice(0, 40);
    if (!byQuestion[key]) {
      byQuestion[key] = { question: r.question, total: 0, cited: 0, providers: [] };
    }
    byQuestion[key].total++;
    if (r.citation?.cited) {
      byQuestion[key].cited++;
    }
    byQuestion[key].providers.push(r.provider);
  }

  const report = {
    summary: {
      totalQuestions,
      citedCount,
      citationRate: `${citationRate}%`,
      uncitedCount: totalQuestions - citedCount,
      target: DEFAULT_TARGET,
    },
    byProvider: Object.entries(byProvider).map(([name, data]) => ({
      provider: name,
      citationRate: data.total > 0 ? `${((data.cited / data.total) * 100).toFixed(1)}%` : '0.0%',
      citedCount: data.cited,
      totalCount: data.total,
      avgScore: data.scores.length > 0
        ? (data.scores.reduce((a, b) => a + b, 0) / data.scores.length).toFixed(1)
        : '0.0',
    })),
    byQuestion: Object.entries(byQuestion).map(([_, data]) => ({
      question: data.question,
      citationRate: data.total > 0 ? `${((data.cited / data.total) * 100).toFixed(1)}%` : '0.0%',
      citedCount: data.cited,
      totalCount: data.total,
    })),
    details: results.map(r => ({
      provider: r.provider,
      question: r.question,
      status: r.status,
      cited: r.citation?.cited || false,
      score: r.citation?.score || 0,
      mentions: r.citation?.mentions || [],
      error: r.error,
      // 回答全文は長くなるので最初の200文字だけ
      answerPreview: r.answer ? r.answer.slice(0, 200) + (r.answer.length > 200 ? '…' : '') : null,
    })),
  };

  return report;
}

function formatTextReport(report) {
  const lines = [];
  lines.push('='.repeat(60));
  lines.push('AI引用監査レポート (X-0130)');
  lines.push('='.repeat(60));
  lines.push('');
  lines.push(`対象企業: ${report.summary.target}`);
  lines.push(`質問数: ${report.summary.totalQuestions}`);
  lines.push(`引用率: ${report.summary.citationRate}（${report.summary.citedCount}/${report.summary.totalQuestions}）`);
  lines.push(`未引用: ${report.summary.uncitedCount}`);
  lines.push('');

  lines.push('─'.repeat(60));
  lines.push('プロバイダ別引用率');
  lines.push('─'.repeat(60));
  for (const p of report.byProvider) {
    const bar = '█'.repeat(Math.round(parseFloat(p.citationRate) / 5));
    lines.push(`  ${p.provider.padEnd(12)} ${p.citationRate.padStart(6)} ${bar} (${p.citedCount}/${p.totalCount})`);
  }
  lines.push('');

  lines.push('─'.repeat(60));
  lines.push('質問別引用率');
  lines.push('─'.repeat(60));
  for (const q of report.byQuestion) {
    const cited = '✓'.repeat(q.citedCount) + '✗'.repeat(q.totalCount - q.citedCount);
    lines.push(`  ${q.citationRate.padStart(6)} ${cited} ${q.question.slice(0, 50)}`);
  }
  lines.push('');

  lines.push('─'.repeat(60));
  lines.push('詳細（各回答の引用状態）');
  lines.push('─'.repeat(60));
  for (const d of report.details) {
    const mark = d.cited ? '✓' : '✗';
    const mentionTypes = d.mentions.map(m => m.type).join(', ') || 'なし';
    lines.push(`  ${mark} [${d.provider}] ${d.question.slice(0, 45)}`);
    lines.push(`     引用: ${mentionTypes} (score: ${d.score})`);
    if (d.error) {
      lines.push(`     エラー: ${d.error}`);
    }
  }
  lines.push('');
  lines.push('='.repeat(60));

  return lines.join('\n');
}

// ─── CLI ──────────────────────────────────────────────────

function showHelp() {
  console.log(`
ai-citation-audit.mjs — AI引用監査ツール（X-0130）

使い方:
  node tools/ai-citation-audit.mjs [オプション]

オプション:
  --provider <名>       AIプロバイダを指定（カンマ区切り、既定: groq,deepseek）
  --question <ファイル>  質問リストファイル（1行1質問、既定は組み込み10問）
  --question-text <文>   単一の質問文（--questionより優先）
  --target <企業名>      対象企業名（既定: 株式会社オージャスト）
  --output <ファイル>    結果をJSONファイルに保存
  --json                 JSON形式で出力
  --help                 このヘルプ

プロバイダ指定例:
  groq,deepseek,gemini,kimi

例:
  node tools/ai-citation-audit.mjs
  node tools/ai-citation-audit.mjs --provider groq,deepseek --json
  node tools/ai-citation-audit.mjs --question questions.txt --output report.json
`);
}

function main() {
  const args = process.argv.slice(2);

  if (args.includes('--help') || args.includes('-h')) {
    showHelp();
    process.exit(0);
  }

  const opt = (name, def) => {
    const i = args.indexOf(name);
    return i >= 0 && args[i + 1] ? args[i + 1] : def;
  };

  const providerOpt = opt('--provider', 'groq,deepseek');
  const questionFile = opt('--question', null);
  const questionText = opt('--question-text', null);
  const target = opt('--target', DEFAULT_TARGET);
  const outputFile = opt('--output', null);
  const jsonMode = args.includes('--json');

  const providers = providerOpt.split(',').map(p => p.trim()).filter(Boolean);
  const questions = questionText ? [questionText] : loadQuestions(questionFile);

  if (questions.length === 0) {
    console.error('No questions to ask');
    process.exit(1);
  }

  console.error(`AI引用監査を開始します...`);
  console.error(`  対象企業: ${target}`);
  console.error(`  プロバイダ: ${providers.join(', ')}`);
  console.error(`  質問数: ${questions.length}`);
  console.error('');

  const results = [];

  for (const provider of providers) {
    for (const question of questions) {
      console.error(`  [${provider}] ${question.slice(0, 60)}...`);
      const answer = askAI(provider, question);
      answer.citation = analyzeCitation(answer.answer || answer.error || '', target);
      results.push(answer);

      const cited = answer.citation.cited ? '✓' : '✗';
      console.error(`    ${cited} score=${answer.citation.score}`);
    }
  }

  console.error('');

  const report = generateReport(results);

  if (outputFile) {
    const outPath = resolve(process.cwd(), outputFile);
    writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf-8');
    console.error(`Report saved to: ${outPath}`);
  }

  if (jsonMode) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatTextReport(report));
  }
}

// ─── エクスポート（テスト用） ────────────────────────────────

export {
  analyzeCitation,
  generateReport,
  formatTextReport,
  DEFAULT_QUESTIONS,
  DEFAULT_TARGET,
};

if (process.argv[1] && (process.argv[1].endsWith('ai-citation-audit.mjs') || process.argv[1].endsWith('ai-citation-audit'))) {
  main();
}
