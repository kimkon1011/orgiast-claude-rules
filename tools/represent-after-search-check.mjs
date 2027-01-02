#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { checkRepresentAfterSearch, formatRepresentFindings } from './lib/represent-after-search-check.mjs';

const args = process.argv.slice(2);
const usage = '使用方法: node tools/represent-after-search-check.mjs --file <下書き> | --text "<文>" [--json]\n  node tools/represent-after-search-check.mjs eval --dir <試験セット>';
try {
  const values = {};
  for (let i = args[0] === 'eval' ? 1 : 0; i < args.length; i++) {
    const key = args[i];
    if (key === '--json' && !values[key]) values[key] = true;
    else if (['--file', '--text', '--dir'].includes(key) && values[key] === undefined && args[i + 1] !== undefined && !args[i + 1].startsWith('--')) values[key] = args[++i];
    else throw Error(usage);
  }
  const read = file => fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  if (args[0] === 'eval') {
    if (!values['--dir'] || Object.keys(values).length !== 1) throw Error(usage);
    const cases = JSON.parse(read(path.join(values['--dir'], 'cases.json')));
    if (!Array.isArray(cases) || !cases.length) throw Error('cases.json は空でない配列が必要です');
    let passed = 0;
    for (const row of cases) {
      if (typeof row.text !== 'string' || typeof row.expect?.block !== 'boolean' || !Array.isArray(row.expect.codes)) throw Error('cases.json の形式が不正です');
      const result = checkRepresentAfterSearch(row.text);
      const ok = row.expect.block === !result.ok && row.expect.codes.length === result.findings.length && row.expect.codes.every(code => result.findings.some(f => f.code === code));
      passed += Number(ok);
      console.log(`${ok ? 'PASS' : 'FAIL'} ${row.name}${ok ? '' : ` codes=${result.findings.map(f => f.code).join(',')}`}`);
    }
    console.log(`${passed}/${cases.length} PASS`);
    process.exitCode = passed === cases.length ? 0 : 2;
  } else {
    if (values['--dir'] || (values['--file'] === undefined) === (values['--text'] === undefined)) throw Error(usage);
    const result = checkRepresentAfterSearch(values['--file'] !== undefined ? read(values['--file']) : values['--text']);
    console.log(values['--json'] ? JSON.stringify(result, null, 2) : formatRepresentFindings(result));
    process.exitCode = result.ok ? 0 : 2;
  }
} catch (error) { console.error(error.message); process.exitCode = 1; }
