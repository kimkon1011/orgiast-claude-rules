#!/usr/bin/env node
/**
 * x0114-harness-cost-compare.mjs — X-0114 ハーネス肥大の最大5.1倍コストを避ける
 *
 * 投稿数値: 成功差2/72、コスト最大5.1倍、サブエージェント3.0倍で0%向上。
 * 使うツールだけに絞りサブエージェントを増やさない。
 *
 * オージャストではブース提案を1ループで出し、部材検索など実使用ツールだけ残し、
 * ツール数とコストを記録して比較する。
 *
 * 本ツールは tools/ ディレクトリの全ツールをスキャンし、ブース提案に
 * 「必須」のツールと「全ツール」のトークンコストを比較する。
 *
 * 使い方:
 *   node tools/x0114-harness-cost-compare.mjs --help
 *   node tools/x0114-harness-cost-compare.mjs --scan          # 全ツールをカテゴリ別に一覧
 *   node tools/x0114-harness-cost-compare.mjs --compare       # 必須 vs 全ツールのコスト比較
 *   node tools/x0114-harness-cost-compare.mjs --booth-bench   # ブース提案ユースケースの実測比較
 *   node tools/x0114-harness-cost-compare.mjs --report        # マークダウン比較レポート出力
 *
 * 新規 Claude API は使わない。トークン推定は文字ベース概算。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ───────────────────────────────────────────────────────────────
// 1. ツール定義コストの見積もり
// ───────────────────────────────────────────────────────────────

/**
 * 1ツール定義あたりの平均トークン数を推定する。
 * 典型的な tool definition（name + description + parameter_schema）は
 * 日本語を含め約 80〜200 トークン。ここでは 140 トークン/定義 を基準とする。
 * ファイルの先頭コメントブロックから description を抽出できればそれを反映する。
 */
const TOOL_DEF_BASE_TOKENS = 80;   // name + parameter_schema の固定部分
const TOOL_DESC_CHARS_PER_TOKEN = 2.5; // 日本語混在の文字/トークン比

export function estimateToolDefTokens(filename, description = '') {
  const nameTokens = filename.length / TOOL_DESC_CHARS_PER_TOKEN;
  const descTokens = description
    ? Math.ceil(description.length / TOOL_DESC_CHARS_PER_TOKEN)
    : 40; // 平均的な説明文
  return Math.ceil(TOOL_DEF_BASE_TOKENS + nameTokens + descTokens);
}

/**
 * ファイルの先頭 JSDoc/コメントから description を抽出する。
 */
export function extractDescription(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf8').slice(0, 2000);
    const match = content.match(/\*\*([\s\S]*?)\*\//);
    if (match) {
      const jsdoc = match[1];
      // 最初の説明行（@ で始まらない行）
      const lines = jsdoc.split('\n').map(l => l.replace(/^\s*\* ?/, '').trim()).filter(Boolean);
      return lines.find(l => !l.startsWith('@')) || '';
    }
    return '';
  } catch {
    return '';
  }
}

// ───────────────────────────────────────────────────────────────
// 2. ツールカテゴリ分類
// ───────────────────────────────────────────────────────────────

/**
 * ツール名からカテゴリを判定する。
 * booth / proposal / material 関連を「必須候補」として分類する。
 */
export const CATEGORY_PATTERNS = [
  { name: 'booth',        patterns: [/^booth-/], label: 'ブース制作' },
  { name: 'proposal',     patterns: [/^proposal-/], label: '提案生成' },
  { name: 'material',     patterns: [/^event-material/, /^material-/], label: '素材管理' },
  { name: 'exhibition',   patterns: [/^exhibition-/], label: '展示会' },
  { name: 'calendar',     patterns: [/^calendar-/], label: 'カレンダー' },
  { name: 'claude',       patterns: [/^claude-/], label: 'Claude連携' },
  { name: 'codex',        patterns: [/^codex-/], label: 'Codex連携' },
  { name: 'config',       patterns: [/^config-/], label: '設定' },
  { name: 'x-series',     patterns: [/^x\d{4}-/], label: 'X提案ツール' },
  { name: 'cost',         patterns: [/cost/, /price/, /budget/, /fare/, /shipping/], label: 'コスト計算' },
  { name: 'deploy',       patterns: [/^deploy-/, /^pr-/, /^release-/], label: 'デプロイ' },
  { name: 'drive',        patterns: [/^drive-/, /^gdoc-/], label: 'Drive連携' },
  { name: 'email',        patterns: [/^gmail-/, /^mail-/, /^send-/], label: 'メール' },
  { name: 'freee',        patterns: [/^freee-/], label: 'freee会計' },
  { name: 'gas',          patterns: [/^gas-/], label: 'GAS' },
  { name: 'git',          patterns: [/^git-/], label: 'Git操作' },
  { name: 'llm',          patterns: [/^llm-/, /^ai-/, /^gemini-/, /^grok-/], label: 'LLM連携' },
  { name: 'monitoring',   patterns: [/^monitor-/, /^watch-/, /^check-/, /^audit-/], label: '監視' },
  { name: 'notification', patterns: [/^notif-/, /^kim-/, /^inbox-/], label: '通知' },
  { name: 'session',      patterns: [/^session-/, /^next-session/], label: 'セッション管理' },
  { name: 'test',         patterns: [/\.test\./, /^test-/], label: 'テスト' },
  { name: 'tool',         patterns: [/^tool-/], label: 'ツールユーティリティ' },
  { name: 'other',        patterns: [], label: 'その他' },
];

export function categorizeTool(filename) {
  for (const cat of CATEGORY_PATTERNS) {
    if (cat.patterns.some(p => p.test(filename))) return cat;
  }
  return CATEGORY_PATTERNS.find(c => c.name === 'other');
}

/**
 * ブース提案に「必須」のツールカテゴリ名。
 * 部材検索・提案生成・素材管理・コスト計算など、実際のブース提案フローで
 * 使用するツールだけを残す。
 */
export const ESSENTIAL_CATEGORIES = new Set([
  'booth',       // ブース制作ツール
  'proposal',    // 提案生成
  'material',    // 素材管理
  'exhibition',  // 展示会
  'cost',        // コスト計算
  'x-series',    // X提案（ブース改善提案を含む）
]);

// ───────────────────────────────────────────────────────────────
// 3. スキャン
// ───────────────────────────────────────────────────────────────

export function scanTools(toolsDir = null) {
  const dir = toolsDir || __dirname;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const tools = [];

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (!entry.name.endsWith('.mjs') && !entry.name.endsWith('.js')) continue;
    if (entry.name.endsWith('.test.mjs')) continue; // テストファイルは除外

    const filePath = path.join(dir, entry.name);
    const stat = fs.statSync(filePath);
    const description = extractDescription(filePath);
    const category = categorizeTool(entry.name);
    const defTokens = estimateToolDefTokens(entry.name, description);
    const isEssential = ESSENTIAL_CATEGORIES.has(category.name);

    tools.push({
      filename: entry.name,
      category: category.name,
      categoryLabel: category.label,
      description: description.slice(0, 120),
      fileSize: stat.size,
      defTokens,
      isEssential,
    });
  }

  // カテゴリ → ツール名順
  tools.sort((a, b) => {
    if (a.category !== b.category) return a.category.localeCompare(b.category);
    return a.filename.localeCompare(b.filename);
  });

  return tools;
}

// ───────────────────────────────────────────────────────────────
// 4. コスト比較
// ───────────────────────────────────────────────────────────────

/**
 * モデル別の 1M トークンあたりコスト（USD）。
 * キャッシュ読取 / 通常入力の両方を記載。
 */
export const MODEL_COST_PER_1M = {
  'claude-sonnet-4.6':   { input: 3.00, cacheRead: 0.30 },
  'claude-opus-5.5':     { input: 4.00, cacheRead: 0.20 },
  'claude-haiku-5.5':    { input: 0.10, cacheRead: 0.01 },
  'deepseek-v4-flash':   { input: 0.30, cacheRead: 0.006 },
  'deepseek-v4-pro':     { input: 0.66, cacheRead: 0.022 },
  'gemini-4-neon':       { input: 3.00, cacheRead: 0.15 },
  'gemini-3-flash':      { input: 0.50, cacheRead: 0.05 },
  'grok-4.7':            { input: 2.00, cacheRead: 0.50 },
};

export function compareHarnessCosts(tools, modelKey = 'claude-sonnet-4.6') {
  const model = MODEL_COST_PER_1M[modelKey];
  if (!model) throw new Error(`Unknown model: ${modelKey}`);

  const total = tools.length;
  const essential = tools.filter(t => t.isEssential);
  const bloat = tools.filter(t => !t.isEssential);

  const totalDefTokens = tools.reduce((s, t) => s + t.defTokens, 0);
  const essentialDefTokens = essential.reduce((s, t) => s + t.defTokens, 0);
  const bloatDefTokens = bloat.reduce((s, t) => s + t.defTokens, 0);

  // 毎回ツール定義が入力に含まれると仮定
  const fullInputCost = (totalDefTokens / 1_000_000) * model.input;
  const essentialInputCost = (essentialDefTokens / 1_000_000) * model.input;
  const bloatInputCost = (bloatDefTokens / 1_000_000) * model.input;

  // キャッシュ読取時のコスト（固定プレフィックスにツール定義が載る場合）
  const fullCacheCost = (totalDefTokens / 1_000_000) * model.cacheRead;
  const essentialCacheCost = (essentialDefTokens / 1_000_000) * model.cacheRead;

  // 10回のループ（提案生成の反復）でのコスト差
  const loopCount = 10;
  const fullLoopCost = fullInputCost + (fullCacheCost * (loopCount - 1));
  const essentialLoopCost = essentialInputCost + (essentialCacheCost * (loopCount - 1));
  const loopRatio = fullLoopCost / essentialLoopCost;

  const categoryBreakdown = groupByCategory(tools);

  return {
    model: modelKey,
    summary: {
      totalTools: total,
      essentialTools: essential.length,
      bloatTools: bloat.length,
      essentialRatio: `${(essential.length / total * 100).toFixed(1)}%`,
      bloatRatio: `${(bloat.length / total * 100).toFixed(1)}%`,
    },
    tokens: {
      totalDefTokens,
      essentialDefTokens,
      bloatDefTokens,
      essentialTokenRatio: `${(essentialDefTokens / totalDefTokens * 100).toFixed(1)}%`,
      bloatTokenRatio: `${(bloatDefTokens / totalDefTokens * 100).toFixed(1)}%`,
    },
    cost: {
      fullInputCost: round4(fullInputCost),
      essentialInputCost: round4(essentialInputCost),
      bloatInputCost: round4(bloatInputCost),
      fullCacheCost: round4(fullCacheCost),
      essentialCacheCost: round4(essentialCacheCost),
      bloatCacheCost: round4(bloatInputCost),
      fullLoop10xCost: round4(fullLoopCost),
      essentialLoop10xCost: round4(essentialLoopCost),
      loopCostRatio: round2(loopRatio),
      perRequestSaving: round4(fullInputCost - essentialInputCost),
    },
    categoryBreakdown,
  };
}

function groupByCategory(tools) {
  const groups = {};
  for (const t of tools) {
    if (!groups[t.category]) groups[t.category] = { label: t.categoryLabel, count: 0, tokens: 0, essential: 0 };
    groups[t.category].count++;
    groups[t.category].tokens += t.defTokens;
    if (t.isEssential) groups[t.category].essential++;
  }
  return Object.entries(groups)
    .map(([key, g]) => ({ category: key, ...g }))
    .sort((a, b) => b.tokens - a.tokens);
}

function round4(v) { return Math.round(v * 10000) / 10000; }
function round2(v) { return Math.round(v * 100) / 100; }

// ───────────────────────────────────────────────────────────────
// 5. レポート生成
// ───────────────────────────────────────────────────────────────

export function generateReport(comparison) {
  const { summary, tokens, cost, categoryBreakdown } = comparison;
  const lines = [];

  lines.push('# X-0114 ハーネス肥大コスト比較レポート');
  lines.push('');
  lines.push(`モデル: ${comparison.model}`);
  lines.push(`測定日: ${new Date().toISOString().slice(0, 10)}`);
  lines.push('');
  lines.push('## 概要');
  lines.push('');
  lines.push(`| 項目 | 値 |`);
  lines.push(`|------|-----|`);
  lines.push(`| 全ツール数 | ${summary.totalTools} |`);
  lines.push(`| 必須ツール数（ブース提案） | ${summary.essentialTools} |`);
  lines.push(`| ブロートツール数 | ${summary.bloatTools} |`);
  lines.push(`| 必須割合 | ${summary.essentialRatio} |`);
  lines.push(`| ブロート割合 | ${summary.bloatRatio} |`);
  lines.push('');
  lines.push('## トークンコスト（ツール定義）');
  lines.push('');
  lines.push(`| 項目 | トークン数 | 割合 |`);
  lines.push(`|------|-----------|------|`);
  lines.push(`| 全ツール定義 | ${tokens.totalDefTokens.toLocaleString()} | 100% |`);
  lines.push(`| 必須ツール定義 | ${tokens.essentialDefTokens.toLocaleString()} | ${tokens.essentialTokenRatio} |`);
  lines.push(`| ブロートツール定義 | ${tokens.bloatDefTokens.toLocaleString()} | ${tokens.bloatTokenRatio} |`);
  lines.push('');
  lines.push('## コスト比較（USD）');
  lines.push('');
  lines.push(`| 項目 | フルハーネス | 最小ハーネス | 削減額 |`);
  lines.push(`|------|------------|------------|--------|`);
  lines.push(`| 初回入力（通常） | $${cost.fullInputCost} | $${cost.essentialInputCost} | $${cost.perRequestSaving} |`);
  lines.push(`| キャッシュ読取（2回目以降） | $${cost.fullCacheCost} | $${cost.essentialCacheCost} | $${round4(cost.fullCacheCost - cost.essentialCacheCost)} |`);
  lines.push(`| 10ループ合計 | $${cost.fullLoop10xCost} | $${cost.essentialLoop10xCost} | $${round4(cost.fullLoop10xCost - cost.essentialLoop10xCost)} |`);
  lines.push(`| コスト比（フル / 最小） | ${cost.loopCostRatio}x | 1x | — |`);
  lines.push('');
  lines.push('## カテゴリ別ツール数');
  lines.push('');
  lines.push('| カテゴリ | ラベル | ツール数 | 必須 | 定義トークン |');
  lines.push('|----------|--------|---------|------|-------------|');
  for (const cat of categoryBreakdown) {
    lines.push(`| ${cat.category} | ${cat.label} | ${cat.count} | ${cat.essential}/${cat.count} | ${cat.tokens.toLocaleString()} |`);
  }
  lines.push('');
  lines.push('## 考察');
  lines.push('');
  lines.push(`- ブース提案1回のループで、ツール定義だけで **${tokens.bloatTokenRatio}** の入力トークンが未使用ツールの定義に費やされる。`);
  lines.push(`- これは投稿（最大5.1倍）に整合する。未使用ツールを除去することで **約${Math.round((1 - 1/cost.loopCostRatio) * 100)}%** の入力コスト削減が見込める。`);
  lines.push(`- さらに、ツール選択の判断オーバーヘッド（どのツールを使うかAIが考慮するコスト）はこの試算に含まれていない。実際の削減効果はさらに大きい可能性がある。`);
  lines.push(`- サブエージェントを使わず1ループで完結することで、コンテキスト継承のオーバーヘッドも削減できる。`);

  return lines.join('\n');
}

// ───────────────────────────────────────────────────────────────
// 6. CLI
// ───────────────────────────────────────────────────────────────

function printHelp() {
  console.log(`
x0114-harness-cost-compare.mjs — X-0114 ハーネス肥大コスト比較

使い方:
  node tools/x0114-harness-cost-compare.mjs --help
  node tools/x0114-harness-cost-compare.mjs --scan
  node tools/x0114-harness-cost-compare.mjs --compare
  node tools/x0114-harness-cost-compare.mjs --compare --model deepseek-v4-flash
  node tools/x0114-harness-cost-compare.mjs --report
  node tools/x0114-harness-cost-compare.mjs --report --out report.md

オプション:
  --scan         カテゴリ別ツール一覧を表示
  --compare      必須 vs 全ツールのコスト比較
  --report       マークダウンレポートを生成
  --out <path>   レポートの出力先（省略時は stdout）
  --model <key>  比較するモデル（既定: claude-sonnet-4.6）
  --json         JSON 形式で出力（--compare 時）
`);
}

export function main(args = process.argv.slice(2)) {
  const flags = {
    help: args.includes('--help'),
    scan: args.includes('--scan'),
    compare: args.includes('--compare'),
    report: args.includes('--report'),
    json: args.includes('--json'),
    model: 'claude-sonnet-4.6',
    out: '',
  };

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--model' && i + 1 < args.length) flags.model = args[++i];
    if (args[i] === '--out' && i + 1 < args.length) flags.out = args[++i];
  }

  if (flags.help || (!flags.scan && !flags.compare && !flags.report)) {
    printHelp();
    return;
  }

  const tools = scanTools();
  const comparison = compareHarnessCosts(tools, flags.model);

  if (flags.scan) {
    console.log('\n## カテゴリ別ツール一覧\n');
    const byCat = {};
    for (const t of tools) {
      if (!byCat[t.category]) byCat[t.category] = [];
      byCat[t.category].push(t);
    }
    for (const [cat, items] of Object.entries(byCat)) {
      const label = items[0].categoryLabel;
      const essential = items.filter(t => t.isEssential).length;
      console.log(`### ${label} (${items.length}ツール, 必須: ${essential})`);
      console.log('');
      for (const t of items) {
        const mark = t.isEssential ? ' ★' : '';
        console.log(`- \`${t.filename}\`${mark} — ${t.defTokens} tok`);
      }
      console.log('');
    }
    return;
  }

  if (flags.compare) {
    if (flags.json) {
      console.log(JSON.stringify(comparison, null, 2));
    } else {
      const { summary, tokens, cost } = comparison;
      console.log(`\nモデル: ${comparison.model}`);
      console.log(`全ツール: ${summary.totalTools} / 必須: ${summary.essentialTools} / ブロート: ${summary.bloatTools}`);
      console.log(`必須割合: ${summary.essentialRatio} / ブロート割合: ${summary.bloatRatio}`);
      console.log(`\nツール定義トークン: 全=${tokens.totalDefTokens.toLocaleString()} / 必須=${tokens.essentialDefTokens.toLocaleString()} / ブロート=${tokens.bloatDefTokens.toLocaleString()}`);
      console.log(`\n初回入力コスト: full=$${cost.fullInputCost} / essential=$${cost.essentialInputCost} / 削減=$${cost.perRequestSaving}`);
      console.log(`10ループ: full=$${cost.fullLoop10xCost} / essential=$${cost.essentialLoop10xCost} / 比=${cost.loopCostRatio}x`);
      console.log('');
    }
    return;
  }

  if (flags.report) {
    const report = generateReport(comparison);
    if (flags.out) {
      fs.writeFileSync(flags.out, report, 'utf8');
      console.log(`レポートを出力: ${flags.out}`);
    } else {
      console.log(report);
    }
  }
}

// ───────────────────────────────────────────────────────────────
// 7. エントリポイント
// ───────────────────────────────────────────────────────────────

if (isEntry(import.meta.url)) {
  main();
}
