#!/usr/bin/env node
import { gwsFetch, GWS_MARKER } from './lib/gws-proxy.mjs';
/**
 * gmail-draft.mjs — 共有アカウントの外部宛 Gmail 下書きを作る常設経路。
 * なぜ要るか: アドホックなコードや手作業をなくし、内部宛はチャット表示に戻す。
 * 方式: DWD + 自己署名 JWT（Node 18+ / 標準 crypto と fetch、依存なし）。
 *       作成時の内部宛は認証前に停止。送信時は下書きの宛先を再検査。
 * 使い方:
 *   作成・更新・転送・dry-run・送信の共通指定: [--ack-recipient <理由>] [--ack-premise <理由>] [--premise-source <file>]...
 *   node tools/gmail-draft.mjs --check [--user <addr>] [--json]
 *   node tools/gmail-draft.mjs --update <draftId> --to <addr> [--cc <addr>] --subject <件名> --body-file <path> [--user <addr>] [--json]
 *   --update は本文・宛先・件名（添付を含むメッセージ全体）を置換。作成と同じ宛先/CC規則と本文送信ガードを適用。
 *   node tools/gmail-draft.mjs --send <draftId> [--user <addr>] [--booth] [--ack-consistency <理由>] [--ack-attachment <理由>] [--json]
 *   node tools/gmail-draft.mjs --forward <messageId> --to <addr> [--cc <addr>] [--body <前置き> | --body-file <path>] [--user <addr>] [--from <addr>] [--booth] [--dry-run] [--json]
 *   返信作成: --thread-id <threadId>（返信先ヘッダ・省略時の件名を自動取得）
 *   node tools/gmail-draft.mjs --delete <draftId> [--user <addr>] [--json]
 *   node tools/gmail-draft.mjs --to <addr> [--cc <addr>] --subject <件名>
 *     (--body <本文> | --body-file <path>) [--attach <path>]... [--ack-attachment <理由>] [--thread-id <threadId>] [--user <addr>] [--from <addr>] [--booth] [--dry-run] [--json]
 *   --from は From ヘッダのみ差し替え（DWD の sub は --user のまま）。orgiast.jp ドメインのみ許可。
 *   宛先は裸のメールアドレス（複数はカンマ区切り、またはオプションを反復）。
 *   --check はトークン取得だけ。--send はスレッド全体との整合性を自動検査する。
 * 終了コード: 0 成功 / 3 内部宛 / 2 設定エラー / 1 その他。
 */
import fs from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';
import { DEFAULT_KEY, mintDwdToken as mintDefaultToken, safeFailure } from './lib/gmail-auth.mjs';
export { classifyTokenError } from './lib/gmail-auth.mjs';
import { tryRelayToken } from './lib/seisaku-gmail-token.mjs';
import { loadLedger, isInternal, extractAddresses, shouldBlockInternal } from './internal-recipient-gmail-guard.mjs';
import { bodyHash, checkConsistency, statePath, mimeText, render as renderConsistency } from './mail-consistency-check.mjs';
import { assertContextApproved, latestOf, recordOutbound } from './lib/send-context.mjs';
import { assertExternalLinks, checkLiveLinks } from './share-before-send-gate.mjs';
import { assertSendConsistency, afterSendCleanup } from './send-consistency-check.mjs';
import { checkChannelReply, assertReplyCheck } from './lib/pre-send-reply-check.mjs';
import { fetchHistory as fetchSendHistory } from './send-context-check.mjs';
import { validateWeekdays } from './lib/weekday-validator.mjs';
import { findSecretaryBookingUrls, SECRETARY_BOOKING_URL_REASON } from './lib/secretary-booking-url.mjs';
import { acquireSendDedupe, SendDedupeError } from './lib/send-dedupe.mjs';
import { applyBoothCc } from './lib/booth-sales-cc.mjs';
import { applyInvoiceCc, draftAttachmentNames } from './lib/invoice-cc.mjs';
import { assertNoHandback, stripHumanOnly, hasHumanOnly } from './lib/handback-guard.mjs';

import { prepareTemaSend, parkTemaBlocked } from './lib/unattended-tema.mjs';
import { parseTemaRecord } from './lib/tema-check.mjs';
import { registerCard } from './lib/approval-cards.mjs';
import { checkAttachments, loadConfig as loadAttachmentConfig } from './lib/confidential-attachment.mjs';
import { fetchAttachments, hasExternalRecipient, decodeMimeSubject } from './lib/confidential-attachment-gmail.mjs';
import { checkRecipientHistory } from './lib/recipient-history.mjs';
import { checkOutboundPremise } from './lib/outbound-premise.mjs';
import { searchGmail } from './gmail-search.mjs';

const BOOTH_CC = 'satou@orgiast.jp';
const INVOICE_CC = 'keiri2@orgiast.jp';

export const GMAIL_COMPOSE_SCOPE = 'https://www.googleapis.com/auth/gmail.compose';
export const GMAIL_READONLY_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
export const DEFAULT_USER = 'seisaku-team@orgiast.jp';
// 既定パスはハードコードしない（旧既定値はディレクトリ名の打ち間違いで鍵を見失っていた。2026-10-23 実測）。
const SCOPES = ['gmail.readonly', 'gmail.compose', 'gmail.send'].map(s => `https://www.googleapis.com/auth/${s}`);
const b64url = value => Buffer.from(value).toString('base64url');
const configError = () => Object.assign(new Error('設定を確認してください（引数・入力ファイル・SA キー）。'), { errorKind: 'configuration_error' });

/** 送信前に差し戻し文面を止める。HUMAN-ONLY タグは先方に見せないので、除去後の本文が変わる場合は下書き更新が必要。 */
export function assertGmailBodySendable(text, { env = process.env, skipHandbackGuard = false, home, temaRecord } = {}) {
  if (!skipHandbackGuard) assertNoHandback(text, { env, home, temaRecord, channel: 'gmail' });
  const stripped = stripHumanOnly(text);
  if (hasHumanOnly(text)) {
    throw Object.assign(new Error('下書き本文の [HUMAN-ONLY: ...] を外してから送ってください。タグは送信許可の印で、先方には見せません。'), { errorKind: 'handback_tag_present', code: 'HANDBACK_TAG_UNSTRIPPED', stripped });
  }
  if (parseTemaRecord(text)) throw Object.assign(new Error('下書きに [TEMA-CHECK] が残っています。記録は送信前に外れます。下書き作成経路で保存し直してください。'), { code: 'TEMA_TAG_UNSTRIPPED', errorKind: 'tema_tag_present' });
  return stripped;
}


function addresses(value, required = false) {
  const list = (Array.isArray(value) ? value : [value ?? '']).flatMap(v => {
    if (typeof v !== 'string' || /[\r\n]/u.test(v)) throw configError();
    return v.split(',').map(s => s.trim());
  });
  if (!required && (!list.length || (list.length === 1 && !list[0]))) return [];
  if (!list.length || list.some(s => !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/iu.test(s))) throw configError();
  return list;
}

const MIME_TYPES = { '.pdf':'application/pdf','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.csv':'text/csv','.txt':'text/plain','.xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','.docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
export function encodedWord(value) { return `=?UTF-8?B?${Buffer.from(value).toString('base64')}?=`; }
export function buildRawMessage({ from, to, cc, subject, body, inReplyTo, references, attachments = [], extraHeaders = [] }) {
  if (inReplyTo !== undefined && (typeof inReplyTo !== 'string' || !/^<[^<>\s]+@[^<>\s]+>$/u.test(inReplyTo))) throw configError();
  if (references !== undefined && (typeof references !== 'string' || /[\r\n]/u.test(references))) throw configError();
  const sender = addresses(from, true);
  if (sender.length !== 1 || typeof subject !== 'string' || /[\r\n]/u.test(subject) || typeof body !== 'string') throw configError();
  // encoded-word は UTF-8 文字の途中で切らず、RFC の 75 文字制限内で折り返す。
  const chunks = [];
  let chunk = '';
  for (const char of subject) {
    if (Buffer.byteLength(chunk + char) > 42) { chunks.push(chunk); chunk = ''; }
    chunk += char;
  }
  chunks.push(chunk);
  const encodedSubject = chunks.map(s => `=?UTF-8?B?${Buffer.from(s).toString('base64')}?=`).join('\r\n ');
  const copy = addresses(cc);
  const headers = [
    `From: ${sender[0]}`, `To: ${addresses(to, true).join(', ')}`,
    ...(copy.length ? [`Cc: ${copy.join(', ')}`] : []),
    `Subject: ${encodedSubject}`,
    ...(inReplyTo ? [`In-Reply-To: ${inReplyTo}`, `References: ${references || inReplyTo}`] : []),
    ...extraHeaders.map(([name, value]) => {
      if (!/^X-[A-Za-z0-9-]+$/u.test(name) || typeof value !== 'string' || /[\r\n]/u.test(value)) throw configError();
      return `${name}: ${value}`;
    }), 'MIME-Version: 1.0',
  ];
  const encodedBody = Buffer.from(body.replace(/\r\n|\r|\n/gu, '\r\n')).toString('base64');
  if (!attachments.length) return b64url(`${[...headers, 'Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64'].join('\r\n')}\r\n\r\n${(encodedBody.match(/.{1,76}/gu) ?? []).join('\r\n')}\r\n`);
  const boundary = `orgiast_${crypto.randomBytes(12).toString('hex')}`;
  const parts = [`--${boundary}`, 'Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', (encodedBody.match(/.{1,76}/gu) ?? []).join('\r\n')];
  for (const attachment of attachments) {
    const name = attachment.name; const type = attachment.type ?? MIME_TYPES[(name.match(/\.[^.]+$/u)?.[0] ?? '').toLowerCase()] ?? 'application/octet-stream';
    const data = Buffer.from(attachment.data).toString('base64').match(/.{1,76}/gu)?.join('\r\n') ?? '';
    parts.push(`--${boundary}`, `Content-Type: ${type}; name="${encodedWord(name)}"`, 'Content-Transfer-Encoding: base64', `Content-Disposition: attachment; filename="${encodedWord(name)}"`, '', data);
  }
  parts.push(`--${boundary}--`, '');
  return b64url(`${[...headers, `Content-Type: multipart/mixed; boundary="${boundary}"`].join('\r\n')}\r\n\r\n${parts.join('\r\n')}`);
}

function decodeHeader(value = '') {
  return value.replace(/=\?UTF-8\?B\?([^?]+)\?=/giu, (_m, data) => Buffer.from(data, 'base64').toString('utf8'));
}
function parseHeaders(text) {
  const unfolded = text.replace(/\r?\n[ \t]+/gu, ' ');
  const map = new Map();
  for (const line of unfolded.split(/\r?\n/u)) {
    const match = line.match(/^([^:]+):\s*(.*)$/u);
    if (match) map.set(match[1].toLowerCase(), match[2]);
  }
  return map;
}
function decodePart(body, encoding = '') {
  if (/base64/iu.test(encoding)) return Buffer.from(body.replace(/\s/gu, ''), 'base64').toString('utf8');
  if (/quoted-printable/iu.test(encoding)) return body.replace(/=\r?\n/gu, '').replace(/=([0-9A-F]{2})/giu, (_m, hex) => String.fromCharCode(parseInt(hex, 16)));
  return body;
}
function findPlainText(source) {
  const split = source.search(/\r?\n\r?\n/u);
  if (split < 0) return '';
  const separator = source.slice(split).match(/^\r?\n\r?\n/u)?.[0] ?? '\r\n\r\n';
  const headers = parseHeaders(source.slice(0, split));
  const body = source.slice(split + separator.length);
  const contentType = headers.get('content-type') ?? 'text/plain';
  const boundary = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/iu)?.slice(1).find(Boolean);
  if (/^multipart\//iu.test(contentType) && boundary) {
    for (const part of body.split(`--${boundary}`).slice(1)) {
      if (part.startsWith('--')) break;
      const text = findPlainText(part.replace(/^\r?\n/u, ''));
      if (text) return text;
    }
    return '';
  }
  return /^text\/plain/iu.test(contentType) ? decodePart(body, headers.get('content-transfer-encoding')) : '';
}
export function buildForwardRaw({ from, to, cc, preface = '', messageId, originalRaw }) {
  if (typeof messageId !== 'string' || !/^[A-Za-z0-9_-]+$/u.test(messageId)) throw configError();
  const original = Buffer.from(originalRaw, 'base64url');
  const source = original.toString('utf8');
  const split = source.search(/\r?\n\r?\n/u);
  const headers = parseHeaders(split < 0 ? source : source.slice(0, split));
  const subject = decodeHeader(headers.get('subject') ?? '(件名なし)');
  const forwardedSubject = /^Fwd:/iu.test(subject) ? subject : `Fwd: ${subject}`;
  const fields = [['From', 'from'], ['Date', 'date'], ['Subject', 'subject'], ['To', 'to'], ['Cc', 'cc']]
    .flatMap(([label, key]) => headers.has(key) ? [`${label}: ${decodeHeader(headers.get(key))}`] : []);
  const body = `${preface ? `${preface.replace(/\r\n|\r|\n/gu, '\n')}\n\n` : ''}---------- Forwarded message ---------\n${fields.join('\n')}\n\n${findPlainText(source)}`;
  const safeName = subject.replace(/[\\/:*?"<>|\x00-\x1f]/gu, '_').slice(0, 120) || 'forwarded-message';
  const raw = buildRawMessage({ from, to, cc, subject: forwardedSubject, body,
    attachments: [{ name: `${safeName}.eml`, type: 'message/rfc822', data: original }],
    extraHeaders: [['X-Orgiast-Forward', messageId]],
  });
  if (Buffer.from(raw, 'base64url').byteLength > 25 * 1024 * 1024) throw Object.assign(new Error('転送メールが25MBを超えています。'), { errorKind: 'too_large' });
  return raw;
}

async function fetchMessageRaw({ user, id, fetchImpl, getToken }) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]+$/u.test(id)) throw configError();
  const token = await getToken({ user, scope: SCOPES[0] });
  const res = await fetchImpl(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=raw`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(25000) });
  if (!res.ok) throw new Error('Gmail API 失敗');
  const json = await res.json();
  if (typeof json.raw !== 'string' || !json.raw) throw new Error('元メールを取得できません');
  return json.raw;
}

export function renderChatDisplay({ to, cc, subject = '', body = '' }) {
  const copy = addresses(cc);
  return `宛先：${addresses(to, true).join(', ')}${copy.length ? `\nCc：${copy.join(', ')}` : ''}\n用件：${subject}\n本文：\n${body}`;
}

export function guardRecipients(input, ledger) {
  const recipients = [...new Set([...addresses(input.to, true), ...addresses(input.cc), ...addresses(input.bcc)].map(s => s.toLowerCase()))];
  const internal = recipients.filter(addr => isInternal(addr, ledger));
  return shouldBlockInternal({ to: input.to, cc: input.cc, bcc: input.bcc }, ledger)
    ? { blocked: true, internal, chatDisplay: renderChatDisplay(input) }
    : { blocked: false, internal: [] };
}

export async function mintDwdToken({ user, keyPath = DEFAULT_KEY, scope, fetchImpl = gwsFetch, statePath }) {
  const token = await tryRelayToken({ keyPath, impersonate: user, scope, fetchImpl, statePath });
  return token ?? mintDefaultToken({ user, keyPath, scope, fetchImpl });
}

export async function probeScopes({ user = DEFAULT_USER, keyPath = DEFAULT_KEY, scopes = SCOPES, mintToken = mintDwdToken, fetchImpl = gwsFetch }) {
  const results = [];
  for (const scope of scopes) {
    try {
      const token=await mintToken({ user, keyPath, scope });
      if(token===GWS_MARKER){const response=await fetchImpl('https://gmail.googleapis.com/gmail/v1/users/me/profile',{headers:{Authorization:`Bearer ${token}`}});if(!response.ok)throw Error('GWS profile unavailable');}
      results.push({ scope, ok: true });
    } catch (error) { results.push({ scope, ok: false, ...safeFailure(error) }); }
  }
  return results;
}

async function getReplyHeaders({ user, threadId, fetchImpl, getToken }) {
  const token = await getToken({ user, scope: SCOPES[0] });
  const query = new URLSearchParams({ format: 'metadata' });
  for (const name of ['Message-ID', 'References', 'Subject']) query.append('metadataHeaders', name);
  const res = await fetchImpl(`https://gmail.googleapis.com/gmail/v1/users/me/threads/${threadId}?${query}`, {
    method: 'GET', signal: AbortSignal.timeout(25000), headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw Object.assign(new Error('Gmail API 失敗'), {
    errorKind: res.status === 403 ? 'forbidden_no_access' : res.status === 401 ? 'unauthorized' : 'error',
  });
  const thread = await res.json();
  const parent = thread.messages?.findLast(message => !message.labelIds?.includes('DRAFT'));
  const headers = parent?.payload?.headers;
  if (!Array.isArray(headers)) throw new Error('返信先がありません');
  const header = name => headers.find(h => String(h.name).toLowerCase() === name)?.value;
  const inReplyTo = header('message-id');
  if (!inReplyTo) throw new Error('返信先の Message-ID がありません');
  const references = header('references');
  return { inReplyTo, references: references ? `${references} ${inReplyTo}` : inReplyTo, subject: header('subject') ?? '' };
}

async function writeDraft({ id, user = DEFAULT_USER, raw, threadId, fetchImpl = gwsFetch, getToken, home, temaRecord, addItemImpl }) {
  try {
    let source = Buffer.from(raw, 'base64url').toString('utf8');
    const originalBody = findPlainText(source);
    await prepareTemaSend(originalBody, { home, temaRecord, channel: 'gmail', source: 'gmail-draft-create', addItemImpl });
    const cleanBody = stripHumanOnly(originalBody);
    if (cleanBody !== originalBody) {
      const encoded = Buffer.from(cleanBody.replace(/\r\n|\r|\n/g, '\r\n')).toString('base64').match(/.{1,76}/g)?.join('\r\n') || '';
      const plainPart = /(Content-Type: text\/plain[^\r\n]*\r?\nContent-Transfer-Encoding: base64\r?\n\r?\n)[A-Za-z0-9+/=\r\n]*/i;
      if (!plainPart.test(source)) throw Error('記録を除去できない MIME 形式です');
      source = source.replace(plainPart, (_m, header) => header + encoded + '\r\n');
      raw = Buffer.from(source).toString('base64url');
    }
    const token = await (getToken ?? (args => mintDwdToken({ ...args, fetchImpl })))({ user, scope: GMAIL_COMPOSE_SCOPE });
    const res = await fetchImpl(`https://gmail.googleapis.com/gmail/v1/users/me/drafts${id === undefined ? '' : `/${id}`}`, {
      method: id === undefined ? 'POST' : 'PUT', signal: AbortSignal.timeout(25000),
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: { raw, ...(threadId ? { threadId } : {}) } }),
    });
    if (!res.ok) throw Object.assign(new Error('Gmail API 失敗'), {
      errorKind: res.status === 403 ? 'forbidden_no_access' : res.status === 401 ? 'unauthorized' : 'error',
    });
    const json = await res.json();
    if (typeof json?.id !== 'string' || !json.id) throw new Error('下書き ID がありません');
    const headers = parseHeaders(source.split(/\r?\n\r?\n/)[0]);
    registerCard({ draftId: json.id, to: headers.get('to'), subject: decodeHeader(headers.get('subject')), channel: 'gmail', shownTo: user }, { home });
    return { id: json.id, messageId: json.message?.id, threadId: json.message?.threadId };
  } catch (error) { if (/^TEMA_|^HANDBACK_/.test(error.code || '')) throw error; throw Object.assign(new Error(safeFailure(error).error), safeFailure(error)); }
}

export async function createDraft(options) {
  return writeDraft({ ...options, id: undefined });
}

/** 既存下書きのメッセージ全体を置換する。送信・削除は行わない。 */
export function updateDraft({ id, ...options }) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]+$/u.test(id)) throw configError();
  return writeDraft({ ...options, id });
}

export async function deleteDraft({ user = DEFAULT_USER, id, fetchImpl = gwsFetch, getToken }) {
  try {
    // ID を単一の URL パス要素に限定し、別エンドポイントへの遷移を防ぐ。
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]+$/u.test(id)) throw configError();
    const token = await (getToken ?? (args => mintDwdToken({ ...args, fetchImpl })))({ user, scope: GMAIL_COMPOSE_SCOPE });
    const res = await fetchImpl(`https://gmail.googleapis.com/gmail/v1/users/me/drafts/${id}`, {
      method: 'DELETE', signal: AbortSignal.timeout(25000),
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 204) return { deleted: true, id };
    if (res.status === 404) return { deleted: false, id, errorKind: 'not_found' };
    throw Object.assign(new Error('Gmail API 失敗'), {
      errorKind: res.status === 403 ? 'forbidden_no_access' : res.status === 401 ? 'unauthorized' : 'error',
    });
  } catch (error) { throw Object.assign(new Error(safeFailure(error).error), safeFailure(error)); }
}

async function fetchDraftBody({ user, id, fetchImpl, getToken }) {
  const token = await getToken({ user, scope: GMAIL_COMPOSE_SCOPE });
  const res = await fetchImpl(`https://gmail.googleapis.com/gmail/v1/users/me/drafts/${id}?format=full`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(25000) });
  if (!res.ok) throw new Error('Gmail API 失敗');
  return mimeText((await res.json())?.message?.payload).text;
}

export function fullDraftText(payload, { includeAlternatives = false } = {}) {
  const plain = [], html = [];
  function walk(part) {
    if (!part || part.filename) return;
    if (part.body?.data) {
      const text = Buffer.from(part.body.data, 'base64url').toString('utf8');
      (part.mimeType === 'text/html' ? html : plain).push(text);
    }
    for (const child of part.parts || []) walk(child);
  }
  walk(payload);
  return (includeAlternatives ? [...plain, ...html] : plain.length ? plain : html).join('\n');
}

async function inspectOutbound({ to, cc, bcc, body, ledger, user, fetchImpl, getToken, readonlyToken,
  recipientHistoryCheck = checkRecipientHistory, premiseCheck = checkOutboundPremise, searchImpl,
  premiseSources, judge, ackRecipient, ackPremise }) {
  const external = addr => !isInternal(addr, ledger) && !/@(?:[^@]+\.)?orgiast\.jp$/i.test(addr);
  if (!extractAddresses({ to, cc, bcc }).some(external)) return {};
  const search = searchImpl ?? (options => searchGmail({ ...options, fetchImpl,
    getToken: ({ impersonate, scope }) => (impersonate === user && readonlyToken)
      ? readonlyToken : getToken({ user: impersonate, scope }),
  }));
  const recipientHistory = await recipientHistoryCheck({
    to: extractAddresses({ to }).filter(external), cc: extractAddresses({ cc }).filter(external),
    body, user, search, ack: ackRecipient,
  });
  const outboundPremise = await premiseCheck({ body, sources: premiseSources, judge, ack: ackPremise });
  return { recipientHistory, outboundPremise };
}

/** Read the existing MIME headers before sending; include hidden Bcc recipients. */
export async function sendDraft({ user = DEFAULT_USER, id, ledger = loadLedger(), fetchImpl = gwsFetch, getToken, draft: suppliedDraft, holdId, allowRepeat, home, acquireDedupe = acquireSendDedupe, env = process.env, skipHandbackGuard = false, consistencyCheck = assertSendConsistency, cleanup = afterSendCleanup, consistencyDeps = {}, draftReadAt, temaRecord, ackConsistency,
  recipientHistoryCheck, premiseCheck, searchImpl, premiseSources, judge, ackRecipient, ackPremise, readonlyToken, beforeDispatch }) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]+$/u.test(id)) throw configError();
  const token = await (getToken ?? (args => mintDwdToken({ ...args, fetchImpl })))({ user, scope: GMAIL_COMPOSE_SCOPE });
  const request = async (url, options = {}) => {
    const res = await fetchImpl(url, { ...options, signal: AbortSignal.timeout(25000),
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } });
    if (!res.ok) throw Object.assign(new Error('Gmail API 失敗'), {
      errorKind: res.status === 403 ? 'forbidden_no_access' : res.status === 401 ? 'unauthorized' : 'error',
    });
    return res.json();
  };
  const draft = suppliedDraft ?? await request(`https://gmail.googleapis.com/gmail/v1/users/me/drafts/${id}?format=full`);
  const headers = draft?.message?.payload?.headers;
  if (!Array.isArray(headers)) throw new Error('下書きの宛先を取得できません');
  const values = name => headers.filter(h => String(h.name).toLowerCase() === name).map(h => h.value);
  const recipientFields = { to: values('to'), cc: values('cc'), bcc: values('bcc') };
  const recipients = extractAddresses(recipientFields);
  if (!recipients.length) throw new Error('下書きの宛先がありません');
  const internal = recipients.filter(addr => isInternal(addr, ledger));
  const isForward = values('x-orgiast-forward').some(value => /^[A-Za-z0-9_-]+$/u.test(value));
  if (shouldBlockInternal(recipientFields, ledger) && !isForward) throw Object.assign(new Error('内部宛は Discord で連絡してください。'), { errorKind: 'internal_recipient', internal });
  const draftBody = fullDraftText(draft?.message?.payload);
  try { assertGmailBodySendable(draftBody, { env, skipHandbackGuard, home, temaRecord }); }
  catch (error) { await parkTemaBlocked(draftBody, error, { home, to: values('to'), source: 'gmail-draft-send', ...consistencyDeps }); throw error; }
  const guard = await acquireDedupe({ recipients: values('to'), body: draftBody, allowRepeat, home });
  try {
    const checkInput = { channel:'gmail', account:user, to:values('to'), cc:values('cc'), subject:values('subject').join(' '), text:draftBody, holdId, draftId:id, threadId:draft.message?.threadId, draftReadAt, ackConsistency };
    const checked = await consistencyCheck(checkInput, { home, fetchImpl, getToken, ...consistencyDeps });
    const checks = await inspectOutbound({ ...recipientFields, body: draftBody, user, ledger, fetchImpl,
      getToken: getToken ?? (options => mintDwdToken({ ...options, fetchImpl })), readonlyToken,
      recipientHistoryCheck, premiseCheck, searchImpl, premiseSources, judge, ackRecipient, ackPremise });
    if (checks.recipientHistory?.decision === 'block') {
      throw Object.assign(new Error(checks.recipientHistory.reason), { code: 'RECIPIENT_HISTORY', errorKind: 'recipient_history', checks });
    }
    if (checks.outboundPremise?.decision === 'block') {
      throw Object.assign(new Error(checks.outboundPremise.reason), { code: 'OUTBOUND_PREMISE', errorKind: 'outbound_premise', checks });
    }
    const shareText = [...values('subject'), fullDraftText(draft.message.payload, { includeAlternatives: true })].join('\n');
    if (internal.length !== recipients.length) await assertExternalLinks(shareText);
    else {
      const result = await checkLiveLinks(shareText, recipients);
      if (result.decision !== 'pass') throw Error(`[SHARE-BEFORE-SEND] ${result.reason}`);
    }
    if (beforeDispatch) await beforeDispatch();
    const sent = await request('https://gmail.googleapis.com/gmail/v1/users/me/drafts/send', {
      method: 'POST', body: JSON.stringify({ id }),
    });
    if (!sent?.id || !sent?.threadId) throw new Error('送信結果の ID がありません');
    guard.recordSuccess({ channel: 'gmail', transport: 'gmail-draft', messageId: sent.id, threadId: sent.threadId, draftId: id });
    const cleanupResult = await cleanup({ ...checkInput, scheduledSends:checked?.input?.scheduledSends, sentMessageId:sent.id }, { home,
      getDraft: draftId => fetchImpl(`https://gmail.googleapis.com/gmail/v1/users/me/drafts/${encodeURIComponent(draftId)}`, {headers:{Authorization:`Bearer ${token}`}}),
      deleteDraft: draftId => fetchImpl(`https://gmail.googleapis.com/gmail/v1/users/me/drafts/${encodeURIComponent(draftId)}`, {method:'DELETE',headers:{Authorization:`Bearer ${token}`}}),
    });
    return { ...(checks.recipientHistory?.acknowledged || checks.outboundPremise?.acknowledged ? checks : {}), sentMessageId: sent.id, threadId: sent.threadId, to: values('to').join(', '), subject: values('subject').join(' '), ...(cleanupResult?.cardNotice ? { cardNotice: cleanupResult.cardNotice } : {}), cleanup:cleanupResult };
  } catch (error) { guard.release(); throw error; }
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i];
    if (['--check', '--json', '--dry-run', '--booth'].includes(name)) { args[name.slice(2)] = true; continue; }
    if (!['--to', '--cc', '--subject', '--body', '--body-file', '--user', '--from', '--update', '--delete', '--send', '--forward', '--thread-id', '--in-reply-to', '--attach', '--ack-consistency', '--ack-attachment', '--ack-recipient', '--ack-premise', '--premise-source', '--allow-repeat', '--hold-id', '--tema-record'].includes(name) || i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw configError();
    const field = name.slice(2);
    const value = argv[++i];
    if (field === 'to' || field === 'cc' || field === 'attach' || field === 'premise-source') (args[field] ??= []).push(value);
    else { if (Object.hasOwn(args, field)) throw configError(); args[field] = value; }
  }
  return args;
}

/** deps: stdout(text), loadLedger(), readFile(path), mintToken(options), getToken(options), fetchImpl. */
export async function runCli({ argv = process.argv.slice(2), deps = {} } = {}) {
  const stdout = deps.stdout ?? (text => console.log(text));
  const jsonMode = argv.includes('--json');
  let user = DEFAULT_USER;
  let fromAddr = user;
  let action = argv.includes('--send') ? 'send' : argv.includes('--forward') ? 'forward' : argv.includes('--delete') ? 'delete' : argv.includes('--check') ? 'check' : argv.includes('--dry-run') ? 'dry-run' : argv.includes('--update') ? 'update-draft' : 'create-draft';
  let deletionId;
  let attachmentCheck;
  const emit = (report, human) => stdout(jsonMode ? JSON.stringify({ action, user, ...(fromAddr !== user ? { from: fromAddr } : {}), ...(attachmentCheck ? { attachmentCheck } : {}), ...report }) : human);
  try {
    const args = parseArgs(argv);
    if (Object.hasOwn(args, 'update') && (
      !/^[A-Za-z0-9_-]+$/u.test(args.update) ||
      ['send', 'delete', 'check', 'forward', 'allow-repeat', 'ack-consistency'].some(k => Object.hasOwn(args, k)) ||
      !Object.hasOwn(args, 'subject')
    )) throw configError();
    if (Object.hasOwn(args, 'ack-attachment') && !args['ack-attachment'].trim()) throw configError();
    const inspectAttachments = async attachments => {
      attachmentCheck = await checkAttachments(attachments, { config: deps.attachmentConfig ?? loadAttachmentConfig(), deps: deps.attachmentDeps });
      if (attachmentCheck.blocked.length) { emit({ ok: false, errorKind: 'confidential_attachment', blocked: attachmentCheck.blocked }, '社外宛ての添付に社内情報を検出しました。添付を差し替えてください。'); return false; }
      if (attachmentCheck.unreadable.length && !args['ack-attachment']) { emit({ ok: false, errorKind: 'attachment_unreadable', unreadable: attachmentCheck.unreadable }, '添付の中身を読めません。確認した理由を --ack-attachment に指定してください。'); return false; }
      if (attachmentCheck.unreadable.length) attachmentCheck.acknowledgedReason = args['ack-attachment'];
      return true;
    };
    let temaRecord = args['tema-record'] ? (deps.readFile ?? (p => fs.readFileSync(p, 'utf8')))(args['tema-record']) : undefined;
    if (temaRecord) { try { const parsed = JSON.parse(temaRecord); temaRecord = parsed.record ?? parsed; } catch { /* テキストの記録ブロック */ } }
    deletionId = args.delete;
    const senders = addresses(args.user ?? DEFAULT_USER, true);
    if (senders.length !== 1) throw configError();
    user = senders[0];
    fromAddr = user;
    if (Object.hasOwn(args, 'from')) {
      const fromSenders = addresses(args.from, true);
      if (fromSenders.length !== 1) throw configError();
      if (!fromSenders[0].toLowerCase().endsWith('@orgiast.jp')) throw configError();
      fromAddr = fromSenders[0];
    }
    const fetchImpl = deps.fetchImpl ?? gwsFetch;
    const mintToken = deps.mintToken ?? (options => mintDwdToken({ ...options, fetchImpl }));
    const gateOptions = {
      recipientHistoryCheck: deps.recipientHistoryCheck, premiseCheck: deps.premiseCheck,
      searchImpl: deps.searchImpl, judge: deps.judge, ackRecipient: args['ack-recipient'], ackPremise: args['ack-premise'],
      premiseSources: (args['premise-source'] ?? []).map(file => {
        try { return { title: path.basename(file), text: (deps.readFile ?? fs.readFileSync)(file, 'utf8') }; }
        catch { throw configError(); }
      }),
    };
    const preview = async ({ to, cc, body }, getToken) => {
      const checks = await inspectOutbound({ to, cc, body, user, fetchImpl, getToken, ...gateOptions,
        ledger: (deps.loadLedger ?? loadLedger)(), readonlyToken: deps.readonlyToken });
      for (const check of Object.values(checks)) {
        if (check.decision === 'block') (deps.stderr ?? console.error)('⚠ 送信時に止まります: ' + check.reason);
      }
      return checks;
    };
    if (Object.hasOwn(args, 'forward')) {
      if (['send', 'delete', 'check', 'subject', 'thread-id', 'in-reply-to', 'attach', 'ack-consistency', 'ack-attachment'].some(k => Object.hasOwn(args, k)) || !Object.hasOwn(args, 'to') || (Object.hasOwn(args, 'body') && Object.hasOwn(args, 'body-file'))) throw configError();
      let preface = args.body ?? '';
      if (args['body-file'] !== undefined) { try { preface = (deps.readFile ?? (p => fs.readFileSync(p, 'utf8')))(args['body-file']); } catch { throw configError(); } }
      const getToken = deps.getToken ?? (options => mintToken({ ...options, keyPath: DEFAULT_KEY }));
      const originalRaw = await (deps.fetchMessageRaw ?? (options => fetchMessageRaw({ ...options, fetchImpl, getToken })))({ user, id: args.forward });
      const originalSource = Buffer.from(originalRaw, 'base64url').toString('utf8');
      const originalHeaderEnd = originalSource.search(/\r?\n\r?\n/u);
      const originalSubject = decodeHeader(parseHeaders(originalHeaderEnd < 0 ? originalSource : originalSource.slice(0, originalHeaderEnd)).get('subject') ?? '');
      const boothCc = applyBoothCc({ to: args.to, cc: args.cc, body: `${preface}\n${originalSource}`, booth: args.booth });
      const invoiceCc = applyInvoiceCc({ to: args.to, cc: boothCc.cc, subject: originalSubject, body: preface });
      const raw = buildForwardRaw({ from: fromAddr, to: args.to, cc: invoiceCc.cc, preface, messageId: args.forward, originalRaw });
      const ccReport = { ...await preview({ to: args.to, cc: invoiceCc.cc, body: preface }, getToken), ...(boothCc.added ? { boothCcAdded: BOOTH_CC } : {}), ...(invoiceCc.added ? { invoiceCcAdded: INVOICE_CC } : {}) };
      const ccHuman = `${boothCc.added ? `\nboothCcAdded: ${BOOTH_CC}` : ''}${invoiceCc.added ? `\ninvoiceCcAdded: ${INVOICE_CC}` : ''}`;
      if (args['dry-run']) { emit({ ok: true, ...ccReport, raw, headers: Buffer.from(raw, 'base64url').toString('utf8').split('\r\n\r\n')[0] }, `raw: ${raw}${ccHuman}`); return 0; }
      const result = await createDraft({ user, raw, fetchImpl, getToken, home: deps.home, temaRecord, addItemImpl: deps.addItemImpl });
      emit({ ok: true, ...ccReport, ...result }, `転送下書きを作成しました: ${result.id} (${user})${ccHuman}`);
      return 0;
    }
    if (Object.hasOwn(args, 'send')) {
      if (['delete', 'check', 'to', 'cc', 'subject', 'body', 'body-file', 'dry-run', 'thread-id', 'in-reply-to', 'attach'].some(k => Object.hasOwn(args, k))) throw configError();
      if (!/^[A-Za-z0-9_-]+$/u.test(args.send)) throw configError();
      const getToken = deps.getToken ?? (options => mintToken({ ...options, keyPath: DEFAULT_KEY }));
      const readonlyToken = deps.readonlyToken ?? (await getToken({ user, scope: GMAIL_READONLY_SCOPE }));
      const token = await getToken({ user, scope: GMAIL_COMPOSE_SCOPE });
      const draftResponse = await fetchImpl(`https://gmail.googleapis.com/gmail/v1/users/me/drafts/${args.send}?format=full`, {
        headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(25000),
      });
      if (!draftResponse.ok) throw new Error('Gmail API 失敗');
      const draft = await draftResponse.json();
      const headers = draft?.message?.payload?.headers;
      const sendHeaders = Object.fromEntries((headers || []).map(h=>[h.name.toLowerCase(),h.value]));
      const draftText = fullDraftText(draft?.message?.payload);
      // 必須検査の理由付き例外は他PC状態の取得不能だけ。重複・日付などは停止する。
      await (deps.consistencyCheck ?? assertSendConsistency)({channel:'gmail',account:user,to:sendHeaders.to,cc:sendHeaders.cc,subject:sendHeaders.subject,text:draftText,draftId:args.send,threadId:draft.message?.threadId,ackConsistency:args['ack-consistency']}, {home:deps.home,fetchImpl,getToken,appendLedger:deps.appendLedger,...deps.consistencyDeps});
      const isForward = Array.isArray(headers) && headers.some(header => String(header.name).toLowerCase() === 'x-orgiast-forward'
        && /^[A-Za-z0-9_-]+$/u.test(header.value));
      const inspect = deps.inspectDraft ?? (async () => {
        const result = await checkConsistency({ target: args.send, draftId: args.send, user, deps: { fetchImpl, getToken: deps.readonlyToken, llm: deps.llm } });
        return result;
      });
      let consistency = 'skipped_forward';
      if (!isForward) try {
        const file = statePath(args.send, deps.home);
        const cached = (deps.readState ?? (p => JSON.parse(fs.readFileSync(p, 'utf8'))))(file);
        const age = Date.now() - Date.parse(cached.checkedAt);
        const current = await (deps.getDraftBody ?? (options => fetchDraftBody({ ...options, fetchImpl, getToken })))({ user, id: args.send });
        consistency = age <= 86400000 && cached.bodyHash === bodyHash(current) ? cached : await inspect();
      } catch { consistency = await inspect(); }
      const draftHeader = name => (headers ?? []).filter(header => String(header.name).toLowerCase() === name).map(header => header.value);
      // 差し戻しガードは社内の人へ AI で済む作業を戻さないためのもの。
      // 顧客への質問まで同じ敬語パターンで止めると、通常の社外返信を誤検知する。
      // 内外混在は社内受信者にも届くため、全宛先が社外の場合だけ
      // handback 検査を省略する。
      const sendRecipients = extractAddresses({ to: draftHeader('to'), cc: draftHeader('cc'), bcc: draftHeader('bcc') });
      const externalOnly = sendRecipients.length > 0
        && sendRecipients.every(address => !isInternal(address, (deps.loadLedger ?? loadLedger)()));
      const draftSubject = draftHeader('subject').join(' ');
      // 整合性検査の直後・CC 検査の前に、実際の下書きの添付を取り直す。
      if (decodeMimeSubject(draftSubject).startsWith((deps.attachmentConfig ?? loadAttachmentConfig()).subjectPrefix)) {
        emit({ ok: false, errorKind: 'confidential_subject_marked' }, '送信禁止の印がある下書きは送信できません。'); return 2;
      }
      if (hasExternalRecipient({ to: draftHeader('to'), cc: draftHeader('cc'), bcc: draftHeader('bcc') }, (deps.loadLedger ?? loadLedger)())) {
        let attached;
        try { attached = await fetchAttachments(draft.message, { token: readonlyToken, fetchImpl }); }
        catch { attachmentCheck = { ok: false, blocked: [], skipped: [], unreadable: [{ reason: 'Gmail 添付の取得に失敗しました' }] }; emit({ ok: false, errorKind: 'attachment_unreadable' }, '添付を取得できないため送信しません。'); return 2; }
        if (attached.length && !await inspectAttachments(attached)) return 2;
      }
      const boothCc = applyBoothCc({ to: draftHeader('to'), cc: draftHeader('cc'), subject: draftSubject, body: draftText, booth: args.booth });
      if (boothCc.added) {
        emit({ ok: false, errorKind: 'booth_cc_missing', boothCcAdded: BOOTH_CC, reason: boothCc.reason }, `ブース営業メールのCCに ${BOOTH_CC} がありません。下書きを修正してから送信してください。`);
        return 2;
      }
      const invoiceCc = applyInvoiceCc({
        to: draftHeader('to'), cc: draftHeader('cc'), subject: draftSubject, body: draftText,
        attachments: draftAttachmentNames(draft?.message?.payload),
      });
      if (invoiceCc.added) {
        emit({ ok: false, errorKind: 'invoice_cc_missing', invoiceCcAdded: INVOICE_CC, reason: invoiceCc.reason }, `請求書メールのCCに ${INVOICE_CC} がありません。下書きを修正してから送信してください。`);
        return 2;
      }
      const bookingUrls = findSecretaryBookingUrls(draftText);
      if (bookingUrls.length) {
        emit({ ok: false, errorKind: 'secretary_booking_url', matches: bookingUrls }, `${SECRETARY_BOOKING_URL_REASON}\n検出: ${bookingUrls.join('、')}`);
        return 2;
      }
      try { assertGmailBodySendable(draftText, { env: deps.env ?? process.env, skipHandbackGuard: deps.skipHandbackGuard || externalOnly, home: deps.home, temaRecord }); }
      catch (error) {
        if (/^TEMA_|^HANDBACK_/.test(error.code || '')) await parkTemaBlocked(draftText, error, { home: deps.home, to: draftHeader('to'), source: 'gmail-draft-send', addItemImpl: deps.addItemImpl });
        if (error?.code?.startsWith('TEMA_') || error?.code === 'HANDBACK_BLOCKED' || error?.errorKind === 'handback_tag_present') {
          emit({ ok: false, errorKind: error.errorKind ?? 'handback_blocked', hits: error.hits, findings: error.findings, error: error.message, code: error.code }, error.message);
          return 4;
        }
        throw error;
      }
      if (!isForward && !consistency.ok && !args['ack-consistency']) { emit({ ok: false, errorKind: 'consistency_block', findings: consistency.findings }, renderConsistency(consistency)); return 2; }
      if (!isForward && args['ack-consistency']) {
        const record = { t: new Date().toISOString(), draftId: args.send, user, reason: args['ack-consistency'], findings: consistency.findings };
        const ledgerFile = path.join(deps.home ?? os.homedir(), '.claude', 'state', 'mail-consistency', 'ack-ledger.jsonl');
        (deps.appendLedger ?? ((p,s) => { fs.mkdirSync(path.dirname(p), {recursive:true}); fs.appendFileSync(p,s); }))(ledgerFile, JSON.stringify(record)+'\n');
        stdout(`整合性 block を理由付きで承認: ${args['ack-consistency']}`);
      }
      // 社外文面の曜日誤りを送信前に検出
      const weekdayResult = validateWeekdays(draftText);
      if (!weekdayResult.valid) {
        const mismatchLines = weekdayResult.mismatches.map(m => `  「${m.matched}」: ${m.date} の正しい曜日は「${m.expected}」ですが「${m.actual}」と書かれています`).join('\n');
        const warning = `【曜日誤り】送信予定の本文に日付と曜日の不一致があります:\n${mismatchLines}`;
        if (!args['ack-consistency']) {
          emit({ ok: false, errorKind: 'weekday_mismatch', mismatches: weekdayResult.mismatches }, `${warning}\n--ack-consistency で上書きして送信するか、本文を修正してください。`);
          return 2;
        }
        stdout(`⚠️ ${warning}`);
      }
      let contextMarker;
      let contextThreadId = draft?.message?.threadId;
      if (!deps.skipContextCheck) {
        if (!contextThreadId) {
        const draftHeaders = Object.fromEntries((draft?.message?.payload?.headers || []).map(h => [String(h.name).toLowerCase(), h.value]));
        const recipient = extractAddresses({ to: [draftHeaders.to], cc: [draftHeaders.cc] })[0];
        if (recipient) {
          const search = await fetchImpl(`https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${encodeURIComponent(`(from:${recipient} OR to:${recipient}) -in:drafts`)}&maxResults=1`, { headers: { Authorization: `Bearer ${readonlyToken}` }, signal: AbortSignal.timeout(25000) });
          if (search.ok) contextThreadId = (await search.json()).messages?.[0]?.threadId;
        }
        }
        if (!contextThreadId) throw Object.assign(new Error('送信前の履歴整合性チェック対象スレッドを特定できません'), { errorKind: 'send_context_required' });
        contextMarker = await (deps.assertContextApproved ?? assertContextApproved)({ channel: 'gmail', target: contextThreadId, text: draftText, home: deps.home, getLatest: async () => {
        const response = await fetchImpl(`https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(contextThreadId)}?format=minimal`, { headers: { Authorization: `Bearer ${readonlyToken}` }, signal: AbortSignal.timeout(25000) });
        if (!response.ok) throw Object.assign(new Error(`Gmail 最新履歴取得失敗: threads.get ${response.status}`), { httpStatus: response.status });
        const thread = await response.json();
        return latestOf((thread.messages || []).filter(m => !(m.labelIds || []).includes('DRAFT')).map(m => ({ id: m.id, at: new Date(Number(m.internalDate)).toISOString() })));
        }});
      }
      assertReplyCheck(await (deps.preSendCheck || checkChannelReply)({ channel: 'gmail', target: contextThreadId, draft: draftText, home: deps.home, fetchImpl, fetchHistory: deps.fetchHistory || fetchSendHistory, getGmailToken: async () => readonlyToken }));
      const result = await sendDraft({ ...gateOptions, readonlyToken, user, id: args.send, holdId:args['hold-id'], draftReadAt: contextMarker?.checkedAt, ledger: (deps.loadLedger ?? loadLedger)(), fetchImpl, getToken, draft, allowRepeat: args['allow-repeat'], home: deps.home, acquireDedupe: deps.acquireDedupe,
        consistencyCheck:deps.consistencyCheck, cleanup:deps.cleanup, consistencyDeps:{appendLedger:deps.appendLedger,...deps.consistencyDeps}, ackConsistency:args['ack-consistency'], temaRecord, env: deps.env, skipHandbackGuard: deps.skipHandbackGuard || externalOnly,
      });
      if (!deps.skipContextCheck) recordOutbound({ channel: 'gmail', target: result.threadId, mailbox: user, text: draftText, messageId: result.sentMessageId }, deps.home);
      emit({ ok: true, ...(isForward ? { consistency } : {}), ...result }, `送信しました: ${result.sentMessageId} (${user})${result.cardNotice ? `\n${result.cardNotice}` : ''}`);
      return 0;
    }
    if (Object.hasOwn(args, 'delete')) {
      if (['check', 'to', 'cc', 'subject', 'body', 'body-file', 'dry-run', 'thread-id', 'in-reply-to', 'attach', 'ack-consistency', 'ack-attachment'].some(k => Object.hasOwn(args, k))) throw configError();
      const result = await deleteDraft({ user, id: args.delete, fetchImpl,
        getToken: deps.getToken ?? (options => mintToken({ ...options, keyPath: DEFAULT_KEY })),
      });
      emit({ ok: true, ...result }, result.deleted
        ? `下書きを削除しました: ${result.id} (${user})`
        : `下書きは既にありません: ${result.id} (${user})`);
      return 0;
    }
    if (args.check) {
      if (['to', 'cc', 'subject', 'body', 'body-file', 'dry-run', 'thread-id', 'in-reply-to', 'attach', 'ack-consistency', 'ack-attachment'].some(k => Object.hasOwn(args, k))) throw configError();
      const results = await probeScopes({ user, keyPath: DEFAULT_KEY, scopes: SCOPES, mintToken, fetchImpl });
      const failed = results.filter(r => !r.ok);
      emit({ ok: !failed.length, results, ...(failed.length ? { errorKind: failed[0].errorKind } : {}) },
        results.map(r => `${r.ok ? 'OK' : 'NG'} ${r.scope}${r.ok ? '' : ` ${r.errorKind}: ${r.error}`}`).join('\n'));
      return failed.some(r => r.errorKind === 'configuration_error') ? 2 : failed.length ? 1 : 0;
    }
    if (Object.hasOwn(args, 'ack-consistency') || (!Object.hasOwn(args, 'subject') && !Object.hasOwn(args, 'thread-id')) || Object.hasOwn(args, 'body') === Object.hasOwn(args, 'body-file')) throw configError();
    let body = args.body;
    if (args['body-file'] !== undefined) {
      try { body = (deps.readFile ?? (p => fs.readFileSync(p, 'utf8')))(args['body-file']); }
      catch { throw configError(); }
    }
    if (args['thread-id'] !== undefined && !/^[A-Za-z0-9_-]+$/u.test(args['thread-id'])) throw configError();
    const attachments = (args.attach ?? []).map(file => { try { return { name: path.basename(file), data: (deps.readAttachment ?? fs.readFileSync)(file) }; } catch { throw configError(); } });
    if (attachments.length && hasExternalRecipient({ to: args.to, cc: args.cc }, (deps.loadLedger ?? loadLedger)()) && !await inspectAttachments(attachments)) return 2;
    const boothCc = applyBoothCc({ to: args.to, cc: args.cc, subject: args.subject ?? '', body, booth: args.booth });
    const invoiceCc = applyInvoiceCc({ to: args.to, cc: boothCc.cc, subject: args.subject ?? '', body, attachments: attachments.map(file => file.name) });
    const input = { inReplyTo: args['in-reply-to'], from: fromAddr, to: args.to, cc: invoiceCc.cc, subject: args.subject ?? 'Re: (取得予定)', body, attachments };
    const ccReport = { ...(boothCc.added ? { boothCcAdded: BOOTH_CC } : {}), ...(invoiceCc.added ? { invoiceCcAdded: INVOICE_CC } : {}) };
    const ccHuman = `${boothCc.added ? `\nboothCcAdded: ${BOOTH_CC}` : ''}${invoiceCc.added ? `\ninvoiceCcAdded: ${INVOICE_CC}` : ''}`;
    const guard = guardRecipients(input, (deps.loadLedger ?? loadLedger)());
    if (guard.blocked) {
      action = 'chat-display';
      emit({ ok: false, errorKind: 'internal_recipient', internal: guard.internal, chatDisplay: guard.chatDisplay }, guard.chatDisplay);
      return 3;
    }
    // 入力の検証と内部宛の停止を、認証・スレッド取得より先に行う。
    if (args.update !== undefined) assertGmailBodySendable(body, { env: deps.env ?? process.env, skipHandbackGuard: deps.skipHandbackGuard });
    let raw = buildRawMessage(input);
    const getToken = deps.getToken ?? (options => mintToken({ ...options, keyPath: DEFAULT_KEY }));
    Object.assign(ccReport, await preview(input, getToken));
    if (args['dry-run']) {
      let headers = Buffer.from(raw, 'base64url').toString('utf8').split('\r\n\r\n')[0];
      if (args['thread-id']) {
        headers = headers.replace(/\r\n(?:In-Reply-To|References):[^\r\n]*/gu, '');
        headers += '\r\nIn-Reply-To: (取得予定)\r\nReferences: (返信先の References を取得予定) (取得予定)';
      }
      emit({ ok: true, ...ccReport, raw, headers, ...(args['thread-id'] ? { threadId: args['thread-id'] } : {}) },
        `${args['thread-id'] ? `threadId: ${args['thread-id']}\n` : ''}${headers}\n\nraw: ${raw}${ccHuman}`);
      return 0;
    }
    if (args['thread-id']) {
      const reply = await getReplyHeaders({ user, threadId: args['thread-id'], fetchImpl, getToken });
      raw = buildRawMessage({ ...input, ...reply,
        subject: args.subject ?? (/^Re:/iu.test(reply.subject) ? reply.subject : `Re: ${reply.subject}`),
      });
    }
    const result = await (args.update === undefined ? createDraft : updateDraft)({ user, id: args.update, raw, threadId: args['thread-id'], fetchImpl,
      getToken, home: deps.home, temaRecord, addItemImpl: deps.addItemImpl,
    });
    emit({ ok: true, ...ccReport, ...result }, `下書きを${args.update === undefined ? '作成' : '更新'}しました: ${result.id} (${user})${ccHuman}`);
    return 0;
  } catch (error) {
    if (['recipient_history', 'outbound_premise'].includes(error?.errorKind)) {
      emit({ ok: false, errorKind: error.errorKind, error: error.message, ...error.checks }, error.message);
      return 1;
    }
    if(error?.code==='SEND_CONSISTENCY_BLOCKED') {
      emit({ok:false,errorKind:'send_consistency_blocked',findings:error.findings},error.message);
      return error.exitCode || 2;
    }
    if (error?.code === 'PRE_SEND_REPLY_BLOCKED') {
      emit({ ok: false, errorKind: 'pre_send_reply_blocked', findings: error.findings }, error.message);
      return 2;
    }
    if (error instanceof SendDedupeError) {
      emit({ ok: false, errorKind: 'send_duplicate', error: error.message }, error.message);
      return 4;
    }
    if (error?.code?.startsWith('TEMA_') || error?.code === 'HANDBACK_BLOCKED' || error?.errorKind === 'handback_blocked' || error?.errorKind === 'handback_tag_present') {
      emit({ ok: false, errorKind: error.errorKind ?? 'handback_blocked', hits: error.hits, findings: error.findings, error: error.message, code: error.code }, error.message);
      return 4;
    }
    if (error?.errorKind === 'internal_recipient') {
      emit({ ok: false, errorKind: error.errorKind, internal: error.internal }, error.message);
      return 3;
    }
    const failure = safeFailure(error);
    emit({ ok: false, ...(action === 'delete' ? { deleted: false, id: deletionId } : {}), ...failure }, failure.error);
    return ['configuration_error', 'send_context_required'].includes(failure.errorKind) ? 2 : 1;
  }
}

if (isEntry(import.meta.url)) process.exitCode = await runCli();
