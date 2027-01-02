// A routing marker, never a Google credential. Google tokens stay on memoryserve.
import fs from 'node:fs';
import os from 'node:os';
import { keyserveSecret, requireKeyservePcId, keyserveAuthHeaders, keyservePcId } from '../keyserve-auth.mjs';

export const GWS_USER = 'seisaku-team@orgiast.jp';
export const GWS_MARKER = 'orgiast-server-side-gws';
export const GWS_KIM_MARKER = 'orgiast-server-side-gws-kim';
export const GWS_SA_SELF_MARKER = 'orgiast-server-side-gws-sa-self';
export const GWS_CR_MARKER = 'orgiast-server-side-gws-cr';
const GMAIL_READONLY = 'https://www.googleapis.com/auth/gmail.readonly';
// kim@・cr@ の Gmail 読み取り（送信前の整合性チェック用）を使える PC。サーバー側 MAIL_READ_PCS と同じ値にする。
export const MAIL_READ_PCS = ['DELL'];
export function proxyCredential({ keyPath, impersonate, scope, pcId }) {
  if (keyPath && fs.existsSync(keyPath)) return null;
  if (impersonate === 'sa-self') {
    if (!String(scope).split(/\s+/).every(s => /^https:\/\/www\.googleapis\.com\/auth\/(drive|spreadsheets)$/.test(s))) throw Error('GWS proxy: sa-self only allowed for drive/spreadsheets');
    return GWS_SA_SELF_MARKER;
  }
  if (![GWS_USER,'kim@orgiast.jp','cr@orgiast.jp'].includes(impersonate)) throw Error('GWS proxy: unsupported subject');
  if (!String(scope).split(/\s+/).every(s => /^https:\/\/www\.googleapis\.com\/auth\/(drive|spreadsheets|calendar\.readonly|gmail\.(readonly|compose|modify|send))$/.test(s))) throw Error('GWS proxy: unsupported scope');
  // kim@ はカレンダー読み取りと、送信前の整合性チェック用の Gmail 読み取りだけ。cr@ は Gmail 読み取りだけ。
  // Gmail 読み取りはサーバー側で許可された PC（2026-12-08 時点は作業用014。keyserve の PC 名は DELL）からしか通らない。
  const mailReadPc = MAIL_READ_PCS.includes(pcId ?? keyservePcId(process.env.ORGIAST_HOME || os.homedir()));
  if (impersonate === 'kim@orgiast.jp' && !(scope === 'https://www.googleapis.com/auth/calendar.readonly' || (scope === GMAIL_READONLY && mailReadPc))) throw Error('GWS proxy: kim is calendar-only');
  if (impersonate === 'cr@orgiast.jp' && !(scope === GMAIL_READONLY && mailReadPc)) throw Error('GWS proxy: unsupported subject');
  return impersonate === 'kim@orgiast.jp' ? GWS_KIM_MARKER : impersonate === 'cr@orgiast.jp' ? GWS_CR_MARKER : GWS_MARKER;
}
// 一時的障害（プロキシ5xx・ネットワークエラー・タイムアウト）は 1分→3分→10分 の
// 間隔で計4回まで再試行する（2026-11-13 06:30 の HTTP 500 で朝の報告が消えた対策）。
export const RETRY_DELAYS = [60000, 180000, 600000];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export function isTransientSourceError(error) {
  if (error?.status >= 500 && error.status < 600) return true;
  if (['TimeoutError', 'AbortError'].includes(error?.name)) return true;
  if (/^(?:ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|UND_ERR_.*)$/.test(error?.code || '')) return true;
  if (/(?:HTTP|API) 5\d\d\b|fetch failed|network|socket hang up/i.test(error?.message || '')) return true;
  return error?.cause ? isTransientSourceError(error.cause) : false;
}

// Retry a read-only source, not individual shared requests (which also send mail/LINE).
// Calling the source again creates fresh per-request timeout signals.
export async function retrySource(read, { sleepImpl = sleep, onRetry = () => {} } = {}) {
  for (let attempt = 0; ; attempt++) {
    try { return await read(); }
    catch (error) {
      if (!isTransientSourceError(error) || attempt >= RETRY_DELAYS.length) throw error;
      onRetry(error, attempt + 2, RETRY_DELAYS[attempt]);
      await sleepImpl(RETRY_DELAYS[attempt]);
    }
  }
}

export async function channelRequest(route, { query, body, home = process.env.ORGIAST_HOME || os.homedir(), env = process.env, fetchImpl = globalThis.fetch, signal } = {}) {
  const secret = keyserveSecret(home, env);
  if (!secret) throw Error('GWS/LINE: keyserve enrollment credential missing');
  const base = env.ORGIAST_CHANNEL_BASE_URL || 'https://orgiast-memoryserve.vercel.app';
  const url = new URL(`/api/${route}`, base);
  if (url.protocol !== 'https:') throw Error('channel API requires HTTPS');
  for (const [key, value] of Object.entries(query || {})) url.searchParams.set(key, value);
  const response = await fetchImpl(url.href, { method: body === undefined ? 'GET' : 'POST', redirect: 'error',
    signal: signal || AbortSignal.timeout(30000),
    headers: { ...keyserveAuthHeaders(secret, Date.now(), requireKeyservePcId(home, env)), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  if (!response.ok) {
    const responseBody = await response.text();
    const requestId = response.headers.get('x-vercel-id') || response.headers.get('x-request-id') || '';
    throw Object.assign(
      Error(`channel ${route}: HTTP ${response.status}${responseBody ? ` ${responseBody}` : ''}${requestId ? ` (request-id: ${requestId})` : ''}`),
      { status: response.status, responseBody, requestId },
    );
  }
  return response.json();
}
export function googleRoute(raw, marker = GWS_MARKER) {
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash) throw Error('invalid Google URL');
  if (url.hostname === 'gmail.googleapis.com') return { service: marker === GWS_KIM_MARKER ? 'gmail-kim' : marker === GWS_CR_MARKER ? 'gmail-cr' : 'gmail', path: url.pathname + url.search };
  if (url.hostname === 'www.googleapis.com' && /^\/(?:upload\/)?drive\//.test(url.pathname)) return { service: 'drive', path: url.pathname + url.search };
  if (url.hostname === 'sheets.googleapis.com') return { service: 'sheets', path: url.pathname + url.search };
  if (url.hostname === 'www.googleapis.com' && url.pathname.startsWith('/calendar/v3/')) return { service: marker === GWS_KIM_MARKER ? 'calendar-kim' : 'calendar', path: url.pathname + url.search };
  throw Error('GWS proxy: unsupported Google endpoint');
}
export async function gwsFetch(url, options = {}, dependencies = {}) {
  options = { ...options, signal: options.signal || AbortSignal.timeout(Number(process.env.DEADLINE_FETCH_TIMEOUT_MS) || 60_000) };
  const headers = new Headers(options.headers);
  const marker = headers.get('authorization')?.replace(/^Bearer /,'');
  if (![GWS_MARKER,GWS_KIM_MARKER,GWS_CR_MARKER,GWS_SA_SELF_MARKER].includes(marker)) return (dependencies.fetchImpl || globalThis.fetch)(url, options);
  const route = googleRoute(url, marker), method = options.method || 'GET';
  const extra = marker === GWS_SA_SELF_MARKER ? { principal: 'sa-self' } : {};
  // Pass Range header as query parameter for chunked reads through proxy
  const rangeHeader = method === 'GET' ? headers.get('range') : null;
  if (rangeHeader) extra.range = rangeHeader;
  if (headers.has('content-range')) extra.contentRange = headers.get('content-range');
  const request = dependencies.request || channelRequest;
  const result = await request('gws', { ...dependencies, signal: options.signal,
    ...(method === 'GET' ? { query: { ...route, ...extra } } : { body: { ...route, ...extra, method,
      contentType: headers.get('content-type') || '', body: Buffer.from(options.body || '').toString('base64'),
      dryRun: headers.get('x-orgiast-dry-run') === 'true' } }) });
  if (!Number.isInteger(result.status) || typeof result.body !== 'string') throw Error('GWS proxy: invalid response');
  const responseHeaders = new Headers();
  for (const [name, value] of Object.entries(result.headers ?? {})) {
    if (typeof value === 'string') responseHeaders.set(name, value);
  }
  responseHeaders.set('Content-Type', result.contentType || 'application/json');
  return new Response([204, 304].includes(result.status) ? null : Buffer.from(result.body, 'base64'),
    { status: result.status, headers: responseHeaders });
}
