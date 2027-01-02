#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { isEntry } from './is-entry.mjs';
import { resolveRegisterRepoRoot } from './resolve-synced-repo.mjs';
import { registerHourlyTask } from './lib/scheduled-task.mjs';

export function main(argv = process.argv.slice(2), deps = {}) {
  const dryRun = argv.includes('--dry-run');
  if (!dryRun && process.platform !== 'win32') return;
  const home = deps.home || process.env.USERPROFILE || os.homedir();
  const repo = deps.repo || resolveRegisterRepoRoot({ fallback:path.dirname(import.meta.dirname),
    requiredPaths:['tools/same-route-watch.mjs','tools/run-hidden.vbs','config/same-route-watch.json'] });
  if (!dryRun) {
    fs.mkdirSync(path.join(home,'.claude','tools'), {recursive:true});
    fs.copyFileSync(path.join(repo,'tools','run-hidden.vbs'),path.join(home,'.claude','tools','run-hidden.vbs'));
  }
  return registerHourlyTask('OrgiastSameRouteWatch',path.join(repo,'tools','same-route-watch.mjs'), {
    home, dryRun, intervalMinutes:15, executionTimeLimitMinutes:10, initialDelayMinutes:2, scriptArgs:[], interactive:true,
    description:"同じ経路の再試行を数えて段を上げる見張り（15分ごと）",
  });
}
if (isEntry(import.meta.url)) console.log(JSON.stringify(main()));