#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { checkApprovalFulltext, formatApprovalFulltextFindings } from './lib/approval-fulltext-check.mjs';

const args = process.argv.slice(2);
const usage = '使用方法: node tools/approval-fulltext-check.mjs --file <下書き> | --text "<文>" [--json]\n  node tools/approval-fulltext-check.mjs eval --dir <試験セット>';
const read = file => fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');

function evaluate(dir) {
  const cases = JSON.parse(read(path.join(dir, 'cases.json')));
  if (!Array.isArray(cases) || !cases.length) throw Error('cases.json は空でない配列が必要です');
  let passed = 0;
  for (const { name, text, expect } of cases) {
    if (!name || typeof text !== 'string' || typeof expect?.block !== 'boolean' || !Array.isArray(expect.codes)) throw Error('cases.json の形式が不正です');
    const result = checkApprovalFulltext(text);
    const codes = [...new Set(result.findings.map(row => row.code))];
    const ok = expect.block === !result.ok && codes.length === expect.codes.length && codes.every(code => expect.codes.includes(code));
    passed += Number(ok);
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` codes=${codes.join(',')}`}`);
  }
  console.log(`${passed}/${cases.length} PASS`);
  return passed === cases.length ? 0 : 2;
}

try {
  const values = {};
  const evalMode = args[0] === 'eval';
  for (let i = evalMode ? 1 : 0; i < args.length; i++) {
    const key = args[i];
    if (key === '--json' && !values[key] && !evalMode) values[key] = true;
    else if ((evalMode ? key === '--dir' : ['--file', '--text'].includes(key))
      && values[key] === undefined && args[i + 1] !== undefined && !args[i + 1].startsWith('--')) values[key] = args[++i];
    else throw Error(usage);
  }
  if (evalMode) {
    if (!values['--dir']) throw Error(usage);
    process.exitCode = evaluate(values['--dir']);
  } else {
    if ((values['--file'] === undefined) === (values['--text'] === undefined)) throw Error(usage);
    const result = checkApprovalFulltext(values['--file'] !== undefined ? read(values['--file']) : values['--text']);
    console.log(values['--json'] ? JSON.stringify(result, null, 2) : formatApprovalFulltextFindings(result));
    process.exitCode = result.ok ? 0 : 2;
  }
} catch (error) { console.error(error.message); process.exitCode = 1; }
