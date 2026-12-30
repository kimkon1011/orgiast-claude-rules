#!/usr/bin/env node
/**
 * x0115-catalog-token-compare.test.mjs — X-0115 カタログ肥大比較ツールのテスト
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

import {
  loadCatalog,
  estimateTokens,
  serializeFullCatalog,
  selectRelevantItems,
  matchScore,
  extractKeywords,
  serializeSelectedCatalog,
  buildProposalPrompt,
  compareApproaches,
  formatComparison,
} from './x0115-catalog-token-compare.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const TOOL = path.join(__dirname, 'x0115-catalog-token-compare.mjs');

function runTool(...args) {
  const nodeExe = process.argv[0] || 'node';
  return execFileSync(nodeExe, [TOOL, ...args], { encoding: 'utf8' });
}

// 1. カタログ読み込み
const catalog = loadCatalog();
assert.ok(catalog.meta, 'meta がある');
assert.ok(Array.isArray(catalog.categories), 'categories が配列');
assert.ok(catalog.categories.length >= 6, '6カテゴリ以上');
const totalItems = catalog.categories.reduce((s, c) => s + c.items.length, 0);
assert.ok(totalItems >= 80, `${totalItems} 品目（80以上）`);
console.log(`[PASS] loadCatalog: ${catalog.categories.length} カテゴリ ${totalItems} 品目`);

// 2. トークン推定
assert.ok(estimateTokens('abc') >= 1, '短い文字列でも 1 以上');
assert.ok(estimateTokens('') >= 0, '空文字列は 0');
assert.ok(
  estimateTokens('あいうえお') >= 2,
  '日本語5文字は約 2 トークン（2.5 chars/token）'
);
const jpText = '展示会ブース部材カタログ v2026-12';
const tokensJp = estimateTokens(jpText);
assert.ok(tokensJp > 0, '日本語テキストの推定トークン数 > 0');
console.log(`[PASS] estimateTokens: "${jpText}" → ${tokensJp} トークン`);

// 3. 全文直列化
const fullText = serializeFullCatalog(catalog);
assert.ok(fullText.includes('展示会ブース部材カタログ'), 'カタログタイトルを含む');
assert.ok(fullText.includes('P-001'), '品目コード P-001 を含む');
assert.ok(fullText.includes('防炎'), '防炎属性を含む');
assert.ok(fullText.includes('消防'), '消防情報を含む');
assert.ok(fullText.length > 3000, `全文は 3,000 文字以上（${fullText.length}）`);
console.log(`[PASS] serializeFullCatalog: ${fullText.length} 文字`);

// 4. キーワード抽出
const keywords1 = extractKeywords('パネル壁面とLED照明、カウンター');
assert.ok(keywords1.includes('パネル'), 'パネルを抽出');
assert.ok(keywords1.includes('照明') || keywords1.includes('LED'), '照明/LEDを抽出');
assert.ok(keywords1.includes('カウンター'), 'カウンターを抽出');
console.log(`[PASS] extractKeywords: ${keywords1.join(', ')}`);

const keywords2 = extractKeywords('3m×3m 小間 防炎素材');
assert.ok(keywords2.includes('booth_size'), '小間サイズを抽出');
assert.ok(keywords2.includes('fire_safety'), '消防関連を抽出');
console.log(`[PASS] extractKeywords (size+fire): ${keywords2.join(', ')}`);

// 5. マッチスコア
assert.equal(matchScore('パネル壁面', ['パネル']), 1, '完全一致で 1.0');
assert.equal(matchScore('照明器具', ['パネル']), 0, '不一致で 0.0');
assert.ok(
  matchScore('LED照明 パネル', ['パネル', '照明']) > 0.5,
  '部分一致で 0.5 以上'
);
console.log('[PASS] matchScore');

// 6. 品目選択
const request = '3m×3m パネル壁 LED照明 カーペット カウンター';
const selected = selectRelevantItems(catalog, request);
assert.ok(Array.isArray(selected.categories), '選択結果の categories が配列');
const selectedItems = selected.categories.reduce((s, c) => s + c.items.length, 0);
assert.ok(selectedItems > 0, '選択品目がある');
assert.ok(selectedItems < totalItems, `選択品目 ${selectedItems} < 全品目 ${totalItems}`);
console.log(
  `[PASS] selectRelevantItems: ${selected.categories.length} カテゴリ ${selectedItems} 品目選択`
);

// 7. 選択カタログの直列化
const selectedText = serializeSelectedCatalog(selected);
assert.ok(selectedText.includes('展示会ブース部材カタログ（選択）'), '選択タイトルを含む');
assert.ok(selectedText.length < fullText.length, '選択テキストが全文より短い');
console.log(
  `[PASS] serializeSelectedCatalog: ${selectedText.length} 文字（全文の ${((selectedText.length / fullText.length) * 100).toFixed(1)}%）`
);

// 8. プロンプト生成
const prompt = buildProposalPrompt(request);
assert.ok(prompt.includes(request), '案件概要を含む');
assert.ok(prompt.includes('部材カタログ'), 'カタログ指示を含む');
console.log(`[PASS] buildProposalPrompt: ${prompt.length} 文字`);

// 9. 比較計算
const result = compareApproaches(catalog, request);
assert.ok(result.fullCatalog.tokens > 0, '全文のトークン数 > 0');
assert.ok(result.selectedCatalog.tokens > 0, '選択のトークン数 > 0');
assert.ok(
  result.selectedCatalog.tokens < result.fullCatalog.tokens,
  '選択が全文よりトークンが少ない'
);
assert.ok(parseFloat(result.reduction.percentage) > 0, '削減率が正');
assert.ok(result.fullCatalog.itemCount === totalItems, '全文の品目数が全品目');
assert.ok(result.selectedCatalog.itemCount < totalItems, '選択品目が全品目未満');
console.log(
  `[PASS] compareApproaches: ${result.fullCatalog.tokens} → ${result.selectedCatalog.tokens} トークン（${result.reduction.percentage}%削減）`
);

// 10. 選択カテゴリが空の場合（キーワード不一致）
const noMatch = compareApproaches(catalog, '自転車 修理 工具');
assert.ok(noMatch.selectedCatalog.itemCount === 0, '該当なしで品目数 0');
assert.ok(
  noMatch.selectedCatalog.tokens < noMatch.fullCatalog.tokens,
  '品目0でもプロンプト定型文は残る'
);
console.log('[PASS] compareApproaches: 該当なしケース');

// 11. マークダウン表示
const md = formatComparison(result, 'markdown');
assert.ok(md.includes('X-0115'), 'タイトルを含む');
assert.ok(md.includes('A) 全文貼り付け'), '方式Aのラベルを含む');
assert.ok(md.includes('B) 必要品目だけ参照'), '方式Bのラベルを含む');
assert.ok(md.includes(result.reduction.percentage), '削減率を含む');
assert.ok(md.includes('投稿ベンチマーク比較'), 'ベンチマーク比較セクションを含む');
console.log('[PASS] formatComparison (markdown)');

// 12. JSON表示
const json = formatComparison(result, 'json');
const parsed = JSON.parse(json);
assert.ok(parsed.fullCatalog.tokens > 0, 'JSON の fullCatalog.tokens');
assert.ok(parsed.reduction.percentage, 'JSON の reduction.percentage');
console.log('[PASS] formatComparison (json)');

// 13. CLI: --help
const help = runTool('--help');
assert.ok(help.includes('--demo'));
assert.ok(help.includes('--tokenize'));
console.log('[PASS] --help');

// 14. CLI: 引数なしは exit 2
try {
  runTool();
  assert.fail('引数なしがエラーにならなかった');
} catch (e) {
  assert.equal(e.status, 2);
}
console.log('[PASS] 引数なし → exit 2');

// 15. CLI: --tokenize
const tokenizeOut = runTool('--tokenize', 'テスト文字列です');
assert.ok(tokenizeOut.includes('推定トークン数'));
console.log('[PASS] --tokenize');

// 16. CLI: --demo
const demoOut = runTool('--demo');
assert.ok(demoOut.includes('X-0115'), 'demo にタイトル');
assert.ok(demoOut.includes('デフォルト案件'), 'デフォルト案件を含む');
assert.ok(demoOut.includes('簡易ブース'), '簡易ブースを含む');
assert.ok(demoOut.includes('アイランドブース'), 'アイランドブースを含む');
assert.ok(demoOut.includes('最小ブース'), '最小ブースを含む');
assert.ok(demoOut.includes('全案件集計'), '集計表を含む');
assert.ok(demoOut.includes('平均削減率'), '平均削減率を含む');
console.log('[PASS] --demo');

// 17. CLI: --demo --format json
const demoJsonOut = runTool('--demo', '--format', 'json');
const demoParsed = JSON.parse(demoJsonOut);
assert.ok(Array.isArray(demoParsed), 'demo json が配列');
assert.equal(demoParsed.length, 4, '4件の結果');
console.log('[PASS] --demo --format json');

// 18. CLI: --cases で外部JSON
const tmpFile = path.join(
  __dirname,
  `x0115-test-cases-${process.pid}.json`
);
try {
  fs.writeFileSync(
    tmpFile,
    JSON.stringify([
      {
        id: 'test_booth',
        label: 'テスト案件',
        request: '2m×3m パネル壁 LED照明 カーペット',
      },
    ])
  );
  const casesOut = runTool('--cases', tmpFile, '--format', 'json');
  const casesParsed = JSON.parse(casesOut);
  assert.ok(Array.isArray(casesParsed), 'cases 結果が配列');
  assert.equal(casesParsed.length, 1, '1件の結果');
  assert.ok(casesParsed[0].result.fullCatalog.tokens > 0, 'トークン数がある');
} finally {
  try { fs.unlinkSync(tmpFile); } catch {}
}
console.log('[PASS] --cases');

console.log('\n✅ 全てのテストが通りました');