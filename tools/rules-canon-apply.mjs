#!/usr/bin/env node
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { applyCanon, archiveSources, repoRoot, pcName, ARCHIVE } from './lib/rules-canon.mjs';
import { isEntry } from './is-entry.mjs';

export function main(args = process.argv.slice(2)) {
  const home = process.env.ORGIAST_HOME || os.homedir();
  const pc = args.includes('--pc') ? args[args.indexOf('--pc') + 1] : pcName(home);
  const repo = process.env.ORGIAST_REPO || repoRoot;
  if (args.includes('--archive-pr')) {
    const run = (cmd, argv) => execFileSync(cmd, argv, { cwd: repo, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    const branch = `rules/archive-${pc}-20261203`;
    const existing = JSON.parse(run('gh', ['pr', 'list', '--repo', 'kimkon1011/orgiast-claude-rules', '--head', branch, '--state', 'open', '--json', 'url']));
    if (existing.length) return { ok: true, awaitingMerge: true, ...existing[0] };
    run('git', ['fetch', 'origin', 'main']);
    const dest = path.join(home, '.claude', 'canon-worktrees', `${branch.replaceAll('/', '-')}-${Date.now()}`);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    run('git', ['worktree', 'add', '-b', `${branch}-${Date.now()}`, dest, 'origin/main']);
    archiveSources({ home, repo: dest, pc });
    const git = argv => execFileSync('git', ['-C', dest, ...argv], { encoding: 'utf8', windowsHide: true });
    git(['add', `${ARCHIVE}/${pc}`]); git(['commit', '-m', `rules: archive ${pc} before canonical migration`]);
    git(['push', 'origin', `HEAD:refs/heads/${branch}`]);
    const url = run('gh', ['pr', 'create', '--repo', 'kimkon1011/orgiast-claude-rules', '--head', branch, '--base', 'main', '--title', `rules: archive ${pc} before migration`, '--body', '移行前の秘匿化アーカイブ。feedback の正本収録をレビューしてからマージ。自動マージしない。']);
    return { ok: true, awaitingMerge: true, url };
  }
  return applyCanon({ home, repo, pc, apply: args.includes('--apply') && !args.includes('--dry-run') });
}
if (isEntry(import.meta.url)) {
  try { const result = main(); console.log(JSON.stringify(result, null, 2)); process.exitCode = result.exitCode || 0; }
  catch { console.error(JSON.stringify({ ok: false, reason: '正本移行処理が失敗しました。元本文を維持しています。' })); process.exitCode = 2; }
}
