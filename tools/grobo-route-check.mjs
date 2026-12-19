#!/usr/bin/env node
import fs from 'node:fs';
import { evaluateGroboRoute, GROBO_ROUTE_TEMPLATE } from './lib/grobo-route-check.mjs';

const args = process.argv.slice(2);
const value = flag => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : null; };

if (args.includes('--template')) {
  console.log(GROBO_ROUTE_TEMPLATE);
  process.exit(0);
}

const file = value('--file');
if (!file) {
  console.error('使い方: --file <下書き> [--json] | --template');
  process.exit(2);
}

const text = fs.readFileSync(file, 'utf8');
const result = evaluateGroboRoute(text);

if (args.includes('--json')) {
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.ok ? 0 : 2;
} else if (result.ok) {
  console.log('グロボ経路: 合格');
  process.exit(0);
} else {
  const rejects = result.findings.filter(f => f.severity === 'reject');
  console.log('グロボ経路: 差し戻し');
  rejects.slice(0, 2).forEach(f => console.log(`- ${f.message}`));
  console.log('次: グロボへ依頼して結果を書くか、人にしかできない理由を書いてください。');
  process.exit(2);
}
