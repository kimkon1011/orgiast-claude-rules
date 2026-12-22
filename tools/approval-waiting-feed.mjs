#!/usr/bin/env node
// 承認待ちフィード CLI。
// --hook: Stop hook として起動（stdin の hook JSON）。
// --resolve <id> --by <text>: 承認待ちを解決。
// --list: open 一覧を表で表示。
// --build: フィードを再構築。
// --backfill --since <ISO> [--until <ISO>] [--dry-run]: バックフィル。
import { isEntry } from './is-entry.mjs';
import { readStdinWithTimeout } from './lib/hook-stdin.mjs';
import { readAssistantText, readFirstHumanText } from './lib/assistant-text.mjs';
import {
  recordFromStop,
  writeFeed,
  backfill,
  resolve as resolveItem,
  readItems,
} from './lib/approval-waiting-feed.mjs';

async function main() {
  const args = process.argv.slice(2);
  const isHook = args.includes('--hook');
  const resolveIdx = args.indexOf('--resolve');
  const byIdx = args.indexOf('--by');
  const list = args.includes('--list');
  const build = args.includes('--build');
  const backfillFlagIdx = args.indexOf('--backfill');
  const sinceIdx = args.indexOf('--since');
  const untilIdx = args.indexOf('--until');
  const dryRun = args.includes('--dry-run');
  const allowFormat = args.includes('--allow-format');

  if (isHook || args.length === 0) {
    try {
      const input = JSON.parse(await readStdinWithTimeout(2000));
      recordFromStop(input, { readText: readAssistantText, readFirstHuman: readFirstHumanText, allowFormat });
    } catch (error) {
      if (['NUMBERING_FORMAT', 'KIM_OP_FORMAT'].includes(error?.code)) { console.error(error.message); process.exitCode = 2; }
      /* Stop hook remains fail-open for unrelated errors. */
    }
    return;
  }

  if (resolveIdx >= 0) {
    const id = args[resolveIdx + 1];
    const by = byIdx >= 0 ? args[byIdx + 1] : '';
    if (!by) {
      console.error('--by は必須です');
      process.exit(1);
    }
    resolveItem(id, by);
    console.log(`Resolved: ${id}`);
    return;
  }

  if (list) {
    const items = Object.values(readItems()).filter(i => i.status === 'open');
    console.log(`Open items: ${items.length}`);
    for (const item of items.sort((a, b) => (b.firstSeenAt || '').localeCompare(a.firstSeenAt || ''))) {
      console.log(`${item.id} | ${item.title} | ${item.nextKim}`);
    }
    return;
  }

  if (build) {
    writeFeed();
    console.log('Feed rebuilt');
    return;
  }

  if (backfillFlagIdx >= 0) {
    const since = sinceIdx >= 0 ? args[sinceIdx + 1] : undefined;
    const until = untilIdx >= 0 ? args[untilIdx + 1] : undefined;
    if (!since || (untilIdx >= 0 && !until)) throw new Error('--backfill --since <ISO> [--until <ISO>] [--dry-run]');
    const result = backfill({ since, until, dryRun, publish: true });
    if (dryRun) {
      console.log(result.backlogMd);
    } else {
      console.log(`Backfilled: ${result.items.length} items`);
    }
    return;
  }

  throw new Error('使用方法: --hook | --resolve <id> --by <text> | --list | --build | --backfill --since <ISO>');
}

if (isEntry(import.meta.url)) {
  try { await main(); }
  catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
