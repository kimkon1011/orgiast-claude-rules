#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { judge, formatIssue } from './lib/search-target-check.mjs';

try {
  const { values } = parseArgs({ options: {
    file: { type: 'string' }, original: { type: 'string' }, json: { type: 'boolean' },
  } });
  if (!values.file) throw new Error('--file が必要です');
  const text = readFileSync(values.file, 'utf8');
  const original = values.original === undefined ? undefined : readFileSync(values.original, 'utf8');
  const result = judge(text, original);
  if (values.json) console.log(JSON.stringify(result));
  else if (result.issues.length) {
    for (const issue of result.issues) console.error('差し戻し ' + formatIssue(issue));
  } else console.log('合格');
  process.exitCode = result.issues.length ? 2 : 0;
} catch (error) {
  console.error(error.message);
  console.error('使い方: node tools/search-target-check.mjs --file <文> [--original <依頼の原文ファイル>] [--json]');
  process.exitCode = 1;
}
