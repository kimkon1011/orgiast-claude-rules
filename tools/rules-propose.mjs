#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { repoRoot, redactSource } from './lib/rules-canon.mjs';
import { isEntry } from './is-entry.mjs';
export function propose(file, { repo = repoRoot, home = os.homedir() } = {}) {
  const text = fs.readFileSync(file, 'utf8');
  if (!text.trim() || redactSource(text) !== text) throw new Error('提案が空、または秘密値を含む可能性があります');
  const stamp = new Date().toISOString().replace(/[-:.]/g, '');
  const branch = `rules/proposal-${stamp}`, dest = path.join(home, '.claude/canon-worktrees', `proposal-${stamp}`);
  const run = (cmd, args, cwd = repo) => execFileSync(cmd, args, { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  run('git', ['fetch', 'origin', 'main']);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  run('git', ['worktree', 'add', '-b', branch, dest, 'origin/main']);
  fs.mkdirSync(path.join(dest, 'proposals'), { recursive: true });
  fs.writeFileSync(path.join(dest, 'proposals', `${stamp}.md`), text);
  run('git', ['add', `proposals/${stamp}.md`], dest);
  run('git', ['commit', '-m', `rules: proposal ${stamp}`], dest);
  run('git', ['push', '-u', 'origin', branch], dest);
  return run('gh', ['pr', 'create', '--repo', 'kimkon1011/orgiast-claude-rules', '--head', branch, '--base', 'main', '--title', `rules: proposal ${stamp}`, '--body-file', path.join(dest, 'proposals', `${stamp}.md`)], dest);
}
if (isEntry(import.meta.url)) {
  try { const at = process.argv.indexOf('--text-file'); if (at < 0) throw new Error('missing'); console.log(propose(process.argv[at + 1])); }
  catch { console.error('rules-propose: 提案PRを作成できませんでした。元ファイルは保持しています。'); process.exitCode = 2; }
}
