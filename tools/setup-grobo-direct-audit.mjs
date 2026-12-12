import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { isEntry } from './is-entry.mjs';

const toolsDir = path.dirname(fileURLToPath(import.meta.url));

export function convergeGroboDirectAudit({ platform = process.platform, home = process.env.ORGIAST_HOME || os.homedir(), run = execFileSync } = {}) {
  const result = { description: 'グロボ直接実行監査（毎時:47）', checked: true, repaired: false };
  if (platform !== 'win32') return { ...result, status: 'NOTICE', reason: 'Windows only' };
  try {
    const output = run('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', path.join(toolsDir, 'register-grobo-direct-exec-audit.ps1')
    ], { encoding: 'utf8', windowsHide: true, timeout: 120000 });
    return { ...result, status: 'OK', repaired: /OK:/.test(String(output)) };
  } catch (e) {
    return { ...result, status: 'NG', reason: e.message };
  }
}

if (isEntry(import.meta.url)) {
  const result = convergeGroboDirectAudit();
  console.log(JSON.stringify(result));
  process.exitCode = result.status === 'NG' ? 1 : 0;
}