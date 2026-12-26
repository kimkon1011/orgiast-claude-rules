import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  extractNextKim, kimAction, ledgerFile, readLedger, LEDGER_RENAME_RETRY_CODES,
} from '../auto-progress-ledger.mjs';
import { readAssistantText, readFirstHumanText } from './assistant-text.mjs';
import { acquireLock } from './progress-file-lock.mjs';
import { checkNumbering, formatNumberingFindings } from './numbering-check.mjs';
import { checkKimOp, formatKimOpFindings } from './kim-op-check.mjs';
import { checkPurchaseCompare } from './purchase-compare-check.mjs';
import { checkOrderSpec } from './order-spec-check.mjs';
import { loadCorrections, applyToApprovalWaitingItems } from './ledger-corrections.mjs';

const ORDER_ID = /\d{8}-\d{4}-\d{3}-[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*/;
const defaultHome = () => process.env.ORGIAST_HOME || os.homedir();
const itemsFile = home => path.join(home, '.claude', 'approval-waiting', 'items.json');
const reportsDir = () => process.env.APPROVAL_FEED_DIR || path.join(os.homedir(), 'gb-reports');
const waitBuffer = new Int32Array(new SharedArrayBuffer(4));
const wait = ms => Atomics.wait(waitBuffer, 0, 0, ms);

export function resolvePcNumber(hostname = os.hostname()) {
  return hostname.match(/^\d{3}/)?.[0] ?? hostname;
}

function orderFromCwd(cwd) {
  return cwd.split(/[\\/]/).reverse()
    .map(segment => segment.match(/^order-(?:\d{3}-)?(.+)$/)?.[1]?.match(ORDER_ID)?.[0])
    .find(Boolean) ?? '';
}

function identity({ cwd = '', sessionId = '', transcriptPath = '', firstHumanText = '', hostname }) {
  const orderId = orderFromCwd(cwd) || firstHumanText.match(ORDER_ID)?.[0] || '';
  const key = orderId ? 'order:' + orderId : sessionId ? 'session:' + sessionId : '';
  const pc = resolvePcNumber(hostname);
  const id = key ? 'AW-' + pc + '-' + createHash('sha256').update(key).digest('hex').slice(0, 8) : '';
  return { id, key, pc, sessionId, orderId, cwd, transcriptPath };
}

function approvalContent(text, nextKim) {
  const heading = text.match(/^.*【kim 確認用の全文】.*$/im);
  const body = (heading ? text.slice(heading.index) : text).trim();
  const suffix = '…（以下略。全文は出典）';
  const fullText = body.length > 8000 ? body.slice(0, 8000 - suffix.length) + suffix : body;
  const line = text.split(/\r?\n/).map(line => line.trim().replace(/^[-*#>\s]+/, '').replace(/\*\*/g, ''))
    .find(line => /(?:株式会社[^\s]|様(?:[（(：:\s]|$)|[（(]\d{6}[A-Z]{3}[）)])/u.test(line));
  const title = line?.replace(/^結論\s*[:：]\s*/, '')
    .replace(/([（(]\d{6}[A-Z]{3}[）)]).*/, '$1');
  return { nextKim, title: title?.slice(0, 80) || 'クライアント名：本文から取れず（全文を参照）', fullText };
}

export function extractApprovalItem(text, ctx = {}) {
  const item = identity(ctx);
  const nextKim = kimAction({ nextKim: extractNextKim(text) });
  if (!item.key || nextKim === 'なし') return null;
  return { ...item, ...approvalContent(text, nextKim) };
}

function readFile(file) {
  try { return fs.readFileSync(file, 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; return null; }
}

export function readItems(home = defaultHome()) {
  return JSON.parse(readFile(itemsFile(home)) ?? '{}');
}

function atomicWrite(file, content) {
  const temp = file + '.' + process.pid + '.tmp';
  try {
    fs.writeFileSync(temp, content, { mode: 0o600 });
    for (let attempt = 0; ; attempt++) {
      try { fs.renameSync(temp, file); return; }
      catch (error) {
        if (!LEDGER_RENAME_RETRY_CODES.has(error.code) || attempt >= 4) throw error;
        wait(50 * 2 ** attempt);
      }
    }
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

function withItemsLock(home, callback) {
  const lockFile = itemsFile(home) + '.lock';
  for (let attempt = 0; attempt < 20; attempt++) {
    let release;
    try { release = acquireLock(lockFile); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (release) {
      try { return callback(); } finally { release(); }
    }
    wait(50);
  }
  throw new Error('承認待ちフィードの状態ファイルをロックできません');
}

function saveItems(home, items) {
  atomicWrite(itemsFile(home), JSON.stringify(items, null, 2) + '\n');
}

function openItem(item, seenAt, origin, previous) {
  return {
    ...item, firstSeenAt: previous?.firstSeenAt ?? seenAt, updatedAt: seenAt,
    status: 'open', clearedAt: null, resolvedBy: null, origin,
  };
}

export function recordFromStop(input, {
  home = defaultHome(), now = Date.now(), hostname, gbReportsDir,
  readText = readAssistantText, readFirstHuman = readFirstHumanText, allowFormat = true,
} = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const { cwd = '', session_id: sessionId = '', transcript_path: transcriptPath = '' } = input;
  const firstHumanText = orderFromCwd(cwd) || !transcriptPath ? '' : readFirstHuman(transcriptPath).text;
  const ctx = { cwd, sessionId, transcriptPath, hostname, firstHumanText };
  const { key, pc } = identity(ctx);
  if (!key) return null;
  const text = typeof input.last_assistant_message === 'string' && input.last_assistant_message.trim()
    ? input.last_assistant_message : readText(transcriptPath).text;
  // A missing/unreadable transcript is not evidence that an existing approval cleared.
  if (!text?.trim()) return null;
  const item = extractApprovalItem(text, ctx);
  if (item && !allowFormat) {
    const operations = checkKimOp(text);
    if (!operations.ok) throw Object.assign(new Error(formatKimOpFindings(operations.findings)), { code: 'KIM_OP_FORMAT' });
    const checked = checkNumbering(`${item.nextKim}\n${item.fullText}`);
    if (!checked.ok) throw Object.assign(new Error(formatNumberingFindings(checked.findings)), { code: 'NUMBERING_FORMAT' });
  }
  const seenAt = new Date(now).toISOString();
  return withItemsLock(home, () => {
    const items = readItems(home);
    const previous = items[key];
    let updated = null;
    if (item) {
      updated = openItem(item, seenAt, 'hook', previous);
    } else if (previous?.status === 'open') {
      updated = { ...previous, status: 'cleared', clearedAt: seenAt, updatedAt: seenAt };
    }
    if (updated) {
      items[key] = updated;
      saveItems(home, items);
    }
    publishFeed(items, { gbReportsDir, pc, now });
    return updated;
  });
}

export function resolve(id, by, { home = defaultHome(), now = Date.now(), gbReportsDir } = {}) {
  if (!by?.trim()) throw new Error('--by は必須です');
  return withItemsLock(home, () => {
    const items = readItems(home);
    const item = Object.values(items).find(entry => entry.id === id);
    if (!item) throw new Error('承認待ち ID が見つかりません: ' + id);
    const updated = { ...item, status: 'resolved', resolvedBy: by.trim(), updatedAt: new Date(now).toISOString() };
    items[item.key] = updated;
    saveItems(home, items);
    publishFeed(items, { gbReportsDir, pc: item.pc, now });
    return updated;
  });
}

function jst(value) {
  return new Date(new Date(value).getTime() + 9 * 3600000).toISOString().slice(0, 16).replace('T', ' ') + ' JST';
}

function renderItem(item) {
  const fence = '~'.repeat(Math.max(3, ...Array.from(item.fullText.matchAll(/~{4,}/g), match => match[0].length)) + 1);
  const checked = checkNumbering(`${item.nextKim}\n${item.fullText}`);
  const purchase = checkPurchaseCompare(`${item.nextKim}\n${item.fullText}`);
  const rejects = [
    ...checkOrderSpec(`${item.nextKim}\n${item.fullText}`).findings.map(row => `- 様式差し戻し・注文仕様: ${row.code} ${row.message}`),
    ...checkKimOp(`${item.nextKim}\n${item.fullText}`).findings.filter(row => row.severity === 'reject')
      .map(row => `- 様式差し戻し・金さんの操作: ${row.code} ${row.message}`),
    ...checked.findings.map(row => `- 様式差し戻し: ${row.code} ${row.message}（${row.line}行）`),
    ...purchase.findings.filter(row => row.severity === 'reject').map(row => `- 様式差し戻し: ${row.code} ${row.message}`),
  ];
  return [
    '## ' + item.id + '｜' + item.title,
    ...rejects,
    ...(item.originalCorrection ? [`- 原文で訂正（K-050）: ${item.originalCorrection.corrected.replace(/\s*\n\s*/g, ' ')}（原文: ${item.originalCorrection.ref}）`] : []),
    '- 発生: ' + jst(item.firstSeenAt) + '（最終更新 ' + jst(item.updatedAt) + '）',
    '- 指示ID: ' + (item.orderId || 'なし') + '／セッション: ' + item.sessionId,
    '- 金さんがすること: ' + item.nextKim,
    '- 閉じ方（担当PC）: ' + '\x60node tools/approval-waiting-feed.mjs --resolve ' + item.id + ' --by "<結果の実物>"\x60',
    fence + 'text', item.fullText, fence,
    '',
  ].join('\n');
}

export function renderFeed(items, { pc = resolvePcNumber(), now = Date.now() } = {}) {
  const open = Object.values(items).filter(item => item.status === 'open' && item.origin === 'hook')
    .sort((a, b) => b.firstSeenAt.localeCompare(a.firstSeenAt));
  const lines = [
    '# 承認待ちフィード（' + pc + '）',
    '更新: ' + jst(now) + ' ／ 未決 ' + open.length + '件',
    '読み方: この PC の作業で発生した金さん判断待ち。ID ごとに1件。ふわの承認待ち台帳へ ID で登録し、決まったら order で担当PCへ返す。ここから消えた ID は担当PC側で決着済み（cleared/resolved）。',
    '',
  ];
  if (open.length > 60) lines.push('未決 ' + open.length + '件中、表示は60件まで（残り ' + (open.length - 60) + '件）', '');
  return [...lines, ...open.slice(0, 60).map(renderItem)].join('\n');
}

function writeReport(name, content, gbReportsDir, ignoreUpdateTime = false) {
  if (!fs.statSync(gbReportsDir, { throwIfNoEntry: false })?.isDirectory()) return false;
  const file = path.join(gbReportsDir, name);
  const normalize = value => ignoreUpdateTime ? value?.replace(/^(#[^\n]*\n更新: )[^／\n]+JST/, '$1') : value;
  if (normalize(readFile(file)) === normalize(content)) return false;
  atomicWrite(file, content);
  return true;
}

function publishFeed(items, { gbReportsDir = reportsDir(), pc, now }) {
  const corrected = applyToApprovalWaitingItems(Object.values(items), loadCorrections(gbReportsDir));
  return writeReport('latest-approval-waiting.md', renderFeed(corrected, { pc, now }), gbReportsDir, true);
}

export function writeFeed({ home = defaultHome(), gbReportsDir, pc, now } = {}) {
  return withItemsLock(home, () => publishFeed(readItems(home), { gbReportsDir, pc, now }));
}

export function writeBacklog(content, { gbReportsDir = reportsDir() } = {}) {
  return writeReport('latest-approval-waiting-backlog.md', content, gbReportsDir);
}

const BACKFILL_STATUSES = new Set(['stalled', 'expired', 'open', 'waiting_user']);

export function backfill({
  home = defaultHome(), since, until, readText = readAssistantText, readFirstHuman = readFirstHumanText,
  hostname, dryRun = false, publish = false, gbReportsDir,
} = {}) {
  const start = since === undefined ? -Infinity : Date.parse(since);
  const end = until === undefined ? Infinity : Date.parse(until);
  if (Number.isNaN(start) || Number.isNaN(end) || start > end) throw new Error('無効なバックフィル期間です');
  const collect = () => {
    const items = readItems(home);
    const latest = new Map();
    for (const row of readLedger(ledgerFile(home))) {
      if (!row.sessionId || !Number.isFinite(Date.parse(row.ts))) continue;
      const previous = latest.get(row.sessionId);
      if (!previous || Date.parse(row.ts) >= Date.parse(previous.ts)) latest.set(row.sessionId, row);
    }
    const added = [];
    for (const row of [...latest.values()].sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts))) {
      const ts = Date.parse(row.ts);
      const nextKim = kimAction(row);
      if (ts < start || ts > end || !BACKFILL_STATUSES.has(row.status) || nextKim === 'なし') continue;
      const transcriptPath = row.transcriptPath || '';
      const firstHumanText = transcriptPath ? readFirstHuman(transcriptPath).text : '';
      const item = identity({ ...row, transcriptPath, firstHumanText, hostname: row.pc || hostname });
      if (items[item.key]) continue;
      const text = readText(transcriptPath).text;
      if (!text?.trim()) continue;
      const entry = openItem({ ...item, ...approvalContent(text, nextKim) }, new Date(ts).toISOString(), 'backfill');
      items[item.key] = entry;
      added.push(entry);
    }
    const backlog = Object.values(items).filter(item => item.origin === 'backfill' && item.status === 'open')
      .sort((a, b) => b.firstSeenAt.localeCompare(a.firstSeenAt));
    const backlogMd = [
      '# 承認待ちバックログ',
      '移行分：12/13 以前に発生。ふわが一度だけ仕分ける。自動プッシュしない',
      '',
      ...backlog.map(renderItem),
    ].join('\n');
    if (!dryRun && added.length) saveItems(home, items);
    if (!dryRun && publish) writeBacklog(backlogMd, { gbReportsDir });
    return { items: added, backlogMd };
  };
  return dryRun ? collect() : withItemsLock(home, collect);
}
