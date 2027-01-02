#!/usr/bin/env node
import { isKimDelivered } from './lib/kim-delivery.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readAssistantText } from './lib/assistant-text.mjs';
import { extractKimConfirmation, ledgerFile, readLedger, OPEN_STATUSES } from './auto-progress-ledger.mjs';
import { decisionOwnerOf } from './auto-progress-decision-owner.mjs';
import { notifyKim } from './notify-kim.mjs';
import { acquireLock } from './lib/progress-file-lock.mjs';
import { isEntry } from './is-entry.mjs';
import { dropItem, inboxDedupeKey, listInboxMatches } from './kim-inbox.mjs';
import { priorEscalations, syncEscalationAnswer, escalationDedupeKey, parseEscalation, parseLedgerRef } from './lib/escalation-answer-sync.mjs';

const DAY_MS = 86400000;
export const escalationRowKey = row => `${row.sessionId || ''}${row.ts || ''}`;
export function decisionAge(row, now) {
  const times = [row.ts, row.lastCheckedAt].map(Date.parse).filter(Number.isFinite);
  return times.length ? now - Math.min(...times) : NaN;
}
export function isReferenceOnly(text) {
  const value = String(text ?? '').replace(/[\s「」『』、。！？!?・*]/g, '');
  const reference = value.replace(/^(?:上記|上|前述|前記|前|先ほど|先程|先)(?:の)?(?:承認依頼|承認|確認事項|確認|質問|問い|依頼|判断事項|判断|内容)/, '');
  if (reference === value) return false;
  const action = reference.replace(/^(?:について|に対して|に|を|の|は)?(?:はい(?:か|または|[\/／])いいえ(?:で|と|を)?)?/, '');
  return /^(?:答え(?:る|てください)|(?:回答|返答|返信|返事|承認|判断|確認)(?:する|してください|をお願いします|待ち)?|待ち|お願いします)?$/.test(action);
}

// 参照先を示す前置きでも、同じカードに実際の項目が続けば回答できる。
function hasInlineItems(text) {
  return /\n\s*(?:\d+[.、)]|\(\d+\)|[-・*])\s*[^\s。〜~–-]/u.test(text);
}

function pointsElsewhere(text) {
  if (isReferenceOnly(text)) return true;
  if (hasInlineItems(text)) return false;
  const compact = text.replace(/\s+/g, '');
  // 件数やカードが操作の対象として明記された可否の問いは、参照指示と区別する。
  if (/[^。!?、]+を[^。!?、]+(?:て(?:も)?(?:よい|いい|良い|よろしい)|ますか|するか)(?:ですか)?[?。]?$/.test(compact)
      && !/答え|回答|返事|返信|返答|参照|確認/.test(compact)) return false;
  if (/(?:次の|この)\d+(?:件|枚|点|つ)|\(?1\)?[〜~–-]\(?\d+\)?(?:に|の|を|まで|[、:])/.test(compact)) return true;
  return /受信箱|kim-inbox|カード|別紙/i.test(compact)
    && /答え|回答|返事|返信|返答|はい.{0,6}いいえ|全文|詳細|参照|ご覧|確認して|にあります/.test(compact);
}

function lacksSubstance(value) {
  const text = value.normalize('NFKC');
  if (pointsElsewhere(text)) return true;
  if ([...value].length >= 80 || hasInlineItems(text)) return false;
  // 短くても対象と具体的な操作が揃った可否の問い・承認依頼は通す。
  return !/[^\s。!?、]+(?:を|に|で|へ|は|が)[^。!?\n]*(?:て(?:も)?(?:よい|いい|良い|よろしい)|ますか|よいか|いいですか|する[か?]|(?:承認|許可|決裁)(?:する|してください|をお願いします|が必要)|の承認が必要)/.test(text);
}

// 同じ巡回でプロジェクト一覧を何度も読まない。本文は必要になった行だけ末尾から読む。
function sessionReader(home) {
  const root = path.join(home, '.claude', 'projects');
  let projects;
  return sessionId => {
    if (!/^[\w-]+$/.test(sessionId || '')) return '';
    try {
      projects ??= fs.readdirSync(root, { withFileTypes: true }).filter(entry => entry.isDirectory());
    } catch { return ''; }
    for (const project of projects) {
      const file = path.join(root, project.name, sessionId + '.jsonl');
      if (fs.existsSync(file)) return readAssistantText(file).text;
    }
    return '';
  };
}

const askBody = row => String(row.ask ?? '').trim().slice(0, 1500);

const normalizeSpace = value => String(value ?? '').trim().replace(/\s+/g, ' ');
function questionKey(body) {
  const decision = body.match(/^[\t *　-]*判断してほしいこと[\t *　]*[:：]([^\r\n]*)/m);
  const key = decision ? normalizeSpace(decision[1]) : normalizeSpace(body).slice(0, 60);
  return key.length >= (decision ? 20 : 30) ? key : '';
}

export function escalationText(row, now, body = askBody(row)) {
  const substance = body ? '\n' + body : '';
  const next = row.nextClaude ? `\n（次の手: ${String(row.nextClaude).slice(0, 150)}）` : '';
  return `【要対応・kim の判断待ち ${Math.floor(decisionAge(row, now) / DAY_MS)}日】${String(row.nextKim || '').slice(0, 2000)}${substance}\n（元の約束: ${String(row.promise || '').slice(0, 200)} / PC ${row.pc || ''} / セッション ${String(row.sessionId || '').slice(0, 8)} / 台帳 ts ${row.ts || ''}）${next}`;
}

const escalationStateFile = home => path.join(home, '.claude', 'auto-progress-escalated.json');
function readEscalationState(file) {
  let state = {};
  try { state = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (!state || typeof state !== 'object' || Array.isArray(state)) throw new Error('invalid escalation state');
  return state;
}
function writeEscalationState(file, state) {
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(state)}\n`);
  fs.renameSync(temp, file);
}

const terminalStatuses = new Set(['done', 'expired', 'superseded', 'skipped']);

/** 終了・削除された台帳行の、作成から5日以上経った open ask を取り下げる。 */
export function sweepStaleEscalations({ home = process.env.ORGIAST_HOME || os.homedir(), now = Date.now(), dryRun = false, io = {} } = {}) {
  const dropped = [];
  const pointerIds = [];
  const result = dryRun ? { dropped, pointerIds } : { dropped };
  const file = escalationStateFile(home);
  const oldOpenAsk = item => item.kind === 'ask' && item.source === 'auto-progress-escalate'
    && item.status === 'open' && now - Date.parse(item.createdAt) >= 5 * DAY_MS;
  const items = (io.listInboxMatches ?? listInboxMatches)(home, oldOpenAsk);
  if (!items.length) return result;
  const release = dryRun ? () => {} : acquireLock(`${file}.lock`);
  if (!release) return result;
  try {
    const rows = (io.readLedger ?? readLedger)(ledgerFile(home));
    const state = dryRun ? {} : readEscalationState(file);
    for (const item of items) {
      const parsed = parseEscalation(item);
      if (!parsed) continue;
      const sameRow = row => row.ts === parsed.ts && String(row.sessionId || '').slice(0, 8) === parsed.session;
      const matches = rows.filter(sameRow);
      const exact = matches.find(row => inboxDedupeKey(escalationDedupeKey(escalationRowKey(row))) === item.dedupeKey
        || (item.sessionId && row.sessionId === item.sessionId));
      const candidates = exact ? [exact] : matches;
      if (candidates.some(row => !terminalStatuses.has(row.status))) {
        // 継続中の行は候補の表示だけ。補完本文のある旧カードを巻き込まない。
        if (dryRun && candidates.length === 1) {
          const next = String(candidates[0].nextKim ?? '').trim();
          const message = item.text.match(/^【要対応・kim の判断待ち \d+日】([\s\S]*?)\r?\n（元の約束:/)?.[1].trim();
          if (message === next && pointsElsewhere(next.normalize('NFKC'))) pointerIds.push(item.id);
        }
        continue;
      }
      const rowStatus = candidates[0]?.status ?? 'missing';
      const reason = `元の台帳行が ${rowStatus} のため自動取り下げ（ask 作成から5日以上）`;
      if (!dryRun) {
        // 先に送信履歴を消す。取り下げに失敗しても open ask が再送を防ぎ、次回巡回で再試行できる。
        const keys = Object.keys(state).filter(key => item.dedupeKey
          ? inboxDedupeKey(escalationDedupeKey(key)) === item.dedupeKey
          : key.endsWith(parsed.ts) && sameRow({ ts: parsed.ts, sessionId: key.slice(0, -parsed.ts.length) })
            && (!item.sessionId || key === `${item.sessionId}${parsed.ts}`));
        if (keys.length === 1) {
          delete state[keys[0]];
          writeEscalationState(file, state);
        }
        if (!(io.dropItem ?? dropItem)(home, item.id, reason, { autoExpired: true, now })) continue;
      }
      dropped.push({ id: item.id, rowStatus, reason });
    }
    return result;
  } finally { release(); }
}

/** 同じ台帳行から作られた open ask を、最新の1件へ集約する。 */
export function sweepDuplicateEscalations({ home = process.env.ORGIAST_HOME || os.homedir(), now = Date.now(), dryRun = true, io = {} } = {}) {
  const items = (io.listInboxMatches ?? listInboxMatches)(home, item => item.kind === 'ask' && item.status === 'open');
  const byLedgerRef = new Map();
  for (const item of items) {
    const ref = parseLedgerRef(item.text);
    if (!ref) continue;
    const key = `${ref.session}|${ref.ts}`;
    if (!byLedgerRef.has(key)) byLedgerRef.set(key, []);
    byLedgerRef.get(key).push(item);
  }
  const groups = [];
  let dropped = 0;
  for (const [key, duplicates] of byLedgerRef) {
    if (duplicates.length < 2) continue;
    const ordered = [...duplicates].sort((a, b) => {
      const byCreatedAt = Date.parse(b.createdAt) - Date.parse(a.createdAt);
      return Number.isNaN(byCreatedAt) || byCreatedAt === 0
        ? String(b.id).localeCompare(String(a.id))
        : byCreatedAt;
    });
    const [kept, ...older] = ordered;
    const droppedIds = [];
    for (const item of older) {
      const reason = `同じ台帳行の重複エスカレーション（最新の ${kept.id} に集約）`;
      if (!dryRun && !(io.dropItem ?? dropItem)(home, item.id, reason, { autoExpired: true, now })) continue;
      droppedIds.push(item.id);
      dropped++;
    }
    groups.push({ key, keptId: kept.id, droppedIds });
  }
  return { groups, dropped, kept: groups.length };
}
/** nextKim が kim の操作不要を表すか判定する */
export function isNoKimAction(text) {
  const trimmed = (text ?? '').replace(/^[\s　]+|[\s　]+$/g, '');
  if (!trimmed) return true;
  const keywords = ['なし', '無し', '特になし', '不要', '対応不要'];
  for (const kw of keywords) {
    if (trimmed === kw) return true;
    if (trimmed.startsWith(kw)) {
      const next = trimmed[kw.length];
      if (/^[（(【［〔｛「『）)】］〕｝」』、。，,.：:—\-ー\s　\[]/.test(next)) return true;
    }
  }
  return false;
}

export async function escalateKimDecisions({ home = process.env.ORGIAST_HOME || os.homedir(), now = Date.now(), dryRun = false, io = {} } = {}) {
  const file = escalationStateFile(home);
  // 読み取り専用の dry-run ではロックも状態ファイルも作らない。
  const release = dryRun ? () => {} : acquireLock(`${file}.lock`);
  if (!release) return { targets: [], sent: 0, skipped: 'locked' };
  try {
    const state = readEscalationState(file);
    const rows = (io.readLedger ?? readLedger)(ledgerFile(home));
    const inbox = io.listInbox ? io.listInbox(home) : listInboxMatches(home, item => item.kind === 'ask');
    const hostname = os.hostname().toLowerCase();
    const readSessionText = io.readSessionText ?? sessionReader(home);
    const questions = inbox.filter(item => item?.kind === 'ask')
      .map(item => ({ id: item.id, status: item.status, text: normalizeSpace(item.text) }));
    const targets = [];
    const suppressed = [];
    let sent = 0;
    const seen = new Set();
    for (const row of rows) {
      if (!OPEN_STATUSES.has(row.status) || decisionOwnerOf(row) !== 'kim' || !(decisionAge(row, now) >= 2 * DAY_MS)) continue;
      const escalatedNextKim = String(row.nextKim ?? '').replace(/^[\s　]+|[\s　]+$/g, '');
      if (isNoKimAction(escalatedNextKim)) continue;
      const key = escalationRowKey(row);
      const lastSent = Date.parse(state[key]);
      if (seen.has(key) || (Number.isFinite(lastSent) && now - lastSent < DAY_MS)) continue;
      seen.add(key);
      // 同じ行の ask が受信箱にあれば新しく積まない。回答済みなら台帳へ書き戻して二度と聞かない（2026-11-19）。
      const prior = priorEscalations(inbox, row);
      if (prior.closed.length || prior.open.length) {
        const reason = prior.closed.length ? 'answered' : 'already-open';
        suppressed.push({ rowKey: key, reason, items: prior.matched.map(item => item.id) });
        if (!dryRun && prior.closed.length) {
          const closedItem = prior.answered || prior.closed[0];
          try { (io.syncAnswer ?? syncEscalationAnswer)(home, closedItem, { now }); }
          catch (error) { (io.stderr ?? console.error)(`auto-progress-escalate: ${key}: 回答の書き戻しに失敗: ${error?.message || error}`); }
        }
        continue;
      }
      const looseOpen = inbox.filter(item => {
        if (item?.kind !== 'ask' || item?.status !== 'open') return false;
        const ref = parseLedgerRef(item.text);
        return ref?.session === String(row.sessionId || '').slice(0, 8) && ref.ts === row.ts;
      });
      if (looseOpen.length) {
        suppressed.push({ rowKey: key, reason: 'already-open-loose', items: looseOpen.map(item => item.id) });
        continue;
      }
      let body = askBody(row);
      if (!body && String(row.pc || '').toLowerCase() === hostname) {
        body = extractKimConfirmation(readSessionText(row.sessionId)).slice(0, 1500);
      }
      if (!body && lacksSubstance(escalatedNextKim)) {
        suppressed.push({ rowKey: key, reason: 'no-substance' });
        continue;
      }
      const matchKey = questionKey(body);
      const matches = matchKey ? questions.filter(item => item.text.includes(matchKey)) : [];
      if (matches.length) {
        const closed = matches.some(item => item.status !== 'open');
        suppressed.push({ rowKey: key, reason: closed ? 'same-question-closed' : 'same-question-open', items: matches.map(item => item.id) });
        if (closed && !dryRun) {
          state[key] = new Date(now).toISOString();
          writeEscalationState(file, state);
        }
        continue;
      }
      const text = escalationText(row, now, body);
      targets.push({ rowKey: key, text });
      if (dryRun) continue;
      try {
        const result = await (io.notifyKim ?? notifyKim)(text, { kind: 'ask', kimActionRequired: true, sessionId: row.sessionId || '', home, now, source: 'auto-progress-escalate', dedupeKey: escalationDedupeKey(key) });
        if (!isKimDelivered(result, { extra: ['webhook'] })) {
          (io.stderr ?? console.error)(`auto-progress-escalate: ${key}: ${result?.delivered || 'none'}: ${result?.reason || 'not delivered'}`);
          continue;
        }
        state[key] = new Date(now).toISOString();
        writeEscalationState(file, state);
        questions.push({ id: result.id, status: 'open', text: normalizeSpace(text) });
        sent++;
      } catch (error) {
        (io.stderr ?? console.error)(`auto-progress-escalate: ${key}: ${error?.message || error}`);
      }
    }
    return { targets, sent, suppressed };
  } finally { release(); }
}

if (isEntry(import.meta.url)) {
  try {
    let result;
    if (process.argv.includes('--sweep-duplicates')) {
      result = sweepDuplicateEscalations({ dryRun: !process.argv.includes('--apply') });
    } else if (process.argv.includes('--dry-run')) {
      // 同じ台帳・受信箱で判定し、数千件のファイルを二度読みしない。
      const home = process.env.ORGIAST_HOME || os.homedir();
      const rows = readLedger(ledgerFile(home));
      const inbox = listInboxMatches(home, item => item.kind === 'ask');
      const opts = { home, now: Date.now(), dryRun: true, io: {
        readLedger: () => rows, listInbox: () => inbox,
        listInboxMatches: (_, matches) => inbox.filter(matches),
      } };
      result = await escalateKimDecisions(opts);
      const { pointerIds } = sweepStaleEscalations(opts);
      result.stalePointers = { count: pointerIds.length, ids: pointerIds };
    } else {
      result = await escalateKimDecisions();
    }
    console.log(JSON.stringify(result, null, 2));
  }
  catch (error) { console.error(error?.message || error); process.exitCode = 1; }
}
