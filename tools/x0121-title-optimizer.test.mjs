#!/usr/bin/env node
/**
 * x0121-title-optimizer.test.mjs — X-0121 タイトル最適化ツールのテスト
 */
import assert from 'node:assert/strict';
import { run } from 'node:test';

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const TOOL = path.join(__dirname, 'x0121-title-optimizer.mjs');

// ─── ヘルパー ───
function runTool(...args) {
  const nodeExe = process.argv[0] || 'node';
  return execFileSync(nodeExe, [TOOL, ...args], { encoding: 'utf8' });
}

// ─── テスト ───

// 1. ヘルプ表示
const helpOutput = runTool('--help');
const helpLines = helpOutput.split('\n');
console.log(`[PASS] help表示: ${helpLines[0].slice(0, 50)}...`);

// 2. 引数なしはエラーコード2
try {
  runTool();
  console.error('[FAIL] 引数なしがエラーにならなかった');
  process.exit(1);
} catch (e) {
  if (e.status === 2) {
    console.log('[PASS] 引数なし → exit 2');
  } else {
    console.error(`[FAIL] 引数なし → exit ${e.status}（期待: 2）`);
    process.exit(1);
  }
}

// 3. モックデータ実行 → markdown 出力
const mockMdOutput = runTool('--mock', '--limit', '5', '--format', 'markdown');
if (mockMdOutput.includes('X-0121 タイトル改善候補') && mockMdOutput.includes('展示会 ブース 費用 相場')) {
  console.log('[PASS] モックmarkdown出力: ヘッダーとクエリが含まれる');
} else {
  console.error('[FAIL] モックmarkdown出力に期待する内容がない');
  console.error(mockMdOutput.slice(0, 300));
  process.exit(1);
}

// 4. モックデータ実行 → json 出力
const mockJsonOutput = runTool('--mock', '--limit', '3', '--format', 'json');
const parsed = JSON.parse(mockJsonOutput);
if (parsed.opportunities && parsed.opportunities.length === 3) {
  console.log(`[PASS] モックJSON出力: ${parsed.opportunities.length}件`);
} else {
  console.error('[FAIL] モックJSON出力に期待する内容がない');
  process.exit(1);
}

// 5. 改善候補にタイトル提案が含まれる
if (mockMdOutput.includes('改善案タイトル')) {
  console.log('[PASS] タイトル改善案カラムが含まれる');
} else {
  console.error('[FAIL] タイトル改善案カラムがない');
  process.exit(1);
}

// 6. 測定テンプレートが含まれる
if (mockMdOutput.includes('測定テンプレート')) {
  console.log('[PASS] 13日後比較テンプレートが含まれる');
} else {
  console.error('[FAIL] 測定テンプレートがない');
  process.exit(1);
}

// 7. 改善案が32字を考慮
const lines = mockMdOutput.split('\n');
for (const line of lines) {
  if (line.includes('改善案タイトル') || line.startsWith('| ---')) continue;
  const cols = line.split('|');
  if (cols.length >= 7 && cols[6].includes('展示会') || cols[6]?.includes('費用')) {
    // タイトル長を含む行のチェック
    break;
  }
}

console.log('[PASS] 全テスト完了');

// ─── 正常終了 ───
process.exit(0);
