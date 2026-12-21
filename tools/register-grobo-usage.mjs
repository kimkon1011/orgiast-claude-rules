#!/usr/bin/env node
import os from 'node:os';
import { isEntry } from './is-entry.mjs';
import { runRegisterPs1 } from './lib/run-register-ps1.mjs';
import { getScheduledTaskInfo } from './lib/scheduled-task.mjs';
export async function main({ hostname = os.hostname(), platform = process.platform, register = runRegisterPs1, getTaskInfo = getScheduledTaskInfo } = {}) {
  if (platform !== 'win32' || !/^(000KIMPC|DESKTOP-2D0R4LI)$/i.test(hostname)) return 0;
  register('register-grobo-usage.ps1', { platform });
  if (!await getTaskInfo('OrgiastGroboUsage')) throw new Error('read-back failed: OrgiastGroboUsage');
  return 0;
}
if (isEntry(import.meta.url)) { try { process.exitCode = await main(); } catch (e) { console.error(e.message); process.exitCode = 2; } }
