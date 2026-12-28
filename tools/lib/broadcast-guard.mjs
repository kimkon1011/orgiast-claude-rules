const UNSUBSCRIBE_TEXT = /配信停止|配信解除|購読解除|unsubscribe|opt-out|メルマガ|メールマガジン/i;
export const BROADCAST_TEXT = new RegExp(
  UNSUBSCRIBE_TEXT.source + '|皆さん|皆様|みなさん|みなさま|参加費|お申し込みはこちら|キャンペーン|セール|クーポン|ウェビナー|無料セミナー', 'i');

function isBroadcastSender(sender) {
  const address = String(sender || '').match(/<([^<>]+)>/)?.[1] || sender || '';
  const [local, domain] = address.trim().split('@');
  // Personal free-mail addresses such as x.systems@gmail.com are people, not bulk senders.
  if (!domain || /^(?:gmail|googlemail|yahoo|icloud|outlook|hotmail)\./i.test(domain)) return false;
  return /(?:^|\.)(?:timee\.co\.jp|sharefull\.com)$/i.test(domain) ||
    /(?:^|[._-])(?:noreply|no-reply|donotreply|system|magazine|mailmag|mail-magazine|newsletter|news(?=\b|_)|marketing|mktg|mkto|mk-magazine|seminar|notifications?|expo-info|expo-mailmag)/i.test(local);
}

export function mailBroadcastReason({ automated, labels = [], listUnsubscribe, sender, subject, text, legacy = false }) {
  if (automated !== true) return null;
  if (labels.includes('CATEGORY_PROMOTIONS')) return 'mail-promotions';
  // Old state lacks the header. Require the same positive evidence as for Google Groups.
  if (!legacy && !/groups\.google\.com|googlegroups/i.test(listUnsubscribe)) return 'mail-automated';
  if (isBroadcastSender(sender)) return 'mail-group-broadcast';
  if (/^\s*(?:re|返信|fwd)\s*[:：]/i.test(subject)) return null;
  // Keep intervening text so a separate unsubscribe notice still counts.
  const body = (text || '').replace(
    /(?:To\s+unsubscribe\s+from\s+this\s+group\s+and\s+stop\s+receiving\s+emails\s+from\s+it|このグループから退会し)(?:([^@]{0,160}?)\+unsubscribe@)?/gi,
    '$1');
  if (UNSUBSCRIBE_TEXT.test((subject || '') + '\n' + body) ||
      /(?:臨時|年末年始|夏季|冬季).{0,3}休業|アンケート|ウェビナー|導入事例|資料進呈/.test(subject)) return 'mail-group-broadcast';
  return null;
}

export function lineBroadcastVerdict({ type, mine, received, text }) {
  if (type !== 'single' || mine > 0) return null;
  // The same threshold applies even when the history was truncated.
  return received >= 5 || BROADCAST_TEXT.test(text) ? 'skip' : 'ask';
}
