import path from 'node:path';
import { execFileSync } from 'node:child_process';

export function convergeUsageBeat({
  home,
  toolsDir = import.meta.dirname,
  platform = process.platform,
  ci = process.env.CI === 'true',
  run = execFileSync,
} = {}) {
  const description = 'usage-beat 10分タスク';
  if (platform !== 'win32') return { description, status: 'NOTICE', checked: true, repaired: false, reason: 'Windows以外' };
  if (ci) return { description, status: 'NOTICE', checked: true, repaired: false, reason: 'CIでは登録しない' };
  try {
    run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(toolsDir, 'register-usage-beat.ps1'), '-Ensure'], {
      encoding: 'utf8', timeout: 60_000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ORGIAST_HOME: home },
    });
    return { description, status: 'OK', checked: true, repaired: true };
  } catch (error) {
    return { description, status: 'NG', checked: true, repaired: false, reason: String(error?.message || error).split(/\r?\n/)[0] };
  }
}
