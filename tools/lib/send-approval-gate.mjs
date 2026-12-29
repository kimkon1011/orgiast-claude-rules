import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { findApproval, findDeskApproval, htmlToText, isExternalChat } from './send-approval.mjs';
import { isInternalBeeperChat } from './internal-senders.mjs';

export const loadApprovalConfig = () => JSON.parse(fs.readFileSync(new URL('../../config/send-approval-gate.json', import.meta.url), 'utf8'));
// AI のチャット（config/human-ask-routes.json の aiChats）かどうか。読めない・形が不正なら false（人あてとして扱う）。
// 判定は pre-send-reply-check.mjs の isAiRecipient と同じ。そちらを import すると beeper-api.mjs との import の循環になるので、設定を直接読む。
export function isAiChatId(id) {
  try {
    const { aiChats } = JSON.parse(fs.readFileSync(new URL('../../config/human-ask-routes.json', import.meta.url), 'utf8').replace(/^\uFEFF/, ''));
    return Array.isArray(aiChats) && aiChats.every(v => typeof v === 'string' && v.length > 0) && aiChats.includes(id);
  } catch { return false; }
}
const loadPermissions = () => JSON.parse(fs.readFileSync(new URL('../../config/standing-send-permissions.json', import.meta.url), 'utf8')).permissions;
export const approvalMode = env => ['off', 'warn'].includes(env.SEND_APPROVAL_GATE) ? env.SEND_APPROVAL_GATE : 'block';
export const consumedFile = (env = process.env) => path.join(env.ORGIAST_HOME || os.homedir(), '.claude', 'logs', 'send-approval-consumed.jsonl');

export function readConsumed(file) {
  try {
    const rows = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
    if (rows.some(row => !row?.approvalId || !row.chatID || !Number.isFinite(Date.parse(row.at)))) throw new Error('不正な行');
    return rows;
  }
  catch (error) { if (error.code === 'ENOENT') return []; throw new Error('承認消費台帳を読み込めません'); }
}

export function consumeApproval(file, approvalId, chatID, now = Date.now()) {
  if (!approvalId) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const fd = fs.openSync(file, 'a');
  try {
    fs.writeSync(fd, JSON.stringify({ approvalId, chatID, at: new Date(now).toISOString() }) + '\n', null, 'utf8');
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
}

export function approvalMessages(response, chatID) {
  const rows = Array.isArray(response) ? response : response?.items;
  if (!Array.isArray(rows)) throw new Error('承認チャットの応答形式が不正です');
  return rows.map(m => {
    const raw = m.text ?? m.body ?? '';
    const text = m.html ? htmlToText(m.html) : /<\/?(?:p|div|br|li)\b/i.test(raw) ? htmlToText(raw) : raw;
    const at = m.at ?? m.timestamp ?? m.createdAt ?? m.created_at;
    if (!m.id || !Number.isFinite(Date.parse(at))) throw new Error('承認チャットのメッセージID・日時が不正です');
    return { ...m, chatID, at, text };
  });
}

// 外部送信のチェックから成功台帳の追記まで、両入口・別プロセス間で同じロックを保持する。
function lockLedger(file, now = Date.now()) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const lock = `${file}.lock`;
  const nowMs = typeof now === 'number' ? now : Date.parse(now);
  const metadata = { pid: process.pid, at: new Date(nowMs).toISOString(), preserve: false };
  let fd;
  try { fd = fs.openSync(lock, 'wx'); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    let existing;
    try { existing = JSON.parse(fs.readFileSync(lock, 'utf8')); } catch { throw error; }
    if (existing?.preserve === true) {
      throw Object.assign(new Error('送信後の台帳書込に失敗したロックがあります'), { lockReason:
        `送信後の台帳書込に失敗したロックがあります。中継ログと送信履歴を照合してから ${lock} を消してください` });
    }
    const age = nowMs - Date.parse(existing?.at);
    if (existing?.preserve !== false || !Number.isFinite(age) || age <= 120_000) throw error;
    fs.unlinkSync(lock);
    fd = fs.openSync(lock, 'wx');
    try { fs.appendFileSync(path.join(path.dirname(file), 'send-approval-gate.jsonl'),
      JSON.stringify({ at: new Date(nowMs).toISOString(), code: 'STALE_LOCK_TAKEN', lock }) + '\n'); } catch { /* ロック取得はログ書込失敗で止めない */ }
    console.warn(`STALE_LOCK_TAKEN ${lock}`);
  }
  fs.writeSync(fd, JSON.stringify(metadata), null, 'utf8');
  fs.fsyncSync(fd);
  return ({ preserve = false } = {}) => {
    if (preserve) {
      fs.ftruncateSync(fd, 0);
      fs.writeSync(fd, JSON.stringify({ ...metadata, preserve: true }), 0, 'utf8');
      fs.fsyncSync(fd);
    }
    fs.closeSync(fd);
    // 送信成功後の台帳書込失敗は、履歴を照合して復旧するまで再送させない。
    if (!preserve) fs.unlinkSync(lock);
  };
}

export async function checkSendApproval({ chatID, text, readChat, readMessages, consumedPath, env = process.env,
  config, permissions, standingPermission, now = Date.now(),
  isAiChat = isAiChatId, isInternal = isInternalBeeperChat, deskApprovals }) {
  const mode = approvalMode(env);
  const finish = result => ({ ...result, mode, decision: !result.ok && mode === 'block' ? 'block' : 'pass' });
  const pass = reason => finish({ ok: true, code: 'OK', reasons: [reason], replyKinds: [] });
  if (mode === 'off') return pass('承認ゲートは off');
  config ||= loadApprovalConfig();
  consumedPath ||= consumedFile(env);
  if (config.approvalChatIDs.includes(chatID) || isInternal(chatID)) return pass('社内・承認チャット');
  if (isAiChat(chatID)) return pass('AI のチャット');
  let chat;
  try { chat = await readChat(chatID); } catch { chat = {}; }
  if (!isExternalChat({ ...chat, chatID }, { isInternal })) return pass('社内チャット');
  if (standingPermission) {
    permissions ||= loadPermissions();
    const permission = permissions.find(p => p.id === standingPermission);
    let matches = false;
    try { matches = Boolean(permission && new RegExp(permission.match).test(text)); } catch { /* 不正な許可は無効 */ }
    if (matches) return pass('常設許可に一致');
    return finish({ ok: false, code: 'STANDING_PERMISSION_MISMATCH', reasons: ['指定した常設許可と本文が一致しません'], replyKinds: [] });
  }
  let release;
  try { release = lockLedger(consumedPath, now); }
  catch (error) { return finish({ ok: false, code: 'APPROVAL_LEDGER_FAILED', reasons: [error.lockReason || '承認消費台帳が使用中、または開けません'], replyKinds: [] }); }
  const done = result => ({ ...finish(result), release });
  const failed = { ok: false, code: 'APPROVAL_READ_FAILED', reasons: ['承認チャットまたは消費台帳の読み込みに失敗しました'], replyKinds: [] };
  let consumed;
  try { consumed = readConsumed(consumedPath); }
  catch { return done(failed); } // 台帳が読めないと受付の承認も再使用を検出できない。
  let result;
  try {
    const messages = [];
    for (const id of config.approvalChatIDs) messages.push(...approvalMessages(await readMessages(id, config.approvalReadLimit), id));
    result = findApproval({ chatID, chatTitle: chat?.title, channel: chat?.network, body: text, approvalMessages: messages,
      consumed, now, ...config });
  } catch { result = failed; }
  if (result.ok || ['REJECTED', 'EDIT_REQUESTED'].includes(result.code) || !deskApprovals || env.SEND_APPROVAL_DESK === 'off') {
    return done(result);
  }
  let desk;
  try {
    const { approvals } = await deskApprovals();
    // 同じチャットを別の ID で指しても消費の ID が変わらないよう、Beeper の固有の ID を先頭にする。
    desk = findDeskApproval({ chatIDs: [chat?.localChatID, chat?.id, chatID].filter(id => id != null),
      chatTitle: chat?.title, channel: chat?.network, body: text, approvals, consumed, now });
  } catch {
    desk = { code: 'DESK_UNAVAILABLE', reasons: ['受付の承認カードを取得できません。接続と設定を確認してください'] };
  }
  if (!desk.ok) return done({ ...result, desk: { code: desk.code }, reasons: [...result.reasons, `[${desk.code}] ${desk.reasons[0]}`] });
  try {
    fs.appendFileSync(path.join(path.dirname(consumedPath), 'send-approval-gate.jsonl'),
      JSON.stringify({ at: new Date(now).toISOString(), code: 'DESK_APPROVAL_USED', ticketId: desk.ticketId, chatID }) + '\n');
  } catch { /* 監査ログの失敗では止めない */ }
  return done(desk);
}
