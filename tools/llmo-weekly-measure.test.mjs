import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

// Test helpers
function loadJSON(filePath) {
  const raw = fs.readFileSync(filePath, 'utf-8');
  return JSON.parse(raw);
}

describe('llmo-prompt-registry.json', () => {
  const registryPath = path.join(REPO_ROOT, 'seo', 'llmo-prompt-registry.json');
  let registry;

  it('should exist and be valid JSON', () => {
    assert.ok(fs.existsSync(registryPath), 'registry file must exist');
    registry = loadJSON(registryPath);
    assert.ok(registry, 'registry must be parseable JSON');
  });

  it('should have meta section', () => {
    assert.ok(registry.meta, 'meta section must exist');
    assert.equal(typeof registry.meta.strategy, 'string');
    assert.equal(typeof registry.meta.site, 'string');
  });

  it('should have prompts array with at least one entry', () => {
    assert.ok(Array.isArray(registry.prompts));
    assert.ok(registry.prompts.length >= 7, 'should have at least 7 prompts (5 small + 1 middle + 1 big)');
  });

  it('should have measurement section', () => {
    assert.ok(registry.measurement, 'measurement section must exist');
    assert.equal(registry.measurement.frequency, 'weekly');
    assert.ok(Array.isArray(registry.measurement.tools));
    assert.ok(Array.isArray(registry.measurement.metrics));
  });

  it('each prompt should have required fields', () => {
    for (const p of registry.prompts) {
      assert.ok(p.id, `prompt ${p.prompt} must have id`);
      assert.ok(p.prompt, 'must have prompt text');
      assert.ok(['small', 'middle', 'big'].includes(p.category),
        `category must be small/middle/big, got ${p.category} for ${p.id}`);
      assert.ok(p.axis, `prompt ${p.id} must have axis`);
      assert.ok(['active', 'planned', 'paused'].includes(p.status),
        `status must be active/planned/paused, got ${p.status} for ${p.id}`);
      assert.equal(typeof p.priority, 'number', `priority must be a number for ${p.id}`);
    }
  });

  it('should have small prompts as active and high priority', () => {
    const small = registry.prompts.filter(p => p.category === 'small');
    assert.ok(small.length >= 5, 'should have at least 5 small prompts');
    for (const p of small) {
      assert.equal(p.status, 'active', `small prompt ${p.id} should be active`);
    }
    // Small prompts should have priority 1-5
    const priorities = small.map(p => p.priority).sort((a, b) => a - b);
    assert.deepEqual(priorities, [1, 2, 3, 4, 5], 'small prompt priorities should be 1-5');
  });

  it('small prompts should focus on short-delivery axis', () => {
    const small = registry.prompts.filter(p => p.category === 'small');
    for (const p of small) {
      assert.equal(p.axis, 'short-delivery', `small prompt ${p.id} should be on short-delivery axis`);
    }
  });
});

describe('llmo-weekly-measure.mjs', () => {
  const toolPath = path.join(REPO_ROOT, 'tools', 'llmo-weekly-measure.mjs');

  it('should exist and be executable', () => {
    assert.ok(fs.existsSync(toolPath), 'tool file must exist');
    const stats = fs.statSync(toolPath);
    assert.ok(stats.isFile());
  });

  it('should have --help flag', async () => {
    const { execSync } = await import('node:child_process');
    const stdout = execSync(`node "${toolPath}" --help`, { encoding: 'utf-8' });
    assert.ok(stdout.includes('--list'));
    assert.ok(stdout.includes('--record'));
    assert.ok(stdout.includes('--report'));
    assert.ok(stdout.includes('--init'));
  });

  it('should list prompts with --list', async () => {
    const { execSync } = await import('node:child_process');
    const stdout = execSync(`node "${toolPath}" --list`, { encoding: 'utf-8' });
    assert.ok(stdout.includes('LLMO プロンプトレジストリ'));
    assert.ok(stdout.includes('small-01'));
    assert.ok(stdout.includes('small-05'));
    assert.ok(stdout.includes('戦略'));
    assert.ok(stdout.includes('短納期'));
  });

  it('should init measurement log', async () => {
    const { execSync } = await import('node:child_process');
    const logPath = path.join(REPO_ROOT, 'seo', 'llmo-weekly-measurement-log.json');

    // Clean up if exists
    if (fs.existsSync(logPath)) {
      fs.unlinkSync(logPath);
    }

    const stdout = execSync(`node "${toolPath}" --init`, { encoding: 'utf-8' });
    assert.ok(stdout.includes('初期化'));

    // Verify log file was created
    assert.ok(fs.existsSync(logPath));
    const log = loadJSON(logPath);
    assert.ok(log.meta);
    assert.ok(Array.isArray(log.records));
    assert.equal(log.records.length, 0);

    // Clean up
    fs.unlinkSync(logPath);
  });

  it('should record and report measurements end-to-end', async () => {
    const { execSync } = await import('node:child_process');
    const logPath = path.join(REPO_ROOT, 'seo', 'llmo-weekly-measurement-log.json');

    // Clean up if exists
    if (fs.existsSync(logPath)) {
      fs.unlinkSync(logPath);
    }

    // Init log
    execSync(`node "${toolPath}" --init`, { encoding: 'utf-8' });

    // Record measurement data
    const testData = JSON.stringify([
      { promptId: 'small-01', estimatedMonthlyVolume: 1200, selfImpressions: 45, competitorAImpressions: 230, competitorBImpressions: 180, selfRankChange: '→', aiCitationCount: 2 },
      { promptId: 'small-02', estimatedMonthlyVolume: 800, selfImpressions: 20, competitorAImpressions: 150, competitorBImpressions: 90, selfRankChange: '↑', aiCitationCount: 1 },
      { promptId: 'small-03', estimatedMonthlyVolume: 600, selfImpressions: 10, competitorAImpressions: 100, competitorBImpressions: 60, selfRankChange: '→', aiCitationCount: 0 }
    ]);

    const recordOut = execSync(`node "${toolPath}" --record`, {
      input: testData,
      encoding: 'utf-8'
    });
    assert.ok(recordOut.includes('記録'));

    // Verify log was written
    const log = loadJSON(logPath);
    assert.equal(log.records.length, 1);
    assert.equal(log.records[0].measurements.length, 3);

    // Generate report
    const report = execSync(`node "${toolPath}" --report`, { encoding: 'utf-8' });
    assert.ok(report.includes('週次計測レポート'));
    assert.ok(report.includes('small-01'));
    assert.ok(report.includes('small-02'));

    // Clean up
    fs.unlinkSync(logPath);
  });

  it('should report empty data when no records exist', async () => {
    const { execSync } = await import('node:child_process');
    const logPath = path.join(REPO_ROOT, 'seo', 'llmo-weekly-measurement-log.json');

    if (fs.existsSync(logPath)) {
      fs.unlinkSync(logPath);
    }

    const stdout = execSync(`node "${toolPath}" --report`, { encoding: 'utf-8' });
    assert.ok(stdout.includes('計測データがまだありません'));
  });
});