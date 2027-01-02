#!/usr/bin/env node
import os from 'node:os';
import { isEntry } from './is-entry.mjs';
import { resolveFleetLabel } from './lib/fleet-label.mjs';
import { runRegisterPs1 } from './lib/run-register-ps1.mjs';

export function main({ label = resolveFleetLabel(process.env.ORGIAST_HOME || os.homedir()),
  check = false, ...options } = {}) {
  if (check) return label === 'kim-PC' ? 0 : 2;
  if (label !== 'kim-PC') return 0;
  return runRegisterPs1('register-unregistered-requests.ps1', options);
}

if (isEntry(import.meta.url)) {
  try { process.exitCode = main({ check: process.argv.includes('--is-controller') }); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
