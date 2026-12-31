#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { isEntry } from './is-entry.mjs';
import { scanMarkdown, repoRoot, safeDisplay } from './rules-index.mjs';

const kinds = ['duplicateHeadings', 'divergentSections', 'duplicateParagraphs'];
const hash = value => createHash('sha256').update(value).digest('hex');
const normalizeBody = value => value.normalize('NFKC').replace(/\s+/gu, '');

export function normalizeHeading(value) {
  let result = '';
  let depth = 0;
  for (const char of value.normalize('NFKC')) {
    if (char === '(') depth++;
    else if (char === ')' && depth) depth--;
    else if (!depth) result += char;
  }
  return result.replace(/§\s*\d+(?:\.\d+)*/g, '')
    .replace(/\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?/g, '')
    .replace(/[\s\p{P}\p{S}]/gu, '').toLowerCase();
}

export function lintRulesMaster(text) {
  const { lines, headings, code } = scanMarkdown(text);
  const groups = new Map();
  for (const heading of headings) {
    const normalized = normalizeHeading(heading.title);
    if (!normalized) continue;
    const key = hash(normalized);
    if (!groups.has(key)) groups.set(key, { key, occurrences: [], hashes: new Set() });
    const group = groups.get(key);
    group.occurrences.push({ line: heading.line, title: safeDisplay(heading.title) });
    group.hashes.add(hash(normalizeBody(lines.slice(heading.line, heading.end).join('\n'))));
  }
  const result = Object.fromEntries(kinds.map(kind => [kind, []]));
  for (const { key, occurrences, hashes } of groups.values()) {
    if (occurrences.length < 2) continue;
    result.duplicateHeadings.push({ key, count: occurrences.length, occurrences });
    if (hashes.size > 1) result.divergentSections.push({ key, count: hashes.size, occurrences });
  }

  const paragraphs = new Map();
  const headingByLine = new Map(headings.map(h => [h.line, h]));
  let title = '';
  let start = 0;
  let parts = [];
  function flush() {
    const normalized = normalizeBody(parts.join('\n'));
    if (Array.from(normalized).length >= 120) {
      const key = hash(normalized);
      if (!paragraphs.has(key)) paragraphs.set(key, { key, count: 0, occurrences: [] });
      const group = paragraphs.get(key);
      group.count++;
      group.occurrences.push({ line: start, title: safeDisplay(title) });
    }
    parts = [];
  }
  for (let i = 0; i < lines.length; i++) {
    const heading = headingByLine.get(i + 1);
    if (heading || code.has(i) || !lines[i].trim()) {
      flush();
      if (heading) title = heading.title;
    } else {
      if (!parts.length) start = i + 1;
      parts.push(lines[i]);
    }
  }
  flush();
  result.duplicateParagraphs = [...paragraphs.values()].filter(group => group.count > 1);
  return result;
}

// 行番号や本文を保存せず、安定したキーと許容件数だけを残す。
export function buildBaseline(result, sizeLimit = 300 * 1024) {
  const baseline = { version: 1, paragraphHashLength: 64 };
  for (const kind of kinds) baseline[kind] = Object.fromEntries(result[kind].map(item => [item.key, item.count]));
  if (Buffer.byteLength(JSON.stringify(baseline, null, 2)) > sizeLimit) {
    baseline.paragraphHashLength = 12;
    baseline.duplicateParagraphs = {};
    for (const item of result.duplicateParagraphs) {
      const key = item.key.slice(0, 12);
      // 万一の短縮ハッシュ衝突は、見逃さず更新を止める。
      if (Object.hasOwn(baseline.duplicateParagraphs, key)) throw new Error('段落ハッシュの衝突');
      baseline.duplicateParagraphs[key] = item.count;
    }
  }
  return baseline;
}

export function compareBaseline(result, baseline) {
  if (baseline.version !== 1 || ![12, 64].includes(baseline.paragraphHashLength) ||
      kinds.some(kind => !baseline[kind] || Array.isArray(baseline[kind]) || typeof baseline[kind] !== 'object' ||
        Object.entries(baseline[kind]).some(([key, count]) => !new RegExp(`^[a-f0-9]{${kind === 'duplicateParagraphs' ? baseline.paragraphHashLength : 64}}$`).test(key) || !Number.isInteger(count) || count < 2))) {
    throw new Error('baseline の形式が不正です');
  }
  const increases = [];
  for (const kind of kinds) {
    for (const item of result[kind]) {
      const key = kind === 'duplicateParagraphs' ? item.key.slice(0, baseline.paragraphHashLength) : item.key;
      const allowed = baseline[kind][key] ?? 0;
      if (item.count > allowed) increases.push({ kind, ...item, allowed });
    }
  }
  return increases;
}

export function main(args = process.argv.slice(2)) {
  const mode = args[0];
  let master = path.join(repoRoot, 'RULES-MASTER.md');
  let baselinePath = path.join(repoRoot, 'tools/rules-master-lint-baseline.json');
  if (!['--check', '--update-baseline', '--report'].includes(mode)) {
    console.error('使い方: node tools/rules-master-lint.mjs --check | --update-baseline | --report');
    return 1;
  }
  for (let i = 1; i < args.length; i += 2) {
    if (!['--master', '--baseline'].includes(args[i]) || !args[i + 1]) {
      console.error('引数が不正です');
      return 1;
    }
    if (args[i] === '--master') master = args[i + 1];
    else baselinePath = args[i + 1];
  }
  try {
    const result = lintRulesMaster(fs.readFileSync(master, 'utf8'));
    if (mode === '--update-baseline') {
      const baseline = buildBaseline(result);
      let json = JSON.stringify(baseline, null, 2) + '\n';
      if (Buffer.byteLength(json) > 300 * 1024) json = JSON.stringify(baseline) + '\n';
      fs.writeFileSync(baselinePath, json, 'utf8');
      console.log(`baseline を更新しました（${Buffer.byteLength(json)} bytes）。`);
      return 0;
    }
    if (mode === '--report') {
      for (const kind of kinds) console.log(`${kind}: ${result[kind].length}組 / ${result[kind].reduce((n, item) => n + item.count, 0)}件`);
      console.log('divergentSections は同じ題名で本文が異なる候補です。意味の矛盾は判定しません。');
      return 0;
    }
    const increases = compareBaseline(result, JSON.parse(fs.readFileSync(baselinePath, 'utf8')));
    for (const item of increases) {
      console.error(`${item.kind}: ${item.allowed} → ${item.count}`);
      for (const occurrence of item.occurrences) console.error(`  L${occurrence.line} ${safeDisplay(occurrence.title)}`);
    }
    console.log(increases.length ? `新規の増加: ${increases.length}組。意図した更新なら --update-baseline を同じ PR に含めてください。` : 'rules-master-lint: OK（新規の増加なし）');
    return increases.length ? 1 : 0;
  } catch {
    console.error('正本または baseline を読み取れません。ファイルと baseline の形式を確認してください。');
    return 1;
  }
}

if (isEntry(import.meta.url)) process.exitCode = main();
