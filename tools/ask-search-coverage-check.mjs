#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import { checkAskSearchCoverage, formatAskSearchCoverageFindings } from './lib/ask-search-coverage.mjs';

const usage = '使用方法: node tools/ask-search-coverage-check.mjs --file <文案.md> | --text "<文>" [--json]\n  node tools/ask-search-coverage-check.mjs eval --dir <試験セット>';
const read = file => fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');

function evaluate(dir) {
  const cases = JSON.parse(read(path.join(dir, 'cases.json')));
  if (!Array.isArray(cases) || !cases.length) throw Error('cases.json は空でない配列が必要です');
  let passed = 0;
  for (const { name, text, expect } of cases) {
    if (!name || typeof text !== 'string' || typeof expect?.block !== 'boolean' || !Array.isArray(expect.codes)) throw Error('cases.json の形式が不正です');
    const result = checkAskSearchCoverage(text);
    const codes = new Set(result.findings.map(row => row.code));
    const ok = expect.block === !result.ok && isDeepStrictEqual(codes, new Set(expect.codes));
    passed += Number(ok);
    console.log(ok ? `PASS ${name}` : `FAIL ${name} block=${!result.ok} codes=${[...codes].join(',')}`);
  }
  console.log(`${passed}/${cases.length} PASS`);
  return passed === cases.length ? 0 : 2;
}

try {
  const args = process.argv.slice(2);
  const evaluating = args[0] === 'eval';
  const { values } = parseArgs({
    args: evaluating ? args.slice(1) : args,
    options: evaluating ? { dir: { type: 'string' } } : {
      file: { type: 'string' }, text: { type: 'string' }, json: { type: 'boolean' },
    },
  });
  if (evaluating) {
    if (!values.dir) throw Error(usage);
    process.exitCode = evaluate(values.dir);
  } else {
    if ((values.file === undefined) === (values.text === undefined)) throw Error(usage);
    const result = checkAskSearchCoverage(values.text ?? read(values.file));
    console.log(values.json ? JSON.stringify(result, null, 2) : formatAskSearchCoverageFindings(result));
    process.exitCode = result.ok ? 0 : 2;
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
