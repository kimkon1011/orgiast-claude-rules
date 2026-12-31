import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { readSentRegistry } from '../send-consistency-check.mjs';

const sha256 = value => createHash('sha256').update(value).digest('hex');
const blocked = (message, cause) => Object.assign(new Error(message, { cause }), {
  code: 'DUP_CHAT_SEND', exitCode: 4,
});

function claim(file, owner) {
  const create = () => fs.writeFileSync(file, owner, { flag: 'wx', mode: 0o600 });
  try { return create(); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }

  const previous = fs.readFileSync(file, 'utf8');
  const { pid } = JSON.parse(previous);
  if (!Number.isSafeInteger(pid) || pid <= 0) throw Error('ロックのPIDが不正です');
  try {
    process.kill(pid, 0);
    throw blocked('同じ宛先への別の送信が実行中です');
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }

  // 同時回収で新しい持ち主のロックを消さないよう、排他して再確認する。
  const recovery = file + '.reclaim';
  fs.mkdirSync(recovery);
  try {
    if (fs.readFileSync(file, 'utf8') !== previous) throw blocked('同じ宛先への別の送信が実行中です');
    fs.unlinkSync(file);
    create();
  } finally {
    fs.rmdirSync(recovery);
  }
}

export function acquireChatSendGuard({ home = process.env.ORGIAST_HOME ?? os.homedir(), to, text, now = new Date(), draftId }) {
  const dir = path.join(home, '.claude', 'chat-send-locks');
  const file = path.join(dir, sha256(to) + '.lock');
  const time = new Date(now);
  try {
    fs.mkdirSync(dir, { recursive: true });
    claim(file, JSON.stringify({ pid: process.pid, at: time.toISOString(), draftId }));
  } catch (error) {
    if (error.code === 'DUP_CHAT_SEND') throw error;
    throw blocked('同じ宛先への別の送信が実行中か、送信ロックを確認できません', error);
  }

  let released = false;
  function release() {
    if (released) return;
    fs.unlinkSync(file);
    released = true;
  }

  try {
    const hash = sha256(text);
    for (const row of readSentRegistry(home)) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) throw Error('送信記録の形式が不正です');
      if (row.to !== to || row.bodyHash !== hash) continue;
      const at = Date.parse(row.at);
      if (!Number.isFinite(at)) throw Error('送信日時が不正です');
      if (at >= time.getTime() - 24 * 60 * 60 * 1000 && at <= time.getTime()) {
        throw blocked(`同じ宛先に同じ文面を ${row.at} に送信済みです`);
      }
    }
    return { release };
  } catch (error) {
    release();
    if (error.code === 'DUP_CHAT_SEND') throw error;
    throw blocked('送信記録を読み取れないため、送信を中止しました', error);
  }
}
