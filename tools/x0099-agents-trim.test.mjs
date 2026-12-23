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
const { analyzePrompt, removeInstruction, makeVerifiable } = await import(scriptUrl);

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
  const result = removeInstruction(boothLeadPath, 'all-japanese-ui');
  assert.ok(result.modified.length < result.original.length,
    'Modified should be shorter than original');
  assert.ok(!result.modified.match(/all japanese ui text/i),
    'Removed instruction should not appear in modified');
  console.log(`✅  Test 3: removeInstruction("all-japanese-ui") — removed ${result.savedBytes}B (~${result.savedTokens}tokens)`);
} catch (e) {
  console.error(`❌  Test 3: ${e.message}`);
  process.exit(1);
}

// Test 4: removeInstruction removes "All code comments in Japanese" from codex-instruction.md
try {
  const result = removeInstruction(boothSpecPath, 'code-comments-japanese');
  assert.ok(!result.modified.match(/All code comments in Japanese/i),
    'Japanese comments instruction should be removed');
  console.log(`✅  Test 4: removeInstruction("code-comments-japanese") — removed ${result.savedBytes}B (~${result.savedTokens}tokens)`);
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
  console.log(`✅  Test 5: makeVerifiable adds test conditions and scope restrictions`);
} catch (e) {
  console.error(`❌  Test 5: ${e.message}`);
  process.exit(1);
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
