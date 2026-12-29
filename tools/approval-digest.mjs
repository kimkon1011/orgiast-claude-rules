#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';
import { createSheetsClient } from './lib/sheets-dwd.mjs';
import { addItem, answerItem, listItems } from './kim-inbox.mjs';
import { readItems as readApprovalItems, resolve as resolveApprovalItem } from './lib/approval-waiting-feed.mjs';

export const PLAN_SHEET_ID = '1Qa5bPpvjgpm2lFPfeG08jVMem1FWk1QkbsCHSf5eS4o';
const DAY = 86_400_000;
const EXCLUDED_INBOX_PREFIXES = [
  '返信案（未送信）:', '日程確認:', '提出物の確認:', '期限超過・未処理', '期限まで2時間以内',
];

export function jstDate(now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

function clean(value) { return String(value ?? '').replace(/\s+/g, ' ').trim(); }
function firstLine(value) { return String(value ?? '').split(/\r?\n/).map(clean).find(Boolean) ?? ''; }
function parseMoney(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const text = clean(value).replace(/[￥¥,円\s]/g, '');
  const match = text.match(/-?\d+(?:\.\d+)?/);
  if (!match) return 0;
  const multiplier = /億/.test(text) ? 100_000_000 : /万/.test(text) ? 10_000 : 1;
  return Number(match[0]) * multiplier;
}
function dueTime(value) {
  if (value === null || value === undefined || value === '') return Infinity;
  if (typeof value === 'number') return Date.UTC(1899, 11, 30) + value * DAY;
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : Infinity;
}
function findUrl(...values) { return values.map(String).join(' ').match(/https?:\/\/[^\s)>」]+/)?.[0] ?? ''; }
function question(text, fallback = 'この件を承認してよいですか') {
  const base = clean(text).replace(/[。?？]+$/, '');
  if (!base) return fallback;
  if (/してよいですか$/.test(base)) return base;
  return `${base}として進めてよいですか`;
}
function recommend(item) {
  if (item.source === 'A') return 'はい';
  return /(送信|支払|契約|削除)/.test(clean(item.approvalText)) ? '要確認' : 'はい';
}

export function collectPlanRows(values) {
  if (!Array.isArray(values) || values.length < 2) return [];
  const headers = values[0].map(clean);
  const index = (...names) => headers.findIndex(header => names.some(name => header.includes(name)));
  const state = index('状態');
  const action = index('打ち手');
  const kim = index('金さんの作業');
  const profit = index('見込み利益');
  const due = index('期限');
  const evidence = index('証拠', '根拠');
  const no = index('No');
  return values.slice(1).flatMap((row, offset) => {
    if (state < 0 || !clean(row[state]).includes('承認待ち')) return [];
    const sourceId = clean(row[no]) || `row-${offset + 2}`;
    const actionName = clean(row[action]).slice(0, 40) || '名称未設定';
    const approval = clean(row[kim]);
    const title = approval || actionName;
    const approvalQuestion = /^なし(?:[\s（(]|$)/.test(approval)
      ? '本番マージを承認しますか'
      : `打ち手${sourceId}「${actionName}」: ${approval} を承認しますか`;
    return [{ source: 'A', sourceId, title, question: approvalQuestion, approvalText: approval,
      profit: parseMoney(row[profit]), due: clean(row[due]), reference: findUrl(row[evidence]) || `sheet-row-${offset + 2}` }];
  });
}

export function collectInbox(items) {
  const groups = new Map();
  for (const item of items ?? []) {
    if (item.kind !== 'ask' || item.status !== 'open') continue;
    const title = firstLine(item.title || item.text);
    if (!title || EXCLUDED_INBOX_PREFIXES.some(prefix => title.startsWith(prefix))) continue;
    const key = title.slice(0, 28);
    const current = groups.get(key);
    if (current) {
      current.count++;
      current.ids.push(item.id);
      current.approvalText += ` ${clean(item.text || item.title)}`;
      continue;
    }
    groups.set(key, { source: 'B', sourceId: item.id, ids: [item.id], count: 1, title,
      question: '', approvalText: clean(item.text || item.title), profit: parseMoney(item.profit), due: item.due || '', reference: item.id });
  }
  return [...groups.values()].map(item => ({ ...item,
    title: item.count > 1 ? `${item.title}（同じ件 ${item.count} 件）` : item.title,
    question: `${item.title.slice(0, 60)}${item.count > 1 ? `（同じ件 ${item.count} 件）` : ''}: はい／いいえで答えてください` }));
}

export function collectLedger(store, { now = new Date() } = {}) {
  const maxDue = now.getTime() + 7 * DAY;
  const statuses = new Set(['エスカレーション', '承認待ち', '止まった']);
  return (store?.items ?? []).flatMap(item => {
    const due = item.dueAt || item.due || '';
    if (!statuses.has(clean(item.status)) || dueTime(due) > maxDue) return [];
    const sourceId = clean(item.id);
    const title = clean(item.title || item.task || item.summary || sourceId);
    const statusReason = clean(item.statusReason).slice(0, 50);
    return [{ source: 'C', sourceId, title, question: `${sourceId}（${clean(item.to)}）: ${statusReason} を進めてよいですか`, approvalText: clean(item.statusReason), profit: parseMoney(item.profit),
      due, reference: findUrl(item.evidence, item.url) || clean(item.id) }];
  });
}

export function collectApprovalFeed(items) {
  return Object.values(items ?? {}).filter(item => item.status === 'open').map(item => {
    const title = clean(item.title || item.nextKim || item.id);
    return { source: 'D', sourceId: item.id, title, question: question(item.nextKim || title), approvalText: clean(item.fullText || item.nextKim || title),
      profit: parseMoney(item.profit), due: item.dueAt || '', reference: findUrl(item.fullText) || item.id };
  });
}

export function buildDigest({ planRows = [], inboxItems = [], ledger = {}, approvalItems = {}, date = jstDate(), max = 7, now = new Date() }) {
  const all = [...collectPlanRows(planRows), ...collectInbox(inboxItems), ...collectLedger(ledger, { now }), ...collectApprovalFeed(approvalItems)]
    .sort((a, b) => b.profit - a.profit || dueTime(a.due) - dueTime(b.due) || a.source.localeCompare(b.source) || a.sourceId.localeCompare(b.sourceId));
  const selected = all.slice(0, max).map((item, index) => ({ ...item, number: index + 1 }));
  const lines = [`【今日の承認 ${date}】全${all.length}件のうち ${selected.length} 件`];
  for (const item of selected) {
    const effect = item.profit ? `${Math.round(item.profit).toLocaleString('ja-JP')}円` : clean(item.due) || '判断待ちの解消';
    lines.push(`${item.number} ${item.question} ／ 推奨: ${recommend(item)} ／ 効果: ${effect} ／ 根拠: ${item.reference}`);
  }
  lines.push('返事の例: 「1 はい 2 いいえ 3 保留」（番号と答えだけでよい）', `明日以降: ${Math.max(0, all.length - selected.length)} 件`);
  return { date, total: all.length, max, remaining: Math.max(0, all.length - selected.length), items: selected, markdown: lines.join('\n') + '\n' };
}

export function parseAnswers(text) {
  const matches = [...String(text).matchAll(/(?:^|\s)(\d+)\s*(はい|いいえ|保留)(?=\s|$)/g)];
  if (!matches.length) throw new Error('回答は「1 はい 2 いいえ 3 保留」の形式で指定してください');
  const seen = new Set();
  return matches.map(match => ({ number: Number(match[1]), answer: match[2] })).filter(row => {
    if (seen.has(row.number)) throw new Error(`番号 ${row.number} が重複しています`);
    seen.add(row.number); return true;
  });
}

export async function applyAnswers(digest, text, { answerInbox, resolveApproval, appendAnswer } = {}) {
  const results = [];
  for (const parsed of parseAnswers(text)) {
    const item = digest.items.find(candidate => candidate.number === parsed.number);
    if (!item) throw new Error(`今日のダイジェストに番号 ${parsed.number} はありません`);
    if (item.source === 'B') {
      for (const id of item.ids ?? [item.sourceId]) await answerInbox(id, parsed.answer);
    } else if (item.source === 'D') await resolveApproval(item.sourceId, parsed.answer);
    else await appendAnswer({ at: new Date().toISOString(), date: digest.date, number: parsed.number, answer: parsed.answer,
      source: item.source, sourceId: item.sourceId, title: item.title });
    results.push(`${parsed.number} ${item.source}:${item.sourceId} ${parsed.answer}`);
  }
  return results;
}

function digestDir(home) { return path.join(home, '.claude', 'approval-digest'); }
function digestFiles(home, date) { const base = path.join(digestDir(home), date); return { md: `${base}.md`, json: `${base}.json` }; }
function readJson(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch (error) { if (error.code === 'ENOENT') return fallback; throw error; } }
function writeDigest(home, digest) {
  fs.mkdirSync(digestDir(home), { recursive: true });
  const files = digestFiles(home, digest.date);
  fs.writeFileSync(files.md, digest.markdown, 'utf8');
  fs.writeFileSync(files.json, JSON.stringify(digest, null, 2) + '\n', 'utf8');
  return files;
}

export async function main(args = process.argv.slice(2), deps = {}) {
  const home = deps.home || process.env.ORGIAST_HOME || os.homedir();
  const value = flag => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };
  const date = value('--date') || jstDate();
  if (args.includes('--build')) {
    const sheets = deps.sheets || createSheetsClient();
    const ledgerFile = path.join(home, '.claude', 'followup-ledger', 'ledger.json');
    const digest = buildDigest({ date, max: Number(value('--max') || 7), now: deps.now || new Date(),
      planRows: await sheets.get(PLAN_SHEET_ID, "'打ち手'"),
      inboxItems: (deps.listInbox || listItems)(home, { status: 'open' }),
      ledger: (deps.readJson || readJson)(ledgerFile, { items: [] }),
      approvalItems: (deps.readApproval || readApprovalItems)(home) });
    const files = (deps.writeDigest || writeDigest)(home, digest);
    (deps.stdout || console.log)(`${files.md}\n${files.json}`);
    return digest;
  }
  if (args.includes('--answer')) {
    const digest = (deps.readJson || readJson)(digestFiles(home, date).json);
    if (!digest) throw new Error(`${date} のダイジェストがありません`);
    const answerText = value('--answer');
    const answersFile = path.join(digestDir(home), 'answers.jsonl');
    const results = await applyAnswers(digest, answerText, {
      answerInbox: deps.answerInbox || ((id, answer) => answerItem(home, id, answer)),
      resolveApproval: deps.resolveApproval || ((id, answer) => resolveApprovalItem(id, answer, { home })),
      appendAnswer: deps.appendAnswer || (row => { fs.mkdirSync(digestDir(home), { recursive: true }); fs.appendFileSync(answersFile, JSON.stringify(row) + '\n', 'utf8'); }),
    });
    results.forEach(deps.stdout || console.log); return results;
  }
  if (args.includes('--register-inbox')) {
    const files = digestFiles(home, date);
    const body = fs.readFileSync(files.md, 'utf8');
    const dedupeKey = `approval-digest-${date}`;
    const existing = (deps.listInbox || listItems)(home).find(item => item.dedupeKey === dedupeKey);
    if (existing) {
      (deps.stdout || console.log)(`${existing.id} unchanged`);
      return existing;
    }
    const item = await (deps.addInbox || addItem)(home, { kind: 'info', forceKind: true, text: body,
      source: 'approval-digest', dedupeKey }, { localOnly: deps.localOnly ?? false });
    (deps.stdout || console.log)(`${item.id || 'suppressed'} ${item.status}`); return item;
  }
  throw new Error('使用方法: --build [--date YYYY-MM-DD] [--max 7] | --answer "1 はい" [--date YYYY-MM-DD] | --register-inbox [--date YYYY-MM-DD]');
}

if (isEntry(import.meta.url)) {
  try { await main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
