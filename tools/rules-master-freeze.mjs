#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';

const headingPattern = /^(#{1,})\s+(.+)$/;
const citation = /R-\d{3}/;

// 差分の外で開いたフェンスも判定するため、正本全体から見出しを拾う。
function headingScanner() {
  let fence;
  return (line, i) => {
    if (fence) {
      if (fence.test(line)) fence = null;
      return null;
    }
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
    if (marker) {
      fence = new RegExp('^ {0,3}' + marker[0] + '{' + marker.length + ',}\\s*$');
      return null;
    }
    const match = line.match(headingPattern);
    return match && { line: i + 1, level: match[1].length, title: match[2] };
  };
}

function scanHeadings(lines) {
  return lines.map(headingScanner());
}

export function addedHeadings(diff, text) {
  return inspectDiff(diff, text === undefined ? null : scanHeadings(text.split(/\r?\n/))).headings;
}

function inspectDiff(diff, byLine) {
  const headings = [], bodies = [];
  const scan = headingScanner();
  let line = 0, block = [];
  function flush() {
    if (block.length >= 3 && !block.some(s => citation.test(s)) &&
        !block.every(s => s.startsWith('> 【作戦ボード'))) {
      bodies.push({ kind: 'body', line: line - block.length, title: block[0] });
    }
    block = [];
  }
  for (const raw of diff.split(/\r?\n/)) {
    const hunk = raw.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) {
      flush();
      line = Number(hunk[1]);
    } else if (line && raw.startsWith('+')) {
      const content = raw.slice(1);
      const heading = byLine ? headingPattern.test(content) && byLine[line - 1] : scan(content, line - 1);
      if (heading || !content.trim()) flush();
      else block.push(content);
      if (heading) headings.push(heading);
      line++;
    } else {
      flush();
      if (line && raw.startsWith(' ')) line++;
    }
  }
  flush();
  return { headings, bodies };
}

export function inspectAddedSections(text, headings, byLine = scanHeadings(text.split(/\r?\n/))) {
  const lines = text.split(/\r?\n/);
  return headings.flatMap(heading => {
    const start = heading.line - 1;
    let end = start + 1;
    while (end < lines.length && !(byLine[end]?.level <= heading.level)) end++;
    return citation.test(lines.slice(start, end).join('\n')) ? [] : [{ kind: 'heading', ...heading }];
  });
}

function runGit(args, cwd) {
  return execFileSync('git', args, {
    cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
}

export async function main(args = process.argv.slice(2), {
  cwd = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
  env = process.env,
  git = runGit,
  getDiff = (base, dir) => git(['diff', '--unified=0', base + '...HEAD', '--', 'RULES-MASTER.md'], dir),
  readFile = file => fs.readFileSync(file, 'utf8'),
  log = console.log,
  error = console.error,
} = {}) {
  if (!args.includes('--check') || args.some(arg => !['--check', '--json'].includes(arg))) {
    error('使い方: node tools/rules-master-freeze.mjs --check [--json]');
    return 1;
  }
  const json = args.includes('--json');
  const ref = env.GITHUB_BASE_REF;
  const candidates = ref ? ['FETCH_HEAD'] : [...new Set([env.FREEZE_BASE_REF, 'origin/main', 'HEAD~1'].filter(Boolean))];
  let diff, base, reason;
  for (const candidate of candidates) {
    try {
      if (ref) {
        await git(['fetch', '--no-tags', '--depth=1', 'origin', ref], cwd);
        diff = await git(['diff', '--unified=0', 'FETCH_HEAD', 'HEAD', '--', 'RULES-MASTER.md'], cwd);
      } else diff = await getDiff(candidate, cwd);
      if (typeof diff !== 'string') throw new Error('差分を取得できません');
      base = candidate;
      break;
    } catch (e) { reason = e.message; }
  }
  if (!base) {
    const fail = Boolean(ref && env.GITHUB_ACTIONS === 'true');
    const message = fail ? 'git で比較できず検査に失敗しました: ' + reason : 'git で比較できないため検査を省略しました。';
    if (json) log(JSON.stringify({ ok: !fail, skipped: !fail, message }));
    else if (fail) error(message);
    else log(message);
    return fail ? 1 : 0;
  }
  const text = readFile(path.join(cwd, 'RULES-MASTER.md'));
  const byLine = scanHeadings(text.split(/\r?\n/));
  const { headings, bodies } = inspectDiff(diff, byLine);
  const violations = [...inspectAddedSections(text, headings, byLine), ...bodies].sort((a, b) => a.line - b.line);
  const result = { ok: violations.length === 0, skipped: false, base, addedHeadings: headings.length, violations };
  if (json) log(JSON.stringify(result));
  else if (!violations.length) log(`rules-master-freeze: OK（追加見出し ${headings.length}件、基準 ${base}）`);
  else {
    for (const item of violations) error(`RULES-MASTER.md:${item.line} [${item.kind}] ${item.title}（作戦ボードの R番号引用なし）`);
    error(`rules-master-freeze: 不合格（${violations.length}件）`);
  }
  return violations.length ? 2 : 0;
}

if (isEntry(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
