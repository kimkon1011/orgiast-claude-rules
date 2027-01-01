#!/usr/bin/env node
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { resolveRegisterRepoRoot } from './resolve-synced-repo.mjs';
import { isEntry } from './is-entry.mjs';
export function main({ platform = process.platform, exec = execFileSync } = {}) {
  if (platform !== 'win32') return { skipped: true };
  const repo = resolveRegisterRepoRoot({ fallback: path.resolve(import.meta.dirname, '..'), requiredPaths: ['tools/case-limit-resume.mjs', 'tools/register-case-limit-resume.ps1', 'tools/ensure-run-hidden.ps1'] });
  exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(repo, 'tools/register-case-limit-resume.ps1')], { windowsHide: true, timeout: 60000, stdio: 'pipe' });
  return { registered: true };
}
if (isEntry(import.meta.url)) { try { console.log(JSON.stringify(main())); } catch { console.error('case-limit-resume task registration failed'); process.exitCode = 2; } }
