import { decodeBase64Url } from '../gmail-attachment.mjs';
import { extractAddresses, isInternal, loadLedger } from '../internal-recipient-gmail-guard.mjs';
import { getLocalGoogleToken } from './drive-auth.mjs';
import { isTransientSourceError } from './gws-proxy.mjs';

export const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1/users/me';
export function decodeMimeSubject(value = '') {
  return value.replace(/(\?=)\s+(?==\?)/gu, '$1').replace(/=\?UTF-8\?B\?([^?]+)\?=/giu, (_match, data) => Buffer.from(data, 'base64').toString('utf8'));
}
export function messageHeaders(message) {
  const values = {};
  for (const header of message?.payload?.headers ?? []) (values[String(header.name).toLowerCase()] ??= []).push(header.value);
  return Object.fromEntries(Object.entries(values).map(([key, parts]) => [key, parts.join(', ')]));
}
export function hasExternalRecipient(headers, ledger = loadLedger()) {
  return extractAddresses({ to: headers.to, cc: headers.cc, bcc: headers.bcc }).some(address => !isInternal(address, ledger));
}
export function attachmentParts(payload) {
  const parts = [];
  const walk = part => {
    if (!part) return;
    const disposition = part.headers?.find(header => String(header.name).toLowerCase() === 'content-disposition')?.value ?? '';
    if (part.filename || /^attachment\b/i.test(disposition) || (part.body?.attachmentId && !/^text\/(plain|html)$/i.test(part.mimeType ?? ''))) parts.push(part);
    for (const child of part.parts ?? []) walk(child);
  };
  walk(payload); return parts;
}
export async function gmailJson(route, options = {}) {
  const { token, fetchImpl, method = 'GET', body } = options;
  const url = `${GMAIL_API}${route}`;
  let response;
  try {
    for (let attempt = 0; ; attempt++) {
      response = await fetchImpl(url, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), signal: options.signal ?? AbortSignal.timeout(25000) });
      if (response.ok) break;
      const responseBody = await response.text();
      const rateLimited = method === 'GET' && (response.status === 429 || response.status === 403 && (/(?:user)?rateLimitExceeded/iu.test(responseBody) || !responseBody.trim() || !/"reason"\s*:/u.test(responseBody)));
      if (rateLimited && attempt < 3) { await (options.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms))))(1000 * 2 ** attempt); continue; }
      throw Object.assign(new Error(`Gmail API ${method} 失敗 (${response.status})`), { status: response.status, responseBody });
    }
  } catch (error) {
    if (method === 'GET' && options.user && options.allowedUsers?.includes(options.user) && options.user !== 'kim@orgiast.jp' && !options.signal?.aborted && isProxyReadFailure(error)) {
      const localToken = await getLocalGoogleToken({ ...(options.localTokenOptions ?? {}), impersonate: options.user, scope: 'https://www.googleapis.com/auth/gmail.readonly', signal: options.signal });
      if (localToken) {
        response = await (options.directFetch ?? globalThis.fetch)(url, { method: 'GET', headers: { Authorization: `Bearer ${localToken}` }, signal: options.signal, redirect: 'error' });
        if (!response.ok) throw Object.assign(new Error(`Gmail API GET 失敗 (${response.status})`), { status: response.status });
      } else throw error;
    } else throw error;
  }
  return response.json();
}
export function isProxyReadFailure(error) {
  return error?.status === 413 || /(?:^|\D)413(?:\D|$)/u.test(error?.message ?? '') || isTransientSourceError(error);
}
export function isPayloadTooLarge(error) {
  return error?.status === 413 || /(?:^|\D)413(?:\D|$)/u.test(error?.message ?? '');
}
export async function fetchAttachments(message, options) {
  const attachments = [];
  for (const part of attachmentParts(message?.payload)) {
    let body = part.body;
    if (body?.attachmentId) {
      const key = JSON.stringify([options.user ?? options.token, body.attachmentId]);
      const unavailableKey = JSON.stringify([options.user ?? '', body.attachmentId, body.size ?? null]);
      const remembered = options.unavailableAttachments?.[unavailableKey];
      if (options.allowTooLarge && remembered?.kind === 'too_large') {
        attachments.push({ name: part.filename || '(名前なし)', mimeType: part.mimeType, uninspected: remembered });
        continue;
      }
      let pending = options.attachmentCache?.get(key);
      if (!pending) {
        pending = gmailJson(`/messages/${encodeURIComponent(message.id)}/attachments/${encodeURIComponent(body.attachmentId)}`, options);
        options.attachmentCache?.set(key, pending);
      }
      try { body = await pending; }
      catch (error) {
        if (!options.allowTooLarge || !isPayloadTooLarge(error)) throw error;
        const uninspected = { kind: 'too_large', attachmentId: body.attachmentId, size: Number(body.size) || 0 };
        options.rememberUnavailable?.(unavailableKey, uninspected);
        attachments.push({ name: part.filename || '(名前なし)', mimeType: part.mimeType, uninspected });
        continue;
      }
    }
    attachments.push({ name: part.filename || '(名前なし)', mimeType: part.mimeType, data: decodeBase64Url(body?.data) });
  }
  return attachments;
}
