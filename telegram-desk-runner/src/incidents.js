import { queue } from './outbox.js';

const day = 86_400_000;
const jst = time => new Date(time + 9 * 3600_000).toISOString();
const dateKey = time => jst(time).slice(0,10).replaceAll('-', '');
const normalize = s => s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu, '');
export const incidentQuestion = text => /^(?:事故|再発防止)(?:は|の)?(?:どうなって(?:る|いる|いますか)|状況|進捗)(?:は|を教えて)?[？?。！!]*$/.test(text.trim());

export function recordIncident(tx, row, type, words, time, { notify = true } = {}) {
  if (row.incidentId) return;
  const all = tx.list('incidents');
  const previous = all.find(i => i.ticketId === row.id && i.type === type);
  const event = { at: new Date(time).toISOString(), words, rulesUsed: row.rulesUsed ?? [], version: row.rulesVersion ?? '' };
  if (previous) {
    previous.count++;
    previous.events.push(event);
    tx.put('incidents', previous.id, previous);
    const job = tx.get('internal',previous.id);
    if (job) tx.put('internal',job.id,{ ...job, incident:previous });
    return previous;
  }
  const prefix = 'TD-' + dateKey(time) + '-';
  const id = prefix + String(1 + all.filter(i => i.id.startsWith(prefix)).length).padStart(3,'0');
  const incident = { id, ticketId: row.id, chatId: row.chatId, type, ...event, count: 1, events: [event],
    status: '記録', history:['記録'], dueAt: new Date(time + day).toISOString() };
  tx.put('incidents', id, incident);
  tx.put('internal', id, { id, incidentId: id, status: '依頼中', requestedAt: event.at, dueAt: incident.dueAt,
    caseName: '再発防止：' + type, task: '再発防止：' + type + '\n' + row.task, incident });
  if (notify) queue(tx, { type: 'message', ticketId: row.id, chatId: row.chatId, card: { text: '再発防止を始めました', silent: true } });
  return incident;
}

export function detectRequest(tx, row, text, reception, fresh, time) {
  if (reception && /事故|再発防止/.test(text)) recordIncident(tx,row,'事故報告',text,time);
  const duplicate = fresh && tx.list('rows').some(other => {
    const elapsed = Date.parse(row.requestedAt) - Date.parse(other.requestedAt);
    return other.id !== row.id && other.chatId === row.chatId && elapsed >= 0 && elapsed <= 7 * day
      && normalize(row.caseName) === normalize(other.caseName)
      && normalize(text) === normalize(other.task.split('\n\n【追記】\n')[0]);
  });
  if (duplicate || /もう一度|2回目|さっきも/.test(text.normalize('NFKC'))) recordIncident(tx,row,'重複依頼',text,time);
}

const oldest = (a,b) => a.at.localeCompare(b.at);
export function incidentSummary(tx, chatId, now) {
  const recent = tx.list('incidents').filter(i => i.chatId === chatId).map(i => ({
    ...i, hits: i.events.filter(e => Date.parse(e.at) >= now - 30 * day).length,
  })).filter(i => i.hits);
  const open = recent.filter(i => i.status !== '反映済み').sort(oldest);
  const repeats = recent.reduce((sum,i) => sum+i.hits,0) - new Set(recent.map(i => i.type)).size;
  return ['直近30日：' + recent.length + '件、反映済み：' + (recent.length-open.length) + '件、同じ種類の再発：' + repeats + '件',
    '残り：' + open.length + '件', ...open.slice(0,3).map(i => [i.id,i.type,i.status].join(' '))].join('\n');
}

export function morning(tx, now, threadId) {
  if (+jst(now).slice(11,13) < 8 || tx.get('daily','sent') === dateKey(now)) return false;
  const due = tx.list('incidents').filter(i => i.status !== '反映済み' && Date.parse(i.dueAt) <= now).sort(oldest);
  if (!due.length) return false;
  const first = due[0];
  queue(tx, { type: 'message', chatId: first.chatId, threadId, card: {
    text: '再発防止が残っています：' + due.length + '件（最も古いもの：' + first.id + ' ' + first.type + '）' } });
  tx.put('daily','sent',dateKey(now));
  return true;
}
