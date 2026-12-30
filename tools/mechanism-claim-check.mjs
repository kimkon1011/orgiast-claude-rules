#!/usr/bin/env node
// 仕組みの主張の照合 CLI（事故 #100 対策）
import fs from 'node:fs';
import { isEntry } from './is-entry.mjs';
import { checkMechanismClaims, findMechanismClaims } from './lib/mechanism-claim.mjs';
import { parseLedger } from './promise-watch.mjs';

function parseArgs(argv) {
  const value = (flag, fallback) => { const i = argv.indexOf(flag); return i < 0 ? fallback : argv[i + 1]; };
  const command = argv[0];
  const text = value('--text');
  const file = value('--file');
  const ledger = value('--ledger');
  const tasks = value('--tasks');
  const now = value('--now');
  const json = argv.includes('--json');
  return { command, text, file, ledger, tasks, now, json };
}

export async function main(args = process.argv.slice(2), injected = {}) {
  const log = injected.log ?? console.log;
  const opts = parseArgs(args);

  if (opts.command !== 'check') {
    throw new Error('使い方: mechanism-claim-check.mjs check --text T | --file F [--ledger F] [--tasks F] [--now ISO] [--json]');
  }

  const text = opts.text ?? (opts.file ? fs.readFileSync(opts.file, 'utf8').replace(/^\uFEFF/, '') : undefined);
  if (!text) throw new Error('check には --text または --file が必要です');

  // Read ledger
  let ledgerRows;
  if (injected.ledgerRows) {
    ledgerRows = injected.ledgerRows;
  } else if (opts.ledger) {
    const ledgerText = fs.readFileSync(opts.ledger, 'utf8').replace(/^\uFEFF/, '');
    ledgerRows = parseLedger(ledgerText);
  } else {
    const { driveDeps } = await import('./order-pickup-watch.mjs');
    const io = await driveDeps();
    const ledgerRead = await io.read('promise-ledger.md');
    if (ledgerRead.missing) throw new Error('Drive の約束台帳（1dcJPjJUKwhaX4kNhBHLUrhtogrkjvKlS）が見つかりません');
    ledgerRows = parseLedger(ledgerRead.text);
  }

  // Read tasks
  let tasks = [];
  if (opts.tasks) {
    tasks = JSON.parse(fs.readFileSync(opts.tasks, 'utf8').replace(/^\uFEFF/, ''));
  }

  const now = opts.now ? Date.parse(opts.now) : Date.now();

  const result = checkMechanismClaims(text, { ledgerRows, tasks, now });

  if (opts.json) {
    log(JSON.stringify(result, null, 2));
  } else {
    if (result.ok) {
      log(findMechanismClaims(text).length ? '合格: 仕組みの主張に実体の札があります' : '仕組みの主張はありません');
    } else {
      for (const f of result.findings) {
        log(`不合格: ${f.reason}`);
        log(`  文: ${f.sentence}`);
        log(`  直し方: ${f.fix}`);
      }
    }
  }

  return result.ok ? 0 : 2;
}

if (isEntry(import.meta.url)) {
  try { process.exitCode = await main(); } catch (error) { console.error(`mechanism-claim-check: ${error.message}`); process.exitCode = 2; }
}
