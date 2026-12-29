#!/usr/bin/env node
// 委任した作業の停止を判定し、再指示せず次の経路へ移す。
import fs from 'node:fs';
import { decideTask, loadConfig, summarizeJa } from './lib/route-attempt.mjs';

function option(args, name) {
  const index = args.indexOf(name);
  return index < 0 ? undefined : args[index + 1];
}

function fail(message) {
  console.error(`入力エラー: ${message}`);
  process.exitCode = 2;
}

try {
  const args = process.argv.slice(2);
  const command = args[0];
  const file = option(args, '--task');
  if (!['decide', 'replay'].includes(command)) throw new TypeError('command は decide または replay を指定してください');
  if (!file) throw new TypeError('--task <file.json> が必要です');
  const task = JSON.parse(fs.readFileSync(file, 'utf8'));
  const config = loadConfig();
  const json = args.includes('--json');
  if (command === 'decide') {
    const now = option(args, '--now') ?? new Date().toISOString();
    const decision = decideTask(task, { now, config });
    console.log(json ? JSON.stringify(decision, null, 2) : summarizeJa(decision, task));
  } else {
    const at = option(args, '--at');
    if (!at) throw new TypeError('replay には --at <ISO,ISO,...> が必要です');
    const results = at.split(',').map(now => ({ now, decision: decideTask(task, { now, config }) }));
    console.log(json ? JSON.stringify(results, null, 2) : results.map(({ now, decision }) => `${now}\n${summarizeJa(decision, task)}`).join('\n\n'));
  }
} catch (error) {
  fail(error.message);
}
