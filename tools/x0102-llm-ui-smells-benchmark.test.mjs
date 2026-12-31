import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildJobs, loadConfig, probeRegistry, runCli, summarize } from './x0102-llm-ui-smells-benchmark.mjs';

test('pins seven verified non-Claude model ids and no fallback', () => {
  const config = loadConfig();
  assert.equal(config.models.length, 7);
  assert.equal(config.fallback, null);
  assert.ok(config.models.some(({ id }) => id === 'openai/gpt-6.3-astra'));
  assert.ok(config.models.some(({ id }) => id === 'juice/juice-1'));
  assert.doesNotMatch(JSON.stringify(config.models), /anthropic|api\.anthropic|claude-/i);
});

test('builds paired control and negative jobs for every model and target', () => {
  const jobs = buildJobs();
  assert.equal(jobs.length, 42);
  assert.equal(jobs.filter(({ variant }) => variant === 'control').length, 21);
  assert.equal(jobs.filter(({ variant }) => variant === 'negative').length, 21);
  assert.equal(new Set(jobs.filter(({ variant }) => variant === 'negative').map(({ negativeBlockHash }) => negativeBlockHash)).size, 1);
  assert.ok(jobs.every(({ prompt }) => /WCAG 2\.2 AA/.test(prompt)));
});

test('summarizes negative prompt improvement without inventing missing pairs', () => {
  const result = summarize([
    { kind: 'generated', model: 'm', target: 't', variant: 'control', audit: { score: 60 } },
    { kind: 'generated', model: 'm', target: 't', variant: 'negative', audit: { score: 85 } },
    { kind: 'reference', target: 'smarthr', audit: { score: 90 } },
  ]);
  assert.equal(result.comparisons[0].improvement, 25);
  assert.deepEqual(result.references, [{ target: 'smarthr', score: 90 }]);
});

test('registry probe reports exact ids and does not substitute unavailable models', async () => {
  const config = loadConfig();
  const known = config.models.slice(0, 6).map(({ id }) => ({ id }));
  const result = await probeRegistry(config, async () => ({ ok: true, json: async () => ({ data: known }) }));
  assert.equal(result.length, 7);
  assert.equal(result.at(-1).available, false);
  assert.equal(result.at(-1).id, config.models.at(-1).id);
});

test('prepare writes an explicitly unmeasured reproducible manifest with zero external calls', async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'x0102-'));
  await runCli(['prepare', '--out', out]);
  const manifest = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'));
  assert.equal(manifest.measured, false);
  assert.equal(manifest.jobs.length, 42);
  assert.equal(manifest.policy.externalCalls, 0);
  assert.equal(manifest.policy.fallback, null);
});
