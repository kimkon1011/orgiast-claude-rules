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
    requiredPaths:['tools/outbound-answer-watch.mjs','tools/run-hidden.vbs','config/outbound-answer-watch.json'] });
  if (!dryRun) {
    fs.mkdirSync(path.join(home,'.claude','tools'), {recursive:true});
    fs.copyFileSync(path.join(repo,'tools','run-hidden.vbs'),path.join(home,'.claude','tools','run-hidden.vbs'));
  }
  return registerHourlyTask('OrgiastOutboundAnswerWatch',path.join(repo,'tools','outbound-answer-watch.mjs'), {
    home, dryRun, intervalMinutes:60, executionTimeLimitMinutes:15, initialDelayMinutes:5, scriptArgs:["--run"], interactive:true,
    description:"社外へ依頼した回答の未回収を毎時確認する",
  });
}
if (isEntry(import.meta.url)) console.log(JSON.stringify(main()));
