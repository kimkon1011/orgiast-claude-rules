import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';

export const normalizeApprovedBody = value => String(value ?? '').replace(/\r\n/g, '\n').trim();
export const bodyHash = value => createHash('sha256').update(normalizeApprovedBody(value), 'utf8').digest('hex');
export const approvalFile = (hash, home = process.env.ORGIAST_HOME || os.homedir()) =>
  path.join(home, '.claude', 'send-approvals', `${hash}.json`);
export const approvalLogFile = (home = process.env.ORGIAST_HOME || os.homedir()) =>
  path.join(home, '.claude', 'send-approvals', 'approval-events.jsonl');

const allowedChannels = new Set(['beeper', 'line', 'discord']);
const normalizeTarget = value => String(value ?? '').trim();

export function appendApprovalEvent(event, home) {
  const file = approvalLogFile(home);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${JSON.stringify(event)}\n`, 'utf8');
}

export function validateApprovalRecord(record, { now = Date.now() } = {}) {
  const approvedAt = Date.parse(record?.approvedAt);
  if (!record || typeof record.quote !== 'string' || !record.quote.trim()) return { ok: false, reason: '承認原文がありません' };
  if (!Number.isFinite(approvedAt)) return { ok: false, reason: '承認日時が不正です' };
  if (approvedAt > now + 60_000) return { ok: false, reason: '承認日時が未来です' };
  if (now - approvedAt > 7 * 86_400_000) return { ok: false, reason: '承認から7日を超えています' };
  if (!allowedChannels.has(record.channel)) return { ok: false, reason: '承認対象channelが不正です' };
  if (!normalizeTarget(record.target)) return { ok: false, reason: '承認対象の宛先IDがありません' };
  if (!/^[a-f0-9]{64}$/.test(String(record.bodyHash || ''))) return { ok: false, reason: '本文SHA-256が不正です' };
  if (record.usedAt) return { ok: false, reason: '承認は使用済みです' };
  return { ok: true };
}

export function addApprovalRecord({ quote, approvedAt, channel, target, body }, { home = process.env.ORGIAST_HOME || os.homedir(), now = Date.now() } = {}) {
  const hash = bodyHash(body);
  const record = { quote: String(quote ?? '').trim(), approvedAt: new Date(approvedAt).toISOString(), channel, target: normalizeTarget(target), bodyHash: hash, usedAt: null };
  const valid = validateApprovalRecord(record, { now });
  if (!valid.ok) throw new Error(valid.reason);
  const file = approvalFile(hash, home);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file)) throw new Error('同じ本文SHA-256の承認記録が既にあります');
  fs.writeFileSync(file, JSON.stringify(record, null, 2), { encoding: 'utf8', flag: 'wx' });
  appendApprovalEvent({ event: 'added', at: new Date(now).toISOString(), ...record }, home);
  return { file, record };
}

export function findApprovalRecord({ channel, target, body }, { home = process.env.ORGIAST_HOME || os.homedir(), now = Date.now() } = {}) {
  const hash = bodyHash(body);
  try {
    const record = JSON.parse(fs.readFileSync(approvalFile(hash, home), 'utf8'));
    const valid = validateApprovalRecord(record, { now });
    if (!valid.ok) return { ok: false, hash, reason: valid.reason, record };
    if (record.channel !== channel) return { ok: false, hash, reason: '承認対象channelが一致しません', record };
    if (normalizeTarget(record.target) !== normalizeTarget(target)) return { ok: false, hash, reason: '承認対象の宛先IDが一致しません', record };
    return { ok: true, hash, file: approvalFile(hash, home), record };
  } catch (error) {
    return { ok: false, hash, reason: error?.code === 'ENOENT' ? '承認記録がありません' : '承認記録を読めません' };
  }
}

export function reserveApprovalRecord({ channel, target, body }, { home = process.env.ORGIAST_HOME || os.homedir(), now = Date.now() } = {}) {
  const found = findApprovalRecord({ channel, target, body }, { home, now });
  if (!found.ok) throw new Error(found.reason);
  const lock = `${found.file}.send.lock`;
  const token = `${process.pid}-${now}-${Math.random().toString(16).slice(2)}`;
  try { fs.writeFileSync(lock, JSON.stringify({ token, at: new Date(now).toISOString() }), { encoding: 'utf8', flag: 'wx' }); }
  catch (error) {
    if (error?.code === 'EEXIST') throw new Error('承認は使用中または使用済みです');
    throw error;
  }
  return { ...found, lock, token };
}

export function releaseApprovalReservation(reservation) {
  if (!reservation?.lock) return;
  try {
    const lock = JSON.parse(fs.readFileSync(reservation.lock, 'utf8'));
    if (lock.token === reservation.token) fs.unlinkSync(reservation.lock);
  } catch (error) { if (error?.code !== 'ENOENT') throw error; }
}

export function commitApprovalReservation(reservation, { home = process.env.ORGIAST_HOME || os.homedir(), now = Date.now() } = {}) {
  const lock = JSON.parse(fs.readFileSync(reservation.lock, 'utf8'));
  if (lock.token !== reservation.token) throw new Error('承認予約が一致しません');
  const usedAt = new Date(now).toISOString();
  const found = reservation;
  const updated = { ...found.record, usedAt };
  const temporary = `${found.file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(updated, null, 2), { encoding: 'utf8', flag: 'wx' });
  fs.renameSync(temporary, found.file);
  appendApprovalEvent({ event: 'used', at: usedAt, channel: found.record.channel, target: normalizeTarget(found.record.target), bodyHash: found.hash, approvedAt: found.record.approvedAt, quote: found.record.quote }, home);
  fs.renameSync(reservation.lock, `${found.file}.used.lock`);
  return updated;
}

export function consumeApprovalRecord(input, options = {}) {
  const reservation = reserveApprovalRecord(input, options);
  try { return commitApprovalReservation(reservation, options); }
  catch (error) { releaseApprovalReservation(reservation); throw error; }
}

export function listApprovalRecords({ home = process.env.ORGIAST_HOME || os.homedir() } = {}) {
  const dir = path.dirname(approvalFile('x', home));
  try {
    return fs.readdirSync(dir).filter(name => /^[a-f0-9]{64}\.json$/.test(name)).map(name => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')));
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
}

export function validApprovalMarker(body, { home = process.env.ORGIAST_HOME || os.homedir() } = {}) {
  const hash = bodyHash(body);
  try {
    const marker = JSON.parse(fs.readFileSync(approvalFile(hash, home), 'utf8'));
    const quote = marker.kimQuote ?? marker.approvalQuote ?? marker.quote;
    return marker.bodyHash === hash && Number.isFinite(Date.parse(marker.approvedAt)) && typeof quote === 'string' && quote.trim()
      ? { ok: true, hash, marker } : { ok: false, hash };
  } catch { return { ok: false, hash }; }
}

export function approvalHashReferences(text) {
  return [...String(text ?? '').matchAll(/(?:send-approval:|send-approvals[\\/])([a-f0-9]{64})(?:\.json)?/gi)].map(match => match[1].toLowerCase());
}

export function hasReferencedApproval(text, { home = process.env.ORGIAST_HOME || os.homedir() } = {}) {
  return approvalHashReferences(text).some(hash => {
    try {
      const marker = JSON.parse(fs.readFileSync(approvalFile(hash, home), 'utf8'));
      const quote = marker.kimQuote ?? marker.approvalQuote ?? marker.quote;
      return marker.bodyHash === hash && Number.isFinite(Date.parse(marker.approvedAt)) && typeof quote === 'string' && quote.trim();
    } catch { return false; }
  });
}
