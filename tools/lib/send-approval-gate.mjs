import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { findApproval, htmlToText, isExternalChat } from './send-approval.mjs';
import { isInternalBeeperChat } from './internal-senders.mjs';

export const loadApprovalConfig = () => JSON.parse(fs.readFileSync(new URL('../../config/send-approval-gate.json', import.meta.url), 'utf8'));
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
function lockLedger(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const lock = `${file}.lock`;
  const fd = fs.openSync(lock, 'wx');
  return ({ preserve = false } = {}) => {
    fs.closeSync(fd);
    // 送信成功後の台帳書込失敗は、履歴を照合して復旧するまで再送させない。
    if (!preserve) fs.unlinkSync(lock);
  };
}

export async function checkSendApproval({ chatID, text, readChat, readMessages, consumedPath, env = process.env,
  config, permissions, standingPermission, now = Date.now(),
  isInternal = isInternalBeeperChat }) {
  const mode = approvalMode(env);
  const finish = result => ({ ...result, mode, decision: !result.ok && mode === 'block' ? 'block' : 'pass' });
  const pass = reason => finish({ ok: true, code: 'OK', reasons: [reason], replyKinds: [] });
  if (mode === 'off') return pass('承認ゲートは off');
  config ||= loadApprovalConfig();
  consumedPath ||= consumedFile(env);
  if (config.approvalChatIDs.includes(chatID) || isInternal(chatID)) return pass('社内・承認チャット');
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
  try { release = lockLedger(consumedPath); }
  catch { return finish({ ok: false, code: 'APPROVAL_LEDGER_FAILED', reasons: ['承認消費台帳が使用中、または開けません'], replyKinds: [] }); }
  try {
    const messages = [];
    for (const id of config.approvalChatIDs) messages.push(...approvalMessages(await readMessages(id, config.approvalReadLimit), id));
    const result = findApproval({ chatID, chatTitle: chat?.title, channel: chat?.network, body: text, approvalMessages: messages,
      consumed: readConsumed(consumedPath), now, ...config });
    return { ...finish(result), release };
  } catch {
    return { ...finish({ ok: false, code: 'APPROVAL_READ_FAILED', reasons: ['承認チャットまたは消費台帳の読み込みに失敗しました'], replyKinds: [] }), release };
  }
}
