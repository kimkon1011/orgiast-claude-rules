#!/usr/bin/env node
import fs from 'node:fs';
import { isEntry } from './is-entry.mjs';
import { checkCorrectionHead } from './lib/correction-head-check.mjs';

export async function main(args = process.argv.slice(2)) {
  const value = flag => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : null; };
  if (args.includes('--help')) {
    console.log('使い方: node tools/correction-head-check.mjs --file <送る文.md> [--kim-file <直前の金さんの発言>] [--prev-file <前の自分の報告>] [--json]');
    return 0;
  }
  const file = value('--file');
  if (!file) {
    console.error('エラー: --file <送る文.md> が必要です（--help で使い方）');
    return 2;
  }
  const read = f => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { console.error(`エラー: ${f} を読めません: ${e.message}`); process.exitCode = 2; return null; } };
  const text = read(file);
  if (text === null) return 2;
  let kimText = '', prevText = '';
  const kimFile = value('--kim-file'), prevFile = value('--prev-file');
  if (kimFile) { kimText = read(kimFile); if (kimText === null) return 2; }
  if (prevFile) { prevText = read(prevFile); if (prevText === null) return 2; }
  const result = checkCorrectionHead(text, { kimText, prevText });
  if (args.includes('--json')) {
    console.log(JSON.stringify(result, null, 2));
    return result.ok ? 0 : 1;
  }
  if (!result.isCorrection) {
    console.log('訂正チェック: 対象外（訂正ではない）');
    return 0;
  }
  if (result.ok) {
    console.log('訂正チェック: 合格');
    return 0;
  }
  console.log('訂正チェック: 差し戻し（K-077）');
  for (const f of result.findings) console.log(`${f.code}: ${f.message}`);
  console.log(`冒頭文の例: ${result.template}`);
  return 1;
}

if (isEntry(import.meta.url)) {
  main().then(code => { process.exitCode = code; }).catch(e => { console.error(`エラー: ${e.message}`); process.exitCode = 2; });
}
