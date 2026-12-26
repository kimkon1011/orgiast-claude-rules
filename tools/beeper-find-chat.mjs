#!/usr/bin/env node
// Beeper チャットをタイトルで検索する CLI。
// 使い方:
//   node tools/beeper-find-chat.mjs "<名前>" [--json]
//
// exit コード:
//   0: ヒットあり、または全走査完了
//   1: 使い方が違う
//   2: Beeper API エラー
//   3: 見つからなかった（全走査未完了で「見つからない」とは言えない）

import { findChatsByTitle } from './beeper-api.mjs';
import { isEntry } from './is-entry.mjs';

export async function main(args = process.argv.slice(2), find = findChatsByTitle) {
  const name = args.find(a => !a.startsWith('--'));
  if (!name?.trim() || args.includes('--help')) {
    console.error('使い方: node tools/beeper-find-chat.mjs "<名前>" [--json]');
    return 1;
  }
  const jsonOutput = args.includes('--json');

  try {
    const result = await find(name);
    const { matches, methods, exhaustive } = result;

    if (jsonOutput) {
      console.log(JSON.stringify(result));
      return matches.length || exhaustive ? 0 : 3;
    }

    if (matches.length) {
      for (const chat of matches) {
        console.log(`- ${chat.title}（${chat.network || '?'}・${chat.type || '?'}）${chat.id}`);
      }
      return 0;
    }

    // 0件でも走査未完了なら不在とは判断できない。
    for (const m of methods) {
      console.log(`${m.method}: ${m.count}件${m.complete ? '（完了）' : ''}`);
    }
    if (exhaustive) {
      console.log('全ページ走査完了。見つかりませんでした');
      return 0;
    } else {
      console.log('全ページ走査未完了のため、見つからないとは言えない');
      return 3;
    }
  } catch (err) {
    console.error(`エラー: ${err.message}`);
    return 2;
  }
}

if (isEntry(import.meta.url)) process.exitCode = await main();
