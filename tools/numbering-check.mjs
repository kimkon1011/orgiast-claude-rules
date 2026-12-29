#!/usr/bin/env node
import fs from 'node:fs';
import { checkNumbering, formatNumberingFindings, renumberSuggestion } from './lib/numbering-check.mjs';

const args = process.argv.slice(2);
const value = flag => { const index = args.indexOf(flag); return index >= 0 ? args[index + 1] : undefined; };
const file = value('--file'), direct = value('--text');
if ((!file && direct === undefined) || (file && direct !== undefined)) {
  console.error('使用方法: node tools/numbering-check.mjs --file <下書き> | --text "<文>" [--json] [--suggest]');
  process.exit(1);
}
const text = file ? fs.readFileSync(file, 'utf8') : direct;
const result = checkNumbering(text);
if (args.includes('--json')) console.log(JSON.stringify(result, null, 2));
else console.log(result.ok ? '番号チェック: 合格' : formatNumberingFindings(result.findings));
if (args.includes('--suggest') && !result.ok) console.log(`\n最小手間の形（提案）:\n${renumberSuggestion(text)}`);
process.exitCode = result.ok ? 0 : 2;
