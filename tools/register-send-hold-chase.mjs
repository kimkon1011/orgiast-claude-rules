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
    requiredPaths:['tools/send-hold-chase.mjs','tools/run-hidden.vbs','config/send-hold.json'] });
  if (!dryRun) {
    fs.mkdirSync(path.join(home,'.claude','tools'), {recursive:true});
    fs.copyFileSync(path.join(repo,'tools','run-hidden.vbs'),path.join(home,'.claude','tools','run-hidden.vbs'));
  }
  return registerHourlyTask('OrgiastSendHoldChase',path.join(repo,'tools','send-hold-chase.mjs'), {
    home, dryRun, intervalMinutes:5, initialDelayMinutes:5, scriptArgs:[], interactive:true,
    description:'REQUESTED-BY 金功勇 2026-12-23「止めるのは良いんだけれど、止まったまま放置ではなく 止めたらその修正を行って 再申請するまでちゃんと追いかけるような仕組みは整っているのかな それもなしに止めるだけだと業務が滞るだけでは」',
  });
}
if (isEntry(import.meta.url)) console.log(JSON.stringify(main()));
