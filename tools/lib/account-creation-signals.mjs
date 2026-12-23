import { registrableDomain } from './ai-account-ledger.mjs';
import { plainText } from './plain-text.mjs';
import { redactSecrets, messageTime } from './need-resolver.mjs';

export function urlsInText(text) {
  return [...String(text || '').matchAll(/https?:\/\/[^\s<>"'「」）)]+/gi)].map(m => m[0].replace(/&amp;/g, '&').replace(/[。、,]+$/, ''));
}
export const senderOf = m => m.senderName || m.sender?.name || m.sender?.displayName || m.sender;
const escapeRegex = value => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const negative = /できません|できなかった|できませんでした|失敗|していません|未作成|してください|お願い|予定|すれば|したら|していない|しません|しなかった|\b(?:not|never|failed|please|will|would|if)\b|します[。.!！\s]*$/i;
const separator = String.raw`(?:\s*(?::|：|は|が|を|[→⟶➔])\s*|\s+)`;
const creation = new RegExp(String.raw`アカウント(?:は|を|が|の)?\s*(?:作成|開設|登録)${separator}?(?:できました|しました|完了)|(?:会員|ユーザー)登録${separator}?(?:完了|しました|できました)|サインアップ${separator}?完了|\baccount\s+(?:(?:has been|is|was)\s+)?created\b|\bsigned\s+up\b`, 'i');

export function detectCreationInText(text, config = {}) {
  const body = String(text || '').replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>/gi, '$1 ').replace(/<\/(?:p|li|div)>|<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '');
  const events = [];
  // Browser 行の題名は依頼名であって実行結果ではない。文脈補完は watch 側で行う。
  const browser = /Browser:\s*([^\n]*?)\s*\(完了\)\s*(https?:\/\/[^\s<>]+)/gi;
  const remainder = body.replace(browser, '');
  const urls = [];
  const protectedText = remainder.replace(/https?:\/\/[^\s<>"'「」）)]+/gi, url => { urls.push(url); return `\uE000${urls.length - 1}\uE001`; });
  for (const part of protectedText.split(/[。！!？?]|\.(?=\s|$)|\r?\n/)) {
    const sentence = part.replace(/\uE000(\d+)\uE001/g, (_, index) => urls[Number(index)]).trim();
    const alias = Object.entries(config.serviceAliases || {}).find(([name]) => sentence.toLowerCase().includes(name.toLowerCase()));
    const aliasRegistration = alias && new RegExp(`${escapeRegex(alias[0])}の登録${separator}(?:完了|完了しました|できました)`, 'i').test(sentence);
    if ((!creation.test(sentence) && !aliasRegistration) || negative.test(sentence)) continue;
    const url = urlsInText(sentence)[0];
    const service = alias?.[0] || sentence.match(/([\p{L}\p{N}._-]+)の(?:トライアル)?(?:アカウント|会員登録|ユーザー登録|サインアップ)/u)?.[1] || sentence.match(/(?:account created|signed up)\s+(?:on|for|with)\s+([\w.-]+)/i)?.[1] || null;
    const username = sentence.match(/(?:ユーザー名|ログインID|\bID)\s*[:：]?\s*[「『"']?([A-Za-z0-9][A-Za-z0-9_.@+!#$%&=~-]*)/i)?.[1] || null;
    const signupEmail = sentence.match(/(?:mailto:)?([A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?)+)/i)?.[1] || null;
    const event = { domain: url ? registrableDomain(url) : alias?.[1] || null, service, username, signupEmail, quote: redactSecrets(sentence) };
    const duplicate = events.find(existing => (!existing.domain || !event.domain || existing.domain === event.domain)
      && (!existing.service || !event.service || existing.service.toLowerCase() === event.service.toLowerCase())
      && (!existing.username || !event.username || existing.username === event.username)
      && (!existing.signupEmail || !event.signupEmail || existing.signupEmail === event.signupEmail));
    if (duplicate) {
      duplicate.domain ||= event.domain;
      duplicate.service ||= event.service;
      duplicate.username ||= event.username;
      duplicate.signupEmail ||= event.signupEmail;
      duplicate.quote = redactSecrets(`${duplicate.quote} / ${event.quote}`);
    } else events.push(event);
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
  const general = /welcome to\s+\S|(?:verify|confirm) your (?:email|account|registration)|your account (?:has been|is) (?:created|ready)|login details|アカウント(?:の)?(?:作成|登録|開設)|会員登録|ご登録(?:ありがとう|完了)|初期パスワード/i.test(text);
  const scopedRegistration = /(?:アカウント|ID|会員|ユーザー).{0,6}(?:登録完了|仮登録|本登録)/i.test(text);
  if (!general && !scopedRegistration) return null;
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
