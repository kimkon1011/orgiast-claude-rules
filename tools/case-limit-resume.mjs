#!/usr/bin/env node
import os from 'node:os';
import { sweepCases } from './lib/case-limit-resume.mjs';
try {
  const results = await sweepCases({ home: process.env.ORGIAST_HOME || os.homedir(), dryRun: !process.argv.includes('--apply') || process.argv.includes('--dry-run') });
  console.log(JSON.stringify({ results }, null, 2));
  if (results.some(r => ['blocked', 'launch-failed'].includes(r.action))) process.exitCode = 2;
} catch { console.error('case-limit-resume: inspection failed; no further launches'); process.exitCode = 2; }
