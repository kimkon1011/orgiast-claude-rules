import { randomUUID } from 'node:crypto';

export function queue(tx, job) {
  const id = randomUUID();
  tx.put('outbox', id, { ...job, id });
}

export function resolveWait(tx, id, text) {
  const wait = tx.get('waits', id);
  if (!wait) return;
  tx.remove('waits', id);
  if (wait.kind === 'completion') {
    if (wait.ready) queue(tx, { type: 'clearButtons', chatId: wait.chatId, messageId: wait.messageIds.at(-1) });
    return;
  }
  for (const messageId of wait.messageIds) {
    queue(tx, { type: 'edit', chatId: wait.chatId, ticketId: id, messageId, text });
  }
}
