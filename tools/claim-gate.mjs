#!/usr/bin/env node
import fs from 'node:fs';
import { evaluateClaim } from './lib/claim-gate.mjs';
import { isEntry } from './is-entry.mjs';

export function main(args = process.argv.slice(2)) {
  const value = flag => { const i = args.indexOf(flag); if (i < 0) return undefined; if (!args[i + 1] || args[i + 1].startsWith('--')) throw new Error(`${flag} の値が必要です`); return args[i + 1]; };
  const replay = value('--replay');
  if (replay) {
    const cases = JSON.parse(fs.readFileSync(replay, 'utf8').replace(/^\uFEFF/, ''));
    const rows = cases.map(c => ({ id: c.id, expected: c.expected, actual: evaluateClaim(c.text).decision }));
    console.log('| id | expected | actual | 一致 |\n| --- | --- | --- | --- |');
    for (const row of rows) console.log(`| ${row.id} | ${row.expected} | ${row.actual} | ${row.expected === row.actual ? 'OK' : 'NG'} |`);
    const matched = rows.filter(r => r.expected === r.actual).length;
    console.log(`一致: ${matched}/${rows.length}`);
    return matched === rows.length ? 0 : 1;
  }
  if (args[0] && args[0] !== 'check' && !args[0].startsWith('--')) throw new Error('使い方: claim-gate.mjs check --text TEXT | --file FILE | 標準入力 / --replay FILE');
  const file = value('--file'), inline = value('--text');
  if (file && inline !== undefined) throw new Error('--file と --text は併用できません');
  const text = inline ?? fs.readFileSync(file || 0, 'utf8');
  const result = evaluateClaim(text);
  console.log(JSON.stringify(result, null, 2));
  return result.decision === 'BLOCK' ? 2 : 0;
}

if (isEntry(import.meta.url)) {
  try { process.exitCode = main(); } catch (error) { console.error(`claim-gate: ${error.message}`); process.exitCode = 1; }
}
