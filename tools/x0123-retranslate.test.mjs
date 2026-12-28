import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe('x0123-retranslate.mjs', () => {
  // Test that the module exists and is valid JS
  it('should exist and parse as valid JavaScript', () => {
    const modPath = path.join(__dirname, 'x0123-retranslate.mjs');
    assert.ok(fs.existsSync(modPath), 'x0123-retranslate.mjs should exist');
    const content = fs.readFileSync(modPath, 'utf-8');
    assert.ok(content.length > 0, 'file should not be empty');
    // Check for key functions
    assert.ok(content.includes('async function translate'), 'should have translate function');
    assert.ok(content.includes('async function retranslate'), 'should have retranslate function');
    assert.ok(content.includes('async function compareAll'), 'should have compareAll function');
  });

  // Test --help output
  it('should display help with --help flag', async () => {
    const modPath = path.join(__dirname, 'x0123-retranslate.mjs');
    const result = await runCli(modPath, ['--help']);
    assert.ok(result.exitCode === 0, `exit code should be 0, got ${result.exitCode}`);
    assert.ok(result.stdout.includes('再翻訳パイプライン'), 'help should contain title');
    assert.ok(result.stdout.includes('--dry-run'), 'help should mention --dry-run');
    assert.ok(result.stdout.includes('--sample'), 'help should mention --sample');
    assert.ok(result.stdout.includes('--route'), 'help should mention --route');
    assert.ok(result.stdout.includes('--compare'), 'help should mention --compare');
  });

  // Test --sample --dry-run (single route)
  it('should run dry-run pipeline with sample data', async () => {
    const modPath = path.join(__dirname, 'x0123-retranslate.mjs');
    const result = await runCli(modPath, ['--sample', '--dry-run']);
    assert.ok(result.exitCode === 0, `exit code should be 0, got ${result.exitCode}`);
    assert.ok(result.stdout.includes('DRY RUN'), 'output should mention dry run');
    assert.ok(result.stdout.includes('ステップ1'), 'output should show step 1');
    assert.ok(result.stdout.includes('ステップ2'), 'output should show step 2');
  });

  // Test --sample --compare --dry-run
  it('should run compare mode with dry-run', async () => {
    const modPath = path.join(__dirname, 'x0123-retranslate.mjs');
    const result = await runCli(modPath, ['--sample', '--compare', '--dry-run']);
    assert.ok(result.exitCode === 0, `exit code should be 0, got ${result.exitCode}`);
    assert.ok(result.stdout.includes('比較表'), 'output should contain comparison table');
  });

  // Test --route options with dry-run
  it('should accept different route options', async () => {
    const modPath = path.join(__dirname, 'x0123-retranslate.mjs');
    for (const route of ['zh', 'en', 'ko', 'fr']) {
      const result = await runCli(modPath, ['--sample', '--dry-run', '--route', route]);
      assert.ok(result.exitCode === 0, `route ${route}: exit code should be 0`);
      assert.ok(result.stdout.includes(route.toUpperCase()), `route ${route}: output should mention route`);
    }
  });

  // Test --file with dry-run
  it('should accept file input with dry-run', async () => {
    const tmpFile = path.join(__dirname, '_test_input_x0123.txt');
    try {
      fs.writeFileSync(tmpFile, 'テスト用の日本語テキストです。', 'utf-8');
      const modPath = path.join(__dirname, 'x0123-retranslate.mjs');
      const result = await runCli(modPath, ['--file', tmpFile, '--dry-run']);
      assert.ok(result.exitCode === 0, `exit code should be 0, got ${result.exitCode}`);
      assert.ok(result.stdout.includes('DRY RUN'), 'output should mention dry run');
    } finally {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    }
  });

  // Test --output with dry-run
  it('should save output to file with --output flag', async () => {
    const tmpOutput = path.join(__dirname, '_test_output_x0123.json');
    try {
      const modPath = path.join(__dirname, 'x0123-retranslate.mjs');
      const result = await runCli(modPath, ['--sample', '--dry-run', '--output', tmpOutput]);
      assert.ok(result.exitCode === 0, `exit code should be 0, got ${result.exitCode}`);
      assert.ok(fs.existsSync(tmpOutput), 'output file should exist');
      const content = JSON.parse(fs.readFileSync(tmpOutput, 'utf-8'));
      assert.ok(content.route === 'zh', 'output should contain route');
      assert.ok(content.inputs, 'output should contain inputs');
      assert.ok(content.timestamp, 'output should contain timestamp');
    } finally {
      if (fs.existsSync(tmpOutput)) fs.unlinkSync(tmpOutput);
    }
  });

  // Test sample data structure
  it('should have valid sample data structure', async () => {
    const modPath = path.join(__dirname, 'x0123-retranslate.mjs');
    const content = fs.readFileSync(modPath, 'utf-8');
    // Check for all 3 sample entries
    assert.ok(content.includes('company-intro'), 'should have company-intro sample');
    assert.ok(content.includes('rebooth-intro'), 'should have rebooth-intro sample');
    assert.ok(content.includes('achievements'), 'should have achievements sample');
  });

  // Test that no API calls happen in dry-run
  it('should not make API calls in dry-run mode', async () => {
    // Temporarily clear API keys to ensure dry-run works without them
    const origKey = process.env.LLM_API_KEY;
    const origGeminiKey = process.env.GEMINI_API_KEY;
    delete process.env.LLM_API_KEY;
    delete process.env.GEMINI_API_KEY;

    try {
      const modPath = path.join(__dirname, 'x0123-retranslate.mjs');
      const result = await runCli(modPath, ['--sample', '--dry-run']);
      assert.ok(result.exitCode === 0, `exit code should be 0, got ${result.exitCode}`);
      assert.ok(result.stdout.includes('DRY RUN'), 'dry-run should work without API keys');
    } finally {
      if (origKey) process.env.LLM_API_KEY = origKey;
      if (origGeminiKey) process.env.GEMINI_API_KEY = origGeminiKey;
    }
  });

  // Test error handling: no input specified
  it('should show help when no arguments given', async () => {
    const modPath = path.join(__dirname, 'x0123-retranslate.mjs');
    const result = await runCli(modPath, []);
    assert.ok(result.exitCode === 0, 'no args should show help with exit 0');
    assert.ok(result.stdout.includes('再翻訳パイプライン'), 'should show help content');
  });

  // Test that translate function signature is correct
  it('should have correctly structured translate function', async () => {
    const modPath = path.join(__dirname, 'x0123-retranslate.mjs');
    const content = fs.readFileSync(modPath, 'utf-8');
    // translate should accept (text, sourceLang, targetLang)
    const translateMatch = content.match(/async function translate\(([^)]+)\)/);
    assert.ok(translateMatch, 'should find translate function declaration');
    const params = translateMatch[1].split(',').map(p => p.trim());
    assert.ok(params.includes('text'), 'translate should have text param');
    assert.ok(params.includes('sourceLang'), 'translate should have sourceLang param');
    assert.ok(params.includes('targetLang'), 'translate should have targetLang param');
  });
});

// ============================================================
// Test helper: run CLI and capture output
// ============================================================

function runCli(scriptPath, args) {
  return new Promise((resolve) => {
    const cp = spawn(process.execPath, [scriptPath, ...args]);
    let stdout = '';
    let stderr = '';

    cp.stdout.on('data', (chunk) => { stdout += chunk; });
    cp.stderr.on('data', (chunk) => { stderr += chunk; });

    cp.on('close', (code) => {
      resolve({ exitCode: code, stdout, stderr });
    });

    cp.on('error', (err) => {
      resolve({ exitCode: -1, stdout, stderr: err.message });
    });
  });
}
