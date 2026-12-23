#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { isEntry } from './is-entry.mjs';
import { repoRoot } from './rules-index.mjs';
import { reports } from './lib/watch-files.mjs';

const sources = ['RULES-MASTER', '正本'];
const include = ['移行'];
const exclude = ['移行ではない', '新規'];

export function compare(master, rows) {
  if (!Array.isArray(rows) || !rows.every(Array.isArray)) throw new Error('決まり.json の形式が不正です');
  const notes = master.split(/\r\n?|\n/).filter(s => s.startsWith('> 【作戦ボードへ移行済み'));
  const migrated = rows.slice(1).filter(row => {
    const source = String(row[5] ?? '');
    // 実データの書き方は「RULES-MASTER「節名」→ 2026-12-15 移行」。移行元（正本）と「移行」の両方を要求する。
    return sources.some(word => source.includes(word)) && include.some(word => source.includes(word))
      && !exclude.some(word => source.includes(word));
  });
  const masterIds = new Set(notes.map(s => s.match(/\bR-\d+\b/)?.[0]));
  const boardIds = new Set(migrated.map(row => String(row[0] ?? '').trim()));
  if (masterIds.has(undefined) || [...boardIds].some(id => !/^R-\d+$/.test(id))) {
    throw new Error('移行済みの行に有効な R番号がありません');
  }
  return {
    masterCount: notes.length, boardCount: migrated.length,
    masterOnly: [...masterIds].filter(r => !boardIds.has(r)).sort(),
    boardOnly: [...boardIds].filter(r => !masterIds.has(r)).sort(),
  };
}

export function main(args, {
  root = repoRoot, dir = process.env.BOARD_CACHE_DIR || path.join(reports, 'board-cache'),
  log = console.log, error = console.error,
} = {}) {
  try {
    const { values } = parseArgs({ args, options: { json: { type: 'boolean' } } });
    const result = compare(fs.readFileSync(path.join(root, 'RULES-MASTER.md'), 'utf8'),
      JSON.parse(fs.readFileSync(path.join(dir, '決まり.json'), 'utf8')));
    const { masterCount, boardCount, masterOnly, boardOnly } = result;
    log(values.json ? JSON.stringify(result) : [
      `正本 ${masterCount}件 / ボード ${boardCount}件`,
      `正本のみ: ${masterOnly.join(', ') || 'なし'}`,
      `ボードのみ: ${boardOnly.join(', ') || 'なし'}`,
    ].join('\n'));
    return masterCount === boardCount && !masterOnly.length && !boardOnly.length ? 0 : 2;
  } catch (err) {
    error(err.message);
    return 1;
  }
}

if (isEntry(import.meta.url)) process.exitCode = main(process.argv.slice(2));
