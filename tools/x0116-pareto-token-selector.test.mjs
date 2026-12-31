#!/usr/bin/env node
/**
 * x0116-pareto-token-selector.test.mjs — X-0116 パレート選択ツールのテスト
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

import {
  PROMPT_VARIANTS,
  buildPrompt,
  computePatternStats,
  dominates,
  paretoFrontier,
  selectCheapest,
  costFromTokens,
  parseCsv,
  buildMockRecords,
} from './x0116-pareto-token-selector.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const TOOL = path.join(__dirname, 'x0116-pareto-token-selector.mjs');

function runTool(...args) {
  const nodeExe = process.argv[0] || 'node';
  return execFileSync(nodeExe, [TOOL, ...args], { encoding: 'utf8' });
}

// 1. 5パターンが定義されている
assert.equal(PROMPT_VARIANTS.length, 5, '5パターンが定義されている');
assert.deepEqual(
  PROMPT_VARIANTS.map((v) => v.id),
  ['minimal', 'short', 'standard', 'detailed', 'structured']
);
console.log('[PASS] 5パターン定義');

// 2. buildPrompt は指示と案件概要を連結する
const p = buildPrompt(PROMPT_VARIANTS[1], { brief: '3m×3m 小間', constraints: '防火地域' });
assert.ok(p.includes(PROMPT_VARIANTS[1].instruction));
assert.ok(p.includes('3m×3m 小間'));
assert.ok(p.includes('防火地域'));
assert.ok(p.includes('\n'));
console.log('[PASS] buildPrompt');

// 3. 精度計算: 合格基準は寸法・法規とも >= 90
const records = [
  { caseId: 'a', pattern: 'p', dimension: 95, legal: 92, tokens: 100, cost: 1 },
  { caseId: 'b', pattern: 'p', dimension: 90, legal: 89, tokens: 100, cost: 1 }, // legal 低い → 不合格
  { caseId: 'c', pattern: 'p', dimension: 100, legal: 100, tokens: 100, cost: 1 },
];
const stats = computePatternStats(records, 90);
assert.equal(stats.length, 1);
assert.equal(stats[0].passed, 2);
assert.equal(stats[0].total, 3);
assert.ok(Math.abs(stats[0].accuracy - 2 / 3) < 1e-9);
assert.equal(stats[0].avgTokens, 100);
assert.equal(stats[0].avgCost, 1);
console.log('[PASS] computePatternStats');

// 4. 支配関係: 精度が同じ以上・コストが同じ以下（厳密に一方）
assert.ok(dominates({ accuracy: 0.95, cost: 1 }, { accuracy: 0.95, cost: 2 }));
assert.ok(dominates({ accuracy: 1.0, cost: 1 }, { accuracy: 0.95, cost: 1 }));
assert.ok(!dominates({ accuracy: 0.95, cost: 1 }, { accuracy: 1.0, cost: 2 }));
assert.ok(!dominates({ accuracy: 0.95, cost: 1 }, { accuracy: 0.95, cost: 1 }));
console.log('[PASS] dominates');

// 5. パレート最前線: 支配される点を除く
const pts = [
  { pattern: 'cheap', accuracy: 0.5, cost: 1, tokens: 100 },
  { pattern: 'mid', accuracy: 0.95, cost: 2, tokens: 200 },
  { pattern: 'same_as_mid_but_dearer', accuracy: 0.95, cost: 3, tokens: 300 },
  { pattern: 'top', accuracy: 1.0, cost: 2.5, tokens: 400 },
];
const frontier = paretoFrontier(pts);
const fnames = frontier.map((x) => x.pattern).sort();
assert.deepEqual(fnames, ['cheap', 'mid', 'top']);
assert.ok(!fnames.includes('same_as_mid_but_dearer'));
console.log('[PASS] paretoFrontier');

// 6. 最安選択: 精度基準を満たす中でコスト最安
const rec = selectCheapest(pts, 0.95);
assert.equal(rec.pattern, 'mid');
const none = selectCheapest(pts, 0.99);
assert.equal(none.pattern, 'top');
const impossible = selectCheapest(pts, 1.01);
assert.equal(impossible, null);
console.log('[PASS] selectCheapest');

// 7. costFromTokens
assert.ok(Math.abs(costFromTokens(1_000_000, 0.6) - 0.6) < 1e-9);
assert.equal(costFromTokens(0, 0.6), 0);
console.log('[PASS] costFromTokens');

// 8. parseCsv
const csv = 'caseId,pattern,dimension,legal,tokens,cost\n' + 'c1,short,95,95,900,0.0005\n' + 'c2,short,80,95,900,0.0005\n';
const parsed = parseCsv(csv);
assert.equal(parsed.length, 2);
assert.equal(parsed[0].pattern, 'short');
assert.equal(parsed[1].dimension, 80);
assert.equal(parsed[1].tokens, 900);
console.log('[PASS] parseCsv');

// 9. 必須列が無いCSVは例外
assert.throws(() => parseCsv('caseId,pattern\nc1,x\n'), /列 .* がありません/);
console.log('[PASS] parseCsv 必須列');

// 10. CLI: --help は exit 0
const help = runTool('--help');
assert.ok(help.includes('--mock'));
console.log('[PASS] --help');

// 11. CLI: 引数なしは exit 2
try {
  runTool();
  assert.fail('引数なしがエラーにならなかった');
} catch (e) {
  assert.equal(e.status, 2);
}
console.log('[PASS] 引数なし → exit 2');

// 12. CLI: --plan は5パターンを出す
const plan = runTool('--plan');
for (const v of PROMPT_VARIANTS) assert.ok(plan.includes(v.id), `${v.id} が plan に無い`);
console.log('[PASS] --plan');

// 13. CLI: --mock markdown
const md = runTool('--mock');
assert.ok(md.includes('X-0116'));
assert.ok(md.includes('| short ← 採用'));
assert.ok(md.includes('パレート最前線'));
console.log('[PASS] --mock markdown');

// 14. CLI: --mock json
const json = JSON.parse(runTool('--mock', '--format', 'json'));
assert.equal(json.recommended, 'short');
assert.ok(json.paretoFrontier.includes('short'));
assert.ok(json.paretoFrontier.includes('structured'));
assert.ok(!json.paretoFrontier.includes('detailed'), 'detailed は structured に支配される');
assert.ok(!json.paretoFrontier.includes('standard'), 'standard は short に支配される');
console.log('[PASS] --mock json / パレート内容');

// 15. CLI: --score で一時CSVを読める
const tmp = path.join(os.tmpdir(), `x0116-test-${process.pid}.csv`);
fs.writeFileSync(
  tmp,
  'caseId,pattern,dimension,legal,tokens,cost\n' +
    'a,minimal,50,50,400,0.0002\n' +
    'b,short,95,95,900,0.0005\n'
);
try {
  const scoreOut = runTool('--score', tmp, '--format', 'json');
  const scoreJson = JSON.parse(scoreOut);
  assert.equal(scoreJson.recommended, 'short');
} finally {
  fs.unlinkSync(tmp);
}
console.log('[PASS] --score');

// 16. 合成データは5パターン×ケース数
const mockRecords = buildMockRecords(20);
assert.equal(mockRecords.length, 100);
assert.equal(new Set(mockRecords.map((r) => r.pattern)).size, 5);
console.log('[PASS] buildMockRecords');

console.log('\n✅ 全てのテストが通りました');