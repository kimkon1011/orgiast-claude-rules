export const GATE_CONTRACT = {"name": "tool-stall-park-gate", "remedies": [{"kind": "repo-file", "ref": "tools/gate-remedies.md", "section": "tool-stall-park-gate"}]};

import { detectPark } from './lib/tool-stall-watch.mjs';
import { splitSentences } from './lib/human-ask.mjs';

function proseLines(text) {
  let fence;
  return String(text || '').split(/\r?\n/).map(line => {
    if (/^\s*>/.test(line)) return '';
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = undefined;
      return '';
    }
    if (marker) { fence = marker[1]; return ''; }
    return /\[handoff-audit:[0-9a-f]{16}\]/.test(line) ? '' : line;
  }).join('\n');
}

export function evaluateToolStallPark({ assistantText = '', now = Date.now(), env = process.env } = {}) {
  if (env.TOOL_STALL_PARK_GATE === 'off') return { decision: 'pass' };
  const prose = proseLines(assistantText);
  const routes = [...prose.matchAll(/\[TOOL-STALL-ROUTES:\s*([^\]\r\n]+)\]/g)];
  if (routes.some(match => match[1].split(';').filter(pair => /^[^=;]+=[^=;]+$/.test(pair.trim()) && pair.split('=').every(part => part.trim())).length >= 2)) return { decision: 'pass' };
  const sentences = splitSentences(prose);
  const matched = sentences.find((sentence, i) => detectPark(sentence, sentences[i - 1]));
  if (!matched) return { decision: 'pass' };
  return { decision: new Date(now).getTime() < Date.parse('2026-12-19T21:00:00+09:00') ? 'warn' : 'block', code: 'TOOL-STALL-PARK',
    reason: `道具の停止を人の作業待ちに置いています（${matched}）。エラーの帰属を確かめ、別アカウント・既存セッション・認証の複製・API を試してから、[TOOL-STALL-ROUTES: 経路=結果; …] を書いてください。` };
}
