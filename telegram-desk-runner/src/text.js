import { createHash } from 'node:crypto';
export { parseDueAt } from './due.js';

export const telegramText = text => text.replace(/\r/g, '').trim();
export const digest = text => createHash('sha256').update(text).digest('hex');
export function prefix(text, count) {
  const chars = Array.from(text);
  return chars.length > count ? chars.slice(0, count - 1).join('') + '…' : text;
}

export function sensitive(text, { allowPath = false } = {}) {
  const s = text.normalize('NFKC').trim();
  return /パス(?:ワード|コード)|暗証|認証(?:用)?(?:コード|番号)|確認(?:コード|番号)|ワンタイム|ログイン(?:用)?(?:コード|番号)|秘密鍵|トークン|合言葉|password|passcode|passwd|\b(?:pwd|pin|otp|2fa|token|secret|pass|pw|bearer)\b|(?:access|refresh|auth)[_-]?token|(?:verification|login|security|auth)\s*code|api[ _-]?key|BEGIN .*PRIVATE KEY|\b(?:sk-|ghp_|AKIA)[a-z0-9_-]{12,}/i.test(s)
    || /https?:\/\/[^\s/:]+:[^\s/@]+@|\b(?:bot)?\d{6,12}:[A-Za-z0-9_-]{20,}|\beyJ[\w-]+\.[\w-]+\.[\w-]+/i.test(s)
    || /^(?:\d[\s-]?){4,8}$/.test(s)
    || /(?:コード|認証|番号|code)\s*(?:は|[:=])?\s*\d{4,8}(?!\d)|\d{4,8}\s*(?:が|は)?(?:コード|認証番号)/i.test(s)
    || (!/^https?:\/\//i.test(s) && !(allowPath && /^(?:[a-z]:[\\/]|[./~]*\/|\\\\)/i.test(s))
      && /^(?=.*[a-z])(?=.*\d)(?=.*[^a-z0-9])[\x21-\x7e]{8,128}$/i.test(s));
}

// 作業員の補足にだけ適用する。URL 内のパスや識別子はローカル情報と区別する。
export function visible(text, fallback = '受付の発言をご確認ください') {
  if (sensitive(text)) return fallback;
  return text.split('\n').map(line => {
    const plain = line.replace(/https?:\/\/[^\s]+/gi, '');
    return /(?:^|[\s(「])(?:~|\/(?=\S)|\.\.?[\\/]|\\\\)|[a-z]:[\\/]|file:\/\/|\b(?:[a-f0-9]{8}-[a-f0-9]{4}-|[a-f0-9]{16,}\b|T-\d+\b|\w+_ID\b)|^\s*(?:at\s|\w*Error:|Traceback)|内部フック/i.test(plain)
      ? fallback : line;
  }).join('\n');
}
