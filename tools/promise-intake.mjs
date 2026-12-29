#!/usr/bin/env node
import fs from 'node:fs';
import { isEntry } from './is-entry.mjs';
import { extractDeadline, registerPromise } from './lib/promise-intake.mjs';

function parseArgs(argv) {
  const value = (flag) => { const index = argv.indexOf(flag); return index < 0 ? undefined : argv[index + 1]; };
  return {
    from: value('--from'), executor: value('--executor'), doneWhen: value('--done-when'),
    chat: value('--chat'), now: value('--now'), ledgerFile: value('--ledger-file'),
    dryRun: argv.includes('--dry-run'),
  };
}

async function ledgerIo(ledgerFile) {
  if (ledgerFile) {
    return {
      async read() { return fs.existsSync(ledgerFile) ? fs.readFileSync(ledgerFile, 'utf8').replace(/^\uFEFF/, '') : ''; },
      async write(text) { fs.writeFileSync(ledgerFile, text, 'utf8'); },
    };
  }
  const { driveDeps } = await import('./order-pickup-watch.mjs');
  const io = await driveDeps();
  return {
    async read() { const result = await io.read('promise-ledger.md'); return result.text ?? ''; },
    async write(text) { await io.write('promise-ledger.md', text); },
  };
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (!args.from || !args.executor || !args.doneWhen) {
    console.error('使い方: promise-intake.mjs --from TEXT --executor ふわ|NNN --done-when TEXT [--chat ID] [--now ISO] [--ledger-file F] [--dry-run]');
    return 2;
  }
  const now = args.now ? new Date(args.now) : new Date();
  if (Number.isNaN(now.getTime())) { console.error('--now が日時として読めません'); return 2; }
  const { deadline } = extractDeadline(args.from, { now });
  if (!deadline) { console.error('期限が抜けません。期限を1つ書いてください。'); return 2; }
  const io = await ledgerIo(args.ledgerFile);
  const { id, row } = await registerPromise({ ...args, now, deadline }, io);
  if (args.dryRun) { console.log(id); console.log(row); return 0; }
  console.log(id);
  return 0;
}

if (isEntry(import.meta.url)) {
  try { process.exitCode = await main(); }
  catch (error) { console.error(`promise-intake: ${error.message}`); process.exitCode = 2; }
}
