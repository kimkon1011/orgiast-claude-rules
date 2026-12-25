import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, readFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const script = fileURLToPath(new URL('./cheap-ai-launch-route.mjs', import.meta.url));

function makeFakeLlmAsk(dir, responseJson, exitCode) {
  const fakePath = join(dir, 'llm-ask.mjs');
  const content = [
    '#!/usr/bin/env node',
    `process.stdout.write(${JSON.stringify(responseJson)});`,
    exitCode != null ? `process.exit(${exitCode});` : '',
  ].filter(Boolean).join('\n');
  writeFileSync(fakePath, content, 'utf8');
  return fakePath;
}

function setupCase(t, promptText) {
  const dir = mkdtempSync(join(tmpdir(), 'cheap-ai-launch-route-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'prompt.txt'), promptText, 'utf8');
  const fakeLlmDir = mkdtempSync(join(tmpdir(), 'cheap-ai-llm-'));
  t.after(() => rmSync(fakeLlmDir, { recursive: true, force: true }));
  return { dir, fakeLlmDir };
}

function runScript(dir, fakeLlmPath, extraArgs) {
  const args = [script, '--case', dir, '--llm-ask', fakeLlmPath, ...(extraArgs || [])];
  const result = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 10000 });
  return result;
}

function runScriptWithRouting(dir, fakeLlmPath, routingPath, extraArgs) {
  const args = [script, '--case', dir, '--llm-ask', fakeLlmPath, '--routing-file', routingPath, ...(extraArgs || [])];
  const result = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 10000 });
  return result;
}

test('normal delegate=true', t => {
  const { dir, fakeLlmDir } = setupCase(t, '指示ID-abc123 を処理してください。要約して出力。');
  const fakeLlm = makeFakeLlmAsk(fakeLlmDir, JSON.stringify({
    delegate: true,
    category: 'summarize',
    task: '要約して出力',
    reason: '要約作業のため',
  }));
  const result = runScript(dir, fakeLlm);
  assert.equal(result.status, 0, result.stderr);

  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.delegate, true);
  assert.equal(parsed.category, 'summarize');
  assert.equal(parsed.decidedBy, 'ai');
  assert.ok(parsed.cheapAI.startsWith('回す予定'));
  assert.ok(parsed.at);

  // Check ROUTE.json
  const route = JSON.parse(readFileSync(join(dir, 'ROUTE.json'), 'utf8'));
  assert.equal(route.delegate, true);

  // Check prompt.txt was updated with delegation section
  const prompt = readFileSync(join(dir, 'prompt.txt'), 'utf8');
  assert.ok(prompt.includes('起動時の振り分け判定（ランチャー自動付与）'));
  assert.ok(prompt.includes('llm-ask.mjs'));
});

test('normal delegate=false', t => {
  const { dir, fakeLlmDir } = setupCase(t, '本番DBに接続してレコードを更新してください。');
  const fakeLlm = makeFakeLlmAsk(fakeLlmDir, JSON.stringify({
    delegate: false,
    category: 'classification',
    task: '本番操作',
    reason: '本番システム操作のため',
  }));
  const result = runScript(dir, fakeLlm);
  assert.equal(result.status, 0, result.stderr);

  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.delegate, false);
  assert.ok(parsed.cheapAI.startsWith('回さない'));
  assert.equal(parsed.decidedBy, 'ai');
});

test('llm-ask exit 1', t => {
  const { dir, fakeLlmDir } = setupCase(t, 'test prompt');
  const fakeLlm = makeFakeLlmAsk(fakeLlmDir, '', 1);
  const result = runScript(dir, fakeLlm);
  assert.equal(result.status, 0, result.stderr); // Always exit 0

  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.delegate, false);
  assert.ok(parsed.cheapAI.startsWith('回さない'));
  assert.equal(parsed.decidedBy, 'fallback');
});

test('timeout (fast fake)', t => {
  const { dir, fakeLlmDir } = setupCase(t, 'test prompt');
  // A script that sleeps longer than timeout
  const sleepScript = join(fakeLlmDir, 'llm-ask.mjs');
  writeFileSync(sleepScript, `
    const start = Date.now();
    while (Date.now() - start < 200) {}
    process.stdout.write('{}');
  `, 'utf8');
  const args = [script, '--case', dir, '--llm-ask', sleepScript, '--timeout-ms', '50'];
  const result = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 5000 });
  assert.equal(result.status, 0, result.stderr);

  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.delegate, false);
  assert.ok(parsed.cheapAI.startsWith('回さない'));
  assert.equal(parsed.decidedBy, 'fallback');
});

test('broken JSON from llm-ask', t => {
  const { dir, fakeLlmDir } = setupCase(t, 'test prompt');
  const fakeLlm = makeFakeLlmAsk(fakeLlmDir, 'not json at all', 0);
  const result = runScript(dir, fakeLlm);
  assert.equal(result.status, 0, result.stderr);

  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.delegate, false);
  assert.ok(parsed.cheapAI.startsWith('回さない'));
  assert.equal(parsed.decidedBy, 'fallback');
});

test('invalid category in response', t => {
  const { dir, fakeLlmDir } = setupCase(t, 'test prompt');
  const fakeLlm = makeFakeLlmAsk(fakeLlmDir, JSON.stringify({
    delegate: true,
    category: 'nonexistent',
    task: 'test',
    reason: 'test',
  }));
  const result = runScript(dir, fakeLlm);
  assert.equal(result.status, 0, result.stderr);

  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.delegate, false);
  assert.equal(parsed.decidedBy, 'fallback');
});

test('no prompt.txt', t => {
  const dir = mkdtempSync(join(tmpdir(), 'cheap-ai-launch-route-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fakeLlmDir = mkdtempSync(join(tmpdir(), 'cheap-ai-llm-'));
  t.after(() => rmSync(fakeLlmDir, { recursive: true, force: true }));
  const fakeLlm = makeFakeLlmAsk(fakeLlmDir, '{}', 0);
  const result = runScript(dir, fakeLlm);
  assert.equal(result.status, 0, result.stderr);

  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.delegate, false);
  assert.ok(parsed.cheapAI.startsWith('回さない'));
  assert.equal(parsed.decidedBy, 'fallback');
});

test('fuwa lane uses fallback', t => {
  const { dir, fakeLlmDir } = setupCase(t, '指示ID-abc123 を要約してください。');
  const fakeLlm = makeFakeLlmAsk(fakeLlmDir, JSON.stringify({
    delegate: true,
    category: 'summarize',
    task: '要約作業',
    reason: '要約のため',
  }));
  // Write routing file with fuwa lane
  const routing = { categories: { summarize: { lane: 'fuwa', provider: 'fuwa', model: 'claude-max', fallback: { provider: 'openrouter', model: 'gpt-4o-mini' } } } };
  const routingPath = join(dir, 'cheap-ai-routing.json');
  writeFileSync(routingPath, JSON.stringify(routing), 'utf8');
  const result = runScriptWithRouting(dir, fakeLlm, routingPath);
  assert.equal(result.status, 0, result.stderr);

  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.delegate, true);
  assert.equal(parsed.provider, 'openrouter'); // fallback provider
  assert.ok(parsed.cheapAI.startsWith('回す予定'));
  assert.ok(parsed.cheapAI.includes('openrouter'));
});

test('no duplicate heading on re-run', t => {
  const { dir, fakeLlmDir } = setupCase(t, '指示ID-abc123 を処理してください。要約して出力。');
  const fakeLlm = makeFakeLlmAsk(fakeLlmDir, JSON.stringify({
    delegate: true,
    category: 'summarize',
    task: '要約して出力',
    reason: '要約作業のため',
  }));

  // First run
  const r1 = runScript(dir, fakeLlm);
  assert.equal(r1.status, 0, r1.stderr);

  // Second run (same prompt, should replace section, not duplicate)
  const r2 = runScript(dir, fakeLlm);
  assert.equal(r2.status, 0, r2.stderr);

  const prompt = readFileSync(join(dir, 'prompt.txt'), 'utf8');
  const matches = prompt.match(/起動時の振り分け判定（ランチャー自動付与）/g);
  assert.equal(matches ? matches.length : 0, 1, 'Heading should appear exactly once');
});

test('output is ASCII only', t => {
  const { dir, fakeLlmDir } = setupCase(t, '指示ID-abc123 日本語を含むプロンプト。要約してください。');
  const fakeLlm = makeFakeLlmAsk(fakeLlmDir, JSON.stringify({
    delegate: true,
    category: 'summarize',
    task: '日本語の要約',
    reason: '日本語のため',
  }));
  const result = runScript(dir, fakeLlm);
  assert.equal(result.status, 0, result.stderr);

  // Check stdout is pure ASCII (only 0x20-0x7E + newline)
  const stdout = result.stdout;
  for (let i = 0; i < stdout.length; i++) {
    const code = stdout.charCodeAt(i);
    if (code === 0x0A || code === 0x0D) continue;
    assert.ok(code >= 0x20 && code <= 0x7E, `Non-ASCII char at position ${i}: 0x${code.toString(16)}`);
  }
});

test('implement category has no provider -> lane name in cheapAI', t => {
  const { dir, fakeLlmDir } = setupCase(t, '指示ID-abc123 を実装してください。');
  const fakeLlm = makeFakeLlmAsk(fakeLlmDir, JSON.stringify({
    delegate: true,
    category: 'implement',
    task: 'コード実装',
    reason: '定型コード実装',
  }));
  const routing = { categories: { implement: { lane: 'codex' } } };
  const routingPath = join(dir, 'cheap-ai-routing.json');
  writeFileSync(routingPath, JSON.stringify(routing), 'utf8');
  const result = runScriptWithRouting(dir, fakeLlm, routingPath);
  assert.equal(result.status, 0, result.stderr);

  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.delegate, true);
  assert.equal(parsed.provider, null);
  assert.ok(parsed.cheapAI.startsWith('回す予定'));

  // Check prompt.txt uses codex-do command
  const prompt = readFileSync(join(dir, 'prompt.txt'), 'utf8');
  assert.ok(prompt.includes('codex-do.mjs'));
});

test('--no-prompt-edit skips prompt modification', t => {
  const { dir, fakeLlmDir } = setupCase(t, '指示ID-abc123 を要約してください。');
  const fakeLlm = makeFakeLlmAsk(fakeLlmDir, JSON.stringify({
    delegate: true,
    category: 'summarize',
    task: '要約',
    reason: '要約のため',
  }));
  const result = runScript(dir, fakeLlm, ['--no-prompt-edit']);
  assert.equal(result.status, 0, result.stderr);

  const prompt = readFileSync(join(dir, 'prompt.txt'), 'utf8');
  assert.ok(!prompt.includes('起動時の振り分け判定'));
});

test('default routing-file from script directory (Task 1)', t => {
  // Copy script to temp dir, place routing.json next to it, run without --routing-file
  const tmpScriptDir = mkdtempSync(join(tmpdir(), 'cheap-ai-route-copy-'));
  t.after(() => rmSync(tmpScriptDir, { recursive: true, force: true }));
  const copyPath = join(tmpScriptDir, 'cheap-ai-launch-route.mjs');
  copyFileSync(script, copyPath);

  const routing = { categories: { summarize: { provider: 'gemini', model: 'gemini-2.0' } } };
  writeFileSync(join(tmpScriptDir, 'cheap-ai-routing.json'), JSON.stringify(routing), 'utf8');

  const { dir, fakeLlmDir } = setupCase(t, '指示ID-abc123 を要約してください。');
  const fakeLlm = makeFakeLlmAsk(fakeLlmDir, JSON.stringify({
    delegate: true,
    category: 'summarize',
    task: '要約',
    reason: '要約のため',
  }));
  const args = [copyPath, '--case', dir, '--llm-ask', fakeLlm];
  const result = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 10000 });
  assert.equal(result.status, 0, result.stderr);

  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.delegate, true);
  assert.equal(parsed.provider, 'gemini');
  assert.equal(parsed.model, 'gemini-2.0');
  assert.ok(parsed.cheapAI.includes('gemini'));
});

test('cheapAI contains 既定のClaude (Task 2)', t => {
  const { dir, fakeLlmDir } = setupCase(t, '');
  const fakeLlm = makeFakeLlmAsk(fakeLlmDir, '{}', 1);
  const result = runScript(dir, fakeLlm);
  assert.equal(result.status, 0, result.stderr);

  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.delegate, false);
  assert.equal(parsed.decidedBy, 'fallback');
  assert.ok(parsed.cheapAI.includes('既定のClaude'), `cheapAI should contain 既定のClaude, got: ${parsed.cheapAI}`);
});

test('truncation preserves closing paren with long reason (Task 3)', t => {
  const { dir, fakeLlmDir } = setupCase(t, 'test prompt');
  // A very long error message
  const fakeLlm = makeFakeLlmAsk(fakeLlmDir, '', 1);
  // Simulate a long stderr
  const longErr = 'x'.repeat(300);
  const fakeLlmPath = join(fakeLlmDir, 'llm-ask.mjs');
  writeFileSync(fakeLlmPath, `
    process.stderr.write(${JSON.stringify(longErr)});
    process.exit(1);
  `, 'utf8');
  const result = runScript(dir, fakeLlmPath);
  assert.equal(result.status, 0, result.stderr);

  const parsed = JSON.parse(result.stdout);
  assert.ok(parsed.cheapAI.endsWith('）'), `cheapAI should end with ）, got: ${parsed.cheapAI.slice(-5)}`);
  assert.ok(parsed.cheapAI.length <= 200, `cheapAI length ${parsed.cheapAI.length} > 200`);
});

test('blank reason with delegate=false -> fallback (Task 4)', t => {
  const { dir, fakeLlmDir } = setupCase(t, 'test prompt');
  const fakeLlm = makeFakeLlmAsk(fakeLlmDir, JSON.stringify({
    delegate: false,
    category: 'classification',
    task: 'test',
    reason: '   ',
  }));
  const result = runScript(dir, fakeLlm);
  assert.equal(result.status, 0, result.stderr);

  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.delegate, false);
  assert.equal(parsed.decidedBy, 'fallback');
  assert.ok(parsed.cheapAI.includes('既定のClaude'));
});

test('blank task with delegate=true -> fallback (Task 4)', t => {
  const { dir, fakeLlmDir } = setupCase(t, 'test prompt');
  const fakeLlm = makeFakeLlmAsk(fakeLlmDir, JSON.stringify({
    delegate: true,
    category: 'summarize',
    task: '   ',
    reason: 'test reason',
  }));
  const result = runScript(dir, fakeLlm);
  assert.equal(result.status, 0, result.stderr);

  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.delegate, false);
  assert.equal(parsed.decidedBy, 'fallback');
  assert.ok(parsed.cheapAI.includes('既定のClaude'));
});