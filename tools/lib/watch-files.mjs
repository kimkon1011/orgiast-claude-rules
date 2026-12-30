import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { renameWithRetry } from './rename-retry.mjs';

export const reports = path.join(process.env.USERPROFILE || os.homedir(), 'gb-reports');

export function readJson(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

export function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + randomUUID() + '.tmp';
  const fd = fs.openSync(tmp, 'wx');
  try {
    try {
      fs.writeFileSync(fd, typeof data === 'string' ? data : JSON.stringify(data) + '\n');
    } finally { fs.closeSync(fd); }
    renameWithRetry(tmp, file);
  } catch (error) {
    try { fs.unlinkSync(tmp); } catch { /* 元のエラーを保持 */ }
    throw error;
  }
}
