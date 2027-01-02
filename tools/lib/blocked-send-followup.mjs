import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function blockedQueueHome(env = process.env) {
  return path.join(env.FOLLOWUP_LEDGER_HOME || path.join(env.ORGIAST_HOME || os.homedir(), '.claude', 'followup-ledger'), 'approval-block-queue');
}
// This is a retry queue, not approval evidence or a second progress ledger.
export function queueBlockedSend(input, targets, { home = blockedQueueHome(), now = new Date() } = {}) {
  fs.mkdirSync(home, { recursive: true });
  for (const target of targets.length ? targets : [{}]) {
    const channel = target.channel || 'gmail';
    const identity = target.draftId ? [channel, target.user || '', target.draftId]
      : [channel, target.to || '', target.cc || '', target.subject || '', hash(target.body || ''), target.to ? '' : input.session_id || input.transcript_path || 'unknown'];
    const id = `mail-gate-block-${hash(identity)}`;
    const file = path.join(home, `${id}.json`);
    if (fs.existsSync(file + '.synced')) continue;
    const row = { id, to: 'ふわ', channel: 'manual', scope: 'internal', task: `送信拒否の追跡 ${id}`, requestedAt: now.toISOString(), doneWhen: '金さんの判断と正規の送信前確認を確認する（自動送信しない）', dueAt: new Date(now.getTime() + 86400000).toISOString(), nextCheckAt: new Date(now.getTime() + 1800000).toISOString(), ownerAi: 'ふわ', ownerPc: '000', status: '止まった', statusReason: '送信承認フック拒否・ふわ確認待ち', requestKind: 'human', requestedBy: 'mail-send-approval-gate', maxNudges: 0, note: `送信経路: ${channel}; 下書きID: ${target.draftId || '未取得'}; 宛先: ${String(target.to || '未取得')}; 件名: ${String(target.subject || '未取得')}` };
    // Publish a complete file atomically without replacing an existing deadline.
    const tmp = path.join(home, `${randomUUID()}.tmp`);
    fs.writeFileSync(tmp, JSON.stringify(row), { flag: 'wx' });
    try { fs.linkSync(tmp, file); } catch (error) { if (error.code !== 'EEXIST') throw error; }
    finally { fs.unlinkSync(tmp); }
  }
}
export async function drainBlockedSends({ home = blockedQueueHome(), items, persist, confirmed }) {
  if (!fs.existsSync(home)) return;
  for (const name of fs.readdirSync(home).filter(n => /^mail-gate-block-[a-f0-9]{64}\.json$/.test(n))) {
    const file = path.join(home, name);
    const row = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (row.id !== name.slice(0, -5)) throw Error('送信拒否キューID不一致');
    const existing = items.find(x => x.id === row.id);
    if (!existing) await persist(row);
    else if (existing._pendingSheet) await persist(existing);
    else if (existing.status !== '完了' && existing.status !== '済' && (!existing.dueAt || !existing.nextCheckAt)) await persist({ ...existing, dueAt: existing.dueAt || row.dueAt, nextCheckAt: existing.nextCheckAt || row.nextCheckAt });
    // A local fallback is not a confirmed central write. Leave queue for retry.
    if (await confirmed(row.id)) fs.renameSync(file, `${file}.synced`);
  }
}
