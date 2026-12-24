#!/usr/bin/env node
/**
 * x0114-harness-cost-compare.test.mjs — X-0114 ハーネス肥大コスト比較ツールのテスト
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

import {
  estimateToolDefTokens,
  extractDescription,
  categorizeTool,
  ESSENTIAL_CATEGORIES,
  scanTools,
  compareHarnessCosts,
  generateReport,
  MODEL_COST_PER_1M,
} from './x0114-harness-cost-compare.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const TOOL = path.join(__dirname, 'x0114-harness-cost-compare.mjs');

function runTool(...args) {
  const nodeExe = process.argv[0] || 'node';
  return execFileSync(nodeExe, [TOOL, ...args], { encoding: 'utf8' });
}

// 1. estimateToolDefTokens: ファイル名と説明からトークン数を推定
{
  const tokens = estimateToolDefTokens('booth-proposal-prompt-builder.mjs', 'ブース提案プロンプトビルダー');
  assert.ok(tokens > 80, `ツール定義トークンが少なすぎる: ${tokens}`);
  assert.ok(tokens < 500, `ツール定義トークンが多すぎる: ${tokens}`);
  console.log('[PASS] estimateToolDefTokens');
}

// 2. extractDescription: 実際のファイルから説明を抽出
{
  const testFile = path.join(__dirname, 'booth-data-extract.mjs');
  const desc = extractDescription(testFile);
  assert.ok(desc.length > 0, `説明が空: ${testFile}`);
  assert.ok(desc.includes('展示会'), `展示会の説明を含むべき: ${desc.slice(0, 80)}`);
  console.log('[PASS] extractDescription');
}

// 3. categorizeTool: ブースツールを正しく分類
{
  const booth = categorizeTool('booth-data-extract.mjs');
  assert.equal(booth.name, 'booth');
  assert.ok(ESSENTIAL_CATEGORIES.has('booth'));
  console.log('[PASS] categorizeTool (booth)');

  const proposal = categorizeTool('proposal-session.mjs');
  assert.equal(proposal.name, 'proposal');
  assert.ok(ESSENTIAL_CATEGORIES.has('proposal'));
  console.log('[PASS] categorizeTool (proposal)');

  const test = categorizeTool('test-runner.mjs');
  assert.equal(test.name, 'test');
  assert.ok(!ESSENTIAL_CATEGORIES.has('test'));
  console.log('[PASS] categorizeTool (test = non-essential)');

  const cost = categorizeTool('shipping-fare-estimate.mjs');
  assert.equal(cost.name, 'cost');
  assert.ok(ESSENTIAL_CATEGORIES.has('cost'));
  console.log('[PASS] categorizeTool (cost = essential)');

  const freee = categorizeTool('freee-deal-register.mjs');
  assert.equal(freee.name, 'freee');
  assert.ok(!ESSENTIAL_CATEGORIES.has('freee'));
  console.log('[PASS] categorizeTool (freee = non-essential)');
}

// 4. scanTools: ツール一覧をスキャンできる
{
  const tools = scanTools(__dirname);
  assert.ok(tools.length > 10, `最低10ツール以上必要: ${tools.length}`);
  const boothTools = tools.filter(t => t.category === 'booth');
  assert.ok(boothTools.length >= 5, `最低5つのブースツールが必要: ${boothTools.length}`);
  const essentialTools = tools.filter(t => t.isEssential);
  assert.ok(essentialTools.length >= 5, `最低5つの必須ツールが必要: ${essentialTools.length}`);
  console.log(`[PASS] scanTools: ${tools.length} tools (${essentialTools.length} essential)`);
}

// 5. compareHarnessCosts: コスト比較の計算
{
  const tools = scanTools(__dirname);
  const result = compareHarnessCosts(tools, 'claude-sonnet-4.6');

  assert.ok(result.summary.totalTools > 0);
  assert.ok(result.summary.essentialTools > 0);
  assert.ok(result.summary.bloatTools > 0);
  assert.ok(result.tokens.totalDefTokens > 0);
  assert.ok(result.cost.fullInputCost > 0);
  assert.ok(result.cost.essentialInputCost > 0);
  assert.ok(result.cost.fullInputCost > result.cost.essentialInputCost,
    `フル($${result.cost.fullInputCost}) > 必須($${result.cost.essentialInputCost}) であるべき`);

  // コスト比は 1 より大きい
  assert.ok(result.cost.loopCostRatio >= 1,
    `ループコスト比が1未満: ${result.cost.loopCostRatio}`);

  // カテゴリ内訳がある
  assert.ok(result.categoryBreakdown.length > 0);

  console.log(`[PASS] compareHarnessCosts: 比=${result.cost.loopCostRatio}x, 全=${result.summary.totalTools}, 必須=${result.summary.essentialTools}`);
}

// 6. 複数モデルでの比較
{
  const tools = scanTools(__dirname);
  for (const model of ['deepseek-v4-flash', 'claude-haiku-5.5', 'gemini-3-flash', 'grok-4.7']) {
    const result = compareHarnessCosts(tools, model);
    assert.ok(result.cost.fullInputCost > 0);
    assert.ok(result.cost.loopCostRatio >= 1);
    console.log(`[PASS] compareHarnessCosts (${model}): 10ループ $${result.cost.fullLoop10xCost} vs $${result.cost.essentialLoop10xCost}`);
  }
}

// 7. generateReport: マークダウンレポートが生成できる
{
  const tools = scanTools(__dirname);
  const result = compareHarnessCosts(tools, 'claude-sonnet-4.6');
  const report = generateReport(result);

  assert.ok(report.includes('X-0114'));
  assert.ok(report.includes('全ツール数'));
  assert.ok(report.includes('コスト比較'));
  assert.ok(report.includes('考察'));
  console.log('[PASS] generateReport');
}

// 8. CLI --scan がエラーなく動作
{
  const out = runTool('--scan');
  assert.ok(out.includes('カテゴリ別ツール一覧'));
  assert.ok(out.includes('booth'));
  console.log('[PASS] CLI --scan');
}

// 9. CLI --compare がエラーなく動作
{
  const out = runTool('--compare');
  assert.ok(out.includes('全ツール'));
  assert.ok(out.includes('ツール定義トークン'));
  assert.ok(out.includes('10ループ'));
  console.log('[PASS] CLI --compare');
}

// 10. CLI --compare --json がエラーなく動作
{
  const out = runTool('--compare', '--json');
  const parsed = JSON.parse(out);
  assert.ok(parsed.summary);
  assert.ok(parsed.cost);
  assert.ok(parsed.tokens);
  console.log('[PASS] CLI --compare --json');
}

// 11. CLI --report がエラーなく動作
{
  const out = runTool('--report');
  assert.ok(out.includes('# X-0114'));
  assert.ok(out.includes('## 考察'));
  console.log('[PASS] CLI --report');
}

// 12. CLI --report --out でファイル出力
{
  const tmpFile = path.join(__dirname, `__test_report_${Date.now()}.md`);
  try {
    runTool('--report', '--out', tmpFile);
    assert.ok(fs.existsSync(tmpFile));
    const content = fs.readFileSync(tmpFile, 'utf8');
    assert.ok(content.includes('X-0114'));
    console.log('[PASS] CLI --report --out');
  } finally {
    try { fs.rmSync(tmpFile); } catch {}
  }
}

console.log('\n✅ 全テスト通過');
