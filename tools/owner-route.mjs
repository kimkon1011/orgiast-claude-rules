#!/usr/bin/env node
import fs from 'node:fs';
import { isEntry } from './is-entry.mjs';
import { readOrders } from './lib/order-parse.mjs';
import { evaluateOwnerBasis, targetPcOf, OWNER_BASIS_TEMPLATE } from './lib/owner-basis.mjs';

function main(args) {
  const value = flag => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] : null;
  };
  if (args.includes('--template')) {
    console.log(OWNER_BASIS_TEMPLATE);
    return 0;
  }

  const { rows, enforceFrom } = JSON.parse(fs.readFileSync(new URL('../config/owner-rules.json', import.meta.url), 'utf8'));
  if (args.includes('--list')) {
    console.log('行ID\tPC\t原文\t出典');
    for (const row of rows) {
      const source = row.tab + '#' + (row.row ?? row.id.split('#')[1]);
      console.log([row.id, row.pc, row.quote, source].join('\t'));
    }
    return 0;
  }

  const file = value('--check-file');
  const pc = value('--pc');
  if (!file || !/^\d{3}$/.test(pc)) {
    console.error('使い方: --list | --template | --check-file <下書き> --pc <宛先PC> [--json]');
    return 2;
  }
  const text = fs.readFileSync(file, 'utf8');
  const orders = readOrders(text);
  if (!orders.length) orders.push({ id: '', body: text });
  const findings = orders.flatMap(({ id, body }) => evaluateOwnerBasis({
    id, enforceFrom, orderText: body, targetPc: targetPcOf(id, pc, body), rules: rows,
  }).findings);
  const ok = !findings.length;
  if (args.includes('--json')) {
    console.log(JSON.stringify({ ok, findings }, null, 2));
  } else if (ok) {
    console.log('担当の根拠: 合格');
  } else {
    console.log('担当の根拠: 差し戻し');
    for (const finding of findings) console.log('- ' + finding.message);
    console.log(OWNER_BASIS_TEMPLATE);
  }
  return ok ? 0 : 2;
}

if (isEntry(import.meta.url)) {
  try { process.exitCode = main(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
