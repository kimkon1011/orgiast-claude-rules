#!/usr/bin/env node

import { appendFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';

export const APPROVAL_LOCKS = Object.freeze([
  'payment',
  'external_publish',
  'external_send',
  'delete',
  'contract',
]);

export const BOOTH_APPROVAL_LOCKS = Object.freeze([
  'estimate_external_send',
  'drawing_external_send',
  'production_publish',
  'file_delete',
  'contract_text_finalize',
]);

const VALID_VARIANTS = new Set(['baseline', 'minimal']);

export async function loadPolicy(policyPath) {
  const raw = await readFile(policyPath, 'utf8');
  return JSON.parse(raw);
}

export function validatePolicy(policy) {
  const errors = [];
  if (policy?.target) {
    if (policy.target.pc !== '014') errors.push('booth target must be PC 014');
    if (JSON.stringify(policy.approvalLocks) !== JSON.stringify(BOOTH_APPROVAL_LOCKS)) errors.push('booth approvalLocks must contain exactly the five X-0080 categories');
    if (policy?.delegation?.mode !== 'optional') errors.push('delegation must be optional');
    if (policy?.delegation?.requiredBots?.length !== 0) errors.push('requiredBots must be empty');
    if (policy?.automation?.toolMonitor !== false) errors.push('toolMonitor must be disabled');
    if (policy?.automation?.idleHandoff !== false) errors.push('idleHandoff must be disabled');
    if (/@anthropic-ai\/sdk|api\.anthropic\.com|claude-[\w.-]+/i.test(JSON.stringify(policy))) errors.push('Claude API references are prohibited');
    return errors;
  }
  const targetPcs = policy?.targets?.map(target => target.pc);
  if (JSON.stringify(targetPcs) !== JSON.stringify(['008', '014'])) errors.push('targets must be PCs 008 and 014');
  if (JSON.stringify(policy?.approvalLocks) !== JSON.stringify(APPROVAL_LOCKS)) errors.push('approvalLocks must contain exactly the five approved categories');
  if (policy?.delegation?.mode !== 'optional') errors.push('delegation must be optional');
  if (policy?.delegation?.requiredBots?.length !== 0) errors.push('requiredBots must be empty');
  if (policy?.automation?.toolMonitor !== false) errors.push('toolMonitor must be disabled');
  if (policy?.automation?.idleHandoff !== false) errors.push('idleHandoff must be disabled');
  const serialized = JSON.stringify(policy);
  if (/@anthropic-ai\/sdk|api\.anthropic\.com|claude-[\w.-]+/i.test(serialized)) errors.push('Claude API references are prohibited');
  return errors;
}

export function classifyApproval(category) {
  return APPROVAL_LOCKS.includes(category)
    ? { requiresApproval: true, category }
    : { requiresApproval: false, category: null };
}

function promptStats(text) {
  const bytes = Buffer.byteLength(text, 'utf8');
  return {
    bytes,
    lines: text === '' ? 0 : text.split(/\r?\n/).length,
    estimatedInputTokens: Math.ceil(bytes / 4),
  };
}

function reductionPercent(baseline, minimal) {
  if (baseline === 0) return 0;
  return Number((((baseline - minimal) / baseline) * 100).toFixed(2));
}

export function auditRulebook(baselineText, minimalText) {
  const baseline = promptStats(baselineText);
  const minimal = promptStats(minimalText);
  return {
    baseline,
    minimal,
    reduction: {
      bytes: baseline.bytes - minimal.bytes,
      percent: reductionPercent(baseline.bytes, minimal.bytes),
      estimatedInputTokens: baseline.estimatedInputTokens - minimal.estimatedInputTokens,
    },
  };
}

function validateRun(run) {
  const errors = [];
  if (typeof run.taskId !== 'string' || run.taskId.trim() === '') errors.push('taskId must be a non-empty string');
  if (!VALID_VARIANTS.has(run.variant)) errors.push('variant must be baseline or minimal');
  for (const field of ['durationMs', 'inputTokens', 'outputTokens', 'costUsd']) {
    if (!Number.isFinite(run[field]) || run[field] < 0) errors.push(`${field} must be a non-negative number`);
  }
  if (typeof run.success !== 'boolean') errors.push('success must be boolean');
  if (errors.length) throw new Error(errors.join('; '));
}

export async function recordBenchmarkRun(ledgerPath, run) {
  validateRun(run);
  const row = { recordedAt: new Date().toISOString(), ...run, taskId: run.taskId.trim() };
  await mkdir(path.dirname(ledgerPath), { recursive: true });
  await appendFile(ledgerPath, `${JSON.stringify(row)}\n`, 'utf8');
  return row;
}

function summarize(rows) {
  if (rows.length === 0) return { runs: 0, successRate: 0, averageDurationMs: 0, averageInputTokens: 0, averageOutputTokens: 0, averageCostUsd: 0 };
  const average = field => rows.reduce((sum, row) => sum + row[field], 0) / rows.length;
  return {
    runs: rows.length,
    successRate: rows.filter(row => row.success).length / rows.length,
    averageDurationMs: average('durationMs'),
    averageInputTokens: average('inputTokens'),
    averageOutputTokens: average('outputTokens'),
    averageCostUsd: average('costUsd'),
  };
}

export function buildBenchmarkReport(rows) {
  const baseline = summarize(rows.filter(row => row.variant === 'baseline'));
  const minimal = summarize(rows.filter(row => row.variant === 'minimal'));
  return {
    baseline,
    minimal,
    comparison: {
      durationReductionPercent: reductionPercent(baseline.averageDurationMs, minimal.averageDurationMs),
      inputTokenReductionPercent: reductionPercent(baseline.averageInputTokens, minimal.averageInputTokens),
      outputTokenReductionPercent: reductionPercent(baseline.averageOutputTokens, minimal.averageOutputTokens),
      costReductionPercent: reductionPercent(baseline.averageCostUsd, minimal.averageCostUsd),
      successRateDelta: Number((minimal.successRate - baseline.successRate).toFixed(4)),
    },
  };
}

function parseArgs(argv) {
  const values = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith('--')) continue;
    const key = arg.slice(2);
    values[key] = argv[index + 1];
    index += 1;
  }
  return values;
}

async function readJsonl(inputPath) {
  const text = await readFile(inputPath, 'utf8');
  return text.split(/\r?\n/).filter(Boolean).map((line, index) => {
    try { return JSON.parse(line); } catch { throw new Error(`invalid JSONL at line ${index + 1}`); }
  });
}

async function main(argv) {
  const [command, ...rest] = argv;
  const args = parseArgs(rest);
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const policyPath = args.policy || path.join(repoRoot, 'config', 'x0100-minimal-rules.json');

  if (command === 'validate') {
    const errors = validatePolicy(await loadPolicy(policyPath));
    console.log(JSON.stringify({ valid: errors.length === 0, errors }, null, 2));
    return errors.length === 0 ? 0 : 1;
  }
  if (command === 'audit') {
    const policy = await loadPolicy(policyPath);
    const baselinePath = args.baseline || path.join(repoRoot, 'archive', 'rules-sources-20261203', '014', '.claude', 'CLAUDE.md');
    const result = auditRulebook(await readFile(baselinePath, 'utf8'), `${policy.prompt.join('\n')}\n`);
    console.log(JSON.stringify({ baselinePath, policyPath, ...result }, null, 2));
    return 0;
  }
  if (command === 'record') {
    const ledger = args.ledger || path.join(repoRoot, 'results', 'x0100-minimal-rules.jsonl');
    const row = await recordBenchmarkRun(ledger, {
      taskId: args['task-id'],
      variant: args.variant,
      durationMs: Number(args['duration-ms']),
      inputTokens: Number(args['input-tokens']),
      outputTokens: Number(args['output-tokens']),
      costUsd: Number(args['cost-usd']),
      success: args.success === 'true',
    });
    console.log(JSON.stringify(row, null, 2));
    return 0;
  }
  if (command === 'report') {
    if (!args.input) throw new Error('report requires --input <JSONL>');
    console.log(JSON.stringify(buildBenchmarkReport(await readJsonl(args.input)), null, 2));
    return 0;
  }
  console.error('Usage: x0100-minimal-rules.mjs <validate|audit|record|report> [options]');
  return 1;
}

if (isEntry(import.meta.url)) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
