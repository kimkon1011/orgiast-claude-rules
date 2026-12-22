import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  auditHtml,
  buildJobs,
  loadBenchmarkConfig,
  rankResults,
  runCli,
} from './x0124-llm-ui-smells-benchmark.mjs';

test('benchmark config pins seven non-Claude models and two Japanese SaaS references', () => {
  const config = loadBenchmarkConfig();
  assert.equal(config.models.length, 7);
  assert.ok(config.models.some(({ id }) => id === 'astra-6.3'));
  assert.ok(config.models.some(({ id }) => id === 'juice-1'));
  assert.deepEqual(config.references.map(({ id }) => id), ['smarthr', 'cloudsign']);
  assert.doesNotMatch(JSON.stringify(config.models), /anthropic|api\.anthropic|claude-/i);
  assert.equal(config.fallback, null);
});

test('buildJobs applies the same negative prompt to every model and target', () => {
  const config = loadBenchmarkConfig();
  const jobs = buildJobs(config);
  assert.equal(jobs.length, 21);
  assert.equal(new Set(jobs.map(({ promptHash }) => promptHash.split(':')[0])).size, 3);
  assert.equal(new Set(jobs.map(({ promptHash }) => promptHash.split(':')[1])).size, 1);
  for (const job of jobs) {
    assert.match(job.prompt, /Motivated Move/);
    assert.match(job.prompt, /カードの中にカード/);
    assert.match(job.prompt, /WCAG 2\.2 AA/);
  }
});

test('auditHtml reports LLM UI smells and accessibility regressions', () => {
  const html = `<main><section class="card"><div class="card">🚀</div></section>
    <h1>未来を切り拓く seamless な体験</h1><button>お問い合わせ</button>
    <style>.hero{background:linear-gradient(90deg,#55f,#a0f)} .card{backdrop-filter:blur(8px)}</style></main>`;
  const result = auditHtml(html);
  assert.equal(result.pass, false);
  assert.ok(result.redFlags.includes('nested-cards'));
  assert.ok(result.redFlags.includes('gradient'));
  assert.ok(result.redFlags.includes('glassmorphism'));
  assert.ok(result.redFlags.includes('empty-marketing-copy'));
  assert.ok(result.redFlags.includes('emoji'));
  assert.ok(result.redFlags.includes('missing-lang'));
});

test('rankResults compares generated pages with references without treating references as models', () => {
  const ranked = rankResults([
    { kind: 'generated', model: 'a', target: 'saas-hr', audit: { score: 92 } },
    { kind: 'generated', model: 'b', target: 'saas-hr', audit: { score: 70 } },
    { kind: 'reference', model: null, target: 'smarthr', audit: { score: 88 } },
  ]);
  assert.deepEqual(ranked.models.map(({ model }) => model), ['a', 'b']);
  assert.equal(ranked.references[0].target, 'smarthr');
  assert.equal(ranked.models[0].gapToBestReference, 4);
});

test('prepare command writes reproducible manifests but never calls a provider', async () => {
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'x0124-'));
  await runCli(['prepare', '--out', outputDir]);
  const manifest = JSON.parse(fs.readFileSync(path.join(outputDir, 'manifest.json'), 'utf8'));
  assert.equal(manifest.jobs.length, 21);
  assert.equal(manifest.policy.fallback, null);
  assert.equal(manifest.policy.externalCalls, 0);
});
