#!/usr/bin/env node
/**
 * X-0099: AGENTS.mdを1行ずつ削り委譲を検証可能にする — テスト
 */
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, '..');

const scriptUrl = pathToFileURL(join(repoRoot, 'tools/x0099-agents-trim.mjs')).href;
const { analyzePrompt, removeInstruction, makeVerifiable, validateDelegationPrompt, evaluatePersistentEligibility } = await import(scriptUrl);

// Test 1: analyzePrompt detects broad instructions in codex-prompt.md
const boothLeadPath = join(repoRoot, 'apps/booth-lead/codex-prompt.md');
let analysis;
try {
  analysis = analyzePrompt(boothLeadPath);
  assert.ok(analysis.detected.length > 0,
    `Expected broad instructions in codex-prompt.md, got ${analysis.detected.length}`);
  console.log(`✅  Test 1: analyzePrompt found ${analysis.detected.length} broad instructions in booth-lead/codex-prompt.md`);
} catch (e) {
  console.error(`❌  Test 1: ${e.message}`);
  process.exit(1);
}

// Test 2: analyzePrompt detects instructions in codex-instruction.md
const boothSpecPath = join(repoRoot, 'apps/booth-spec-generator/codex-instruction.md');
try {
  const specAnalysis = analyzePrompt(boothSpecPath);
  assert.ok(specAnalysis.detected.length > 0,
    `Expected broad instructions in codex-instruction.md, got ${specAnalysis.detected.length}`);
  console.log(`✅  Test 2: analyzePrompt found ${specAnalysis.detected.length} broad instructions in booth-spec-generator/codex-instruction.md`);
} catch (e) {
  console.error(`❌  Test 2: ${e.message}`);
  process.exit(1);
}

// Test 3: removeInstruction works correctly
try {
  const instruction = analysis.detected[0];
  const result = removeInstruction(boothLeadPath, instruction.id);
  assert.ok(result.modified.length < result.original.length,
    'Modified should be shorter than original');
  assert.ok(!result.modified.includes(instruction.lineContent),
    'Removed instruction should not appear in modified');
  console.log(`✅  Test 3: removeInstruction("${instruction.id}") — removed ${result.savedBytes}B (~${result.savedTokens}tokens)`);
} catch (e) {
  console.error(`❌  Test 3: ${e.message}`);
  process.exit(1);
}

// Test 4: removeInstruction removes a detected broad dependency instruction
try {
  const specAnalysis = analyzePrompt(boothSpecPath);
  const instruction = specAnalysis.detected[0];
  const result = removeInstruction(boothSpecPath, instruction.id);
  assert.ok(!result.modified.includes(instruction.lineContent),
    'Broad dependency instruction should be removed');
  console.log(`✅  Test 4: removeInstruction("${instruction.id}") — removed ${result.savedBytes}B (~${result.savedTokens}tokens)`);
} catch (e) {
  console.error(`❌  Test 4: ${e.message}`);
  process.exit(1);
}

// Test 5: makeVerifiable adds test conditions
try {
  const original = readFileSync(boothLeadPath, 'utf-8');
  const verifiable = makeVerifiable(original);
  assert.ok(verifiable.match(/検証条件|test|テスト/),
    'Verifiable prompt should include test conditions');
  assert.ok(verifiable.match(/触ってよい|作業ディレクトリ/),
    'Verifiable prompt should include scope restrictions');
  assert.ok(!verifiable.match(/実装してください/), 'Vague implementation request should be replaced');
  assert.deepEqual(validateDelegationPrompt(verifiable), { ok: true, missing: [], vagueImplementation: false });
  console.log(`✅  Test 5: makeVerifiable adds test conditions and scope restrictions`);
} catch (e) {
  console.error(`❌  Test 5: ${e.message}`);
  process.exit(1);
}

// Test 7: 委譲文は範囲・push・警告・停止条件が1つでも欠けたら不合格
{
  const result = validateDelegationPrompt('必須テスト: `node --test tools/a.test.mjs`\n触ってよい: tools/');
  assert.equal(result.ok, false);
  assert.deepEqual(result.missing, ['push', 'warning', 'stop']);
  console.log('✅  Test 7: delegation validator rejects missing fields');
}

// Test 8: Persistent は客観コマンドで判定できる仕事だけ許可
{
  const base = [
    '受け入れ条件: `node --test tools/a.test.mjs` が通る',
    '触ってよいディレクトリ: tools/',
    'push可否: 禁止',
    '警告で止まる条件: 同じ失敗3回',
    '停止条件: テスト緑',
  ].join('\n');
  assert.equal(evaluatePersistentEligibility(base).eligible, true);
  assert.equal(evaluatePersistentEligibility(`${base}\n顧客提出文を作る`).eligible, false);
  assert.equal(evaluatePersistentEligibility(base.replace(/`[^`]+`/, '目視で良ければ完了')).eligible, false);
  console.log('✅  Test 8: Persistent is limited to objective command-gated work');
}

// Test 6: AGENTS.md.template should not have many broad instructions
try {
  const agentsTemplatePath = join(repoRoot, 'AGENTS.md.template');
  const analysis = analyzePrompt(agentsTemplatePath);
  assert.ok(analysis.detected.length <= 5,
    `AGENTS.md.template should have few broad instructions, got ${analysis.detected.length}`);
  console.log(`✅  Test 6: AGENTS.md.template is minimal (${analysis.detected.length} broad instructions found)`);
} catch (e) {
  console.error(`❌  Test 6: ${e.message}`);
  process.exit(1);
}

console.log('\n🎉 All tests passed!');
