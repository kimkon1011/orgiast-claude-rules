#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPurchaseCompare, formatPurchaseCompareFindings } from './lib/purchase-compare-check.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const value = name => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : null; };
if (args.includes('--template')) {
  const category = value('--category');
  const vendors = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'vendor-shortlist.json'), 'utf8'))[category];
  if (!vendors) { console.error(`分類が見つかりません: ${category || '未指定'}`); process.exit(2); }
  console.log('締切が迫るときも、3社ぶんの税込総額・着日・注文締切を埋めて「選定:」を書くだけです。');
  console.log(`【同条件比較】条件: ${value('--condition') || ''}`);
  console.log('| 業者 | 税込総額 | 着日 | 注文締切 |');
  console.log('|---|---|---|---|');
  for (const vendor of vendors) console.log(`| ${vendor.name} |  |  | ${vendor.sameDayDeadline || ''} |`);
  console.log('選定: ');
  process.exit(0);
}
if (!args.includes('--check')) { console.error('使い方: --check --file <下書き> | --text "<文>" [--json] / --template --category <分類>'); process.exit(2); }
const text = value('--file') ? fs.readFileSync(value('--file'), 'utf8') : value('--text');
if (text === null) { console.error('--file または --text が必要です'); process.exit(2); }
const result = checkPurchaseCompare(text);
if (args.includes('--json')) console.log(JSON.stringify(result, null, 2));
else if (!result.applies) console.log('購入比較チェック: 対象外');
else if (result.ok && result.findings.length === 0) console.log('購入比較チェック: 合格');
else console.log(formatPurchaseCompareFindings(result.findings));
if (!result.ok) process.exitCode = 2;
