#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readStdinWithTimeout } from '../lib/hook-stdin.mjs';
import { isEntry } from '../is-entry.mjs';
export const GATE_CONTRACT = {"name":"hooks/rule-write-guard","remedies":[{"kind":"repo-file","ref":"RULES-MASTER.md","section":"ルールの作り方"},{"kind":"command","ref":"node tools/rules-propose.mjs --text-file <file>"}]};
export function guard(event, env = process.env, home = env.ORGIAST_HOME || os.homedir()) {
  if (env.ORGIAST_CANON_SYNC === '1' || !['Write', 'Edit', 'MultiEdit'].includes(event.tool_name)) return { block: false };
  const input = event.tool_input || {};
  const rawPath = String(input.file_path || input.path || '');
  const p = path.resolve(event.cwd || process.cwd(), rawPath.replace(/^~(?=[\\/])/, home)).replaceAll('\\', '/').toLowerCase();
  const h = home.replaceAll('\\', '/').toLowerCase();
  const protectedPath = /(?:^|\/)(?:claude|agents|gemini)\.md$/.test(p) ||
    ((p.startsWith(h + '/.claude/') || p.startsWith('~/.claude/')) && (/(?:^|\/)projects\/[^/]+\/memory\/[^/]+\.md$/.test(p) || /\/skills\/.*\/skill\.md$/.test(p)));
  if (!protectedPath) return { block: false };
  const text = [input.content, input.new_string, ...(input.edits || []).map(e => e.new_string)].filter(x => typeof x === 'string').join('\n');
  let existing = '';
  try { existing = fs.readFileSync(path.resolve(event.cwd || process.cwd(), rawPath.replace(/^~(?=[\\/])/, home)), 'utf8'); } catch {}
  const rule = /すること|しない|禁止|必ず|厳命|ルール|絶対|🔴|▶/.test(text) || /^\s*type:\s*["']?feedback["']?\s*$/m.test(text + '\n' + existing);
  return rule ? { block: true, reason: '正本 RULES-MASTER への提案に回してください: node tools/rules-propose.mjs --text-file <file>' } : { block: false };
}
if (isEntry(import.meta.url)) {
  try {
    const result = guard(JSON.parse(await readStdinWithTimeout()));
    if (result.block) { console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: result.reason } })); console.error(result.reason); process.exitCode = 2; }
  } catch { console.error('rule-write-guard: 入力を確認できません'); process.exitCode = 2; }
}
