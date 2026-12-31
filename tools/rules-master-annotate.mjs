#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { isEntry } from './is-entry.mjs';
import { repoRoot, scanMarkdown } from './rules-index.mjs';

const board = 'https://docs.google.com/spreadsheets/d/1RbRvchDbqTPNemTAArDcOVbCZNNaBnlTFTrsrjp06wU/edit';

function annotation({ kind, date, r }) {
  if (kind === 'moved') {
    return `> 【作戦ボードへ移行済み（${date}）】この節の正は作戦ボード「決まり」タブ ${r}（${board}）。直す・足すときはボードだけを直し、この節は書き換えない。食い違えばボードが正。下の本文は移行時点の写しで、移行がすべて終わるまで参照用に残す。`;
  }
  const reason = kind === 'wiki'
    ? '手順・操作の記録のため Wiki（portable-knowhow）へ移す対象。AIの振る舞いのルールとしては使わない。'
    : '古い・一回きり・索引・重複のため注記のみ。新しい判断の根拠に使わない。';
  return `> 【作戦ボード振り分け（${date}）】この節は${reason}ルールは作戦ボード「決まり」タブが正。`;
}

export function annotate(text, entries) {
  if (!Array.isArray(entries)) throw new Error('--map は配列で指定してください');
  const { headings, lines, code } = scanMarkdown(text);
  const byLine = new Map(headings.map(h => [h.line, h]));
  const pending = new Map();
  const errors = [];
  let skipped = 0;
  let replaced = 0;
  for (const [index, entry] of entries.entries()) {
    const { line, title, kind, date, r, replaces } = entry ?? {};
    const section = byLine.get(line);
    const fail = message => errors.push({ index, line, message });
    if (!section) fail('指定行が見出しではありません');
    else if (typeof title !== 'string' || section.title !== title.trim()) fail('見出しの title が一致しません');
    else if (!['moved', 'wiki', 'note'].includes(kind)) fail('kind が不正です');
    else if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) fail('date は YYYY-MM-DD で指定してください');
    else if (kind === 'moved' && (typeof r !== 'string' || !/^R-\d+$/.test(r))) fail('moved には R番号が必要です');
    else if (Object.hasOwn(entry, 'replaces') &&
      (kind !== 'moved' || typeof replaces !== 'string' || !/^R-\d+$/.test(replaces))) {
      fail('replaces は moved の場合のみ R番号で指定してください');
    } else if (pending.has(line)) skipped++;
    else {
      const notes = [];
      // 見出し行は1始まり。子節を含めず、次の見出しの手前で止める。
      for (let i = line; i < section.end && !byLine.has(i + 1); i++) {
        if (code.has(i)) continue;
        if (lines[i].startsWith('> 【作戦ボードへ移行済み')) {
          notes.push({ at: i, id: lines[i].match(/\bR-\d+\b/)?.[0] });
        } else if (lines[i].startsWith('> 【作戦ボード振り分け')) notes.push({ at: i });
      }
      if (!replaces) {
        if (notes.length) skipped++;
        else pending.set(line, { note: annotation(entry) });
      } else if (notes.some(n => n.id === r)) skipped++;
      else {
        const matches = notes.filter(n => n.id === replaces);
        if (matches.length !== 1) fail(`${replaces} の移行済み注記が ${matches.length}件です（1件必要）`);
        else pending.set(line, { note: annotation(entry), replaceAt: matches[0].at });
      }
    }
  }

  // 各行の改行を含めて保持し、混在する改行や末尾改行の有無も変えない。
  const parts = text.match(/[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+$/g) ?? [];
  for (const [line, { note, replaceAt }] of [...pending].sort(([a], [b]) => b - a)) {
    if (replaceAt !== undefined) {
      parts[replaceAt] = note + parts[replaceAt].slice(lines[replaceAt].length);
      replaced++;
      continue;
    }
    const at = lines[line]?.trim() === '' ? line + 1 : line;
    const eol = parts[at - 1].match(/(\r\n|\r|\n)$/)?.[0];
    parts.splice(at, 0, eol ? note + eol : (text.match(/\r\n|\r|\n/)?.[0] ?? '\n') + note);
  }
  return { text: parts.join(''), applied: pending.size - replaced, replaced, skipped, errors };
}

export function main(args, { root = repoRoot, run = execFileSync, log = console.log, error = console.error } = {}) {
  try {
    const { values } = parseArgs({ args, options: {
      map: { type: 'string' }, 'dry-run': { type: 'boolean' }, 'no-index': { type: 'boolean' },
    } });
    if (!values.map) throw new Error('--map <file.json> が必要です');
    const file = path.join(root, 'RULES-MASTER.md');
    const entries = JSON.parse(fs.readFileSync(values.map, 'utf8'));
    const { text, ...result } = annotate(fs.readFileSync(file, 'utf8'), entries);
    if (!values['dry-run'] && (result.applied || result.replaced)) {
      fs.writeFileSync(file, text);
      if (!values['no-index']) run(process.execPath, ['tools/rules-index.mjs', '--write'], { cwd: root, windowsHide: true });
    }
    log(JSON.stringify(result));
    return result.errors.length ? 2 : 0;
  } catch (err) {
    error(err.message);
    return 1;
  }
}

if (isEntry(import.meta.url)) process.exitCode = main(process.argv.slice(2));
