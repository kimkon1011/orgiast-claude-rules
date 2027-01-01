#!/usr/bin/env node
export const GATE_CONTRACT = {"name": "pretooluse-lane-guard", "remedies": [{"kind": "repo-file", "ref": "tools/gate-remedies.md", "section": "pretooluse-lane-guard"}, {"kind": "command", "ref": "node tools/lane-doctor.mjs --probe"}, {"kind": "repo-file", "ref": "tools/codex-do.mjs"}, {"kind": "keyserve-key", "ref": "deepseek.env#DEEPSEEK_API_KEY"}]};
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';


export const delegated = /pr-merge\.mjs|lane-doctor\.mjs|lane-repair-log\.mjs|codex-do\.mjs|autopilot-tick\.mjs|llm-ask\.mjs|batch-(?:enqueue|run)\.mjs|(?:^|\s)gemini\s|(?:^|\s)codex\s|wsl[^\r\n]*\bcodex\b|claude\s+-p|node[^\r\n]*usage-stats\.mjs/i;
export const operator = /line-pc-act\.ps1|line-send\.ps1|make-desktop-launcher\.mjs|notify-kim\.mjs|discord-dm\.mjs|fleet-mail\.mjs/i;
export const gateRequired = /(?:^|[\\/])auto-progress\.mjs(?:["']|\s|$)/i;
export function isGateRequiredCommand(command) {
  const source = String(command || '').trim();
  if (!source || /[;|<>`$\r\n]/.test(source)) return false;
  // A cwd prefix is the only compound form allowed; the invoked command remains a single node process.
  const invocation = source.replace(/^cd\s+(?:"[^"]+"|'[^']+'|[^&]+?)\s*&&\s*/i, '');
  return /^node(?:\.exe)?\s+(?:"[^"]*[\\/]auto-progress\.mjs"|'[^']*[\\/]auto-progress\.mjs'|[^\s"']*auto-progress\.mjs)(?:\s|$)/i.test(invocation)
    && gateRequired.test(invocation);
}
// Close, record, and verify. These are not the implementation the lane budget exists to delegate.
const LIGHT_SCRIPT = /(?:^|[\\/])tools[\\/](?:[^\\/]+[\\/])*(?:session-claims|close-session|kim-inbox|drive-upload|next-session-rotate|next-session-launch)\.mjs$/i;
const NODE_CODE = /^(?:-e|--eval|-p|--print|-r|--require|--import|--loader|--experimental-loader)$/i;
const NODE_CODE_EQ = /^(?:--(?:eval|print|require|import|loader|experimental-loader)=|-r\S)/i;
const GIT_READ = /^(?:status|diff|log|show)$/i;
function shellTokens(text) {
  return [...String(text).matchAll(/"([^"\n]*)"|'([^'\n]*)'|(\S+)/g)].map(match => match[1] ?? match[2] ?? match[3]);
}
function splitAnd(source) {
  const parts = []; let current = '', quote = '';
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quote) { current += ch; if (ch === quote) quote = ''; continue; }
    if (ch === '"' || ch === "'") { quote = ch; current += ch; continue; }
    if (ch === '&' && source[i + 1] === '&') { parts.push(current.trim()); current = ''; i++; continue; }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}
function hasStrayAmp(source) {
  let quote = '';
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quote) { if (ch === quote) quote = ''; continue; }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch !== '&') continue;
    if (source[i + 1] === '&') { i++; continue; }
    return true;
  }
  return false;
}
function gitReadSubcommand(args) {
  const rest = [...args];
  while (rest.length) {
    const arg = rest[0];
    if (/^(?:-C|-c|--git-dir|--work-tree)$/i.test(arg)) { if (rest.length < 2) return ''; rest.splice(0, 2); continue; }
    if (/^-C\S/.test(arg) || /^--(?:git-dir|work-tree)=/.test(arg)) { rest.shift(); continue; }
    if (/^--no-(?:pager|optional-locks|replace-objects|ext-diff)$/i.test(arg)) { rest.shift(); continue; }
    break;
  }
  return rest[0] || '';
}
function isLightNode(args) {
  const positionals = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (NODE_CODE.test(arg) || NODE_CODE_EQ.test(arg)) return false;
    if (arg === '--') { positionals.push(...args.slice(i + 1)); break; }
    if (/^-/.test(arg)) continue;
    positionals.push(arg);
  }
  // Exact --test/--check only. --test-reporter alone must not exempt a script execution.
  const verifyAt = args.findIndex(arg => /^--(?:test|check)$/i.test(arg));
  if (verifyAt >= 0) return args.slice(0, verifyAt).every(arg => /^-/.test(arg));
  return positionals.length > 0 && LIGHT_SCRIPT.test(positionals[0]);
}
function isSingleLightInvocation(invocation) {
  const tokens = shellTokens(invocation);
  if (!tokens.length) return false;
  const [bin, ...args] = tokens;
  if (/^git(?:\.exe)?$/i.test(bin)) return GIT_READ.test(gitReadSubcommand(args));
  if (/^node(?:\.exe)?$/i.test(bin)) return isLightNode(args);
  if (/^rclone(?:\.exe)?$/i.test(bin)) return /^(?:copy|copyto)$/i.test(args[0] || '') && args.length >= 3 && args.some(arg => /^(?:--drive-root-folder-id(?:=|$)|[A-Za-z][A-Za-z0-9_-]+:)/.test(arg));
  return false;
}
export function isLightLaneCommand(command) {
  const source = String(command || '').trim().replace(/^&\s+/, '');
  // One light invocation, or a short && chain of them. Compounds, substitutions, and redirections stay counted.
  if (!source || /[;|<>`\r\n]/.test(source) || /\$\(/.test(source) || /\$\{/.test(source) || hasStrayAmp(source)) return false;
  const parts = splitAnd(source);
  if (!parts.length || parts.length > 6) return false;
  let start = 0;
  if (/^cd\s+/i.test(parts[0])) {
    if (!/^cd\s+(?:"[^"\n]+"|'[^'\n]+'|\S+)$/i.test(parts[0]) || parts.length === 1) return false;
    start = 1;
  }
  return parts.slice(start).every(isSingleLightInvocation);
}
// 状態を見るだけの PowerShell は、レーン予算を使い切った後も通す。
// これを塞ぐと無人セッションがタスクスケジューラ・サービス・ディスクの状態を一切読めなくなる。
const PS_READ_CMDLETS = new Set([
  'get-childitem', 'get-content', 'get-item', 'get-itemproperty', 'get-location',
  'get-process', 'get-service', 'get-scheduledtask', 'get-scheduledtaskinfo',
  'get-date', 'get-command', 'get-member', 'get-ciminstance', 'get-wmiobject',
  'get-volume', 'get-psdrive', 'get-computerinfo', 'get-host', 'get-variable',
  'test-path', 'select-object', 'select-string', 'where-object', 'measure-object',
  'sort-object', 'group-object', 'format-list', 'format-table', 'convertto-json',
  'convertfrom-json', 'out-string',
]);
const PS_FORBIDDEN = /(?:^|[^A-Za-z-])(?:Invoke-Expression|iex|Start-Process|Out-File|Add-Content|Set-Content|New-Item|Remove-Item|Stop-\w+|Start-\w+|Restart-\w+|Register-\w+|Unregister-\w+|Set-\w+|New-\w+|Remove-\w+|Clear-\w+|Add-\w+|Copy-\w+|Move-\w+|Rename-\w+|Export-\w+|Import-\w+|Write-\w+|ForEach-Object|%)(?:[^A-Za-z-]|$)/i;

export function isReadOnlyPowerShell(command) {
  const source = String(command || '').trim();
  if (!source) return false;
  const match = source.match(
    /^(?:powershell|pwsh)(?:\.exe)?\s+(?:(?:-NoProfile|-NonInteractive|-NoLogo|-STA|-ExecutionPolicy\s+Bypass)\s+)*-Command\s+(?:"([^"]*)"|'([^']*)')\s*$/i
  );
  if (!match) return false;
  const body = match[1] ?? match[2] ?? '';
  if (!body.trim()) return false;
  // 代入・リダイレクト・コマンド置換・外部実行はすべて拒否する
  if (/[<>`]|\$\(|&&|\|\||;;|\.exe\b|--%/.test(body)) return false;
  if (/(?:^|\s)&\s/.test(body)) return false;
  if (/=/.test(body.replace(/-\w+\s+[^\s|]+/g, ''))) return false;
  if (PS_FORBIDDEN.test(body)) return false;
  const cmdlets = [...body.matchAll(/\b([A-Za-z]+-[A-Za-z]+)\b/g)].map((m) => m[1].toLowerCase());
  if (!cmdlets.length) return false;
  return cmdlets.every((name) => PS_READ_CMDLETS.has(name));
}
// Legacy hook registrations can continue to invoke this entry point.
export async function main() {}
if (isEntry(import.meta.url)) await main();
