#!/usr/bin/env node
import fs from 'node:fs';
import { checkRouteCoverage, formatRouteCoverageFindings, loadRouteStrength, ROUTE_TABLE_TEMPLATE } from './lib/route-coverage-check.mjs';

const args = process.argv.slice(2);
const value = name => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : null; };
const strength = loadRouteStrength();

if (args.includes('--template')) {
  const constraint = value('--constraint');
  const template = constraint && ROUTE_TABLE_TEMPLATE(constraint, value('--to'), strength);
  if (!template) {
    console.error(`種類が見つかりません: ${constraint || '未指定'}（--constraint は ${Object.keys(strength.kinds).join(' | ')}）`);
    process.exit(2);
  }
  console.log('最重要制約を先に1行で書き、その制約に強い経路から見て、15分以内に埋めます。');
  console.log(template);
  process.exit(0);
}

if (!args.includes('--check')) {
  console.error('使い方: --check --file <下書き> | --text "<文>" [--json] / --template --constraint <next-day|cheapest|print-same-day> [--to <郵便番号>]');
  process.exit(2);
}
const text = value('--file') ? fs.readFileSync(value('--file'), 'utf8') : value('--text');
if (text === null) { console.error('--file または --text が必要です'); process.exit(2); }
const result = checkRouteCoverage(text, { strength });
if (args.includes('--json')) console.log(JSON.stringify(result, null, 2));
else if (!result.applies) console.log('経路網羅チェック: 対象外');
else if (result.ok && result.findings.length === 0) console.log(`経路網羅チェック: 合格（${result.constraintKinds.join('・')}）`);
else console.log(formatRouteCoverageFindings(result.findings));
if (!result.ok) process.exitCode = 2;
