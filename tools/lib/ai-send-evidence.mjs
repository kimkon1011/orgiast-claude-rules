import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { normalizeBody, htmlToText } from './send-approval.mjs';

export const hasAiSignature = text => /AI.{0,6}(?:代理|送信)/i.test(String(text ?? ''));
export const aiTextHash = text => createHash('sha256').update(normalizeBody(htmlToText(String(text ?? '')))).digest('hex');

export function readAiSendLogs(paths = [], { home = process.env.ORGIAST_HOME || os.homedir() } = {}) {
  const rows = [], missing = [];
  for (const file of paths) {
    try {
      const full = /^~[\\/]/.test(file) ? path.join(home, file.slice(2)) : file;
      for (const line of fs.readFileSync(full, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean)) {
        try {
          const row = JSON.parse(line);
          if (!row || typeof row !== 'object' || Array.isArray(row)) throw Error('ログ形式不正');
          rows.push(row);
        } catch { missing.push(file); }
      }
    } catch { missing.push(file); }
  }
  return { rows, missing: !rows.length || missing.length > 0 };
}

export function matchesAiSend(reply, rows = []) {
  const at = Date.parse(reply.at || reply.timestamp || reply.ts || reply.createdAt);
  const hash = aiTextHash(reply.text);
  return rows.some(row => {
    if (!row || typeof row !== 'object') return false;
    if (row.status !== undefined && !(row.status >= 200 && row.status < 300)) return false;
    if (row.messageID != null && String(row.messageID) === String(reply.id)) return true;
    return row.chatID === reply.chatID && Math.abs(Date.parse(row.ts || row.at || row.timestamp) - at) <= 120000
      && row.textHash === hash;
  });
}
