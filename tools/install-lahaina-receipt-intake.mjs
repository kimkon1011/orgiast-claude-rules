import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { isEntry } from './is-entry.mjs';

export function taskArgs({ nodePath = process.execPath, script = fileURLToPath(new URL('./lahaina-receipt-intake.mjs', import.meta.url)) } = {}) {
  const command = `"${nodePath}" "${path.resolve(script)}" --json`;
  return ['/Create', '/TN', 'OrgiastLahainaReceiptIntake', '/TR', command, '/SC', 'HOURLY', '/F'];
}
export function main({ apply = false, run = spawnSync } = {}) {
  const args = taskArgs();
  if (!apply) return { mode: 'print', command: `schtasks.exe ${args.map(a => /\s|"/.test(a) ? '"' + a.replace(/"/g, '\\"') + '"' : a).join(' ')}`, args };
  const result = run('schtasks.exe', args, { encoding: 'utf8', windowsHide: true });
  if (result.error || result.status !== 0) throw result.error || new Error(result.stderr || `schtasks exited ${result.status}`);
  return { mode: 'apply', stdout: result.stdout };
}
if (isEntry(import.meta.url)) {
  try { console.log(JSON.stringify(main({ apply: process.argv.includes('--apply') }), null, 2)); }
  catch (e) { console.error(e.message); process.exitCode = 1; }
}
