export const GATE_CONTRACT = {"name":"grobo-exec-gate","remedies":[{"kind":"repo-file","ref":"RULES-MASTER.md","section":"グロボの実行前拒否"}]};
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { isEntry } from './is-entry.mjs';

export function isGrobo(env = process.env) {
  return /^(?:grobo|grokbot|grok bot)$/i.test(env.ORGIAST_EXEC_ACTOR || '')
    || env.GROBO_DIRECT_EXEC === '1'
    // Cursor IDE (Grok Bot / cheap lane) sets SAND_DATA_ROOT for its sandboxed processes.
    || !!env.SAND_DATA_ROOT;
}
export function validUrgency(flag, requestId, now = Date.now()) {
  const from = Date.parse(flag?.from), to = Date.parse(flag?.to);
  return flag?.approvedBy === 'kim' && /急ぎ/.test(flag.kimQuote || '') && !!flag.source
    && !!requestId && flag.requestId === requestId && from <= now && now < to && to - from <= 3600000 && to > from;
}
// 金さん承認 2026-12-23（作戦ボード「決まり」R-1632）: 復旧プログラム1本だけは直接実行してよい。
// 引数は --json・--diagnose-only・--stalled-minutes <数字> だけ。--allow-reboot は通さない。
export function recoveryArgs(args) {
  if (!Array.isArray(args) || !/^tools[\\/]claude-code-recover\.mjs$/i.test(args[0] || '')) return false;
  for (let i = 1; i < args.length; i++) {
    if (args[i] === '--json' || args[i] === '--diagnose-only') continue;
    if (args[i] === '--stalled-minutes' && /^[0-9]+$/.test(args[i + 1] || '')) { i++; continue; }
    if (/^--stalled-minutes=[0-9]+$/.test(args[i])) continue;
    return false;
  }
  return true;
}
export function allowedDelegation(argv) {
  if (!Array.isArray(argv) || argv.some(v => typeof v !== 'string' || /[\r\n]/.test(v))) return false;
  const exe = path.basename(argv[0] || '').toLowerCase();
  if (/^claude(?:\.exe|\.cmd)?$/.test(exe) && argv[1] === '-p' && argv.length >= 3) return true;
  if (/^node(?:\.exe)?$/.test(exe)) return recoveryArgs(argv.slice(1));
  // Readback uses the wrapper's own read operation; no shell expressions are evaluated.
  return exe === 'read-report' && argv.length === 2 && /(?:^|[\\/])(?:REPORT\.md|DONE\.txt|PROGRESS\.md)$/i.test(argv[1]);
}
export function execDecision({ argv = [], requestId = '', direct = true, flag = null, now = Date.now() } = {}) {
  if (!direct) return { allow: true, reason: 'not-grobo' };
  if (validUrgency(flag, requestId, now)) return { allow: true, reason: 'kim-urgent-60min' };
  return allowedDelegation(argv) ? { allow: true, reason: 'delegation-or-report' } : { allow: false, reason: 'グロボの直接実行は禁止。担当PCのclaude -pへ委譲してください。急ぎ例外は金さんの依頼に紐付く60分以内のみ。' };
}
export function loadUrgency(home) {
  try { return JSON.parse(fs.readFileSync(path.join(home, '.claude/grobo-direct/urgent.json'), 'utf8')); } catch { return null; }
}
export function hookDecision(payload, env = process.env) {
  if (!isGrobo(env)) return {};
  const home = env.ORGIAST_HOME || os.homedir();
  if (validUrgency(loadUrgency(home), env.ORGIAST_REQUEST_ID, Date.now())) return {};
  // Raw shell text is intentionally not parsed as an allowlist: the typed wrapper is the launch/readback route.
  return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'グロボの直接ツール実行を拒否。grobo-exec-gate.mjs --exec 経由でclaude -pに委譲してください。' } };
}
export function guardedExec(argv, { home = process.env.ORGIAST_HOME || os.homedir(), requestId = process.env.ORGIAST_REQUEST_ID || '', now = Date.now(), spawn = spawnSync } = {}) {
  const decision = execDecision({ argv, requestId, flag: loadUrgency(home), now });
  if (!decision.allow) return { status: 2, stderr: decision.reason };
  if (argv[0] === 'read-report') return { status: 0, stdout: fs.readFileSync(argv[1], 'utf8') };
  // A delegated Claude process is no longer a direct Grobo shell. Preserve every unrelated environment variable.
  const env = { ...process.env, ORGIAST_EXEC_ACTOR: /^node(?:\.exe)?$/i.test(path.basename(argv[0])) ? 'recovery-program' : 'claude-delegated' };
  delete env.GROBO_DIRECT_EXEC;
  for (const key of ['SAND_DATA_ROOT', 'SAND_CLIENT_APP_VERSION', 'SAND_PACKAGED', 'SAND_LOCAL_EXEC_GENERATION']) delete env[key];
  return spawn(argv[0], argv.slice(1), { env, encoding: 'utf8', windowsHide: true, shell: false });
}
if (isEntry(import.meta.url)) {
  if (process.argv[2] === '--exec') {
    const result = guardedExec(process.argv.slice(3));
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    process.exitCode = result.status ?? 2;
  } else {
    try { console.log(JSON.stringify(hookDecision(JSON.parse(fs.readFileSync(0, 'utf8'))))); }
    catch { console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: '実行前検査に失敗しました。' } })); }
  }
}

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
  if (['node', 'node.exe'].includes(executable)) return recoveryArgs(args);
  if (!['get-content', 'cat', 'type'].includes(executable)) return false;
  if (args[0]?.toLowerCase() === '-literalpath') args.shift();
  if (args.length !== 1 || /[*?\[\],]/.test(args[0])) return false;
  return /^(?:report\.md|done\.txt|progress\.md)$/i.test(args[0].replaceAll('\\', '/').split('/').at(-1));
}

export function check(command, {home=os.homedir(), now=Date.now(), requestId=process.env.ORGIAST_REQUEST_ID||''}={}) {
 const allowed=validUrgency(loadUrgency(home),requestId,now)||allowedCommand(command);
 return {allowed,reason:allowed?'validated launch/readback or request-bound urgent grant':'直接実行は禁止。担当PCへ委譲してください。'};
}
