import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildAdditionalContext } from './hooks/rules-master-context.mjs';

import {
  APPROVAL_LOCKS,
  auditRulebook,
  buildBenchmarkReport,
  classifyApproval,
  loadPolicy,
  recordBenchmarkRun,
  validatePolicy,
} from './x0100-minimal-rules.mjs';

const policyPath = new URL('../config/x0100-minimal-rules.json', import.meta.url);

test('minimal policy covers booth and event PCs without forced specialist bots', async () => {
  const policy = await loadPolicy(policyPath);

  assert.deepEqual(policy.targets.map(({ pc }) => pc), ['008', '014']);
  assert.equal(policy.delegation.mode, 'optional');
  assert.deepEqual(policy.delegation.requiredBots, []);
  assert.equal(policy.automation.toolMonitor, false);
  assert.equal(policy.automation.idleHandoff, false);
  assert.deepEqual(validatePolicy(policy), []);
});

test('SessionStart injects the minimal rulebook only on booth and event PCs', async () => {
  const policy = await loadPolicy(policyPath);
  const master = '# full canonical rules\nMUST delegate to specialist bots';

  const booth = buildAdditionalContext({ pc: '014', master, policy, repo: 'C:/repo' });
  const event = buildAdditionalContext({ pc: '008', master, policy, repo: 'C:/repo' });
  const other = buildAdditionalContext({ pc: '011', master, policy, repo: 'C:/repo' });

  assert.equal(booth, event);
  assert.match(booth, /Complete the stated goal/);
  assert.doesNotMatch(booth, /MUST delegate/);
  assert.match(other, /MUST delegate/);
});

test('approval is locked only for the five irreversible categories', () => {
  assert.deepEqual(APPROVAL_LOCKS, ['payment', 'external_publish', 'external_send', 'delete', 'contract']);
  for (const category of APPROVAL_LOCKS) {
    assert.deepEqual(classifyApproval(category), { requiresApproval: true, category });
  }
  assert.deepEqual(classifyApproval('internal_edit'), { requiresApproval: false, category: null });
  assert.deepEqual(classifyApproval('research'), { requiresApproval: false, category: null });
});

test('rulebook audit reports a smaller minimal prompt', () => {
  const baseline = 'MUST delegate.\nIMPORTANT verify.\n'.repeat(20);
  const minimal = 'Do not publish externally without approval.\n';
  const result = auditRulebook(baseline, minimal);

  assert.ok(result.minimal.bytes < result.baseline.bytes);
  assert.ok(result.reduction.percent > 80);
  assert.ok(result.reduction.estimatedInputTokens > 0);
});

test('benchmark recorder and report compare measured duration, tokens, cost, and success', async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'x0100-'));
  const ledger = path.join(tempDir, 'results', 'runs.jsonl');

  await recordBenchmarkRun(ledger, { taskId: 'booth-1', variant: 'baseline', durationMs: 2000, inputTokens: 1000, outputTokens: 500, costUsd: 0.2, success: true });
  await recordBenchmarkRun(ledger, { taskId: 'booth-1', variant: 'minimal', durationMs: 1000, inputTokens: 400, outputTokens: 300, costUsd: 0.08, success: true });
  await recordBenchmarkRun(ledger, { taskId: 'event-1', variant: 'minimal', durationMs: 500, inputTokens: 200, outputTokens: 100, costUsd: 0.03, success: false });

  const rows = (await readFile(ledger, 'utf8')).trim().split('\n').map(JSON.parse);
  const report = buildBenchmarkReport(rows);

  assert.equal(report.baseline.runs, 1);
  assert.equal(report.minimal.runs, 2);
  assert.equal(report.minimal.successRate, 0.5);
  assert.equal(report.comparison.durationReductionPercent, 62.5);
  assert.equal(report.comparison.inputTokenReductionPercent, 70);
  assert.equal(report.comparison.costReductionPercent, 72.5);
});

test('benchmark recorder rejects invalid measurements without corrupting the ledger', async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'x0100-invalid-'));
  const ledger = path.join(tempDir, 'runs.jsonl');
  await writeFile(ledger, '', 'utf8');

  await assert.rejects(
    recordBenchmarkRun(ledger, { taskId: '', variant: 'minimal', durationMs: -1, inputTokens: 0, outputTokens: 0, costUsd: 0, success: true }),
    /taskId|durationMs/,
  );
  assert.equal(await readFile(ledger, 'utf8'), '');
});
