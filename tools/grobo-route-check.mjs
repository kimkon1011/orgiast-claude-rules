#!/usr/bin/env node
// 事故#103: entry-op の差し戻しは既存経路の表示と混ぜず、能力台帳の代替をそのまま示す。
import fs from 'node:fs';
import { evaluateGroboRoute, GROBO_ROUTE_TEMPLATE, REACH_ROUTE_TEMPLATE, ENTRY_OP_TEMPLATE } from './lib/grobo-route-check.mjs';
import { findLimits, formatAlternatives } from './lib/ai-capability-limits.mjs';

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
  if (result.entry?.asked) console.log('作業の代行: 合格');
  else console.log('グロボ経路: 合格');
  if (result.reachRoutes.length > 0 || result.reach?.asked) console.log('到達経路: 合格');
  process.exit(0);
} else {
  const reachFindings = result.findings.filter(f => f.code.startsWith('REACH_'));
  const entryFindings = result.findings.filter(f => f.code.startsWith('ENTRY_'));
  const placeFindings = result.findings.filter(f => f.code.startsWith('PLACE_'));
  const rejects = result.findings.filter(f => f.severity === 'reject' && !f.code.startsWith('REACH_') && !f.code.startsWith('ENTRY_') && !f.code.startsWith('PLACE_'));
  if (rejects.length > 0) console.log('グロボ経路: 差し戻し');
  if (reachFindings.length > 0) {
    console.log('到達経路: 差し戻し');
    reachFindings.slice(0, 4).forEach(f => console.log(`- ${f.message}`));
    console.log(REACH_ROUTE_TEMPLATE);
  }
  if (entryFindings.length > 0) {
    console.log('作業の代行: 差し戻し');
    entryFindings.slice(0, 5).forEach(f => console.log(`- ${f.message}`));
    const alternatives = formatAlternatives(findLimits(text));
    if (alternatives) console.log(alternatives);
    console.log(ENTRY_OP_TEMPLATE);
  }
  if (placeFindings.length > 0) {
    console.log('場所: 差し戻し');
    placeFindings.slice(0, 3).forEach(f => console.log('- ' + f.message));
    console.log('【場所】<端末>で <アプリ・URL> → <画面>（道筋の実測: <YYYY-MM-DD HH:MM・実測者>）');
  }
  rejects.slice(0, 2).forEach(f => console.log(`- ${f.message}`));
  if (rejects.length > 0) console.log('次: グロボへ依頼して結果を書くか、人にしかできない理由を書いてください。');
  process.exit(2);
}
