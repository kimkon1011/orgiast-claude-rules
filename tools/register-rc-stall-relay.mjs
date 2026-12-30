#!/usr/bin/env node
import { pcNumber } from './claude-code-recover.mjs';
import { isEntry } from './is-entry.mjs';
import { runRegisterPs1 } from './lib/run-register-ps1.mjs';

export function main({env=process.env,...options}={}) {
  if (pcNumber(env)!=='000') return 0;
  return runRegisterPs1('register-rc-stall-relay.ps1',options);
}

if (isEntry(import.meta.url)) process.exitCode=main();
