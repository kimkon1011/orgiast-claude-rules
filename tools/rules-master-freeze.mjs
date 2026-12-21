#!/usr/bin/env node
// RULES-MASTER.md の凍結検査。2026-12-15 に「新しいルールは作戦ボード『決まり』タブにだけ書く」と決まったため、
// 正本へ新しく足された見出し節に作戦ボードの R番号の引用が無ければ不合格にする。
// 既存節の文言直しは対象外で、止めるのは「新規の節を正本に足す」動きだけ。
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { isEntry } from './is-entry.mjs';
import { scanMarkdown, repoRoot, safeDisplay } from './rules-index.mjs';

export const masterPath = path.join(repoRoot, 'RULES-MASTER.md');
const boardRef = /R-\d{3}/;

// 候補は「環境変数 → origin/main → HEAD~1」の順。解決できたものを基準にする。
export function baseCandidates(env = process.env) {
  const configured = (env.FREEZE_BASE_REF || '').trim();
  return [configured, 'origin/main', 'HEAD~1'].filter(Boolean);
}

function runGit(args) {
  return execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
}

export const defaultGit = {
  resolveBase(env = process.env) {
    for (const ref of baseCandidates(env)) {
      try {
        runGit(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
        return ref;
      } catch { /* 次の候補へ */ }
    }
    return null;
  },
  diff(base) {
    return runGit(['diff', '--unified=0', `${base}...HEAD`, '--', 'RULES-MASTER.md']);
  },
};

function headingTitle(line) {
  const match = line.match(/^ {0,3}(#{2,6})[\t ]+(.+?)[\t ]*$/);
  return match ? match[2].replace(/[\t ]+#+[\t ]*$/, '').trim() : '';
}

// 追加行(+)のうち ## 以上の見出しだけを拾う。+++/--- はファイルヘッダなので除く。
// 同じ題名が削除行(-)にもあるものは、節の移動・体裁直しなので新規とみなさない。
export function addedHeadings(diffText) {
  const titles = [];
  const removed = new Set();
  for (const line of String(diffText).replace(/\r\n?/g, '\n').split('\n')) {
    const sign = line[0];
    if (sign !== '+' && sign !== '-') continue;
    if (line.startsWith('+++') || line.startsWith('---')) continue;
    const title = headingTitle(line.slice(1));
    if (!title) continue;
    if (sign === '-') removed.add(title);
    else if (!titles.includes(title)) titles.push(title);
  }
  return titles.filter(title => !removed.has(title));
}

// 現在の正本で同じ題名の節を探し、本文（次の同レベル以上の見出しの直前まで）に R番号があるか見る。
// 同名の節が複数あるときは、1つでも引用があれば合格にする（誤検知を避ける）。
export function checkFreeze(masterText, diffText) {
  const { lines, headings } = scanMarkdown(masterText);
  const byTitle = new Map();
  for (const heading of headings) {
    if (heading.level < 2 || !heading.title) continue;
    if (!byTitle.has(heading.title)) byTitle.set(heading.title, []);
    byTitle.get(heading.title).push(heading);
  }
  const added = [];
  const violations = [];
  const notFound = [];
  for (const title of addedHeadings(diffText)) {
    const sections = byTitle.get(title);
    // 追加後に消された・題名が変わった節は現在の正本に無いので対象外。見落としを隠さないよう記録は残す。
    if (!sections?.length) { notFound.push(safeDisplay(title)); continue; }
    const cited = sections.some(section =>
      boardRef.test(lines.slice(section.line - 1, section.end).join('\n')));
    const entry = { title: safeDisplay(title), line: sections[0].line, cited };
    added.push(entry);
    if (!cited) violations.push(entry);
  }
  return { added, violations, notFound };
}

export async function main(args = process.argv.slice(2), {
  git = defaultGit,
  env = process.env,
  readMaster = () => fs.readFileSync(masterPath, 'utf8'),
  log = console.log,
  logError = console.error,
} = {}) {
  const json = args.includes('--json');
  const rest = args.filter(arg => arg !== '--json');
  if (rest.length !== 1 || rest[0] !== '--check') {
    logError('使い方: node tools/rules-master-freeze.mjs --check [--json]');
    return 1;
  }
  const emit = payload => { if (json) log(JSON.stringify(payload)); };

  let base = null;
  let diffText = null;
  try {
    base = git.resolveBase(env);
    if (base) diffText = git.diff(base);
  } catch {
    diffText = null;
  }
  if (diffText === null) {
    log('rules-master-freeze: 比較できないため検査を省略しました（git の基準コミットを解決できません）。');
    emit({ ok: true, skipped: true, base, added: [], violations: [] });
    return 0;
  }

  const { added, violations, notFound } = checkFreeze(readMaster(), diffText);
  emit({ ok: violations.length === 0, skipped: false, base, added, violations, notFound });
  if (!violations.length) {
    log(`rules-master-freeze: OK（基準 ${base} / 追加された節 ${added.length}件、うち違反 0件）`);
    return 0;
  }
  for (const item of violations) {
    logError(`RULES-MASTER.md:${item.line} 作戦ボードの R番号（R-000 形式）の引用がありません: ${item.title}`);
  }
  logError(`新しいルールは作戦ボード「決まり」タブに書き、正本の節には移行済みの注記と R番号を入れてください（違反 ${violations.length}件）。`);
  return 2;
}

if (isEntry(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
