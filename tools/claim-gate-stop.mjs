#!/usr/bin/env node
export const GATE_CONTRACT = {"name":"claim-gate-stop","remedies":[{"kind":"repo-file","ref":"tools/lib/claim-gate.mjs"},{"kind":"repo-file","ref":"config/claim-gate.json"}]};
import { readStdin } from './transcript-tail.mjs';
import { readTranscriptContext } from './lib/assistant-text.mjs';
import { withStopRetryInstruction } from './lib/stop-retry-message.mjs';
import { evaluateClaim, buildClaimNotice } from './lib/claim-gate.mjs';
import { isEntry } from './is-entry.mjs';

export function checkStop(input, options = {}) {
  if (input.stop_hook_active) return null;
  const text = typeof input.last_assistant_message === 'string' ? input.last_assistant_message
    : readTranscriptContext(input.transcript_path).assistantText;
  return evaluateClaim(text, options);
}

export async function main() {
  try {
    const raw = await readStdin();
    if (!raw.trim()) return;
    const result = checkStop(JSON.parse(raw));
    if (result?.decision === 'BLOCK') {
      console.error(withStopRetryInstruction(buildClaimNotice(result)));
      process.exitCode = 2;
    }
  } catch { /* 既存Stop同様、入力・同期途中の障害で終了を無限に止めない。 */ }
}

if (isEntry(import.meta.url)) await main();
