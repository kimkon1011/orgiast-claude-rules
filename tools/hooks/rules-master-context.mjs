#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot, readCommitted } from '../lib/rules-canon.mjs';
try {
  const repo = process.env.ORGIAST_REPO || repoRoot;
  const additionalContext = readCommitted(repo, 'RULES-MASTER.md');
  if (!additionalContext.trim()) throw new Error('empty');
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext } }));
} catch { console.error('RULES-MASTER: origin/main の正本を読み込めません。同期を確認してください。'); process.exitCode = 2; }
