import { tierOf } from './usage.js';
import { business } from './routing.js';
import { record, historyOf } from './history.js';
import { randomUUID } from 'node:crypto';
import { normalizeRow } from './vendor/followup-schema.mjs';
import { prefix, parseDueAt } from './text.js';
import { resolveWait } from './outbox.js';

export const FINAL = '完了報告済み・確認待ち';
export const HUMAN = '人の確認待ち';
const statuses = new Set(['依頼中', '承認待ち', '修正待ち', '見送り', '作業中', '停止中', '確認受領', HUMAN, FINAL]);

export function ticket(tx, id) {
  const row = typeof id === 'string' && id && (tx.get('rows', id) ?? tx.get('internal', id));
  if (!row) throw new Error('依頼票が必要です');
  return row;
}

// 取引は直列化される。同じミリ秒の再更新やサーバー間の時計のずれで
// 発行済みカーソルの手前へ戻らないよう、票と同じ取引で時刻を進める。
export function nextUpdatedAt(tx, time = Date.now()) {
  const last = tx.get('rowClock', 'last') ?? tx.list('rows')
    .reduce((max, row) => Math.max(max, Date.parse(row.updatedAt) || 0), 0);
  const stamp = Math.max(time, last + 1);
  tx.put('rowClock', 'last', stamp);
  return new Date(stamp).toISOString();
}

function save(tx, row) {
  if (!statuses.has(row.status)) throw new Error('許可されていない状態です');
  if (row.incidentId) {
    tx.put('internal',row.id,row);
    return row;
  }
  const normalized = normalizeRow({ ...row, updatedAt: nextUpdatedAt(tx) });
  if (normalized.missingRequired) throw new Error(normalized.missingRequiredLabel);
  for (const key of ['requestSource','lastMessageId','handbackWarning','handbackPhrases','attachments','business','tier','usage','runPc','emergency','emergencyOwner','rulesUsed','sourcesUsed','fromVoice','rulesVersion','rulesWarning','history','caseId','topicName','alternate','followupOf']) {
    if (Object.hasOwn(row,key)) normalized[key] = row[key];
  }
  tx.put('rows', normalized.id, normalized);
  return normalized;
}

function deadline(row, classification, receivedAt) {
  const raw = classification.due;
  const notes = row.note ? [row.note] : [];
  if (raw) {
    row.dueAt = parseDueAt(raw, receivedAt);
    notes.push('期限の原文「' + raw + '」');
    for (const at of classification.otherDeadlines ?? []) notes.push('ほかの期限：' + at);
  }
  if ((classification.needsReview || (raw && !row.dueAt)) && !row.note?.includes('要確認')) notes.push('要確認');
  row.note = notes.join('\n');
  return row;
}

export function createTicket(tx, { text, chatId, classification, receivedAt, caseId, topicName, ownerPc, followupOf }) {
  if (!text?.trim() || !chatId) throw new Error('原文と送信先が必要です');
  const id = randomUUID();
  const requestedAt = receivedAt ?? new Date().toISOString();
  const b = business(classification.business);
  const initial = { business:b.id, ownerPc:ownerPc || b.pc, runPc:null, emergency:null, id, caseId: caseId ?? id, topicName, history: [] };
  if (followupOf) {
    initial.followupOf = followupOf;
    initial.business = classification.business;
  }
  if (Object.hasOwn(classification,'tier')) initial.tier = tierOf(classification.tier);
  record(initial, 'owner', 'request', text, requestedAt);
  return save(tx, deadline({
    ...initial, to: '作業担当', channel: 'telegram', chatId: String(chatId),
    task: text, requestedAt,
    doneWhen: classification.conditions.join('、') || '依頼内容に沿った実物の確認',
    ownerAi: '受付担当', requestKind: 'human', requestedBy: 'オーナー',
    caseName: topicName || classification.title || prefix(text, 40), dueAt: '',
    prereq: classification.purpose,
    status: '依頼中',
  }, classification, receivedAt));
}

export function appendTicket(tx, id, text, classification, receivedAt) {
  const row = ticket(tx, id);
  if (!text?.trim()) throw new Error('追記の原文が必要です');
  record(row, 'owner', 'append', text, receivedAt);
  row.task += '\n\n【追記】\n' + text;
  if (classification.conditions.length) row.doneWhen += '、' + classification.conditions.join('、');
  deadline(row, classification, receivedAt);
  return reopenTicket(tx, row);
}

// アルバムの続きも作業権を更新する。本文のない追記は履歴に増やさない。
export function reopenTicket(tx, row) {
  const { id } = row;
  row.caseName = row.topicName || row.caseName;
  delete row.alternate;
  row.business ??= business().id;
  row.ownerPc ||= business(row.business).pc;
  row.runPc = row.emergency = row.emergencyOwner = null;
  const send = tx.get('waits', id)?.action === 'send';
  resolveWait(tx, id, '【' + row.caseName + '】追記を受け取りました。前の確認'
    + (send ? '（送信の承認）' : '') + 'は取り消し、作り直します');
  tx.remove('decisions', id);
  tx.remove('leases', id);
  return save(tx, { ...row, status: '依頼中', statusReason: '',
    evidence: '', evidenceKind: '', lastJobResult: '', lastOutcomeAt: '' });
}

export function changeStatus(tx, id, status, reason = '') {
  const row = ticket(tx, id);
  if (status === FINAL || status === HUMAN) throw new Error('証拠の確認が必要です');
  if (!row.incidentId) {
    row.history ??= historyOf(row);
    row.caseId ??= id;
  }
  return save(tx, { ...row, status, statusReason: reason });
}
