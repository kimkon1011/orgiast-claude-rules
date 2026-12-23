#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveReports } from './lib/route-registry.mjs';
import { evaluateJudgment, formatJudgmentFinding, PURCHASE_CANDIDATE_TEMPLATE } from './lib/judgment-gate.mjs';
import { auditInterim } from './lib/kaizen-interim-audit.mjs';

const args = process.argv.slice(2), value = flag => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : null; };
const values = flag => args.flatMap((arg, i) => arg === flag && args[i + 1] ? [args[i + 1]] : []);
if (args.includes('--template')) { console.log(PURCHASE_CANDIDATE_TEMPLATE); process.exit(0); }
const reports = value('--reports') || resolveReports();
const requestedRoots = values('--source-root');
const sourceRoots = [...new Set((requestedRoots.length ? requestedRoots : [reports, path.join(os.homedir(), 'gb-reports')]).map(root => path.resolve(root)))].filter(root => fs.existsSync(root));
if (args.includes('--audit')) {
  const result = auditInterim({ reports, since: value('--since'), out: value('--out') });
  console.log(result.text); process.exitCode = result.exitCode;
} else {
  const file = value('--file');
  if (!file) { console.error('使い方: --file <下書き> [--reports <dir>] [--source-root <dir> ...] [--json] | --template | --audit'); process.exitCode = 2; }
  else {
    const result = evaluateJudgment(fs.readFileSync(file, 'utf8'), { reports, sourceRoots });
    if (args.includes('--json')) console.log(JSON.stringify(result, null, 2));
    else if (result.ok) console.log('判断関門: 合格');
    else {
      const ids = result.interim.filter(row => row.applied).map(row => row.id).join('・');
      const rejects = result.findings.filter(row => row.severity === 'reject');
      console.log(`判断関門: 差し戻し${ids ? `（${ids}）` : ''}\n${rejects.slice(0, 2).map(row => `- ${formatJudgmentFinding(row)}`).join('\n')}\n次: 担当へ依頼し、判断元または表の空欄を埋めてください。`);
      process.exitCode = 2;
    }
  }
}
