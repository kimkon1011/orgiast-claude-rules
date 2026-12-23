#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';

export const repoRoot = fileURLToPath(new URL('../', import.meta.url));

// 行を消さずに走査し、親節の終端も同じ走査で確定する。
export function scanMarkdown(text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (lines.at(-1) === '') lines.pop();
  const headings = [];
  const stack = [];
  const code = new Set();
  let fence = null;
  for (let i = 0; i < lines.length; i++) {
    if (fence) {
      code.add(i);
      const close = lines[i].match(/^( *)(`{3,}|~{3,})(.*)$/);
      if (close && close[1].length <= fence.maxIndent && close[2][0] === fence.char
          && close[2].length >= fence.length && !close[3].trim()) fence = null;
      continue;
    }
    const list = lines[i].match(/^[ \t]*(?:(?:[-*+]|\d+[.)])[ \t]+)+/);
    const indent = list ? list[0].length : 0;
    const marker = lines[i].slice(indent).match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (marker && !(marker[1][0] === '`' && marker[2].includes('`'))) {
      fence = { char: marker[1][0], length: marker[1].length, maxIndent: indent + 3 };
      code.add(i);
      continue;
    }
    const match = lines[i].match(/^ {0,3}(#{1,6})(?:[\t ]+(.+?)|[\t ]*)$/);
    if (!match) continue;
    const level = match[1].length;
    while (stack.length && stack.at(-1).level >= level) stack.pop().end = i;
    const section = { level, title: (match[2] ?? '').replace(/[\t ]+#+[\t ]*$/, '').trim(), line: i + 1, end: lines.length };
    headings.push(section);
    stack.push(section);
  }
  return { lines, headings, code };
}

// 先に伏せてから切る。メールの長いローカル部はトークンと誤認しない。
export function redactSecrets(value) {
  return value.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|\b(?:sk-|ghp_|github_pat_|AIza)[A-Za-z0-9_-]+|[A-Za-z0-9]{32,}/g,
    token => token.includes('@') ? token : '***');
}

export function safeDisplay(value) {
  return redactSecrets(value).replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '***');
}

const prefix = '(?:tools|skills|playbooks|templates|recurrence-prevention|docs|rules|portable-knowhow|scripts|protocols|decisions|config)';
const reference = new RegExp(`(^|[\\s\x60"'(<\\[（「【［=])((?:\\./|(?:~|%USERPROFILE%)/\\.claude/(?:nightly-repo/)?|[A-Za-z]:/Users/[^/\\s]+/\\.claude/nightly-repo/)?${prefix}/[^\\s\x60"'<>|,;\\[\\]()，、。）」】］]*)`, 'gi');

function pointersIn(line, exists) {
  const found = [];
  for (const match of line.replace(/\\/g, '/').matchAll(reference)) {
    const candidate = match[2]
      .replace(/^(?:\.\/|(?:~|%USERPROFILE%)\/\.claude\/(?:nightly-repo\/)?|[A-Za-z]:\/Users\/[^/]+\/\.claude\/nightly-repo\/)/i, '')
      .replace(/#.*$/, '').replace(/:\d+(?::\d+)?$/, '').replace(/[.:}]+$/, '').replace(/\/+$/, '');
    if (candidate.split('/').includes('..')) continue;
    if (!exists.has(candidate)) exists.set(candidate, fs.existsSync(path.join(repoRoot, candidate)));
    if (exists.get(candidate)) found.push(candidate);
  }
  return found;
}

export function parseSections(text) {
  const { lines, headings, code } = scanMarkdown(text);
  const sections = headings.filter(h => h.level >= 2 && h.level <= 4)
    .map(h => ({ ...h, firstLine: '', pointers: [] }));
  const exists = new Map();
  const headingLines = new Set(headings.map(h => h.line));
  // 階層は最大3段なので本文走査は入力長に比例する。
  for (const section of sections) {
    let summaryOpen = true;
    for (let i = section.line; i < section.end; i++) {
      if (headingLines.has(i + 1)) summaryOpen = false;
      if (summaryOpen && !section.firstLine && !code.has(i) && lines[i].trim()) {
        const chars = Array.from(redactSecrets(lines[i].trim()));
        section.firstLine = chars.length > 80 ? chars.slice(0, 80).join('') + '…' : chars.join('');
      }
      if (section.pointers.length < 4) {
        for (const pointer of pointersIn(lines[i], exists)) {
          if (!section.pointers.includes(pointer)) section.pointers.push(pointer);
          if (section.pointers.length === 4) break;
        }
      }
    }
  }
  return sections;
}

export function formatSection(section) {
  const pointers = section.pointers.length ? ` ［手順: ${section.pointers.join(', ')}］` : '';
  return `${'  '.repeat(section.level - 2)}- L${section.line} ${safeDisplay(section.title)} — ${safeDisplay(section.firstLine)}${safeDisplay(pointers)}`.trimEnd();
}

export function buildIndex(text) {
  const sections = parseSections(text);
  return [
    '# RULES-INDEX — RULES-MASTER.md の目次と1行要約', '',
    '使い方：作業の前にこの索引を読み、関係する節を RULES-MASTER.md の該当行から読む。正本は RULES-MASTER.md だけ。行番号は生成時点のもの。', '',
    '自動生成・手で編集しない。再生成: `node tools/rules-index.mjs --write`',
    '手順: は、その節の手順・道具の実体ファイル（細則は正本の本文が正）。', '',
    `生成元: RULES-MASTER.md。見出し ${sections.length}件（##〜####、コードブロック内を除く）。秘密に見える文字列・メールアドレスは伏せている。`, '',
    ...sections.map(formatSection), '',
  ].join('\n');
}

export function main(args = process.argv.slice(2)) {
  if (!['--write', '--check', '--find'].includes(args[0]) || (args[0] === '--find' ? args.length !== 2 || !args[1] : args.length !== 1)) {
    console.error('使い方: node tools/rules-index.mjs --write | --check | --find <語>');
    return 1;
  }
  const text = fs.readFileSync(path.join(repoRoot, 'RULES-MASTER.md'), 'utf8');
  if (args[0] === '--find') {
    for (const section of parseSections(text)) {
      if ([section.title, section.firstLine, ...section.pointers].some(s => s.includes(args[1]))) console.log(formatSection(section));
    }
    return 0;
  }
  const generated = buildIndex(text);
  const target = path.join(repoRoot, 'RULES-INDEX.md');
  if (args[0] === '--write') {
    fs.writeFileSync(target, generated, 'utf8');
    console.log('RULES-INDEX.md を再生成しました。');
    return 0;
  }
  const current = fs.existsSync(target) ? fs.readFileSync(target, 'utf8').replace(/\r\n/g, '\n') : '';
  if (current === generated) {
    console.log('RULES-INDEX.md: OK');
    return 0;
  }
  const before = current.split('\n');
  const after = generated.split('\n');
  const differences = [];
  for (let i = 0; i < Math.max(before.length, after.length) && differences.length < 20; i++) {
    if (before[i] === after[i]) continue;
    if (i < before.length) differences.push(`- ${i + 1}: ${safeDisplay(before[i])}`);
    if (i < after.length && differences.length < 20) differences.push(`+ ${i + 1}: ${safeDisplay(after[i])}`);
  }
  console.error(differences.join('\n'));
  console.error('node tools/rules-index.mjs --write を実行してコミットしてください');
  return 1;
}

if (isEntry(import.meta.url)) process.exitCode = main();
