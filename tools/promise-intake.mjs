#!/usr/bin/env node
import fs from 'node:fs';
import { isEntry } from './is-entry.mjs';
import { extractDeadline, prePushTime } from './lib/promise-intake.mjs';

function parseArgs(argv) {
  const value = (flag) => { const index = argv.indexOf(flag); return index < 0 ? undefined : argv[index + 1]; };
  return {
    from: value('--from'), executor: value('--executor'), doneWhen: value('--done-when'),
    chat: value('--chat'), now: value('--now'), ledgerFile: value('--ledger-file'),
    dryRun: argv.includes('--dry-run'),
  };
}

function formatDate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function nextPromiseId(now, ledgerText) {
  const prefix = `P-${formatDate(now).replace(/[- :]/g, '').slice(0, 8)}-${formatDate(now).replace(/[- :]/g, '').slice(8, 12)}-`;
  let maximum = 0;
  for (const match of ledgerText.matchAll(/P-\d{8}-\d{4}-(\d{2})/g)) {
    if (match[0].startsWith(prefix)) maximum = Math.max(maximum, Number(match[1]));
  }
  return `${prefix}${String(maximum + 1).padStart(2, '0')}`;
}

function rowOf({ id, now, deadline, executor, from, doneWhen, prePush, chat }) {
  const cells = [id, formatDate(now), 'ふわ', '', formatDate(deadline), executor, from, doneWhen, formatDate(prePush), chat ?? ''];
  return `| ${cells.join(' | ')} |`;
}

function appendRow(text, row) {
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const trimmed = text.replace(/[\r\n]*$/, '');
  return `${trimmed}${trimmed ? newline : ''}${row}${newline}`;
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
  const before = await io.read();
  const id = nextPromiseId(now, before);
  const row = rowOf({ id, now, deadline, executor: args.executor, from: args.from, doneWhen: args.doneWhen, prePush: prePushTime(deadline, now), chat: args.chat });
  if (args.dryRun) { console.log(id); console.log(row); return 0; }
  await io.write(appendRow(before, row));
  const after = await io.read();
  const exactMatches = after.split(/\r?\n/).filter((line) => line === row);
  if (exactMatches.length !== 1) { console.error('台帳の読み戻しが追記内容と一致しません'); return 2; }
  console.log(id);
  return 0;
}

if (isEntry(import.meta.url)) {
  try { process.exitCode = await main(); }
  catch (error) { console.error(`promise-intake: ${error.message}`); process.exitCode = 2; }
}
