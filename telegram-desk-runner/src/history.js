import { sensitive } from './text.js';

export const alternateNote = '（別のAIで作業しました）';

function entry(at, who, kind, text) {
  return { at: new Date(at).toISOString(), who, kind, text: sensitive(text) ? '【非表示】' : text };
}

// 旧票は残っている原文と証拠だけを復元する。消去済みの回答は推測しない。
export function historyOf(row) {
  if (row.history) return row.history;
  const events = [entry(row.requestedAt, 'owner', 'request', row.task)];
  if (row.evidence) events.push(entry(row.lastOutcomeAt || row.updatedAt, 'ai', 'answer',
    [row.evidence, row.resultNote].filter(Boolean).join('\n')));
  return events;
}

export function record(row, who, kind, text, at = Date.now()) {
  row.history ??= historyOf(row);
  row.history.push(entry(Math.max(+new Date(at), Date.parse(row.history.at(-1)?.at) || 0), who, kind, text));
}

export function snapshotRow(tx, row) {
  if (row.incidentId) return row;
  const caseId = row.caseId ?? row.id;
  const previous = [];
  for (const other of tx.list('rows')) {
    if (other.id === row.id) break;
    if (other.chatId === row.chatId && (other.caseId ?? other.id) === caseId) previous.push(historyOf(other));
  }
  return { ...row, caseId, history: historyOf(row), caseHistory: previous };
}
