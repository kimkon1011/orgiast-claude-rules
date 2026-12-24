export const GATE_CONTRACT = {"name": "user-task-delegation-stop-gate", "remedies": [{"kind": "repo-file", "ref": "tools/gate-remedies.md", "section": "user-task-delegation-stop-gate"}]};

import { checkUserTaskDelegation } from './lib/user-task-delegation-gate.mjs';

const DRAFT_MARKER = /(?:下書き|文面|送信案|返信案|以下(?:の内容)?(?:で|を)?送|【送信文】)/;
const RECIPIENT_LINE = /^\s*(?:宛\s*[:：].+|\S.{0,80}様)\s*$/;
const STOP_HEADING = /^\s*(?:#{1,6}\s+|【)(?:報告|結果|検証|次に|この後|このセッション|注記|補足)/;

function looksLikeDraft(text) {
  return String(text || '').split(/\r?\n/).some(line => DRAFT_MARKER.test(line) || RECIPIENT_LINE.test(line));
}

function pushUnique(chunks, value) {
  const text = String(value || '').trim();
  if (text && !chunks.includes(text)) chunks.push(text);
}

/** assistant text から、相手へ送る下書きと読める箇所だけを抽出する。 */
export function extractDrafts(text) {
  const source = String(text || '');
  const chunks = [];

  for (const match of source.matchAll(/```[^\n]*\n([\s\S]*?)```|~~~[^\n]*\n([\s\S]*?)~~~/g)) {
    const fenced = match[1] ?? match[2];
    if (looksLikeDraft(fenced)) pushUnique(chunks, fenced);
  }
  const quoted = source.split(/\r?\n/).filter(line => /^\s*>/.test(line));
  if (quoted.length) {
    const quote = quoted.map(line => line.replace(/^\s*>\s?/, '')).join('\n');
    if (looksLikeDraft(quote)) pushUnique(chunks, quote);
  }

  const lines = source.split(/\r?\n/);
  for (let index = 0; index < lines.length; index++) {
    const marker = DRAFT_MARKER.test(lines[index]);
    const recipient = RECIPIENT_LINE.test(lines[index]);
    if (!marker && !recipient) continue;
    const block = [];
    if (recipient) block.push(lines[index]);
    for (let cursor = index + 1; cursor < lines.length; cursor++) {
      const line = lines[cursor];
      if (block.length && STOP_HEADING.test(line)) break;
      if (block.length && !line.trim() && cursor + 1 < lines.length && STOP_HEADING.test(lines[cursor + 1])) break;
      block.push(line);
    }
    pushUnique(chunks, block.join('\n'));
  }
  return chunks;
}

export function judge(text) {
  if (process.env.ORGIAST_USER_TASK_GATE === '0') return { triggered: false, missing: [] };
  const findings = extractDrafts(text).flatMap(draft => checkUserTaskDelegation({ draft }).findings);
  return { triggered: findings.length > 0, missing: findings };
}

export function formatReason(missing) {
  const details = (missing || []).map(finding => `${finding.code}: ${finding.sentence}`).join('・');
  return `[USER-TASK-DELEGATION] ${details ? `${details}。` : ''}`
    + 'ユーザーから受けた依頼は AI が実行する（kim 2026-12-13 / 指示ID 20261213-0630-018-tegus-delegate-recurrence）。\n'
    + '購入・手配・支払い・予約・調査は相手に頼まず AI が自分で行い、結果だけ伝える文面に直すこと。\n'
    + '人にしかできないこと（現物の状態確認・現地作業・本人確認）だけ [HUMAN-ONLY: 理由] を付ける。';
}
