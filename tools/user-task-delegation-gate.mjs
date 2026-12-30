#!/usr/bin/env node
// 下書きを相手へ出す前に、ユーザーから受けた依頼の横流しを止める（kim 2026-12-13）。
// 使い方: node tools/user-task-delegation-gate.mjs --file <下書き> [--purpose "<この連絡の用件>"] [--json]
import fs from 'node:fs';
import { isEntry } from './is-entry.mjs';
import { checkUserTaskDelegation } from './lib/user-task-delegation-gate.mjs';

export async function main(argv = process.argv.slice(2), deps = {}) {
  const val = flag => { const i = argv.indexOf(flag); return i < 0 ? undefined : argv[i + 1]; };
  const file = val('--file');
  if (!file) throw new Error('--file が必要です（検査する下書きのパス）');
  const draft = fs.readFileSync(file, 'utf8');
  const result = checkUserTaskDelegation({ draft, purpose: val('--purpose') });
  (deps.stdout || console.log)(argv.includes('--json')
    ? JSON.stringify(result)
    : result.ok
      ? 'ユーザー依頼の横流し検査: 合格'
      : result.findings.map(f => `${f.code}: ${f.sentence}\n${f.fix}`).join('\n'));
  return result.ok ? 0 : 2;
}
if (isEntry(import.meta.url)) main().then(code => { process.exitCode = code; }).catch(error => { console.error(error.message); process.exitCode = 2; });
