import { registrableDomain } from './ai-account-ledger.mjs';
import { plainText } from './plain-text.mjs';
import { redactSecrets, messageTime } from './need-resolver.mjs';

export function urlsInText(text) {
  return [...String(text || '').matchAll(/https?:\/\/[^\s<>"'「」）)]+/gi)].map(m => m[0].replace(/&amp;/g, '&').replace(/[。、,]+$/, ''));
}
export const senderOf = m => m.senderName || m.sender?.name || m.sender?.displayName || m.sender;
const negative = /できません|できなかった|できませんでした|失敗|していません|未作成|してください|お願い|予定|すれば|したら|していない|しません|しなかった|\b(?:not|never|failed|please|will|would|if)\b|します[。.!！\s]*$/i;
const creation = /アカウント(?:は|を|が|の)?\s*(?:作成|開設|登録)(?:が|は|を)?\s*(?:できました|しました|完了)|(?:会員|ユーザー)登録(?:が|は|を)?\s*(?:完了|しました|できました)|サインアップ(?:が|は)?\s*完了|\baccount\s+(?:(?:has been|is|was)\s+)?created\b|\bsigned\s+up\b/i;

export function detectCreationInText(text, config = {}) {
  const body = String(text || '').replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>/gi, '$1 ').replace(/<\/(?:p|li|div)>|<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '');
  const events = [];
  // Browser の汎用完了は本文の肯定文と混ぜず、文脈だけで補強する。
  const browser = /Browser:\s*([^\n]*?)\s*\(完了\)\s*(https?:\/\/[^\s<>]+)/gi;
  const remainder = body.replace(browser, (all, title, url) => {
    if (/アカウント作成|アカウント登録|会員登録|新規登録|sign ?up|register/i.test(title) && !negative.test(title)) events.push({ domain: registrableDomain(url), service: null, username: null, quote: redactSecrets(plainText(all)) });
    return '';
  });
  const urls = [];
  const protectedText = remainder.replace(/https?:\/\/[^\s<>"'「」）)]+/gi, url => { urls.push(url); return `\uE000${urls.length - 1}\uE001`; });
  for (const part of protectedText.split(/[。！!？?]|\.(?=\s|$)|\r?\n/)) {
    const sentence = part.replace(/\uE000(\d+)\uE001/g, (_, index) => urls[Number(index)]).trim();
    if (!creation.test(sentence) || negative.test(sentence)) continue;
    const alias = Object.entries(config.serviceAliases || {}).find(([name]) => sentence.toLowerCase().includes(name.toLowerCase()));
    const url = urlsInText(sentence)[0];
    const service = alias?.[0] || sentence.match(/([\p{L}\p{N}._-]+)の(?:トライアル)?(?:アカウント|会員登録|ユーザー登録|サインアップ)/u)?.[1] || sentence.match(/(?:account created|signed up)\s+(?:on|for|with)\s+([\w.-]+)/i)?.[1] || null;
    const username = sentence.match(/(?:ユーザー名|ログインID|\bID)\s*[:：]?\s*[「『"']?([A-Za-z0-9][A-Za-z0-9_.@+!#$%&=~-]*)/i)?.[1] || null;
    events.push({ domain: url ? registrableDomain(url) : alias?.[1] || null, service, username, quote: redactSecrets(sentence) });
  }
  return events;
}

export function mergeWithRecentContext(events, recentMessages) {
  return events.map(event => {
    if (event.domain) return event;
    const sender = senderOf(event), time = messageTime(event);
    if (!sender || !Number.isFinite(time)) return event;
    const nearby = recentMessages.filter(m => senderOf(m) === sender && Math.abs(messageTime(m) - time) <= 10 * 60_000)
      .sort((a, b) => Math.abs(messageTime(a) - time) - Math.abs(messageTime(b) - time));
    const url = nearby.flatMap(m => urlsInText(m.text)).find(u => !/agent\.meta\.ai|mail\.google\.com/.test(u));
    return url ? { ...event, domain: registrableDomain(url) } : event;
  });
}

export function detectCreationInMail({ from, subject }) {
  const text = String(subject || '');
  if (/sale|offer|newsletter|セール|キャンペーン/i.test(text)) return null;
  if (!/welcome to\s+\S|(?:verify|confirm) your (?:email|account|registration)|your account (?:has been|is) (?:created|ready)|login details|アカウント(?:の)?(?:作成|登録|開設)|会員登録|ご登録(?:ありがとう|完了)|登録完了|仮登録|本登録|初期パスワード/i.test(text)) return null;
  const host = String(from || '').match(/[^\s<>@]+@([A-Za-z0-9.-]+)/)?.[1];
  return host ? { domain: registrableDomain(host), subject: redactSecrets(text) } : null;
}

export function detectCreationInToolUses(toolUses = []) {
  return toolUses.flatMap(tool => {
    if (!/chrome|browser|playwright|computer/i.test(tool.name || '')) return [];
    return ['url', 'URL', 'text'].flatMap(key => urlsInText(tool.input?.[key])).filter(url => /sign-?up|register|registration|create[-_]?account|join|trial|onboarding|新規登録|会員登録/i.test(url))
      .flatMap(url => {
        try { const u = new URL(url); return [{ domain: registrableDomain(url), url: `${u.origin}${u.pathname}`, signal: 'signup-url' }]; }
        catch { return []; }
      });
  });
}
