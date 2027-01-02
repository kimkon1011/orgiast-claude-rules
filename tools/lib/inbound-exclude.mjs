export const EXCLUSION_CATEGORIES = ['self-sent', 'handled', 'notification', 'sticker-image-empty', 'duplicate-mailbox'];
const EMPTY = /^(?:\s|[（(\[【](?:スタンプ|sticker|画像|image)[）)\]】])*$/i;

export const hasMessageText = item => !EMPTY.test(String(item.text ?? item.body ?? ''));

function matches(patterns, text) {
  return (patterns ?? []).some(pattern => {
    try { return new RegExp(pattern, 'i').test(text); } catch { return false; }
  });
}

export const senderEmail = sender => String(sender ?? '').match(/[^\s<>]+@[^\s<>]+(?=>)/)?.[0]
  ?? String(sender ?? '').trim();

export function recipientCategory(item, config = {}) {
  const recipientEmails = [];
  // Match addresses while skipping quoted display names and comments.
  const tokens = /((?:"(?:\\.|[^"\\])*"|[^\s<>",;:@()]+)@[\p{L}\p{N}.-]+)|"(?:\\.|[^"\\])*"|\([^()]*\)/gu;
  for (const header of [item.to, item.cc]) {
    for (const [, email] of String(header ?? '').matchAll(tokens)) {
      if (email) recipientEmails.push(email);
    }
  }
  if (!recipientEmails.length) return 'unknown';
  const selfPatterns = config.selfSenders ?? ['@orgiast\\.jp$'];
  return recipientEmails.some(email => !matches(selfPatterns, email)) ? 'external' : 'internal';
}

export function isSelfSent(item, config = {}) {
  if (item.kind === 'beeper' || item.chatId) {
    return item.isSender === true || (config.selfBeeperNames ?? []).includes(item.senderName ?? item.sender);
  }
  if (item.labels?.includes('SENT')) return true;
  const sender = senderEmail(item.sender ?? item.from);
  const senderLower = sender.toLowerCase();
  const selfMailboxes = (config.selfMailboxes ?? ['kim@orgiast.jp', 'seisaku-team@orgiast.jp'])
    .map(a => a.toLowerCase());
  if (selfMailboxes.includes(senderLower)) return true;
  return matches(config.selfSenders ?? ['@orgiast\\.jp$'], sender)
    && recipientCategory(item, config) === 'external';
}

export function classifyExclusion(item, ctx = {}) {
  const config = ctx.config ?? {};
  const sender = item.sender ?? item.from ?? '';
  const title = item.title ?? item.subject ?? '';
  const exclude = (category, reason) => ({ exclude: true, category, reason });
  if (isSelfSent(item, config)) {
    const text = String(item.text ?? item.body ?? '');
    // An outbound message acknowledging an error in a submission can itself require follow-up.
    if (/見積|比較表|提出/.test(`${title} ${text}`) && /(?:誤り|間違い|誤記|不備)が(?:ござい|あり)ました/.test(text)) {
      return { exclude: false, category: null, reason: '提出内容の誤りを明記した送信' };
    }
    return exclude('self-sent', '自社の送信');
  }
  if (ctx.laterSelfReply?.(item) === true) return exclude('handled', '同じ会話に後続の自社発言あり');
  const mentions = item.chatId && config.quietGroups?.find(group => group.chatId === item.chatId)?.mentions;
  if (Array.isArray(mentions) && mentions.length) {
    const text = String(item.text ?? item.body ?? '').toLowerCase();
    if (!mentions.some(name => text.includes(name.toLowerCase()))) {
      return exclude('notification', '雑談グループで本人への言及なし');
    }
  }
  if (ctx.isNotification?.(item) || matches(config.noiseSenders, sender) || matches(config.noiseSubjects, title)
    || matches(config.notificationPatterns, [sender, title].join('\n'))) {
    return exclude('notification', '通知の条件に一致');
  }
  if (item.chatId && !hasMessageText(item) && ctx.priorTextDelivered?.(item) === true) {
    return exclude('sticker-image-empty', '直前60秒以内に同じ送信者の本文を配送');
  }
  return { exclude: false, category: null, reason: null };
}
