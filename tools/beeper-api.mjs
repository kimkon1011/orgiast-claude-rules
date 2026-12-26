import { encodeSendHeaders } from './lib/beeper-headers.mjs';
import { isInternalBeeperChat } from './lib/internal-senders.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { assertExternalLinks } from './share-before-send-gate.mjs';
import { assertPreSendPass } from './lib/pre-send-marker.mjs';
import { checkSendApproval, consumeApproval, consumedFile } from './lib/send-approval-gate.mjs';
import { fetchDeskApprovals } from './lib/desk-approvals.mjs';

const connectionCodes = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT']);
function failedToConnect(error) {
  const cause = error.cause ?? error;
  return connectionCodes.has(cause.code) || (cause.code === 'ETIMEDOUT' && cause.syscall === 'connect');
}

export class BeeperApiError extends Error {
  constructor(message, code, status) {
    super(message);
    this.name = 'BeeperApiError';
    this.code = code;
    this.status = status;
  }
}

/**
 * Resolves the Beeper access token from environment or SQLite database.
 * NEVER logs, prints, or includes the token in exceptions.
 */
export function getBeeperToken({ env = process.env, appData = process.env.APPDATA } = {}) {
  if (env.BEEPER_ACCESS_TOKEN) {
    return env.BEEPER_ACCESS_TOKEN;
  }
  try {
    const baseDir = appData || path.join(os.homedir(), 'AppData', 'Roaming');
    const dbPath = path.join(baseDir, 'BeeperTexts', 'account.db');
    if (!fs.existsSync(dbPath)) {
      return null;
    }
    const db = new DatabaseSync(dbPath, { readOnly: true });
    const row = db.prepare('SELECT access_token FROM account LIMIT 1').get();
    db.close();
    return row?.access_token || null;
  } catch {
    return null;
  }
}

/**
 * 000 の Beeper 中継（tools/beeper-gateway.mjs）の設定を読む。
 * ~/.claude/secrets/beeper-gateway.json = { "base": "http://000KimPC:23380", "hosts": [...], "token": "..." }
 * NEVER logs, prints, or includes the token in exceptions.
 */
export function getGatewayConfig({ env = process.env, home = env.ORGIAST_HOME || (env === process.env ? os.homedir() : null) } = {}) {
  if (env.BEEPER_GATEWAY_DISABLE === '1') return null;
  // テスト等で env を差し替えたときは、明示した設定パス／ORGIAST_HOME 以外を読まない
  if (!env.BEEPER_GATEWAY_CONFIG && !home) return null;
  const p = env.BEEPER_GATEWAY_CONFIG || path.join(home, '.claude', 'secrets', 'beeper-gateway.json');
  try {
    const c = JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
    if (c && typeof c.base === 'string' && typeof c.token === 'string' && c.token) {
      const hosts = Array.isArray(c.hosts) ? c.hosts.filter(value => typeof value === 'string' && /^https?:\/\//i.test(value)) : [];
      return { ...c, base: c.base, hosts, token: c.token, configPath: p };
    }
  } catch { /* 設定なし */ }
  return null;
}

/**
 * 接続先を決める。Beeper 本体は 000 だけに置く（2026-11-17 kim 決定）。
 * 優先順: BEEPER_API_BASE 明示 → 000 の中継設定（beeper-gateway.json）→ このPCの Beeper（000 自身）。
 * BEEPER_PREFER_LOCAL=1 のときだけ、中継設定があってもローカルを先に使う。
 * 戻り値の token は呼び出し側で表示しないこと。
 */
export function resolveBeeperTarget({ env = process.env, appData = process.env.APPDATA } = {}) {
  const local = 'http://localhost:23373';
  if (env.BEEPER_API_BASE) return { via: 'env', baseUrl: env.BEEPER_API_BASE, token: getBeeperToken({ env, appData }) };
  const gw = getGatewayConfig({ env });
  if (gw && env.BEEPER_PREFER_LOCAL !== '1') return { via: 'gateway', baseUrl: gw.base, token: gw.token, hosts: gw.hosts, configPath: gw.configPath };
  const token = getBeeperToken({ env, appData });
  if (token) return { via: 'local', baseUrl: local, token };
  if (gw) return { via: 'gateway', baseUrl: gw.base, token: gw.token, hosts: gw.hosts, configPath: gw.configPath };
  return { via: 'none', baseUrl: local, token: null };
}

/**
 * Makes an HTTP request to the Beeper Desktop API.
 */
export async function beeperFetch(endpoint, { method = 'GET', body, query, headers: extraHeaders = {}, timeoutMs = 20000, env = process.env, token: customToken, binary = false, fetchImpl = globalThis.fetch, onSuccess } = {}) {
  const target = customToken ? { baseUrl: env.BEEPER_API_BASE || 'http://localhost:23373', token: customToken } : resolveBeeperTarget({ env });
  const token = target.token;

  if (!token) {
    throw new BeeperApiError('Beeper access token not found or unauthorized', 'BEEPER_UNAUTHORIZED', 401);
  }

  const suffix = (() => {
    let value = endpoint;
    if (!query) return value;
    const searchParams = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined || v === null) continue;
      if (Array.isArray(v)) {
        for (const item of v) searchParams.append(k, item);
      } else {
        searchParams.append(k, String(v));
      }
    }
    const qStr = searchParams.toString();
    if (qStr) value += `?${qStr}`;
    return value;
  })();

  const headers = {
    ...extraHeaders,
    'Authorization': `Bearer ${token}`,
  };
  if (body) {
    headers['Content-Type'] = 'application/json';
  }

  const bases = [...new Set([target.baseUrl, ...(target.via === 'gateway' ? (target.hosts?.length ? target.hosts : ['http://000KimPC:23380']) : [])]
    .filter(Boolean).map(value => String(value).replace(/\/+$/, '')))];
  const triedBases = [];
  let response, lastDown;
  for (const baseUrl of bases) {
    triedBases.push(baseUrl);
    try {
      response = await fetchImpl(`${baseUrl}${suffix}`, {
        method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeoutMs),
      });
      if (target.via === 'gateway' && baseUrl !== target.baseUrl && target.configPath) {
        try {
          const current = JSON.parse(fs.readFileSync(target.configPath, 'utf8').replace(/^\uFEFF/, ''));
          fs.writeFileSync(target.configPath, `${JSON.stringify({ ...current, base: baseUrl }, null, 2)}\n`, 'utf8');
        } catch { /* 疎通成功は設定書き戻し失敗より優先する */ }
      }
      break;
    } catch (err) {
      if (!failedToConnect(err)) {
        const invalid = err instanceof TypeError && (!err.cause || err.cause.code === 'ERR_INVALID_URL');
        // 読み取りは従来どおり次の接続先を試す。書き込みは届いた可能性が残るので、ここで止めて呼び出し側に読み戻させる。
        if (invalid || method !== 'GET') {
          const message = String(err.message).replaceAll(token, '[redacted]');
          throw Object.assign(new BeeperApiError(message, invalid ? 'SEND_REQUEST_INVALID' : 'BEEPER_ERROR', 0), { cause: err });
        }
      }
      lastDown = err;
      // POST の接続先変更も再送なので、先に履歴を確認する。
      if (method !== 'GET') break;
    }
  }
  if (!response) {
    if (!lastDown) throw new BeeperApiError('Beeper API の応答を取得できません', 'BEEPER_ERROR', 0);
    const error = new BeeperApiError(`Beeper API server down or unreachable (試行: ${triedBases.join(', ')} / 宛先IP変更の可能性)`, 'BEEPER_DOWN', 0);
    error.triedBases = triedBases; error.cause = lastDown; throw error;
  }

  if (response.status === 401) {
    throw new BeeperApiError('Beeper API unauthorized', 'BEEPER_UNAUTHORIZED', 401);
  }

  if (!response.ok) {
    let msg = `Beeper API error (${response.status})`;
    try {
      const data = await response.json();
      if (data && data.message) msg += `: ${data.message}`;
    } catch { /* ignore parse error */ }
    throw new BeeperApiError(msg, 'BEEPER_ERROR', response.status);
  }

  // 2xx受理を先に記録する。応答JSONの破損で承認を再利用させない。
  await onSuccess?.();
  return binary ? Buffer.from(await response.arrayBuffer()) : await response.json();
}

export async function getAccounts(options = {}) {
  return await beeperFetch('/v1/accounts', { method: 'GET', ...options });
}

export async function listChats({ limit, cursor, direction, accountIDs, query: q } = {}, options = {}) {
  if (q !== undefined) {
    throw new BeeperApiError('/v1/chats は query で絞り込めません。findChatsByTitle か /v1/chats/search を使ってください', 'CHATS_QUERY_NOT_SUPPORTED', 400);
  }
  const query = {};
  if (limit !== undefined) query.limit = limit;
  if (cursor !== undefined) query.cursor = cursor;
  if (direction !== undefined) query.direction = direction;
  if (accountIDs !== undefined) query.accountIDs = accountIDs;
  return await beeperFetch('/v1/chats', { method: 'GET', query, ...options });
}

/**
 * チャットタイトルで部分一致検索する。
 * 1. /v1/chats/search で検索（即ヒット）
 * 2. 0件なら /v1/chats を全ページ走査し、タイトルを NFKC 正規化・空白除去・小文字化して部分一致
 *
 * @param {string} name - 検索するタイトル
 * @param {{ readSearch?: (q: string) => Promise<any>, readChats?: (opts: any) => Promise<any>, maxPages?: number }} opts
 * @returns {Promise<{ matches: Array<any>, methods: Array<{ method: string, count: number, complete: boolean }>, exhaustive: boolean }>}
 */
export async function findChatsByTitle(name, { readSearch, readChats, maxPages = 100 } = {}) {
  const normalize = value => value.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
  const target = normalize(name);
  if (!target) throw new TypeError('検索する名前が必要です');
  const matches = [], methods = [], ids = new Set();
  function collect(items) {
    for (const chat of items) {
      if (!ids.has(chat.id) && normalize(chat.title || '').includes(target)) {
        matches.push(chat);
        ids.add(chat.id);
      }
    }
  }
  const search = { method: '/v1/chats/search', count: 0, complete: false };
  methods.push(search);
  try {
    const page = await (readSearch || (query => beeperFetch(search.method, { query: { query, limit: 20 } })))(name);
    collect(page.items);
    search.count = page.items.length;
    search.complete = !page.hasMore;
  } catch { /* 検索不能でも一覧を走査 */ }
  if (matches.length) return { matches, methods, exhaustive: search.complete };

  const scan = { method: '/v1/chats', count: 0, complete: false };
  methods.push(scan);
  const seen = new Set();
  let cursor;
  for (let i = 0; i < maxPages; i++) {
    let page;
    try {
      page = await (readChats || listChats)({ limit: 50, cursor, direction: cursor ? 'before' : undefined });
    } catch { break; }
    if (!Array.isArray(page?.items)) break;
    collect(page.items);
    scan.count += page.items.length;
    if (page.hasMore === false) { scan.complete = true; break; }
    cursor = page.oldestCursor;
    if (!cursor || seen.has(cursor)) break;
    seen.add(cursor);
  }
  return { matches, methods, exhaustive: scan.complete };
}

export async function listMessages(chatID, { limit, cursor, direction } = {}, options = {}) {
  const query = {};
  if (limit !== undefined) query.limit = limit;
  if (cursor !== undefined) query.cursor = cursor;
  if (direction !== undefined) query.direction = direction;
  return await beeperFetch(`/v1/chats/${encodeURIComponent(chatID)}/messages`, { method: 'GET', query, ...options });
}

export async function sendMessage(chatID, text, { replyToMessageID, attachment, askTickets, premiseSources, premiseRechecked, standingPermission } = {}, options = {}) {
  const home = options.env?.ORGIAST_HOME || process.env.ORGIAST_HOME || os.homedir();
  assertPreSendPass({ chatID, text, home });
  await assertExternalLinks(text, { internalBeeperChat: isInternalBeeperChat(chatID, { home }) });
  const body = { text };
  if (replyToMessageID) body.replyToMessageID = replyToMessageID;
  if (attachment) body.attachment = attachment;
  const headers = { ...(options.headers || {}) };
  if (Array.isArray(askTickets) && askTickets.length) headers['X-Human-Ask-Ticket'] = askTickets.join(',');
  if (Array.isArray(premiseSources) && premiseSources.length) headers['X-Premise-Source'] = premiseSources.join(',');
  if (premiseRechecked) headers['X-Premise-Rechecked'] = premiseRechecked;
  if (standingPermission) headers['X-Standing-Permission'] = standingPermission;
  const env = options.env || process.env;
  const local = options.token || resolveBeeperTarget({ env }).via !== 'gateway';
  const consumedPath = consumedFile(env);
  let approval, preserveLock = false;
  try {
    if (local) {
      approval = await checkSendApproval({ ...options.sendApproval, chatID, text, consumedPath, env,
        standingPermission: Object.entries(headers).find(([key]) => key.toLowerCase() === 'x-standing-permission')?.[1],
        readChat: id => getChat(id, options), readMessages: (id, limit) => listMessages(id, { limit }, options),
        deskApprovals: options.sendApproval?.deskApprovals ?? (process.env.NODE_TEST_CONTEXT ? undefined : () => fetchDeskApprovals({ env })) });
      if (!approval.ok) {
        // 本文・差分行・トークンをログへ出さない。
        const logPath = path.join(path.dirname(consumedPath), 'send-approval-gate.jsonl');
        fs.mkdirSync(path.dirname(logPath), { recursive: true });
        fs.appendFileSync(logPath, JSON.stringify({ at: new Date().toISOString(), chatID, reason: 'send-approval', code: approval.code, mode: approval.mode }) + '\n');
        if (approval.decision === 'block') throw Object.assign(new BeeperApiError('send-approval-gate', approval.code, 403), { reasons: approval.reasons });
      }
    }
    const onSuccess = () => {
      if (approval?.ok && approval.approvalId) {
        preserveLock = true;
        consumeApproval(consumedPath, approval.approvalId, chatID);
        preserveLock = false;
      }
    };
    const endpoint = `/v1/chats/${encodeURIComponent(chatID)}/messages`;
    const request = { ...options, method: 'POST', body, headers: encodeSendHeaders(headers), onSuccess };
    const waits = [2000, 5000];
    for (let attempt = 0; ; attempt++) {
      try {
        return await beeperFetch(endpoint, request);
      } catch (error) {
        if (!(error instanceof BeeperApiError) || error.code !== 'BEEPER_DOWN' || attempt >= waits.length) throw error;
        await (options.sleep ?? delay)(waits[attempt]);
        const history = await listMessages(chatID, { limit: 50 }, {
          env, token: options.token, fetchImpl: options.fetchImpl, timeoutMs: options.timeoutMs,
        });
        if (!Array.isArray(history?.items)) throw new BeeperApiError('再送前の履歴を確認できません', 'BEEPER_ERROR', 0);
        const now = Date.now();
        const compact = value => String(value ?? '').replace(/\s+/g, '');
        const match = history.items.find(item => {
          const age = now - new Date(item.timestamp).getTime();
          return item.isSender === true && (!item.chatID || item.chatID === chatID) &&
            age >= 0 && age <= 120000 && compact(item.text) === compact(text);
        });
        if (match) {
          onSuccess();
          return { chatID, pendingMessageID: match.id, alreadySent: true };
        }
      }
    }
  } finally { approval?.release?.({ preserve: preserveLock }); }
}

// Read metadata again immediately before an automatic reply (does not mark read).
export async function getChat(chatID, options = {}) {
  return beeperFetch(`/v1/chats/${encodeURIComponent(chatID)}`, { method: 'GET', ...options });
}

// Search messages across all conversations.
export async function searchMessages(query, { limit = 20, cursor, direction } = {}, options = {}) {
  return await beeperFetch('/v1/messages/search', { method: 'GET', query: { query, limit, cursor, direction }, ...options });
}

// Assets remain behind the Desktop API; mxc/file URLs are never fetched directly.
export async function downloadAttachment(attachment, options = {}) {
  let url = attachment.srcURL || attachment.url;
  if (!url) throw new Error('添付URLなし');
  // The gateway accepts only Matrix media identifiers, never client-supplied host file paths.
  if (!options.token && resolveBeeperTarget({ env: options.env || process.env }).via === 'gateway') {
    return beeperFetch('/gateway/attachment', { ...options, method: 'POST', body: { url }, binary: true });
  }
  if (/^(local)?mxc:\/\//.test(url)) {
    const downloaded = await beeperFetch('/v1/assets/download', { ...options, method: 'POST', body: { url } });
    if (downloaded.error || !downloaded.srcURL) throw new Error('Beeper asset download failed');
    url = downloaded.srcURL;
  }
  return beeperFetch('/v1/assets/serve', { ...options, query: { url }, binary: true });
}
