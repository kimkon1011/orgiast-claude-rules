import path from 'node:path';
import { execFileSync } from 'node:child_process';

export function convergeTelegramDeskRunner({
  home, toolsDir = import.meta.dirname, platform = process.platform,
  ci = process.env.CI === 'true', dryRun = false, run = execFileSync,
} = {}) {
  const base = { description: 'Telegram窓口 作業役の5分タスク', checked: true, repaired: false };
  const notice = reason => ({ ...base, status: 'NOTICE', reason });
  if (platform !== 'win32') return notice('Windows以外');
  if (ci || dryRun) return notice(ci ? 'CIでは登録しない' : 'dry-run');
  try {
    const output = run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', path.join(toolsDir, 'register-telegram-desk-runner.ps1'), '-Ensure'], {
      encoding: 'utf8', timeout: 60_000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ORGIAST_HOME: home },
    });
    if (/^excluded:/m.test(output)) return notice('対象外');
    return { ...base, status: 'OK', repaired: /^registered:/m.test(output) };
  } catch (error) {
    return { ...base, status: 'NG', reason: String(error.message || error).split(/\r?\n/)[0] };
  }
}
