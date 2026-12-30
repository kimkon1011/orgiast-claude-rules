#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { getAccounts, listChats, listMessages, downloadAttachment } from './beeper-api.mjs';
import { driveApi, getDriveToken } from './lib/drive-auth.mjs';
import { createSheetsClient } from './lib/sheets-dwd.mjs';
import { isEntry } from './is-entry.mjs';

const ROOT_FOLDER = '受信添付';
const EMPLOYEE_GROUP = 'syain@orgiast.jp';
const SPREADSHEET_ID = '1-aTeXKH0EYATi-SnSAIeRH3gGTki9YUMiTntTAQa-2U';
const SHEET = "'ledger'";
const MAX_FILE_BYTES = 100 * 1024 * 1024;
const DAY_MS = 24 * 60 * 60_000;
const DEFAULT_SINCE_DAYS = 2;
const repoRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const inboundConfig = JSON.parse(fs.readFileSync(path.join(repoRoot, 'config', 'inbound-router.json'), 'utf8'));
const EXCLUDED_NETWORKS = new Set((inboundConfig.excludeNetworks || []).map(value => String(value).toLowerCase().replace(/[\s_-]+/g, '')));
const DOCUMENT_SIGNAL = /添付|ファイル|pdf|画像|写真|請求書|ご請求|invoice|見積書|納品書|領収書/iu;
const FOLLOWUP_SIGNAL = /この(?:ぶん|分|件)|これ(?:です|になります)?|こちらです|こないだの/iu;
const INVOICE_SIGNAL = /請求書|ご請求|請求|invoice|bill(?:ing)?/iu;
const BANK_SIGNAL = /振込|振り込み|銀行|口座|金融機関|bank|account|transfer/iu;
const AMOUNT_SIGNAL = /(?:¥|￥)\s?[\d,]+|[\d,]+\s?円|\bJPY\s?[\d,]+/iu;
const INVOICE_WORDS = /請求書|ご請求|請求|invoice/iu;
const MIME_BY_EXTENSION = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.heic': 'image/heic',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xls': 'application/vnd.ms-excel',
  '.csv': 'text/csv',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.doc': 'application/msword',
};

const timestampMs = value => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : Date.parse(value);
};
const sha256 = value => createHash('sha256').update(value).digest('hex');
const safeName = (value, fallback) => {
  const cleaned = String(value || fallback).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/g, '').trim();
  return (cleaned || fallback).slice(0, 150);
};
const isoDate = value => new Date(value).toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' });
const getRows = value => Array.isArray(value) ? value : value?.items || [];
const escapeQuery = value => String(value).replaceAll('\\', '\\\\').replaceAll("'", "\\'");

const HTML_ENTITIES = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };

function normalizeLinkText(text) {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/<\/(?:p|div|li)\s*>\s*<(?:p|div|li)\b[^>]*>/gi, '\n')
    .replace(/<br\b[^>]*>[ \t]*\n?|<\/?(?:p|div|li)\b[^>]*>/gi, '\n')
    // 「こちら」のように表示文字がURLでないリンクも、同じ行にリンク先を残す。
    .replace(/<a\b[^>]*?\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>/gi,
      (_, double, single, bare) => ' ' + (double ?? single ?? bare) + ' ')
    .replace(/<\/a\s*>/gi, ' ')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&(amp|quot|apos|lt|gt|nbsp|#x[\da-f]+|#\d+);/gi, (entity, name) => {
      const key = name.toLowerCase();
      if (key[0] !== '#') return HTML_ENTITIES[key];
      const code = key[1] === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
      return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    });
}

export function extractInvoiceLinks(text) {
  if (!text || typeof text !== 'string') return [];
  const urls = /https?:\/\/[^\s<>"']+/gi;
  const results = new Set();
  let previous = '';
  for (const line of normalizeLinkText(text).split('\n')) {
    // 別のURLに含まれる invoice は周辺の本文に含めない。
    const current = line.replace(urls, ' ');
    const nearby = INVOICE_WORDS.test(previous) || INVOICE_WORDS.test(current);
    previous = current;
    for (const rawUrl of line.match(urls) || []) {
      const cleanUrl = rawUrl.replace(/[。、,.)\]}）」』＞>"'`・；：:;]+$/u, '');
      let host;
      try {
        host = new URL(cleanUrl).hostname;
      } catch {
        continue;
      }
      if (host === 'matrix.to' || host === 'mail.google.com') continue;
      const dedicated = host === 'invoice.freee.co.jp' || /(?:^|\.)(?:misoca|board)\.jp$/.test(host);
      if (dedicated || nearby || INVOICE_WORDS.test(cleanUrl)) results.add(cleanUrl);
    }
  }
  return [...results];
}

export function isLikelyMissingAttachment(message, previousMessages = []) {
  const text = String(message?.text || '').trim();
  if (!text || (message.attachments || []).length) return false;
  if (DOCUMENT_SIGNAL.test(text)) return true;
  if (!FOLLOWUP_SIGNAL.test(text)) return false;
  return previousMessages.some(previous => DOCUMENT_SIGNAL.test(String(previous?.text || '')));
}

export function isInvoiceCandidate({ fileName, messageText = '' }) {
  const text = `${fileName || ''}\n${messageText}`;
  if (INVOICE_SIGNAL.test(text)) return true;
  return AMOUNT_SIGNAL.test(text) && BANK_SIGNAL.test(text);
}

export function attachmentKey(chatId, messageId, attachment, index) {
  return sha256(`${chatId}\n${messageId}\n${attachment.id || attachment.srcURL || attachment.url || index}`);
}

function monthDayFileName(timestamp, originalName) {
  const ext = path.posix.extname(originalName);
  const stem = originalName.slice(0, originalName.length - ext.length);
  return `${isoDate(timestamp)}_${safeName(stem, 'attachment')}${ext.toLowerCase()}`;
}

async function listPermissions(token, fileId, api = driveApi) {
  const query = new URLSearchParams({
    supportsAllDrives: 'true',
    fields: 'permissions(type,role,emailAddress,domain,deleted),nextPageToken',
    pageSize: '100',
  });
  const permissions = [];
  do {
    const page = await (await api(token, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/permissions?${query}`)).json();
    permissions.push(...(page.permissions || []).filter(permission => !permission.deleted));
    if (page.nextPageToken) query.set('pageToken', page.nextPageToken);
    else query.delete('pageToken');
  } while (query.has('pageToken'));
  return permissions;
}

function assertInternalPermissions(permissions) {
  for (const permission of permissions) {
    if (permission.type === 'anyone') throw new Error('Drive folder/file has an anyone permission; refusing to use it');
    if (permission.type === 'domain' && permission.domain?.toLowerCase() !== 'orgiast.jp') {
      throw new Error('Drive folder/file has an external domain permission; refusing to use it');
    }
    if (permission.type === 'user' && permission.emailAddress && !permission.emailAddress.toLowerCase().endsWith('@orgiast.jp')) {
      throw new Error('Drive folder/file has an external user permission; refusing to use it');
    }
    if (permission.type === 'group' && permission.emailAddress && !permission.emailAddress.toLowerCase().endsWith('@orgiast.jp')) {
      throw new Error('Drive folder/file has an external group permission; refusing to use it');
    }
  }
}

async function addInternalPermission(token, fileId, emailAddress, role, api = driveApi) {
  await api(token, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/permissions?supportsAllDrives=true&sendNotificationEmail=false`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'group', emailAddress, role }),
  });
}

async function ensureInternalRoot(token, api = driveApi) {
  const query = new URLSearchParams({
    q: `name='${escapeQuery(ROOT_FOLDER)}' and mimeType='application/vnd.google-apps.folder' and 'root' in parents and trashed=false`,
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
    fields: 'files(id,name)',
    pageSize: '100',
  });
  const found = await (await api(token, `https://www.googleapis.com/drive/v3/files?${query}`)).json();
  let folder = found.files?.[0];
  if (!folder) {
    folder = await (await api(token, 'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id,name', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: ROOT_FOLDER, mimeType: 'application/vnd.google-apps.folder', parents: ['root'] }),
    })).json();
  }
  let permissions = await listPermissions(token, folder.id, api);
  assertInternalPermissions(permissions);
  const group = permissions.find(permission => permission.type === 'group' && permission.emailAddress?.toLowerCase() === EMPLOYEE_GROUP);
  if (!group || !['reader', 'commenter', 'writer', 'fileOrganizer', 'organizer', 'owner'].includes(group.role)) {
    await addInternalPermission(token, folder.id, EMPLOYEE_GROUP, 'reader', api);
  }
  const kim = permissions.find(permission => permission.type === 'user' && permission.emailAddress?.toLowerCase() === 'kim@orgiast.jp');
  if (!kim || !['reader', 'commenter', 'writer', 'fileOrganizer', 'organizer', 'owner'].includes(kim.role)) {
    await api(token, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folder.id)}/permissions?supportsAllDrives=true&sendNotificationEmail=false`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'user', emailAddress: 'kim@orgiast.jp', role: 'reader' }),
    });
  }
  permissions = await listPermissions(token, folder.id, api);
  assertInternalPermissions(permissions);
  if (!permissions.some(permission => permission.type === 'group' && permission.emailAddress?.toLowerCase() === EMPLOYEE_GROUP)) {
    throw new Error('Drive employee group permission was not confirmed');
  }
  return folder;
}

async function findOrCreateChildFolder(token, name, parentId, api = driveApi) {
  const query = new URLSearchParams({
    q: `name='${escapeQuery(name)}' and '${escapeQuery(parentId)}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`,
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
    fields: 'files(id,name)',
    pageSize: '100',
  });
  const found = await (await api(token, `https://www.googleapis.com/drive/v3/files?${query}`)).json();
  if (found.files?.[0]) return found.files[0];
  return await (await api(token, 'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id,name', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', parents: [parentId] }),
  })).json();
}

async function findArchivedFile(token, key, api = driveApi) {
  const query = new URLSearchParams({
    q: `appProperties has { key='beeperAttachmentKey' and value='${key}' } and trashed=false`,
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
    fields: 'files(id,name,mimeType,parents)',
    pageSize: '10',
  });
  const data = await (await api(token, `https://www.googleapis.com/drive/v3/files?${query}`)).json();
  return data.files?.[0] || null;
}

function multipartBody(metadata, content, mimeType, boundary) {
  const header = Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`);
  return Buffer.concat([header, content, Buffer.from(`\r\n--${boundary}--`)]);
}

async function uploadAttachment(token, { key, name, parentId, mimeType, content }, api = driveApi) {
  const existing = await findArchivedFile(token, key, api);
  if (existing) return existing;
  const boundary = `beeper-archive-${key.slice(0, 20)}`;
  const metadata = {
    name,
    mimeType,
    parents: [parentId],
    appProperties: { beeperAttachmentKey: key },
  };
  const uploaded = await (await api(token, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,mimeType,parents', {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body: multipartBody(metadata, content, mimeType, boundary),
  })).json();
  return uploaded;
}

function ledgerRow({ id, chat, message, sender, timestamp, fileUrl, fileName }) {
  const row = Array(26).fill('');
  row[0] = id;
  row[1] = '経理（要確認）';
  row[2] = 'beeper';
  row[3] = chat.id;
  row[4] = 'external';
  row[5] = `Beeperで請求書候補を受信しDriveへ保存。freeeファイルボックスへの登録と支払要否の確認が必要。自動で支払・完了処理はしない。`;
  row[6] = new Date(timestamp).toISOString();
  row[7] = '経理が請求書を確認し、必要な場合にfreeeファイルボックスへ登録する（支払・完了処理は別途）';
  row[15] = 'copilot';
  row[16] = '008';
  row[17] = '依頼中';
  row[18] = 'Drive保存済み。経理確認待ち。支払・完了処理なし。';
  row[24] = 'Beeper受信添付';
  row[25] = `送信者: ${sender}; ファイル: ${fileName}; Drive: ${fileUrl}; message: ${message.id}`;
  return row;
}

export async function recordInvoiceCandidate({ key, chat, message, sender, timestamp, fileName, fileUrl, sheets, cache }) {
  const invoiceId = `BEEPER-INV-${key.slice(0, 20)}`;
  if (cache.has(invoiceId)) return false;
  const ids = await sheets.get(SPREADSHEET_ID, `${SHEET}!A2:A`);
  if (ids.some(row => row?.[0] === invoiceId)) {
    cache.add(invoiceId);
    return false;
  }
  await sheets.append(SPREADSHEET_ID, `${SHEET}!A:Z`, [
    ledgerRow({ id: invoiceId, chat, message, sender, timestamp, fileUrl, fileName }),
  ]);
  cache.add(invoiceId);
  return true;
}

function linkLedgerRow({ id, chat, message, sender, timestamp, url, isQuote }) {
  const row = Array(26).fill('');
  row[0] = id;
  row[1] = '経理（要確認）';
  row[2] = 'beeper';
  row[3] = chat.id;
  row[4] = 'external';
  row[5] = `Beeperメッセージ本文中の請求書リンクを受信。内容の確認と支払要否の確認が必要。自動で支払・完了処理はしない。`;
  row[6] = new Date(timestamp).toISOString();
  row[7] = '経理が請求書リンクを確認し、必要な処理を行う（支払・完了処理は別途）';
  row[15] = 'copilot';
  row[16] = '008';
  row[17] = '依頼中';
  row[18] = '請求書リンク受信。経理確認待ち。支払・完了処理なし。';
  row[24] = 'Beeper受信添付';

  const text = String(message?.text || '');
  const amountMatch = text.match(AMOUNT_SIGNAL);
  const amountNote = amountMatch ? `; 本文記載: ${amountMatch[0]}` : '';
  const quoteNote = isQuote ? '; 引用返信の元メッセージ' : '';
  const dateStr = isoDate(timestamp);

  row[25] = `送信者: ${sender}; リンク: ${url}; message: ${message?.id || ''}; 日付: ${dateStr}${quoteNote}${amountNote}`;
  return row;
}

export async function recordInvoiceLink({ chat, message, sender, timestamp, url, isQuote = false, sheets, cache }) {
  const normalizedUrl = url.trim();
  const rawHash = sha256(chat.id + normalizedUrl);
  const linkId = `BEEPER-LNK-${rawHash.slice(0, 20)}`;

  if (cache.has(linkId)) return false;
  const ids = await sheets.get(SPREADSHEET_ID, `${SHEET}!A2:A`);
  if (ids.some(row => row?.[0] === linkId)) {
    cache.add(linkId);
    return false;
  }
  await sheets.append(SPREADSHEET_ID, `${SHEET}!A:Z`, [
    linkLedgerRow({ id: linkId, chat, message, sender, timestamp, url: normalizedUrl, isQuote }),
  ]);
  cache.add(linkId);
  return true;
}

function readState(file) {
  try {
    const state = JSON.parse(fs.readFileSync(file, 'utf8'));
    return { version: 1, files: {}, gaps: {}, links: {}, ...state };
  } catch (error) {
    if (error.code === 'ENOENT') return { version: 1, files: {}, gaps: {}, links: {} };
    throw error;
  }
}

function saveState(file, state) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(state, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(temp, file);
}

async function collectChats({ deps, since, stop }) {
  const accounts = getRows(await deps.getAccounts());
  const accountNetwork = new Map(accounts.map(account => [account.accountID || account.id, account.network]));
  const chats = [];
  let cursor;
  const cursors = new Set();
  do {
    stop();
    const page = await deps.listChats({ limit: 200, cursor, direction: cursor ? 'before' : undefined });
    for (const chat of getRows(page)) {
      const lastActivity = timestampMs(chat.lastActivity);
      const network = chat.network || accountNetwork.get(chat.accountID) || 'Beeper';
      if (!Number.isFinite(lastActivity) || lastActivity < since) continue;
      if (EXCLUDED_NETWORKS.has(String(network).toLowerCase().replace(/[\s_-]+/g, ''))) continue;
      chats.push({ ...chat, network });
    }
    if (!page.hasMore) break;
    cursor = page.oldestCursor;
    if (!cursor || cursors.has(cursor)) throw new Error('invalid_chat_cursor');
    cursors.add(cursor);
  } while (cursor);
  return chats;
}

async function collectMessages(chat, { deps, since, stop }) {
  const messages = [];
  let cursor;
  const cursors = new Set();
  do {
    stop();
    const page = await deps.listMessages(chat.id, { limit: 100, cursor, direction: 'before' });
    const rows = getRows(page);
    for (const message of rows) {
      const timestamp = timestampMs(message.timestamp || message.sortKey);
      if (Number.isFinite(timestamp) && timestamp >= since) messages.push({ ...message, __timestamp: timestamp });
    }
    if (!page.hasMore || rows.some(message => timestampMs(message.timestamp || message.sortKey) < since)) break;
    cursor = page.oldestCursor;
    if (!cursor || cursors.has(cursor)) throw new Error('invalid_message_cursor');
    cursors.add(cursor);
  } while (cursor);
  return messages.sort((a, b) => a.__timestamp - b.__timestamp);
}

export async function runArchive(options = {}, injected = {}) {
  const now = options.now ?? Date.now();
  const home = options.home || process.env.ORGIAST_HOME || os.homedir();
  const stateFile = options.stateFile || path.join(home, '.claude', 'beeper-attachment-archive', 'state.json');
  const state = readState(stateFile);
  const since = now - (options.sinceDays || DEFAULT_SINCE_DAYS) * DAY_MS;
  const deadline = Date.now() + (options.timeoutMs || 12 * 60_000);
  const stop = () => { if (Date.now() > deadline) throw new Error('archive_budget_exceeded'); };
  const deps = {
    getAccounts,
    listChats,
    listMessages,
    downloadAttachment,
    getDriveToken,
    driveApi,
    createSheetsClient,
    ...injected,
  };
  const report = {
    status: 'ok',
    scannedChats: 0,
    scannedMessages: 0,
    saved: [],
    gaps: [],
    invoiceRows: 0,
    invoiceLinks: 0,
    linkCandidates: [],
    unresolvedQuotes: [],
    failures: [],
  };
  const invoiceCache = new Set();
  let driveToken;
  let rootFolder;
  let sheets;
  const seenLinks = new Set();
  const getSheetsClient = () => {
    if (!sheets) sheets = deps.createSheetsClient();
    return sheets;
  };

  let chats = await collectChats({ deps, since, stop });
  if (options.chatId) chats = chats.filter(chat => chat.id === options.chatId);
  for (const chat of chats) {
    stop();
    let messages;
    try {
      messages = await collectMessages(chat, { deps, since, stop });
    } catch (error) {
      report.failures.push({ chat: chat.id, code: String(error.code || error.message || 'message_read_failed').slice(0, 100) });
      continue;
    }
    report.scannedChats++;
    report.scannedMessages += messages.length;
    for (let index = 0; index < messages.length; index++) {
      stop();
      const message = messages[index];
      if (message.isSender || message.isDeleted) continue;
      const attachments = Array.isArray(message.attachments) ? message.attachments : [];
      const sender = chat.type === 'single'
        ? chat.title || message.senderName || message.senderID || chat.network
        : message.senderName || message.senderID || chat.title || chat.network;

      const processMessageLinks = async (targetMsg, isQuoteMsg) => {
        const links = extractInvoiceLinks(targetMsg.text);
        for (const url of links) {
          const linkKey = sha256(`${chat.id}\n${url}`);
          if (state.links && state.links[linkKey]) continue;
          if (seenLinks.has(linkKey)) continue;
          seenLinks.add(linkKey);

          if (options.dryRun) {
            report.linkCandidates.push({
              chatId: chat.id,
              sender,
              url,
              messageId: targetMsg.id,
              isQuote: isQuoteMsg,
            });
            continue;
          }

          try {
            const currentSheets = getSheetsClient();
            const recorded = await recordInvoiceLink({
              chat,
              message: targetMsg,
              sender,
              timestamp: targetMsg.__timestamp || targetMsg.timestamp || message.__timestamp,
              url,
              isQuote: isQuoteMsg,
              sheets: currentSheets,
              cache: invoiceCache,
            });
            if (recorded) report.invoiceLinks++;
            if (!state.links) state.links = {};
            state.links[linkKey] = {
              url,
              timestamp: new Date(targetMsg.__timestamp || targetMsg.timestamp || message.__timestamp).toISOString(),
            };
            saveState(stateFile, state);
          } catch (error) {
            report.failures.push({
              chat: chat.id,
              messageId: String(targetMsg.id || ''),
              url,
              code: String(error.code || error.message || 'link_record_failed').slice(0, 100),
            });
          }
        }
      };

      await processMessageLinks(message, false);

      const quoteId = message.linkedMessageID || message.linkedMessageId || message.quotedMessageId;
      let quoteMsg = null;
      if (quoteId) {
        quoteMsg = messages.find(m => String(m.id || m.sortKey || '') === String(quoteId));
        if (!quoteMsg) {
          try {
            if (typeof deps.getMessage === 'function') {
              quoteMsg = await deps.getMessage(chat.id, quoteId);
            } else if (typeof deps.listMessages === 'function') {
              const page = await deps.listMessages(chat.id, { limit: 100 });
              quoteMsg = getRows(page).find(m => String(m.id || m.sortKey || '') === String(quoteId));
            }
          } catch {
            // ignore fetch failure
          }
        }

        if (quoteMsg) {
          const quoteTimestamp = timestampMs(quoteMsg.timestamp || quoteMsg.sortKey) || message.__timestamp;
          quoteMsg.__timestamp = quoteTimestamp;
          await processMessageLinks(quoteMsg, true);
        } else {
          report.unresolvedQuotes.push({
            chatId: chat.id,
            messageId: message.id,
            linkedMessageID: quoteId,
          });
        }
      }

      if (attachments.length === 0 && isLikelyMissingAttachment(message, messages.slice(Math.max(0, index - 3), index))) {
        const gapKey = sha256(`${chat.id}\n${message.id || message.sortKey}`);
        if (!state.gaps[gapKey]) {
          const gap = {
            chatId: chat.id,
            chat: chat.title || '',
            network: chat.network,
            sender,
            messageId: String(message.id || message.sortKey || ''),
            timestamp: new Date(message.__timestamp).toISOString(),
            textExcerpt: String(message.text || '').slice(0, 180),
            reason: 'attachment-like text with no synchronized attachment',
          };
          state.gaps[gapKey] = gap;
          report.gaps.push(gap);
          if (!options.dryRun) saveState(stateFile, state);
        }
      }

      const processMsgAttachments = async (targetMsg) => {
        const targetAttachments = Array.isArray(targetMsg.attachments) ? targetMsg.attachments : [];
        for (let attachmentIndex = 0; attachmentIndex < targetAttachments.length; attachmentIndex++) {
          const attachment = targetAttachments[attachmentIndex];
          const key = attachmentKey(chat.id, targetMsg.id || targetMsg.sortKey, attachment, attachmentIndex);
          if (state.files[key]) continue;
          const originalName = safeName(attachment.fileName, 'attachment');
          const name = monthDayFileName(targetMsg.__timestamp || message.__timestamp, originalName);
          const folderName = safeName(sender, 'unknown-sender');
          const mimeType = attachment.mimeType || MIME_BY_EXTENSION[path.extname(originalName).toLowerCase()] || 'application/octet-stream';
          let content;
          try {
            if (options.dryRun) {
              report.saved.push({ chat: chat.title || chat.id, sender, name, dryRun: true });
              continue;
            }
            content = await deps.downloadAttachment(attachment);
            if (!Buffer.isBuffer(content)) content = Buffer.from(content);
            if (!content.length || content.length > MAX_FILE_BYTES) throw new Error('attachment_size_out_of_range');
            if (!driveToken) driveToken = await deps.getDriveToken({ impersonate: 'seisaku-team@orgiast.jp' });
            if (!rootFolder) {
              rootFolder = await ensureInternalRoot(driveToken, deps.driveApi);
            }
            const currentSheets = getSheetsClient();
            const senderFolder = await findOrCreateChildFolder(driveToken, folderName, rootFolder.id, deps.driveApi);
            const existing = await findArchivedFile(driveToken, key, deps.driveApi);
            const file = existing || await uploadAttachment(driveToken, {
              key,
              name,
              parentId: senderFolder.id,
              mimeType,
              content,
            }, deps.driveApi);
            const fileUrl = `https://drive.google.com/file/d/${file.id}/view`;
            const invoice = isInvoiceCandidate({ fileName: originalName, messageText: targetMsg.text });
            if (invoice && await recordInvoiceCandidate({
              key: sha256(`${chat.network}\n${sender.toLowerCase()}\n${sha256(content)}`),
              chat,
              message: targetMsg,
              sender,
              timestamp: targetMsg.__timestamp || message.__timestamp,
              fileName: name,
              fileUrl,
              sheets: currentSheets,
              cache: invoiceCache,
            })) report.invoiceRows++;
            state.files[key] = { fileId: file.id, name: file.name || name, fileUrl, timestamp: new Date(targetMsg.__timestamp || message.__timestamp).toISOString() };
            saveState(stateFile, state);
            report.saved.push({ chat: chat.title || chat.id, sender, name: file.name || name, fileUrl });
          } catch (error) {
            report.failures.push({ chat: chat.id, messageId: String(targetMsg.id || ''), name, code: String(error.code || error.message || 'archive_failed').slice(0, 100) });
          }
        }
      };

      await processMsgAttachments(message);

      if (quoteMsg && Array.isArray(quoteMsg.attachments) && quoteMsg.attachments.length > 0) {
        await processMsgAttachments(quoteMsg);
      }
    }
  }
  if (!options.dryRun) {
    state.lastRunAt = new Date(now).toISOString();
    saveState(stateFile, state);
  }
  if (report.failures.length) report.status = report.saved.length || report.gaps.length ? 'partial' : 'failed';
  return report;
}

async function main(args = process.argv.slice(2)) {
  const dryRun = args.includes('--dry-run');
  const sinceIndex = args.indexOf('--since-days');
  const sinceDays = sinceIndex >= 0 ? Number(args[sinceIndex + 1]) : undefined;
  const chatIndex = args.indexOf('--chat-id');
  const chatId = chatIndex >= 0 ? args[chatIndex + 1] : undefined;
  if (sinceDays !== undefined && (!Number.isInteger(sinceDays) || sinceDays < 1 || sinceDays > 365)) {
    throw new Error('--since-days must be an integer from 1 to 365');
  }
  if (chatIndex >= 0 && (!chatId || chatId.startsWith('--'))) throw new Error('--chat-id requires a chat ID');
  const report = await runArchive({ dryRun, sinceDays, chatId });
  console.log(JSON.stringify(report));
  if (report.status === 'failed' || report.status === 'partial') process.exitCode = 1;
}

if (isEntry(import.meta.url)) {
  main().catch(error => {
    console.error(`beeper-attachment-archive: ${String(error.code || error.message || 'failed').slice(0, 120)}`);
    process.exitCode = 1;
  });
}
