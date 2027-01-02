export const GATE_CONTRACT = {"name":"rules-write-gate","remedies":[{"kind":"repo-file","ref":"RULES-MASTER.md","section":"正本以外への書き込み防止"}]};
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { RULES_NOTICE } from './rules-canon.mjs';
import { redactSecrets } from './redact-secrets.mjs';
import { isEntry } from './is-entry.mjs';

const isRuleRef = file => /(?:^|\/)\.claude\/rules-ref\//i.test(path.posix.normalize(String(file).replaceAll('\\', '/')));

export function protectedRulePath(file) {
  const p = String(file).replaceAll('\\', '/');
  return isRuleRef(p) || /(?:^|\/)(?:CLAUDE\.md(?:\.template)?|AGENTS\.md(?:\.template)?|GEMINI\.md|MEMORY\.md|SKILL\.md|orgiast-(?:mission|onboarding)\.md)$/i.test(p)
    || /\/(?:memory|shared-memory|skills|rules)\/.*\.md$/i.test(p);
}
export function ruleWriteDecision(payload) {
  if (!/^(?:Write|Edit|MultiEdit|NotebookEdit)$/.test(payload.tool_name || '')) return { deny: false };
  const input = payload.tool_input || {};
  const file = input.file_path || input.path || '';
  const target = path.resolve(payload.cwd || process.cwd(), file);
  if (!protectedRulePath(file) && !isRuleRef(target)) return { deny: false };
  const texts = payload.tool_name === 'MultiEdit' ? (input.edits || []).map(e => e.new_string || '') : [input.content ?? input.new_string ?? ''];
  const text = texts.join('\n');
  // 生成物は1文字の編集でも世代が壊れる。同期はビルダーの fs 経由で新しい世代を作る。
  if (isRuleRef(file) || isRuleRef(target)) return { deny: true, text, file };
  // Automatic distribution uses the same exact notice, never a caller-supplied bypass flag.
  const body = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').replace(/\r\n/g, '\n').trim();
  if (body === RULES_NOTICE.trim()) return { deny: false };
  let existing = '';
  try { existing = fs.readFileSync(target, 'utf8'); } catch {}
  const feedback = value => /^---\s*\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(value)?.[1]?.match(/^\s*type:\s*["']?feedback["']?\s*$/m);
  const normative = !!feedback(text) || !!feedback(existing) || /ルール|禁止|必ず|厳命|(?:する|しない|せよ|しろ|すべき|してください)(?:[。！\n]|$)|\b(?:must|shall|always|never|required|prohibited)\b/i.test(text);
  return { deny: normative, text, file: String(input.file_path || input.path || '') };
}
export function runRuleWriteGate(payload, { home = process.env.ORGIAST_HOME || os.homedir() } = {}) {
  const result = ruleWriteDecision(payload);
  if (!result.deny) return {};
  const dir = path.join(home, '.claude/rule-proposals');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${Date.now()}-${randomUUID()}.json`);
  fs.writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), target: result.file,
    session: payload.session_id || '', text: redactSecrets(result.text), destination: 'RULES-MASTER.md' }, null, 2), { mode: 0o600, flag: 'wx' });
  return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny',
    permissionDecisionReason: `ルール本文はRULES-MASTER.mdだけに記載します。提案を ${file} に保存しました。` } };
}
if (isEntry(import.meta.url)) {
  try { console.log(JSON.stringify(runRuleWriteGate(JSON.parse(fs.readFileSync(0, 'utf8'))))); }
  catch { console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'ルール書込検査または提案保存に失敗。書き込みを保留します。' } })); }
}
