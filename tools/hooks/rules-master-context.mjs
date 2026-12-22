#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { repoRoot, readCommitted } from '../lib/rules-canon.mjs';
import { resolvePcNumber } from '../lib/pc-number.mjs';

const MINIMAL_RULE_PCS = new Set(['008', '014']);

export function buildAdditionalContext({ pc, master, policy, repo }) {
  if (MINIMAL_RULE_PCS.has(pc)) {
    const errors = [];
    if (!Array.isArray(policy?.prompt) || policy.prompt.length === 0) errors.push('prompt');
    if (!Array.isArray(policy?.approvalLocks) || policy.approvalLocks.length !== 5) errors.push('approvalLocks');
    if (errors.length) throw new Error(`invalid minimal policy: ${errors.join(', ')}`);
    return [
      pc === '014'
        ? 'X-0080 minimal policy for exhibition booth proposals'
        : 'X-0100 minimal policy for event production',
      ...policy.prompt,
      `Approval locks: ${policy.approvalLocks.join(', ')}.`,
      `Policy source: ${path.join(repo, 'config', pc === '014'
        ? 'x0080-booth-minimal-rules.json'
        : 'x0100-minimal-rules.json')}`,
    ].join('\n');
  }
  return master.length <= 24000
    ? master
    : `${master.split('## 収録資料の参照')[0]}\n正本の収録資料は ${path.join(repo, 'RULES-MASTER.md')} と config/rules-source-map.json で該当節を読む。`;
}

export function run() {
  try {
  const repo = process.env.ORGIAST_REPO || repoRoot;
  const master = readCommitted(repo, 'RULES-MASTER.md');
  const pc = resolvePcNumber({ env: process.env });
  const policy = MINIMAL_RULE_PCS.has(pc)
    ? JSON.parse(readCommitted(repo, pc === '014'
      ? 'config/x0080-booth-minimal-rules.json'
      : 'config/x0100-minimal-rules.json'))
    : null;
  const additionalContext = buildAdditionalContext({ pc, master, policy, repo });
  if (!additionalContext.trim()) throw new Error('empty');
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext } }));
  } catch {
    console.error('RULES-MASTER: origin/main の正本を読み込めません。同期を確認してください。');
    process.exitCode = 2;
  }
}

const isCli = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isCli) run();
