#!/usr/bin/env node
// SessionStart: 正本(RULES-MASTER.md)の最新変更点を表示する。
// 正本の本文と共通リストの読み込みは、それぞれ既存の SessionStart フックが担当する。
// 失敗してもセッション開始は止めない（常に exit 0）。出力は additionalContext として読み込まれる。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const home = os.homedir();
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = [];
const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', timeout: 25000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });

out.push('【セッション開始ルール読み込み】正本 GitHub kimkon1011/orgiast-claude-rules の RULES-MASTER.md と gb-reports の open-work-shared.md を確認してから作業を始めること。');

try {
  try { run('git', ['-C', repo, 'fetch', '--quiet', 'origin', 'main']); } catch { out.push('（RULES-MASTER: git fetch 失敗。ローカル版を表示）'); }
  let log = '';
  try { log = run('git', ['-C', repo, 'log', '-8', '--format=%cd %s', '--date=short', 'origin/main', '--', 'RULES-MASTER.md']); }
  catch { log = run('git', ['-C', repo, 'log', '-8', '--format=%cd %s', '--date=short', '--', 'RULES-MASTER.md']); }
  out.push('■ RULES-MASTER.md 最新変更点（直近8件）\n' + (log.trim() || '(履歴なし)'));
} catch (e) { out.push('■ RULES-MASTER.md: 取得失敗 ' + String(e.message).split('\n')[0]); }

const text = out.join('\n\n');
try { fs.appendFileSync(path.join(home, '.claude', 'session-start-rules.log'), `${new Date().toISOString()} ran chars=${text.length}\n`); } catch {}
console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text } }));
process.exit(0);
