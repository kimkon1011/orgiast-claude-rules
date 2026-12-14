#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot, readCommitted } from '../lib/rules-canon.mjs';
try {
  const repo = process.env.ORGIAST_REPO || repoRoot;
  const master = readCommitted(repo, 'RULES-MASTER.md');
  // Inject the core policy, then read relevant source sections on demand.
  const additionalContext = master.length <= 24000 ? master : master.split('## 収録資料の参照')[0] + '\n正本の収録資料は '+path.join(repo,'RULES-MASTER.md')+' と config/rules-source-map.json で該当節を読む。';
  if (!additionalContext.trim()) throw new Error('empty');
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext } }));
} catch { console.error('RULES-MASTER: origin/main の正本を読み込めません。同期を確認してください。'); process.exitCode = 2; }
