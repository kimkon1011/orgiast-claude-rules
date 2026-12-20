#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readStdinWithTimeout } from '../lib/hook-stdin.mjs';
import { isEntry } from '../is-entry.mjs';
export const GATE_CONTRACT = {"name":"hooks/rule-write-guard","remedies":[{"kind":"repo-file","ref":"RULES-MASTER.md","section":"ルールの作り方"},{"kind":"command","ref":"node tools/rules-propose.mjs --text-file <file>"}]};
export function guard(event, env = process.env, home = env.ORGIAST_HOME || os.homedir()) {
 const result = runRuleWriteGate(event,{home});
 const output=result.hookSpecificOutput;
 return {block:output?.permissionDecision==='deny',reason:output?.permissionDecisionReason};
}

if (isEntry(import.meta.url)) {
  try {
    const result = guard(JSON.parse(await readStdinWithTimeout()));
    if (result.block) { console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: result.reason } })); console.error(result.reason); process.exitCode = 2; }
  } catch { console.error('rule-write-guard: 入力を確認できません'); process.exitCode = 2; }
}

import { runRuleWriteGate } from '../rules-write-gate.mjs';
