#!/usr/bin/env node
// Beeper メッセージ送信 CLI。
// 一回にまとめる：出す前に同じ案件・同じ相手・同じ締切の作業（直送・控え・別送・追加署名など）を全部洗い出して1回にまとめる。分けるときは理由を書く（詳細はCLAUDE.md『一回にまとめる』）
// Beeper Desktop API 経由でメッセージを送信し、送信結果を読み戻して JSON 出力する。
//
// 使い方:
//   node tools/beeper-send.mjs --chat <chatID> --body-file <本文.txt> [--reply-to <messageID>] --queue-id <id> --receipt <rid> [--internal-opt-in]
//
// exit コード:
//   0: 正常送信（stdout に JSON）
//   2: Beeper 停止・認証エラー
//   3: 送信したが読み戻せなかった（uncertain）
//   4: receipt 無効（期限切れ・コンテキスト変化・承認状態でない）
//   5: human-ask-gate 違反

import { stripAiNote } from './lib/ai-note.mjs';
import fs from 'node:fs';
import { aiTextHash } from './lib/ai-send-evidence.mjs';
import os from 'node:os';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';
import { BeeperApiError, sendMessage, listMessages, listChats } from './beeper-api.mjs';
import { checkBeforeAnnouncement } from './lib/announce-content-check.mjs';
import { loadApprovalConfig } from './lib/send-approval-gate.mjs';
import * as beeperApi from './beeper-api.mjs';
import { checkBeeperReply, assertReplyCheck } from './lib/pre-send-reply-check.mjs';
import { writePreSendPass } from './lib/pre-send-marker.mjs';
import { outgoingText, assertContextApproved, validCheckedAt, latestOf, recordOutbound } from './lib/send-context.mjs';
import { beeperNewerOptions, beeperConsistencyHistory } from './lib/beeper-newer.mjs';
import { inboundSenderId, newerInbound } from './lib/newer-inbound.mjs';
import { isInternalBeeperChat } from './lib/internal-senders.mjs';
import { acquireChatSendGuard } from './lib/chat-send-guard.mjs';
import { assertSendConsistency, afterSendCleanup, sendStage } from './send-consistency-check.mjs';
import { prepareTemaSend } from './lib/unattended-tema.mjs';
import { assertNoHandback, stripHumanOnly } from './lib/handback-guard.mjs';
import { findSecretaryBookingUrls, SECRETARY_BOOKING_URL_REASON } from './lib/secretary-booking-url.mjs';
import { formatViolations, humanAskMode, loadRoutes, loadTickets, resolveTicketDir, validateAsk } from './lib/human-ask.mjs';
import { formatThread, normalizeBeeperMessages, premiseMode, premiseStopMessage, runPremiseGate } from './lib/premise-check.mjs';

import { TITLE, assertStandingScope, claimStandingAttempt, findChat } from './lahaina-standing-policy.mjs';
import { readHandoffApprovals } from './lib/kim-ai-handoff-approval.mjs';
import { buildReturnText, scopedApproval } from './lib/ai-ask-reply.mjs';
import { loadCardGateConfig, checkCardMessage, buildHoldNotice } from './lib/credential-card-gate.mjs';
import { checkText, loadState as loadRouteState, resolveStateFile, buildRejectNotice, buildEscalationOrder } from './lib/route-registry.mjs';
import { extractIds } from './order-append.mjs';
import { reconcileSent } from './lib/send-hold.mjs';
import { buildApprovalPost } from './lib/approval-chat-watch.mjs';
import { buildKimPost, PENDING, canPost, getMessageById, isKim, hashBody as ledgerHash } from './lib/send-ledger.mjs';

// ── レート制限 ───────────────────────────────────────────────────────

function sendLogPath(home) {
  return path.join(home, '.claude', 'reply-queue', 'beeper-send-log.jsonl');
}

function checkRateLimit(chatID, home, { queueID, maxPerChat = 3, maxTotal = 20, now = Date.now() } = {}) {
  const oneHourAgo = now - 3_600_000;
  const logPath = sendLogPath(home);

  // ログファイルがあれば読む
  let logLines = [];
  try {
    const raw = fs.readFileSync(logPath, 'utf8');
    logLines = raw.split('\n').filter(Boolean).map(line => {
      try { return JSON.parse(line); } catch { return null; }
    }).filter(Boolean).filter(e => new Date(e.ts).getTime() >= oneHourAgo && (!queueID || e.queueID === queueID));
  } catch {
    // 初回
  }

  // このチャットへの直近1時間の送信数
  const sameChat = logLines.filter(e => e.chatID === chatID).length;
  if (sameChat >= maxPerChat) {
    const oldestInWindow = logLines.filter(e => e.chatID === chatID).sort((a, b) => a.ts.localeCompare(b.ts))[0];
    const retryAfter = new Date(oldestInWindow.ts).getTime() + 3_600_000 - now;
    const err = new Error(`このチャットへの送信上限（1時間${maxPerChat}通）に達しました。${Math.ceil(retryAfter / 60000)}分後に再試行してください`);
    err.code = 'RATE_LIMIT_CHAT';
    err.exitCode = 1;
    throw err;
  }

  // 全体の直近1時間の送信数
  if (logLines.length >= maxTotal) {
    const oldestInWindow = logLines.sort((a, b) => a.ts.localeCompare(b.ts))[0];
    const retryAfter = new Date(oldestInWindow.ts).getTime() + 3_600_000 - now;
    const err = new Error(`全体の送信上限（1時間20通）に達しました。${Math.ceil(retryAfter / 60000)}分後に再試行してください`);
    err.code = 'RATE_LIMIT_TOTAL';
    err.exitCode = 1;
    throw err;
  }

  return logLines.length; // 既存の総数
}

function recordSend(chatID, messageID, queueID, receiptID, home, text, now = new Date()) {
  const logPath = sendLogPath(home);
  const entry = JSON.stringify({
    ts: new Date(now).toISOString(),
    chatID,
    messageID,
    queueID,
    receiptID,
    textHash: aiTextHash(text),
  }) + '\n';
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  fs.appendFileSync(logPath, entry, 'utf8');
}

// ── Receipt 検証 ──────────────────────────────────────────────────────

function verifyReceipt(home, queueID, receiptID) {
  const queuePath = path.join(home, '.claude', 'reply-queue', 'queue.json');
  let data;
  try {
    data = JSON.parse(fs.readFileSync(queuePath, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw Object.assign(new Error('返信キューが見つかりません'), { exitCode: 4 });
    }
    throw err;
  }

  const item = data.items[queueID];
  if (!item) {
    throw Object.assign(new Error(`キュー項目 ${queueID} が見つかりません`), { exitCode: 4 });
  }

  // 状態チェック
  if (!['approved', 'edited'].includes(item.state)) {
    throw Object.assign(
      new Error(`送信は approved/edited からのみ可能です（現在: ${item.state}）`),
      { exitCode: 4 },
    );
  }

  // receipt チェック
  if (!item.receipt || item.receipt.id !== receiptID) {
    throw Object.assign(new Error('receipt が一致しません'), { exitCode: 4 });
  }

  // 期限切れチェック
  if (Date.parse(item.receipt.expiresAt) <= Date.now()) {
    throw Object.assign(new Error('receipt の有効期限が切れています'), { exitCode: 4 });
  }

  return item;
}

// ── メイン送信処理 ───────────────────────────────────────────────────

// Desktop API returns the LINE body as HTML: <p>...<br>...</p>\n<p>...</p>.
// Recognize only that lossless representation, never strip arbitrary markup,
// collapse whitespace, remove mentions or compare a prefix.
export function matchesBeeperText(actual, expected) {
  if (typeof actual !== 'string' || typeof expected !== 'string') return false;
  if (actual === expected) return true;
  let body = actual;
  if (body.startsWith('<p>') && body.endsWith('</p>')) {
    body = body.slice(3, -4).replace(/<\/p>\n<p>/g, '\n\n');
  }
  body = body.replace(/<br\s*\/?\s*>/g, '\n');
  if (/[<>]/.test(body)) return false;
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" };
  body = body.replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, name) => entities[name]);
  return body === expected;
}

export function matchesStandingReadback(message, { text, chatID, dispatchedAt, observedAt }) {
  const at = Date.parse(message?.timestamp);
  return message?.isSender === true && message.senderID === '@kimkon1011:beeper.com'
    && typeof message.id === 'string' && message.id.length > 0
    && message.chatID === chatID && message.isDeleted !== true
    && (message.mentions == null || (Array.isArray(message.mentions) && message.mentions.length === 0))
    && Number.isFinite(at) && at >= dispatchedAt && at <= observedAt
    && matchesBeeperText(message.text, text);
}

function readBody(file) {
  const { text, removed } = stripAiNote(fs.readFileSync(file, 'utf8'));
  if (removed.length) console.error(JSON.stringify({ autoFix: 'ai-note-removed', removed }));
  return text;
}

function matchesStandingBody(item, text) {
  return [item.body, item.draft?.text, item.decision?.finalText]
    .every(value => typeof value === 'string' && stripAiNote(value).text === text);
}

export async function beeperSend(options, { preSendCheck = checkBeeperReply, readMessages = listMessages, readChat = beeperApi.getChat, isAiChat, readChats = listChats, send = sendMessage, readMessage = (...args) => beeperApi.getMessage?.(...args), clock = () => new Date(), sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), readbackMs = 15000, consistencyCheck = assertSendConsistency, cleanup = afterSendCleanup, consistencyDeps = {}, isInternalBeeperChat: isInternalBeeperChatFn = isInternalBeeperChat, assertContextApproved: assertContextApprovedFn = assertContextApproved, premiseJudge, premiseLogger, premiseReadMessages = readMessages, premiseReadSource = premiseReadMessages,
  searchMessages = ({ query, ...params }) => beeperApi.searchMessages(query, params),
  announcementLogger = event => console.error(JSON.stringify(event)) } = {}) {
  if (process.env.SEND_CHECK_TIMING === '1') {
    const dispatch = send;
    send = async (...args) => {
      const finish = sendStage('send');
      try { return await dispatch(...args); }
      finally { finish(); }
    };
  }
  if (options.sendLedgerGate) {
    const { chatID, home, sendLedgerGate: gate } = options, env = options.env || process.env;
    const cfg = { ...JSON.parse(fs.readFileSync(new URL('../config/send-ledger.json', import.meta.url), 'utf8')),
      ...JSON.parse(fs.readFileSync(new URL('../config/send-approval-gate.json', import.meta.url), 'utf8')) };
    const state = JSON.parse(fs.readFileSync(path.join(env.SEND_LEDGER_HOME || path.join(home, '.claude', 'send-ledger'), 'state.json'), 'utf8'));
    if (!Array.isArray(gate.ids) || !gate.ids.length || new Set(gate.ids).size !== gate.ids.length || !gate.stages) throw Error('送信台帳の対象不正');
    const items = gate.ids.map(id => state.items?.[id]);
    if (items.some((e, i) => !e || !PENDING.has(e.status) || e.status === 'needs_full_text' || !['blocked', 'unsent60'].includes(e.pendingNotice?.stage) || e.approval.chatID !== chatID
      || e.pendingNotice?.stage !== gate.stages[gate.ids[i]] || !Number.isFinite(Date.parse(e.pendingNotice?.at))
      || clock().getTime() - Date.parse(e.pendingNotice.at) < 0 || clock().getTime() - Date.parse(e.pendingNotice.at) > 5 * 60000
      || !canPost(clock(), e, cfg) || e.kimNotices.filter(n => ['posted', 'uncertain'].includes(n.result)).length > cfg.maxKimPostsPerItem)) throw Error('送信台帳の対象不正');
    const expected = items.map(e => buildKimPost(e, e.pendingNotice.stage, e.pendingNotice.at)).join('\n\n');
    if (options.text !== expected) throw Error('送信台帳の定型文が一致しません');
    for (const e of items) {
      const source = await getMessageById(chatID, e.approval.approvalMessageID, { listMessages: readMessages, maxPages: cfg.scan.maxPages });
      if (!isKim(source, cfg)) throw Error('金さんの元メッセージを確認できません');
    }
    checkRateLimit(chatID, home, { queueID: 'send-ledger', maxPerChat: 5, maxTotal: 20, now: clock().getTime() });
    writePreSendPass({ chatID, text: expected, home });
    const claimDir = path.join(env.SEND_LEDGER_HOME || path.join(home, '.claude', 'send-ledger'), 'notice-attempts');
    fs.mkdirSync(claimDir, { recursive: true });
    const claim = path.join(claimDir, `${ledgerHash(items.map(e => `${e.id}:${e.pendingNotice.stage}:${e.pendingNotice.at}`).join('|'))}.json`);
    try { fs.writeFileSync(claim, JSON.stringify({ chatID, at: clock().toISOString() }), { flag: 'wx', mode: 0o600 }); }
    catch (error) { if (error.code === 'EEXIST') throw Error('送信台帳のこの通知は送信試行済みです'); throw error; }
    const result = await send(chatID, expected, {}, { env: { ...process.env, ...env, ORGIAST_HOME: home } });
    if (!result?.pendingMessageID) throw Error('送信台帳の投稿受付IDがありません');
    recordSend(chatID, result.pendingMessageID, 'send-ledger', gate.ids.map(id => `${id}:${gate.stages[id]}`).join(','), home, expected, clock());
    return { ok: true, pendingMessageID: result.pendingMessageID };
  }
  if (options.approvalGate) {
    const { chatID, home, approvalGate } = options;
    if ((options.env || process.env).APPROVAL_CHAT_WATCH === 'off') throw new Error('承認待ち見張り送信停止');
    if ((options.env || process.env).APPROVAL_CHAT_WATCH_POST === 'off') throw new Error('承認待ち見張り送信停止');
    const config = JSON.parse(fs.readFileSync(new URL('../config/approval-chat-watch.json', import.meta.url), 'utf8'));
    if (config.post === false) throw new Error('承認待ち見張り送信停止');
    const reports = (options.env || process.env).APPROVAL_CHAT_WATCH_REPORTS || path.join(home, 'gb-reports');
    const state = JSON.parse(fs.readFileSync(path.join(reports, 'approval-chat-watch', 'state.json'), 'utf8'));
    if (!Array.isArray(approvalGate.awIds) || !approvalGate.awIds.length || !approvalGate.stages || typeof approvalGate.stages !== 'object'
      || new Set(approvalGate.awIds).size !== approvalGate.awIds.length) throw new Error('承認待ち見張りの対象不正');
    const items = approvalGate.awIds.map(id => state.items?.[id]);
    if (items.some((item, index) => !item || item.status !== 'open' || item.chatID !== chatID
      || item.stage !== approvalGate.stages[approvalGate.awIds[index]])) throw new Error('承認待ち見張りの対象不正');
    const expected = buildApprovalPost(items, clock().getTime());
    if (expected !== options.text) throw new Error('承認待ち見張りの定型文が一致しません');
    const watchConfig = JSON.parse(fs.readFileSync(new URL('../config/ai-ask-interceptor.json', import.meta.url), 'utf8'));
    let chat = watchConfig.chats.find(c => c.chatID === chatID);
    if (!chat) {
      const page = await readChats({ limit: 200 });
      const found = (page.items || []).find(c => c.id === chatID);
      const people = Array.isArray(found?.participants) ? found.participants : found?.participants?.items || [];
      if (found?.network === watchConfig.discover?.network && people.some(p => p.id?.startsWith(watchConfig.discover?.participantIdPrefix))) chat = found;
    }
    if (!chat) throw new Error('ふわの見張り対象外');
    const sources = new Map();
    const missing = new Map(items.map(item => [String(item.sourceMessageId), item]));
    const cursors = new Set();
    let cursor;
    for (let pageNumber = 0; pageNumber < 10 && missing.size; pageNumber++) {
      const sourcePage = await readMessages(chatID, { limit: 100, ...(cursor ? { cursor, direction: 'before' } : {}) });
      const pageItems = sourcePage.items || [];
      for (const message of pageItems) {
        const id = String(message.id);
        if (missing.has(id)) { sources.set(id, message); missing.delete(id); }
      }
      if (!missing.size || !sourcePage.hasMore || !sourcePage.oldestCursor || cursors.has(sourcePage.oldestCursor) || !pageItems.length) break;
      const oldest = Math.min(...pageItems.map(message => Date.parse(message.timestamp || message.ts || message.createdAt)).filter(Number.isFinite));
      const earliestMissing = Math.min(...[...missing.values()].map(item => Date.parse(item.firstSeenAt)).filter(Number.isFinite));
      if (Number.isFinite(oldest) && Number.isFinite(earliestMissing) && oldest < earliestMissing) break;
      cursor = sourcePage.oldestCursor;
      cursors.add(cursor);
    }
    for (const item of items) {
      const source = sources.get(String(item.sourceMessageId));
      if (!source || source.isSender !== false || source.isDeleted === true) throw new Error('ふわの元メッセージを確認できません');
    }
    checkRateLimit(chatID, home, { queueID: 'approval-chat-watch', maxPerChat: 5, maxTotal: Infinity });
    writePreSendPass({ chatID, text: options.text, home });
    const result = await send(chatID, options.text, {}, { env: { ...process.env, ...options.env, ORGIAST_HOME: home } });
    if (!result?.pendingMessageID) throw new Error('承認待ち見張りの受付IDがありません');
    recordSend(chatID, result.pendingMessageID, 'approval-chat-watch', approvalGate.awIds.map(id => `${id}:s${approvalGate.stages[id]}`).join(','), home, options.text);
    return { ok: true, pendingMessageID: result.pendingMessageID };
  }
  if (options.cardGate || options.routeGate) {
    // カード（指示20261214-2155-014）と経路（事故43 K-043）の定型差し戻し専用。
    const { chatID, home } = options;
    const isRoute = Boolean(options.routeGate), cardGate = options.routeGate || options.cardGate;
    const gateName = isRoute ? '経路' : 'カード';
    const queueID = isRoute ? 'route-registry-gate' : 'credential-card-gate';
    if ((options.env || process.env)[isRoute ? 'ROUTE_GATE' : 'CREDENTIAL_CARD_GATE'] === 'off') throw new Error(`${gateName}差し戻し送信停止`);
    if (!chatID || cardGate.source?.chatID !== chatID || !cardGate.source?.messageId) throw new Error(`${gateName}点検の対象不正`);
    const watchConfig = JSON.parse(fs.readFileSync(new URL('../config/ai-ask-interceptor.json', import.meta.url), 'utf8'));
    if (watchConfig[isRoute ? 'routeGate' : 'cardGate']?.post === false) throw new Error(`${gateName}差し戻し送信停止`);
    let chat = watchConfig.chats.find(c => c.chatID === chatID);
    if (!chat) {
      let cursor, read = 0;
      const cursors = new Set();
      while (!chat && read < 200) {
        const page = await readChats({ limit: Math.min(100, 200 - read), ...(cursor ? { cursor, direction: 'before' } : {}) });
        const items = (page.items || []).slice(0, 200 - read); read += items.length;
        const found = items.find(c => c.id === chatID);
        const people = Array.isArray(found?.participants) ? found.participants : found?.participants?.items || [];
        const assistants = people.filter(p => p.id?.startsWith(watchConfig.discover?.participantIdPrefix));
        if (found?.network === watchConfig.discover?.network && assistants.length) chat = { aiSenderNames: ['ふわ', ...assistants.map(p => p.fullName).filter(Boolean)] };
        if (!page.hasMore || !page.oldestCursor || cursors.has(page.oldestCursor) || !items.length) break;
        cursor = page.oldestCursor; cursors.add(cursor);
      }
    }
    if (!chat) throw new Error('ふわの見張り対象外');
    const messages = await readMessages(chatID, { limit: 100 });
    const source = (messages.items || []).find(m => String(m.id) === cardGate.source.messageId);
    const sender = source?.senderName || source?.sender?.name || source?.sender?.displayName || source?.sender;
    if (source?.isSender !== false || source?.isDeleted === true || !chat.aiSenderNames.includes(sender)) throw new Error('ふわの元メッセージを確認できません');
    let expected;
    if (isRoute) {
      const finding = checkText(source.text, { state: loadRouteState(resolveStateFile({ env: options.env || process.env, home })) });
      if (finding.decision !== 'STOP' || !Number.isFinite(Date.parse(cardGate.escalationAt)) || typeof cardGate.escalationFailed !== 'boolean') throw new Error('経路点検の対象不正');
      const block = buildEscalationOrder({ finding, source: { chatID, messageId: String(source.id), text: source.text }, now: cardGate.escalationAt });
      const escalationId = extractIds(block)[0];
      if (escalationId !== cardGate.escalationId) throw new Error('エスカレーションの指示ID不一致');
      expected = buildRejectNotice({ ...finding, escalationId, escalationFailed: cardGate.escalationFailed });
    } else {
      const finding = checkCardMessage({ text: source.text, at: source.timestamp || source.createdAt, chatID }, { config: loadCardGateConfig(), records: [], now: clock() });
      expected = finding && buildHoldNotice(finding);
    }
    if (!expected || expected !== options.text) throw new Error(`${gateName}差し戻しの定型文が一致しません`);
    checkRateLimit(chatID, home, { queueID, maxPerChat: 5, maxTotal: Infinity });
    writePreSendPass({ chatID, text: options.text, home });
    const result = await send(chatID, options.text, {}, { env: { ...process.env, ...options.env, ORGIAST_HOME: home } });
    if (!result?.pendingMessageID) throw new Error(`${gateName}差し戻しの受付IDがありません`);
    recordSend(chatID, result.pendingMessageID, queueID, isRoute ? '事故43-K-043' : '20261214-2155-014', home, options.text);
    const finishReadback = sendStage('readback');
    try {
      const after = await readMessages(chatID, { limit: 10 });
      const found = (after.items || []).find(m => m.isSender === true && m.text === options.text);
      if (found) return { ok: true, messageID: found.id, pendingMessageID: result.pendingMessageID };
    } catch { /* 受付後は自動再送しない */ }
    finally { finishReadback(); }
    return { ok: false, uncertain: true, pendingMessageID: result.pendingMessageID };
  }
  if (options.interceptor) {
    // scope承認がある金さん用AIへの定型差し戻しだけ。OTP本文を返信キューやログへ残さない。
    const { chatID, home, interceptor } = options;
    if (interceptor.scope !== 'ai-ask-interceptor' || !scopedApproval(readHandoffApprovals(home), chatID, interceptor.scope)
      || !Array.isArray(interceptor.entries) || !interceptor.entries.length
      || interceptor.entries.some(({ row, resolution }) => !row || row.chatID !== chatID || !row.messageId || !resolution || !Array.isArray(resolution.routes))) {
      throw new Error('自動差し戻しの承認記録または対象が不正です');
    }
    const text = buildReturnText(interceptor.entries);
    if (text !== options.text) throw new Error('自動差し戻しの定型文が一致しません');
    checkRateLimit(chatID, home);
    writePreSendPass({ chatID, text, home });
    const result = await send(chatID, text, {}, { env: { ...process.env, ORGIAST_HOME: home } });
    if (!result?.pendingMessageID) throw new Error('自動差し戻しの受付IDがありません');
    recordSend(chatID, result.pendingMessageID, 'ai-ask-interceptor', 'scope-approved', home, text);
    // 本文を保存せず、完全一致で読み戻す。受付済みなら不確実でも再送しない。
    const finishReadback = sendStage('readback');
    try {
      const messages = await readMessages(chatID, { limit: 10 });
      const found = (messages.items || []).find(m => m.isSender === true && m.text === text);
      if (found) return { ok: true, messageID: found.id, pendingMessageID: result.pendingMessageID };
    } catch { /* 受付済み。秘密を含む例外原文は出さない */ }
    finally { finishReadback(); }
    return { ok: false, uncertain: true, pendingMessageID: result.pendingMessageID };
  }
  const { chatID, bodyFile, replyTo, queueID, receiptID, home } = options;

  if (!chatID) throw new Error('--chat が必要です');
  if (!bodyFile) throw new Error('--body-file が必要です');
  if (!queueID) throw new Error('--queue-id が必要です');
  if (!receiptID) throw new Error('--receipt が必要です');

  // 本文は必ずファイルから
  const rawText = readBody(bodyFile);
  let text = rawText.trim();
  if (!text) throw new Error('本文が空です');
  // Strip HUMAN-ONLY tag for validation but still validate regardless of its presence
  const validationText = stripHumanOnly(text).trim();
  let item;
  let standingEvidence;
  try {
    const queue = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'reply-queue', 'queue.json'), 'utf8'));
    const candidate = queue.items?.[queueID];
    if (candidate?.decision?.reason?.includes('"type":"standing-approval"')) {
      item = verifyReceipt(home, queueID, receiptID);
      const date = item.message?.replace(/^daily-post:/, '');
      const chat = await findChat(TITLE, readChats);
      const { evidence } = assertStandingScope({ home, date, text: validationText, now: clock() });
      if (item.category !== 'daily-post' || item.channel !== 'line' || item.from?.name !== TITLE || chat.id !== chatID || item.thread !== chatID
        || !matchesStandingBody(item, validationText) || item.decision?.reason !== evidence) {
        throw new Error('常設承認の本文・宛先・根拠が一致しません');
      }
      standingEvidence = JSON.parse(evidence);
    }
  } catch (error) {
    if (item || error?.message === '常設承認の本文・宛先・根拠が一致しません') throw error;
  }
  if (humanAskMode(options.env || process.env) !== 'off') {
    let askTickets;
    try { askTickets = loadTickets(options.askTickets || [], options.ticketDir || resolveTicketDir({ home })); }
    catch (error) { if (humanAskMode(options.env || process.env) !== 'warn') throw Object.assign(error, { exitCode: 5 }); else askTickets = []; }
    const askResult = validateAsk({ text: validationText, chatID, tickets: askTickets, routesConfig: options.routesConfig || loadRoutes(), now: clock(), env: options.env || process.env, standing: standingEvidence });
    if (askResult.decision === 'block') throw Object.assign(new Error(formatViolations(askResult)), { exitCode: 5, result: askResult });
  }
  if (!options.skipHandbackGuard) {
    try { await prepareTemaSend(text, { ...options, home, channel: 'beeper', source: 'beeper-send', to: chatID }); }
    catch (error) {
      if (error?.code === 'HANDBACK_BLOCKED') throw Object.assign(error, { exitCode: 4 });
      throw error;
    }
  }
  text = outgoingText(text);
  if (!text) throw new Error('本文が空です');
  if (findSecretaryBookingUrls(text).length) throw Object.assign(new Error(SECRETARY_BOOKING_URL_REASON), { exitCode: 1 });

  // 1. Receipt 検証
  item ||= verifyReceipt(home, queueID, receiptID);
  const standing = item.decision?.reason?.includes('"type":"standing-approval"');
  if (standing && rawText !== text) throw new Error('常設承認の本文が変更されています');
  const validateStanding = async () => {
    const date = item.message?.replace(/^daily-post:/, '');
    const chat = await findChat(TITLE, readChats);
    const { evidence } = assertStandingScope({ home, date, text, now: clock() });
    if (item.category !== 'daily-post' || item.channel !== 'line' || item.from?.name !== TITLE || chat.id !== chatID || item.thread !== chatID
      || !matchesStandingBody(item, text) || item.decision?.reason !== evidence) {
      throw new Error('常設承認の本文・宛先・根拠が一致しません');
    }
    return date;
  };
  if (standing && !standingEvidence) await validateStanding();

  // 2. レート制限チェック
  checkRateLimit(chatID, home);

  // 3. 文脈変化チェック: 案作成後に相手の新着があれば送らない
  const referenceAt = item.receivedAt || item.receipt?.issuedAt;
  const context = { channel: 'beeper', target: chatID, text, home };
  const checkedAt = validCheckedAt(context);
  const since = checkedAt && (!Number.isFinite(Date.parse(referenceAt)) || Date.parse(checkedAt) > Date.parse(referenceAt))
    ? checkedAt : referenceAt;
  const recent = async () => (await readMessages(chatID, { limit: 50 })).items || [];
  const messages = await recent();
  const scope = await beeperNewerOptions(item, chatID, messages, readChat, isAiChat)
    ?? { isGroup: false, addresseeIds: [], aiChat: false };
  const describe = m => ({ at: m.at ?? m.timestamp ?? m.ts,
    sender: m.senderName || m.sender?.displayName || m.sender?.name || inboundSenderId(m) || '不明' });
  const format = rows => rows.map(m => `${m.at} ${m.sender}`).join('、');
  const { blocking, others } = newerInbound({ messages, since, ...scope });
  if (blocking.length) {
    throw Object.assign(new Error(`context_changed: 新着あり。案を作り直してください（${format(blocking.slice(0, 3).map(describe))}）`), { exitCode: 4 });
  }
  const notices = new Map();
  function remember(rows) {
    for (const m of rows) notices.set(m.id ?? JSON.stringify(describe(m)), describe(m));
  }
  remember(others);

  if (options.internalOptIn === true) {
    if (!isInternalBeeperChatFn(chatID, { home })) {
      const err = new Error(`--internal-opt-in は社内チャットだけに使えます（config/internal-senders.json の beeperInternalChats に ${chatID} がありません）。社外宛ては金さんの承認が必要です。`);
      err.code = 'INTERNAL_OPT_IN_NOT_INTERNAL';
      err.exitCode = 1;
      throw err;
    }
  }

  await assertContextApprovedFn({ ...context, getNewer: async checked => {
    const result = newerInbound({ messages: await recent(), since: checked, ...scope });
    remember(result.others);
    return result;
  }, ...(options.internalOptIn === true ? { internalOptIn: true } : {}), getLatest: async () => {
    const latest = await readMessages(chatID, { limit: 1 });
    return latestOf((latest.items || []).map(m => ({ id: m.id, at: m.timestamp })));
  }});

  const newerNotBlocking = notices.size ? { count: notices.size, messages: [...notices.values()] } : undefined;
  if (newerNotBlocking) console.error(`止めなかった新着 ${notices.size} 件（${format(newerNotBlocking.messages)}）`);

  // Recheck after all asynchronous context checks, then reserve the date durably.
  const finishReply = sendStage('reply');
  try { assertReplyCheck(await preSendCheck({ chatID, draft: text, now: clock(), imageNotes: options.imageNotes, saveDir: options.saveDir, ...(Array.isArray(options.intendedChanges) && options.intendedChanges.length ? { intendedChanges: options.intendedChanges } : {}) })); }
  finally { finishReply(); }
  if (standing) {
    const date = await validateStanding();
    verifyReceipt(home, queueID, receiptID);
    claimStandingAttempt(home, date, queueID, clock());
  }
  const dispatchedAt = Date.now();
  const checkInput={channel:'beeper',to:chatID,text,holdId:options.holdId,draftId:queueID,draftReadAt:options.draftReadAt || since, ...scope,
    ...(Array.isArray(options.intendedChanges) && options.intendedChanges.length ? { intendedChanges: options.intendedChanges } : {})};
  const guard = standing ? null : acquireChatSendGuard({ ...checkInput, home, now: clock() });
  let result, cleaned;
  try {
    const checked = await consistencyCheck(checkInput, {
      home, fetchHistory: (_, target) => beeperConsistencyHistory(target, readMessages), ...consistencyDeps,
    });
    const finishPremise = sendStage('premise');
    const routesConfig = options.routesConfig || loadRoutes();
    let premiseMessages = [], premiseSources = [], retrievalFailed = false;
    try {
      premiseMessages = normalizeBeeperMessages(await premiseReadMessages(chatID, { limit: 60 }));
    } catch { retrievalFailed = true; }
    for (const sourceID of options.premiseSources || []) {
      try {
        premiseSources.push({ title: sourceID, text: formatThread(normalizeBeeperMessages(await premiseReadSource(sourceID, { limit: 60 })), { now: clock() }) });
      } catch {
        premiseSources.push({ title: sourceID, text: '（読み込み失敗）' });
      }
    }
    const premise = await runPremiseGate({ action: text, chatID, messages: premiseMessages, sources: premiseSources, routesConfig,
      rechecked: options.premiseRechecked, entry: 'beeper-send', env: options.env || process.env, home, judge: premiseJudge,
      logger: premiseLogger, now: clock(), retrievalFailed });
    finishPremise();
    if (premise.decision === 'stop' && premiseMode(options.env || process.env) === 'block') {
      throw Object.assign(new Error(premiseStopMessage(premise)), { exitCode: 6, result: premise });
    }
    if ((premise.decision === 'stop' && premiseMode(options.env || process.env) === 'warn') || premise.decision === 'warn' || premise.warned) {
      console.error(`[premise-check] 警告: ${premise.results?.map(x => `${x.provider}:${x.verdict}`).join(', ')}`);
    }
    const { kimSenderIDs, fuwaSenderPrefix } = loadApprovalConfig();
    const { meetingLinkConfirmed, announceContentConfirmed } = options;
    const stop = await checkBeforeAnnouncement({
      chatID, text, now: clock(), env: options.env || process.env, readChat, searchMessages,
      selfSenderIDs: kimSenderIDs, fuwaSenderPrefix, meetingLinkConfirmed, announceContentConfirmed, log: announcementLogger,
    });
    if (stop) throw Object.assign(new Error(stop.body.detail), { exitCode: 6, status: stop.status, code: stop.body.message });
    writePreSendPass({ chatID, text, home });
    // 4. 送信
    result = await send(chatID, text, { ...(replyTo ? { replyToMessageID: replyTo } : {}), askTickets: options.askTickets || [],
      premiseSources: options.premiseSources || [], premiseRechecked: options.premiseRechecked }, {
      headers: {
        ...(meetingLinkConfirmed && { 'X-Meeting-Link-Confirmed': meetingLinkConfirmed }),
        ...(announceContentConfirmed && { 'X-Announce-Content-Confirmed': announceContentConfirmed }),
      }, env: { ...process.env, ORGIAST_HOME: home } });

    if (!result || !result.pendingMessageID) {
      throw Object.assign(new Error('送信結果に pendingMessageID がありません'), { exitCode: 3 });
    }
    // 配信受付後の読み戻し失敗でも再送を許さないよう、受付IDを先に記録する。
    cleaned = await cleanup({...checkInput,readbackPending:true,sentMessageId:result.pendingMessageID,scheduledSends:checked?.input?.scheduledSends},{home,checkedInput:checked?.input});
  } finally {
    guard?.release();
  }

  // 5. 読み戻し（最大 15 秒待つ）
  let messageID = null;
  let confirmed;
  let sentAt;
  const finishReadback = sendStage('readback');
  const deadline = Date.now() + readbackMs;
  while (Date.now() < deadline) {
    // 少し待ってから読み戻す
    await sleep(2000);
    try {
      const msgResult = await readMessages(chatID, { limit: 5, direction: 'before' });
      const matchesSent = m => m?.isSender === true && m.id && (standing
        ? matchesStandingReadback(m, { text, chatID, dispatchedAt, observedAt: Math.min(Date.now(), deadline) })
        : m.text && text.includes(m.text.slice(0, 40)));
      const sent = (msgResult.items || []).find(matchesSent);
      if (sent) {
        confirmed = sent;
        messageID = sent.id;
        sentAt = sent.timestamp;
        break;
      }
      // pendingMessageID で直接 lookup
      try {
        const resolved = await readMessage(chatID, result.pendingMessageID);
        if (standing ? matchesSent(resolved) : resolved && resolved.id && resolved.isSender) {
          confirmed = resolved;
          messageID = resolved.id;
          sentAt = resolved.timestamp;
          break;
        }
      } catch { /* still pending, try again */ }
    } catch { /* try again */ }
  }

  finishReadback();
  if (!messageID) {
    // 読み戻せなかった
    recordSend(chatID, result.pendingMessageID, queueID, receiptID, home, text);
    return {
      ok: false,
      uncertain: true,
      ...(newerNotBlocking ? { newerNotBlocking } : {}),
      ...(cleaned?.cardNotice ? { cardNotice: cleaned.cardNotice } : {}),
      pendingMessageID: result.pendingMessageID,
      chatID: result.chatID || chatID,
      reason: '送信は完了しましたが、メッセージIDを読み戻せませんでした',
    };
  }

  // 先頭だけが同じ過去の投稿を、止め置き解消の証跡にはしない。
  if (!confirmed.isDeleted && (!confirmed.chatID || confirmed.chatID === chatID) &&
      (!sentAt || Date.parse(sentAt) >= dispatchedAt - 2000) && matchesBeeperText(confirmed.text,text)) {
    try {
      reconcileSent({ ...checkInput, status:'sent', messageId:messageID, at:new Date().toISOString() }, home);
    } catch (error) { console.error('止め置き照合失敗: ' + (error.code || error.name)); }
  }

  // 6. レート制限ログに記録
  recordSend(chatID, messageID, queueID, receiptID, home, text);
  recordOutbound({ channel: 'beeper', target: chatID, text, messageId: messageID }, home);

  return {
    ok: true,
    messageID,
    ...(newerNotBlocking ? { newerNotBlocking } : {}),
    ...(cleaned?.cardNotice ? { cardNotice: cleaned.cardNotice } : {}),
    sentAt,
    pendingMessageID: result.pendingMessageID,
    chatID: result.chatID || chatID,
  };
}

// ── CLI ──────────────────────────────────────────────────────────────

export async function main(args = process.argv.slice(2), deps = {}) {
  const val = (flag, fallback) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : fallback; };
  const has = flag => args.includes(flag);

  if (has('--help') || args.length === 0) {
    console.error(`使い方: node tools/beeper-send.mjs --chat <chatID> --body-file <本文.txt> [--reply-to <messageID>] --queue-id <id> --receipt <rid> [--ask-ticket <id|path>]... [--internal-opt-in]

  --chat <id>       必須。Beeper Chat ID
  --body-file <path> 必須。本文ファイル
  --reply-to <id>    返信先メッセージ ID
  --queue-id <id>    必須。reply-queue の項目 ID
  --receipt <rid>    必須。reply-queue の receipt ID
  --internal-opt-in  config/internal-senders.json に登録済みの社内チャットだけ承認を省略
  --ask-ticket <id|path> 人への依頼の棚卸しチケット（複数可）
  --image-notes <path> 添付を読んで記録した説明のJSON
  --save-dir <path> 添付の保存先
  --meeting-link-confirmed <理由> 別の会議リンクを使う理由（10字以上）
  --announce-content-confirmed <理由> 内容の説明を省く理由（10字以上）
  --premise-source <chatID> 追加で照合するチャット（複数可）
  --premise-rechecked <理由> スレッドを再読した理由（10字以上）
`);
    process.exit(1);
  }

  const home = process.env.ORGIAST_HOME || os.homedir();
  const chatID = val('--chat', '');
  const bodyFile = val('--body-file', '');
  const replyTo = val('--reply-to', undefined);
  const queueID = val('--queue-id', '');
  const receiptID = val('--receipt', '');
  const internalOptIn = has('--internal-opt-in');
  const askTickets = args.flatMap((v, i) => v === '--ask-ticket' && args[i + 1] ? [args[i + 1]] : []);
  const premiseSources = args.flatMap((v, i) => v === '--premise-source' && args[i + 1] ? [args[i + 1]] : []);
  const premiseRechecked = val('--premise-rechecked', '');
  const confirmation = flag => {
    const reason = val(flag);
    return reason?.startsWith('--') ? undefined : reason;
  };

  if (has('--dry-run')) {
    if (!chatID || !bodyFile) { console.error('--dry-run にも --chat と --body-file が必要です'); return 1; }
    if (internalOptIn && !isInternalBeeperChat(chatID, { home })) {
      console.error(`--internal-opt-in は社内チャットだけに使えます（config/internal-senders.json の beeperInternalChats に ${chatID} がありません）。社外宛ては金さんの承認が必要です。`);
      return 1;
    }
    let dryText = readBody(bodyFile).trim();
    try { assertNoHandback(dryText, { env: process.env }); }
    catch (error) {
      if (error?.code === 'HANDBACK_BLOCKED') { console.error(error.message); return 4; }
      throw error;
    }
    const validationText = stripHumanOnly(dryText).trim();
    if (findSecretaryBookingUrls(validationText).length) { console.error(SECRETARY_BOOKING_URL_REASON); return 1; }
    if (humanAskMode(process.env) !== 'off') {
      try {
        const result = validateAsk({ text: validationText, chatID, tickets: loadTickets(askTickets, resolveTicketDir({ home })), routesConfig: loadRoutes() });
        if (result.decision === 'block') { console.error(formatViolations(result)); return 5; }
      } catch (error) { if (humanAskMode(process.env) !== 'warn') { console.error(error.message); return 5; } }
    }
    console.log(JSON.stringify({ dryRun: true, chatID, textLength: validationText.length }));
    return 0;
  }

  try {
    const imageNotes = val('--image-notes') ? JSON.parse(fs.readFileSync(val('--image-notes'), 'utf8')) : {};
    const intendedChanges = args.flatMap((v, i) => v === '--intended-change' && args[i + 1] ? [args[i + 1]] : []);
    const result = await beeperSend({ holdId:val('--hold-id'), chatID, bodyFile, replyTo, queueID, receiptID, home, imageNotes, saveDir: val('--save-dir'), intendedChanges, internalOptIn, askTickets, premiseSources, premiseRechecked,
      meetingLinkConfirmed: confirmation('--meeting-link-confirmed'), announceContentConfirmed: confirmation('--announce-content-confirmed') }, deps);
    console.log(JSON.stringify(result));
    return result.ok ? 0 : 3;
  } catch (err) {
    if (err instanceof BeeperApiError) {
      const msg = err.code === 'BEEPER_DOWN'
        ? 'Beeper Desktop が起動していません'
        : err.code === 'BEEPER_UNAUTHORIZED'
          ? 'Beeper Desktop の認証に失敗しました'
          : `Beeper API エラー: ${err.message}`;
      console.error(msg);
      process.exit(2);
    }
    if (err.exitCode) {
      console.error(err.message);
      process.exit(err.exitCode);
    }
    throw err;
  }
}

if (isEntry(import.meta.url)) process.exitCode = await main();
