#!/usr/bin/env node
export const GATE_CONTRACT = { "name": "past-session-absence-gate", "remedies": [{ "kind": "repo-file", "ref": "tools/gate-remedies.md", "section": "past-session-absence-gate" }] };
import { isPastLogSearchToolUse } from './lib/user-facing.mjs';
import { turnToolUses } from './past-log-search-gate.mjs';

const PAST_QUESTION = /前に|過去に|もう出て|出ていたっけ|話したっけ|どこかのセッション|以前|したっけ|なかったっけ|セッションにある/;
const ABSENCE = /ありません(?:でした)?|見つかりません(?:でした)?|出ていません|該当なし|無い|ない/;
export const ABSENCE_REASON = '[PAST-SESSION-ABSENCE] 過去の会話が無いと答える前に node tools/past-session-search.mjs <語> で projects・projects-archive・_deleted-backup の全部を検索し、出力の「検索範囲」の件数を回答に書いてください。projects だけの grep では退避済みの会話を見落とします（2026-12-21 実害）。';

export function evaluatePastSessionAbsence({ text = '', humanText = '', transcriptRaw = '' }) {
  if (!PAST_QUESTION.test(humanText) || !ABSENCE.test(text)) return { decision: 'pass' };
  if (/\[PASTSESSION-OK\]\s*\S/.test(text)) return { decision: 'pass', code: 'PASTSESSION-OK' };
  const searched = turnToolUses(transcriptRaw).some(({ name, input }) => {
    if (!isPastLogSearchToolUse(name, input)) return false;
    const command = String(input?.command || '');
    return /past-session-search(?:\.mjs)?/i.test(command) || (/\b(?:grep|rg|Select-String|findstr)\b/i.test(command) && /projects-archive/i.test(command));
  });
  return searched ? { decision: 'pass' } : { decision: 'block', code: 'PAST-SESSION-ABSENCE', reason: ABSENCE_REASON };
}
