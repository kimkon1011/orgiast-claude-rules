import { sameBody } from './send-consistency.mjs';
import { outgoingText } from './send-context.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { acquireLock } from './progress-file-lock.mjs';
import { isAiRecipient } from './pre-send-reply-check.mjs';
import { classifyMessage, matchBeeperInternalChat, loadInternalSenders } from './send-parties.mjs';
import { redactAll } from './redact.mjs';

let testHome;
export function homeDir(normalHome) {
  if (process.env.NODE_TEST_CONTEXT !== undefined && !process.env.ORGIAST_HOME) {
    if (!testHome) {
      testHome = fs.mkdtempSync(path.join(os.tmpdir(), 'send-hold-test-'));
      process.once('exit', () => fs.rmSync(testHome, { recursive:true, force:true }));
    }
    return testHome;
  }
  return normalHome ? normalHome() : process.env.ORGIAST_HOME || os.homedir();
}
export const pcName = () => process.env.COMPUTERNAME || os.hostname();
export const directory = (home = homeDir()) => path.join(home, '.claude', 'send-hold');
export const hash = text => createHash('sha256').update(text).digest('hex');
export function holdFile(id, home) {
  if (!/^[a-f0-9]{24}(-\d+)?$/.test(id)) throw Error('止め置きIDが不正です');
  return path.join(directory(home), id + '.json');
}
export const show = (id, home) => JSON.parse(fs.readFileSync(holdFile(id, home), 'utf8'));
export function listAll(home) {
  const dir = directory(home);
  if (!fs.existsSync(dir)) return [];
  const rows = [];
  for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.json'))) {
    try {
      const row = show(file.slice(0,-5),home);
      if (row.id + '.json' !== file) throw Error('ID不一致');
      rows.push(row);
    } catch (e) {
      console.error('止め置き読込失敗: ' + file + ' ' + (e.code || e.name));
    }
  }
  return rows;
}
export const listOpen = home => listAll(home).filter(r => r.state === 'held');

function locked(home, fn) {
  for (let n = 0; n < 100; n++) {
    const release = acquireLock(path.join(directory(home), '.write.lock'));
    if (release) {
      try { return fn(); } finally { release(); }
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
  }
  throw Error('止め置き台帳が使用中です');
}
function save(row, home) {
  const file = holdFile(row.id, home), temp = file + '.' + randomUUID() + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(row, null, 2), { mode: 0o600 });
  fs.renameSync(temp, file);
  return row;
}
export function updateOpen(id, change, home) {
  return locked(home, () => {
    const row = show(id, home);
    if (row.state !== 'held' || change(row) === false) return null;
    return save(row, home);
  });
}
export function party(channel, to, routesConfig) {
  if (!to) return 'external';
  if (channel === 'beeper' && isAiRecipient([to], routesConfig)) return 'ai';
  try {
    const config = loadInternalSenders();
    if (channel === 'beeper') return matchBeeperInternalChat(to, config) ? 'internal' : 'external';
    return classifyMessage({ sender: to, senderId: to }, channel, config).party;
  } catch { return 'external'; }
}
const sensitive = s => redactAll(s) !== s || /(?:api[_ -]?key|password|passwd|token|secret|パスワード|秘密鍵)\s*["']?\s*[:=：]|BEGIN .*PRIVATE KEY/i.test(s);
export function recordHold({ channel = '', to = '', text, check, reasons = [], home, routesConfig, now = Date.now(), caseId, sourceCheck, manualOnly = false }) {
  to = String(to || '');
  const bodyHash = hash(text);
  const base = hash(JSON.stringify(to ? [channel,to,bodyHash] : [check,bodyHash])).slice(0,24);
  const hidden = sensitive(text);
  const safe = reasons.map(value => {
    const reason = typeof value === 'string' ? value : [value.code,value.message || value.sentence].filter(Boolean).join(' ');
    return hidden || sensitive(reason) ? '機密情報の疑い（詳細非保存）' : reason;
  });
  return locked(home, () => {
    // 中継の経過分数は毎回変わる。同じ復旧依頼は最初の本文で追跡する。
    let id = base, row;
    if (caseId?.startsWith('desk-stall-relay-') || caseId?.startsWith('rc-stall-relay-')) {
      row = listAll(home).find(r => r.channel === channel && r.to === to && r.caseId === caseId);
      if (row && row.state !== 'held') return row;
      if (row) id = row.id;
    }
    for (let i = 1; fs.existsSync(holdFile(id, home)); i++) {
      row = show(id, home);
      if (row.state === 'held') break;
      id = base + '-' + i;
      row = null;
    }
    row ??= { id, channel, to, party: party(channel,to,routesConfig), bodyHash, ...(caseId ? { caseId } : {}),
      ...(hidden ? { summary:'機密情報を含むため本文非保存', length:text.length } : { text }),
      checks:[], reasons:[], ownerPc:pcName(), createdAt:new Date(now).toISOString(), attempts:0, state:'held' };
    if (caseId) row.caseId = caseId;
    if (sourceCheck) row.sourceCheck = sourceCheck;
    row.checks = [...new Set([...row.checks,check])];
    row.reasons = [...new Set([...row.reasons,...safe])];
    if (manualOnly || hidden) row.manualOnly = true;
    row.blocks = (row.blocks || 0) + 1;
    return save(row, home);
  });
}
function sameMatter(row, {channel, to, holdId, text, bodyHash}) {
  if (row.to && (row.channel !== channel || row.to !== String(to || ''))) return false;
  if (holdId) return row.id === holdId;
  if (!row.to) return !to && row.bodyHash === bodyHash;
  return row.bodyHash === bodyHash || (row.text && text && sameBody(outgoingText(row.text), outgoingText(text)));
}
export function resolveByPass({ channel, to, text, check, home, now = Date.now(), holdId, draftId }) {
  const bodyHash = hash(text);
  const matches = listOpen(home).filter(r => sameMatter(r,{channel,to,holdId,text,bodyHash}));
  const eligible = matches.filter(r => (r.checks.includes(check) || r.sourceCheck === check || (draftId && r.caseId === draftId)) &&
    (!draftId || !r.caseId || r.caseId === draftId) && (!holdId || r.id === holdId) &&
    (!r.to || (r.to === String(to) && r.channel === channel)));
  for (const r of matches) updateOpen(r.id, row => {
    row.lastPass = { result:'再検査合格', at:new Date(now).toISOString(), check, bodyHash };
    // 同じ相手の別件まで送信済みにしない。曖昧な修正は --hold-id で結び付ける。
    if (eligible.length === 1 && eligible[0].id === row.id && to &&
        !matches.some(other => other.id !== row.id && other.bodyHash === bodyHash && other.to === String(to))) {
      row.passed = { ...row.lastPass, channel, to:String(to), matched:true };
    }
  }, home);
}
function finish(id, state, evidence, home, now) {
  return updateOpen(id, row => Object.assign(row, { state, evidence, closedAt:new Date(now ?? Date.now()).toISOString() }), home);
}
export function closeResent(id, messageId, home, now) {
  if (!messageId) throw Error('送信済みIDが必要です');
  return finish(id,'resent',{messageId,reason:'送信済みを確認'},home,now);
}
export function withdraw(id, reason, home, now) {
  if (!reason?.trim()) throw Error('取り下げ理由が必要です');
  return finish(id,'withdrawn',{reason:reason.trim()},home,now);
}
export function sentMatch(row, sent) {
  if (sent.readbackPending || sent.status !== 'sent' || !sent.messageId || !sent.to ||
      !(Date.parse(sent.at) >= Date.parse(row.createdAt))) return false;
  if (sameMatter(row,sent)) return true;
  if (sent.holdId) return false;
  // 旧版は宛先だけで合格を記録したため、本文の対応を確認できた記録のみ使う。
  return [row.passed?.matched && row.passed,row.pending].some(v => v?.to && v.channel === sent.channel &&
    v.to === String(sent.to) && v.bodyHash === sent.bodyHash);
}
export function reconcileSent(record, home) {
  if (record.readbackPending) return;
  if (typeof record.text === 'string') record = {...record,bodyHash:hash(record.text)};
  for (const row of listOpen(home)) if (sentMatch(row,record)) closeResent(row.id,record.messageId,home,record.at);
}
export function cliTarget(args) {
  const value = key => args.includes(key) ? args[args.indexOf(key)+1] : undefined;
  return { channel:value('--channel'), to:value('--chat') || value('--target') || value('--to'), holdId:value('--hold-id') };
}
export function track(input, ok, stderr = console.error) {
  try {
    if (input.repairOf) {
      // 自動修正の候補は別の依頼として再登録しない。
      if (!ok) updateOpen(input.repairOf, row => {
        row.lastResult = input.check + ' で修正案を差し戻し';
      },input.home);
      return;
    }
    if (ok) return resolveByPass(input);
    const { id } = recordHold(input);
    stderr(`止め置き ${id} として記録しました。直した文の再検査と送信に --hold-id ${id} を付けてください（文面を大きく変えると、付けない限り同じ用件として結び付きません）。送信が確かめられるまで追います。送らないなら: node tools/send-hold.mjs withdraw --id ${id} --reason "<理由>"`);
  } catch (e) { stderr('止め置き記録失敗: ' + (e.code || e.name)); }
}
