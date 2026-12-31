#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { isEntry } from './is-entry.mjs';
import { recover, output } from './claude-code-recover.mjs';
import { history, inbox, stateDir } from './lib/recovery-windows.mjs';

const execute = promisify(execFile);
export async function bootCheck({ home = os.homedir(), now = Date.now(), bootAt = now - os.uptime()*1000,
  inspect = recover, notify = inbox, call = (file,args,timeout) => execute(file,args,{ timeout, windowsHide:true }) } = {}) {
  const result = await inspect({ home, now, boot:true });
  result.afterRecovery = false;
  try {
    const pending = history(home, 'reboot-pending');
    if (pending?.status === 'pending' && pending.pc === result.pc && Date.parse(pending.at) < bootAt) {
      result.afterRecovery = true;
      const apps = (result.apps || []).map(a => a.name + ' ' + a.status + (a.signIn ? '（サインイン未確認）' : ''));
      await notify(call, home, 'boot-check', 'boot-' + pending.pc + pending.at,
        output(result, false) + '\n' + pending.pc + ' 復旧のための再起動のあと。' + apps.join('、'));
      fs.writeFileSync(path.join(stateDir(home),'reboot-pending.json'),
        JSON.stringify({ ...pending, status:'done', doneAt:new Date(now).toISOString(), state:result.state }), { flush:true });
    }
  } catch { result.pendingError = true; }
  const logs = path.join(home,'.claude/logs');
  fs.mkdirSync(logs, { recursive:true });
  const day = new Date(now).toLocaleDateString('sv-SE');
  fs.appendFileSync(path.join(logs,'boot-check-' + day + '.log'), output(result,true) + '\n');
  return result;
}
if (isEntry(import.meta.url)) {
  const result = await bootCheck().catch(() => ({ state:'failed' }));
  console.log(output(result,true));
  if (result.pendingError || result.state === 'failed') process.exitCode = 1;
}
