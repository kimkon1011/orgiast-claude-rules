#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';

// Deliberately accepts one simple command, never a general shell program.
export function allowedCommand(command) {
  const text = String(command || '').trim().replace(/^&\s+(?=["'])/, '');
  if (!text || /[\r\n;|&<>`$(){}\u0000]/.test(text)) return false;
  const tokens = text.match(/"[^"\r\n]*"|'[^'\r\n]*'|[^\s"']+/g) || [];
  if (tokens.join('') !== text.replace(/\s+(?=(?:[^"']|"[^"]*"|'[^']*')*$)/g, '')) {
    // Validate quotes independently; spaces within quoted arguments are legitimate.
    if (text.replace(/"[^"]*"|'[^']*'|[^\s"']+|\s+/g, '')) return false;
  }
  if (text.replace(/"[^"]*"|'[^']*'|[^\s"']+|\s+/g, '')) return false;
  const args = tokens.map(t => t.replace(/^(["'])(.*)\1$/, '$2'));
  const executable = args.shift()?.toLowerCase();
  if (['claude', 'claude.exe', 'claude.cmd'].includes(executable)) return args[0] === '-p' && args.length > 1;
  if (!['get-content', 'cat', 'type'].includes(executable)) return false;
  if (args[0]?.toLowerCase() === '-literalpath') args.shift();
  if (args.length !== 1 || /[*?\[\],]/.test(args[0])) return false;
  return /^(?:report\.md|done\.txt|progress\.md)$/i.test(args[0].replaceAll('\\', '/').split('/').at(-1));
}
export function check(command, { home = os.homedir(), now = Date.now() } = {}) {
  try {
    const grant = JSON.parse(fs.readFileSync(path.join(home, '.claude/grobo-urgent.json'), 'utf8'));
    const age = now - Date.parse(grant.grantedAt);
    if (grant.reason === '急ぎ' && age >= 0 && age < 60 * 60_000) return { allowed: true, reason: 'kim urgent grant (under 60 minutes)' };
  } catch {}
  return allowedCommand(command) ? { allowed: true, reason: 'single launch/readback command' } : { allowed: false, reason: 'グロボは claude -p の起動1コマンド、または REPORT.md / DONE.txt / PROGRESS.md / progress.md を読む1コマンドだけ実行できます。' };
}
if (isEntry(import.meta.url)) {
  try {
    const args = process.argv.slice(2), at = args.indexOf('--command');
    const command = at >= 0 ? args[at + 1] : JSON.parse(fs.readFileSync(0, 'utf8')).command;
    const result = check(command, { home: process.env.ORGIAST_HOME || os.homedir() });
    console.log(JSON.stringify(result)); if (!result.allowed) process.exitCode = 2;
  } catch { console.error('grobo-exec-gate: invalid input'); process.exitCode = 2; }
}
