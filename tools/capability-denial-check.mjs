#!/usr/bin/env node
// 能力の否定検査（事故#104）。成功経路と実測済みの能力境界を調べずに「できない」と書くのを止める。
import fs from 'node:fs';
import { isEntry } from './is-entry.mjs';
import { judge } from './lib/capability-denial-check.mjs';

export { judge };
export const RETRY_NOTE = 'できないと書く前に、成功経路台帳（config/ai-success-routes.json）と作戦ボードの「ログイン・アクセスノウハウ」タブを引いてください。';

export function main(argv = process.argv.slice(2), io = {}) {
  const i = argv.indexOf('--file');
  if (i < 0 || !argv[i + 1]) throw new Error('--file <下書き> が必要です');
  const result = judge(fs.readFileSync(argv[i + 1], 'utf8'));
  if (result.verdict === 'pass') { (io.stdout || console.log)('能力の否定: 問題なし（合格）'); return 0; }
  (io.stderr || console.error)(`[CAPABILITY-DENIAL] 差し戻し:\n${result.reasons.map(reason => reason.startsWith('- ') ? reason : `- ${reason}`).join('\n')}\n${RETRY_NOTE}`);
  return 2;
}

if (isEntry(import.meta.url)) {
  try { process.exitCode = main(); } catch (error) { console.error(error.message); process.exitCode = 2; }
}
