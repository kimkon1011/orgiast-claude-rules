import fs from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';

export const categoryConfig = JSON.parse(fs.readFileSync(new URL('./cheap-ai-routing.json', import.meta.url), 'utf8'));
export const canonicalCategory = value => ({ jp_reply: 'jp_reply_draft' }[String(value || '').trim().toLowerCase()] || String(value || '').trim().toLowerCase());
export const isFuwaCategory = category => categoryConfig.categories[canonicalCategory(category)]?.lane === 'fuwa';
export const isMeteredBlockedCategory = category => categoryConfig.meteredBlockedCategories.some(value => canonicalCategory(value) === canonicalCategory(category));
export const isXCategory = category => ['x_research', 'x_fetch', 'x_post', 'x_trend'].includes(canonicalCategory(category));
export const isGrokCandidate = candidate => candidate?.provider === 'grok' || /^x-ai\/grok/i.test(candidate?.model || '');
export const isHealthPrompt = prompt => ['Reply with exactly: PONG', 'Reply with exactly: ok', 'Reply with OK only'].includes(String(prompt || '').trim());

export function scriptName(command) {
  return String(command || '').match(/(?:^|[\\/\s"'])([^\\/\s"']+\.mjs)(?=$|[\s"'\0])/i)?.[1] || '';
}

export function parentCommand({ platform = process.platform, ppid = process.ppid, exec = execFileSync, read = fs.readFileSync } = {}) {
  try {
    if (platform === 'win32') return exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-CimInstance Win32_Process -Filter "ProcessId = ${Number(ppid)}").CommandLine`], { encoding: 'utf8', timeout: 1500, killSignal: 'SIGKILL', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    return read(`/proc/${Number(ppid)}/cmdline`, 'utf8').replaceAll('\0', ' ');
  } catch { return ''; }
}

export function resolveCategory({ flag, prompt = '', env = process.env, getParent = parentCommand, defaults = categoryConfig.callerDefaults, cwd = process.cwd() } = {}) {
  let callerScript = scriptName(env.ORGIAST_CALLER) || String(env.ORGIAST_CALLER || '');
  let category = String(flag || '').trim().toLowerCase(), categorySource = 'flag';
  if (!category) { category = String(env.ORGIAST_LLM_CATEGORY || '').trim().toLowerCase(); categorySource = 'env'; }
  if (!category && isHealthPrompt(prompt)) { category = 'health_probe'; categorySource = 'probe'; }
  if (!category) {
    if (!callerScript) { try { callerScript = scriptName(getParent()); } catch {} }
    category = defaults?.[callerScript] || defaults?.[`${callerScript}.mjs`] || '';
    categorySource = category ? 'caller-default' : 'none';
  }
  return { category: canonicalCategory(category), categorySource, ...(callerScript ? { callerScript } : {}), cwd };
}

// Shared by direct ledger writers as well as the CLI. Unknown callers stay visible.
export function usageCategory({ category, prompt, caller, env = process.env } = {}) {
  const meta = resolveCategory({ flag: category, prompt, env: { ...env, ORGIAST_CALLER: caller || env.ORGIAST_CALLER }, getParent: () => '' });
  return { ...meta, caller: caller || meta.callerScript || 'unknown' };
}

export function requestFuwaOverflow({ home, category, caller = 'llm-ask', run = spawnSync }) {
  const script = path.join(home, '.claude', 'tools', 'fuwa-lane-log.mjs');
  if (!fs.existsSync(script)) return;
  try { run(process.execPath, [script, '--category', category, '--task', `${caller} の溢れ`, '--status', 'requested'], { timeout: 5000, windowsHide: true, stdio: 'ignore' }); } catch {}
}
