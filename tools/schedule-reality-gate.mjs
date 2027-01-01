export const GATE_CONTRACT = {"name":"schedule-reality-gate","remedies":[{"kind":"repo-file","ref":"tools/gate-remedies.md","section":"schedule-reality-gate"}]};
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { lintScheduleLines, defaultHome, dataDir } from './schedule-autopilot.mjs';
import { latestAssistantText } from './lib/assistant-text.mjs';
import { readStdinWithTimeout } from './lib/hook-stdin.mjs';
import { isEntry } from './is-entry.mjs';

export const REASON = '【予定】に、待つ理由のない自分の作業が入っています。その場でやって結果を書くか、待つ理由（相手の返事・定時タスク・上限の解除・営業日・承認）を `待つ理由:` で書いてください。';
export function evaluate(input, home = defaultHome()) {
  const text = input.last_assistant_message ?? input.assistant_text ?? (input.transcript_path ? latestAssistantText(input.transcript_path) : '');
  if (lintScheduleLines(text).ok) return {};
  const key = createHash('sha256').update(JSON.stringify([input.session_id || input.transcript_path || '', text])).digest('hex');
  const dir = path.join(dataDir(home), 'schedule-reality-gate');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, key + '.json');
  let count = 0;
  try { count = JSON.parse(fs.readFileSync(file, 'utf8')).count || 0; } catch {}
  if (count >= 2) return {};
  fs.writeFileSync(file, JSON.stringify({ count: count + 1 }));
  return { decision: 'block', reason: REASON };
}
if (isEntry(import.meta.url)) {
  try { console.log(JSON.stringify(evaluate(JSON.parse(await readStdinWithTimeout(4000))))); }
  catch { console.log('{}'); }
}
