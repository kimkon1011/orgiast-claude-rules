#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { isEntry } from './is-entry.mjs';
import { checkClaim, checkFormat, judgeDelivery } from './lib/ai-reply-receipt.mjs';

function read(path) {
  try {
    return readFileSync(path, 'utf8').replace(/^\uFEFF/, '');
  } catch {
    throw new Error('入力ファイルを読み込めません');
  }
}

function main(args) {
  if (args.length === 2 && args[0] === '--case') {
    const json = read(args[1]);
    let input;
    try {
      input = JSON.parse(json);
    } catch {
      throw new Error('入力が正しいJSONではありません');
    }
    if (!input || typeof input !== 'object') throw new Error('判定入力はオブジェクトで指定してください');
    const result = judgeDelivery(input);
    if (Object.hasOwn(input, 'claim')) result.claim = checkClaim(input.claim, result);
    console.log(JSON.stringify(result));
    return result.complete && (result.claim?.ok ?? true) ? 0 : 1;
  }
  if (args.length === 4 && args[0] === '--format' && args[2] === '--file') {
    const result = checkFormat(args[1], read(args[3]));
    console.log(JSON.stringify(result));
    return result.ok ? 0 : 1;
  }
  throw new Error('使い方は --case <JSONファイル> または --format request|result|receipt --file <本文ファイル> です');
}

if (isEntry(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error('入力エラー：' + error.message);
    process.exitCode = 2;
  }
}
