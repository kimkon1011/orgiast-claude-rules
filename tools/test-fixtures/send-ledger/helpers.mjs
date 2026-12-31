import { loadConfig } from '../../send-ledger.mjs';
import { emptyLedger, createEntry, verifyApproval } from '../../lib/send-ledger.mjs';
export const cfg = { ...loadConfig(), mailboxes: ['sender@example.test', 'owner@example.test'], kimSenderIDs: ['@approver:example.test'] };
export const clock = time => `2026-12-15T${time}:00+09:00`;
export function scenario({ time = '07:53', shownAt = '07:25', reply = '送って', body = '架空商事 ご担当者様\n展示日程は12月20日です。\nよろしくお願いいたします。' } = {}) {
  const messages = [
    { id: 'shown', chatID: 'fixture-chat', senderID: '@muse_assistant_fixture', at: clock(shownAt), text: `件名: 展示日程\n【送信文面】宛先: customer@example.test / 経路: mail\n${body}\n【ここまで】` },
    { id: 'approval', chatID: 'fixture-chat', senderID: '@approver:example.test', at: clock(time), text: reply },
  ];
  const input = { channel: 'mail', to: ['customer@example.test'], subject: '展示日程', bodyText: body,
    approval: { chatID: 'fixture-chat', chatTitle: '架空案件', approvalMessageID: 'approval', shownMessageID: 'shown' } };
  const effects = [], snapshots = [], mail = [];
  const deps = {
    listMessages: async chatID => ({ items: messages.filter(m => m.chatID === chatID), hasMore: false }),
    searchGmail: async ({ user }) => ({ user, messages: mail }),
    save: async s => { snapshots.push(structuredClone(s)); },
    readInbox: async () => [], discoverChats: async () => [{ chatID: 'fixture-chat', name: '架空案件' }],
    extract: async () => { throw Error('LLM is mocked and unavailable'); },
    write: async (file, text) => { effects.push({ type: 'write', file, text }); },
    appendOrder: async (pc, text) => { effects.push({ type: 'order', pc, text }); return { orderId: text.match(/指示ID: (.+)/)[1] }; },
    addInbox: async item => { effects.push({ type: 'inbox', ...item }); },
    post: async item => { effects.push({ type: 'post', ...item }); return { ok: true, pendingMessageID: 'notice' }; },
    checkRoute: async () => {}, createDraft: async () => { effects.push({ type: 'draft' }); return { id: 'draft' }; },
    loadDraft: async e => ({ body: e.bodyText, to: e.to, cc: e.cc, from: e.from, subject: e.subject }),
    judge: async () => ({ decision: 'pass' }),
    sendDraft: async e => {
      effects.push({ type: 'send' });
      mail.push({ id: 'sent', at: clock('08:00'), to: e.to, cc: e.cc, subject: e.subject, body: e.bodyText, labels: ['SENT'] });
      return { sentMessageId: 'sent', threadId: 'thread' };
    },
  };
  return { messages, input, deps, effects, snapshots, mail, state: emptyLedger() };
}
export async function approved(s = scenario(), now = clock('08:00')) {
  const result = await verifyApproval(s.input, cfg, s.deps, now);
  const entry = createEntry(s.input, result, cfg, now); s.state.items[entry.id] = entry;
  return { ...s, entry };
}
