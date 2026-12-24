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

function withoutTitles(source) {
  const closers = [];
  let result = '';
  for (const ch of source) {
    if (ch === '『' || ch === '「') closers.push(ch === '『' ? '』' : '」');
    else if (ch === closers.at(-1)) closers.pop();
    else if (!closers.length) result += ch;
  }
  return result;
}

export function compare(master, rows) {
  if (!Array.isArray(rows) || !rows.every(Array.isArray)) throw new Error('決まり.json の形式が不正です');
  const notes = master.split(/\r\n?|\n/).filter(s => s.startsWith('> 【作戦ボードへ移行済み'));
  const withdrawn = [];
  const migrated = rows.slice(1).filter(row => {
    const raw = String(row[5] ?? '').trimStart();
    if (raw.startsWith('取下げ')) {
      withdrawn.push(String(row[0] ?? '').trim());
      return false;
    }
    const source = withoutTitles(raw);
    // 実データの書き方は「RULES-MASTER「節名」→ 2026-12-15 移行」。移行元（正本）と「移行」の両方を要求する。
    return sources.some(word => source.includes(word)) && include.some(word => source.includes(word))
      && !exclude.some(word => source.includes(word));
  });
  const counts = new Map();
  for (const note of notes) {
    const id = note.match(/\bR-\d+\b/)?.[0];
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const boardIds = new Set(migrated.map(row => String(row[0] ?? '').trim()));
  if (counts.has(undefined) || [...boardIds].some(id => !/^R-\d+$/.test(id))) {
    throw new Error('移行済みの行に有効な R番号がありません');
  }
  return {
    masterCount: notes.length, masterUnique: counts.size, boardCount: migrated.length, withdrawn,
    duplicates: Object.fromEntries([...counts].filter(([, count]) => count > 1)),
    masterOnly: [...counts.keys()].filter(r => !boardIds.has(r)).sort(),
    boardOnly: [...boardIds].filter(r => !counts.has(r)).sort(),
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
    const { masterCount, masterUnique, boardCount, masterOnly, boardOnly, withdrawn, duplicates } = result;
    log(values.json ? JSON.stringify(result) : [
      `正本 ${masterCount}件（${masterUnique}種類） / ボード ${boardCount}件`,
      `取下げ: ${withdrawn.join(', ') || 'なし'}`,
      `正本の重複: ${Object.entries(duplicates).map(([id, count]) => `${id}（${count}回）`).join(', ') || 'なし'}`,
      `正本のみ: ${masterOnly.join(', ') || 'なし'}`,
      `ボードのみ: ${boardOnly.join(', ') || 'なし'}`,
    ].join('\n'));
    return !masterOnly.length && !boardOnly.length ? 0 : 2;
  } catch (err) {
    error(err.message);
    return 1;
  }
}

if (isEntry(import.meta.url)) process.exitCode = main(process.argv.slice(2));
