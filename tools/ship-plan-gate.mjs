#!/usr/bin/env node
import fs from 'node:fs';
import { isEntry } from './is-entry.mjs';
import { sheetsGet } from './lib/sheets-dwd.mjs';
import { checkPlan, detectPremiseChange, parseItemRows, parsePlanLine, watchSpec } from './lib/ship-plan-gate.mjs';

const usage = '使い方: ship-plan-gate.mjs check (--text TEXT | --values-file FILE | --sheet ID [--tab アイテムリスト]) [--json] | watch --text TEXT [--row N] | premise --since ISO --messages-file FILE [--self 名前,名前]';
const value = (args, flag, fallback) => { const i = args.indexOf(flag); return i < 0 ? fallback : args[i + 1]; };
const missingValue = (args, flag) => args.includes(flag) && (!value(args, flag) || value(args, flag).startsWith('--'));
const tableCell = value => String(value ?? '').replace(/\s+/g, ' ').trim();

function rowsFromText(text, row) {
  const plan = parsePlanLine(text);
  return plan ? [{ row, no: '', itemName: '', plan, note: text, tracking: plan.伝票 || '' }] : [];
}

export async function main(args = process.argv.slice(2), { output = console.log, readFile = file => fs.readFileSync(file, 'utf8'), getSheet = sheetsGet } = {}) {
  const command = args[0];
  if (!['check', 'watch', 'premise'].includes(command)) { output(usage); return 1; }
  if (command === 'check') {
    if (['--text', '--values-file', '--sheet', '--tab'].some(flag => missingValue(args, flag))) { output(usage); return 1; }
    let rows;
    if (value(args, '--text') !== undefined) rows = rowsFromText(value(args, '--text'));
    else if (value(args, '--values-file')) rows = parseItemRows(JSON.parse(readFile(value(args, '--values-file')).replace(/^\uFEFF/, '')));
    else if (value(args, '--sheet')) {
      const tab = value(args, '--tab', 'アイテムリスト');
      rows = parseItemRows(await getSheet(value(args, '--sheet'), `'${tab.replaceAll("'", "''")}'!A1:Z1000`));
    } else { output(usage); return 1; }
    const results = rows.map(row => ({ row: row.row, no: row.no, itemName: row.itemName, untagged: Boolean(row.untagged), ...(row.plan ? checkPlan(row.plan) : {}) }));
    if (args.includes('--json')) output(JSON.stringify(results, null, 2));
    else {
      output('行 | NO | アイテム名 | 判定 | 不足・問題');
      for (const result of results) output([result.row ?? '-', result.no, result.itemName, result.untagged ? '警告: 発送計画なし' : result.verdict,
        [...(result.missing || []), ...(result.problems || [])].join('・')].map(tableCell).join(' | '));
    }
    return results.some(result => result.verdict === 'VIOLATION') ? 2 : 0;
  }
  if (command === 'watch') {
    if (missingValue(args, '--text') || value(args, '--text') === undefined) { output(usage); return 1; }
    const plan = parsePlanLine(value(args, '--text'));
    if (!plan) { output(usage); return 1; }
    output(JSON.stringify(watchSpec(plan, { row: value(args, '--row') === undefined ? undefined : Number(value(args, '--row')) }), null, 2));
    return 0;
  }
  if (['--since', '--messages-file', '--self'].some(flag => missingValue(args, flag)) || !value(args, '--since') || !value(args, '--messages-file')) { output(usage); return 1; }
  const messages = JSON.parse(readFile(value(args, '--messages-file')).replace(/^\uFEFF/, ''));
  const result = detectPremiseChange(messages, { since: value(args, '--since'), selfSenders: value(args, '--self', '').split(',').map(x => x.trim()).filter(Boolean) });
  output(`${result.changed ? 'PREMISE_CHANGED' : 'PREMISE_OK'}${result.hits.length ? `\n${JSON.stringify(result.hits, null, 2)}` : ''}`);
  return result.changed ? 3 : 0;
}

if (isEntry(import.meta.url)) {
  try { process.exitCode = await main(); }
  catch (error) { console.error(`ship-plan-gate: ${error.message}`); process.exitCode = 1; }
}
