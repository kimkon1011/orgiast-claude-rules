import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

export function scriptName(command) {
  return String(command || '').match(/(?:^|[\\/\s"'])([^\\/\s"']+\.mjs)(?=$|[\s"'\0])/i)?.[1] || '';
}

export function parentCommand({ platform = process.platform, ppid = process.ppid, exec = execFileSync, read = fs.readFileSync } = {}) {
  try {
    if (platform === 'win32') return exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-CimInstance Win32_Process -Filter "ProcessId = ${Number(ppid)}").CommandLine`], { encoding: 'utf8', timeout: 1500, killSignal: 'SIGKILL', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    return read(`/proc/${Number(ppid)}/cmdline`, 'utf8').replaceAll('\0', ' ');
  } catch { return ''; }
}

const clean = value => String(value ?? '').trim();
const basename = value => clean(value).split(/[\\/]/).filter(Boolean).at(-1) || '';
const script = value => basename(value).replace(/\.mjs$/i, '');

export function usageOrigin({ env = process.env, callerScript, cwd = process.cwd(), getParent = parentCommand, warn = console.error } = {}) {
  const job = clean(env.ORGIAST_JOB);
  const order = clean(env.ORDER_ID);
  const via = env.ORDER_VIA_HOOK === '1' ? 'hook' : '';
  const sessionId = clean(env.CLAUDE_CODE_SESSION_ID || env.CLAUDE_SESSION_ID);
  const folder = basename(cwd);
  const caller = script(callerScript || env.ORGIAST_CALLER);
  let parent = '';
  if (!job && !order && !via && !caller) {
    try { parent = script(scriptName(getParent())); } catch {}
  }

  const candidates = [
    [job, 'job'],
    [order, 'order'],
    [via, 'hook'],
    [caller, 'caller'],
    [parent, 'parent'],
    [clean(env.ORGIAST_SCHEDULED_TASK), 'scheduled-task'],
    [folder && `cwd:${folder}`, 'cwd'],
    [(env.CLAUDECODE || sessionId) && `claude-session:${sessionId.slice(0, 8) || 'unknown'}`, 'claude-session'],
  ];
  const [origin, originSource] = candidates.find(([value]) => value) || ['unknown', 'none'];
  if (originSource === 'none') warn('[usage-origin] 呼び出し元を特定できません');
  return {
    job: job || order || (origin === 'unknown' ? '' : `bg:${origin}`),
    ...(order && { order }),
    ...(via && { via }),
    origin,
    originSource,
  };
}
