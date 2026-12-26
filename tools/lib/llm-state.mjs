import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { acquireLock } from './progress-file-lock.mjs';
import { renameWithRetry } from './rename-retry.mjs';

export function readLlmState(file) {
  try {
    const state = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    if (!state || typeof state !== 'object' || Array.isArray(state)) throw new Error(`状態ファイルの形式が不正です: ${file}`);
    return state;
  }
  catch (error) { if (error.code === 'ENOENT') return {}; throw error; }
}

export function updateLlmState(file, update) {
  const lockFile = `${file}.lock`;
  let release;
  const wait = new Int32Array(new SharedArrayBuffer(4));
  for (let i = 0; i < 100 && !release; i++) {
    try { release = acquireLock(lockFile); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (!release) Atomics.wait(wait, 0, 0, 20);
  }
  if (!release) throw new Error(`状態ファイルが使用中です: ${file}`);
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    const state = readLlmState(file);
    const result = update(state);
    fs.writeFileSync(temp, JSON.stringify(state) + '\n', { mode: 0o600 });
    // Windows では、別のプロセスが状態ファイルを開いている一瞬に rename が EPERM になる。短く待ってやり直す。
    // 6回まで（待ちは合計1.55秒）: ロック待ちの上限（2秒）より短くして、待っている側を時間切れにしない。
    renameWithRetry(temp, file, { attempts: 6 });
    return result;
  } finally {
    fs.rmSync(temp, { force: true });
    release();
  }
}
