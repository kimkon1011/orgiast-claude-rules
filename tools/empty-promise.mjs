#!/usr/bin/env node
import fs from 'node:fs';
import { isEntry } from './is-entry.mjs';
import { detectPromises, promiseFixHint } from './lib/empty-promise.mjs';

const value = (args, flag, fallback) => { const i = args.indexOf(flag); return i < 0 ? fallback : args[i + 1]; };

export function scanExport(text, sender = 'ふわ') {
  const marker = /^--- (\d{4}\/\d{2}\/\d{2} \d{1,2}:\d{2}:\d{2}) (.+?)\s*$/gm;
  const matches = [...String(text).matchAll(marker)];
  const messages = [];
  for (let i = 0; i < matches.length; i++) {
    const escapedSender = sender.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const senderMarker = new RegExp(`^${escapedSender}(?:\\s+(?:\\(SELF\\)|\\[img[^\\]]*\\]))*\\s*$`);
    if (!senderMarker.test(matches[i][2])) continue;
    const body = String(text).slice(matches[i].index + matches[i][0].length, matches[i + 1]?.index ?? String(text).length).trim();
    messages.push({ at: matches[i][1], text: body, result: detectPromises(body) });
  }
  const empty = messages.flatMap(message => message.result.empty.map(item => ({ ...item, at: message.at })));
  return { messageCount: messages.length, promiseCount: messages.reduce((n, x) => n + x.result.promises.length, 0), emptyCount: empty.length,
    draftEmptyCount: empty.filter(item => item.inDraft).length, empty };
}

export async function main(args = process.argv.slice(2)) {
  const command = args[0];
  if (command === 'check') {
    const file = value(args, '--file');
    const text = value(args, '--text', file ? fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '') : undefined);
    if (text === undefined) throw new Error('check には --text または --file が必要です');
    const result = detectPromises(text, { outbound: args.includes('--outbound') });
    if (args.includes('--json')) console.log(JSON.stringify(result, null, 2));
    else for (const item of result.promises) console.log(`${item.verdict}: ${item.sentence}${item.verdict === 'EMPTY' ? `／直し方: ${promiseFixHint(item)}` : ''}`);
    return result.empty.length ? 1 : 0;
  }
  if (command === 'scan') {
    const file = value(args, '--file');
    if (!file) throw new Error('scan には --file が必要です');
    const result = scanExport(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''), value(args, '--sender', 'ふわ'));
    console.log(`メッセージ数: ${result.messageCount}\n約束文数: ${result.promiseCount}\nEMPTY数: ${result.emptyCount}\nうち文案内: ${result.draftEmptyCount}`);
    for (const item of result.empty) console.log(`${item.at}: ${item.sentence}`);
    return 0;
  }
  throw new Error('使い方: empty-promise.mjs check --text TEXT | --file FILE [--outbound] [--json] / scan --file FILE [--sender ふわ]');
}

if (isEntry(import.meta.url)) {
  try { process.exitCode = await main(); } catch (error) { console.error(`empty-promise: ${error.message}`); process.exitCode = 2; }
}
