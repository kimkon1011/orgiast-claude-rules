#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { getAccounts, listChats, listMessages } from './beeper-api.mjs';
import { createGmailReader } from './gmail-search.mjs';
import { isEntry } from './is-entry.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CONFIG = {
  internalNames: [],
  automatic: ['noreply', 'no-reply', 'notifications', 'mailer-daemon', 'postmaster', '公式アカウント', 'bot'],
  recruitment: ['応募', '面接', '履歴書', 'トライアル雇用', 'saiyo@'],
  noise: ['newsletter', 'ニュースレター', '広告', 'プロモーション', '認証コード', 'verification code', 'ワンタイムパスワード'],
  nexus: ['ネクサス', 'nxa'],
  nexusIncidents: ['トラブル', '障害', '不具合', 'クレーム', '遅延'],
  customerMarkers: ['【お客様含】', 'クライアント', '様✕', '様×', '様✖'],
  commercialNoise: ['公式', 'ヤマト', '佐川', 'Yahoo', 'PayPay', 'SHEIN', 'Rakuten', 'AeroMobile', 'gift wallet', 'LINEギフト', 'left the chat', 'was invited'],
};
const CHASE = ['催促', 'リマインド', 'ご確認いただけ', 'いかがでしょうか', 'お待ちしておりま', 'ご返信をお願い', 'お返事'];
const ACK = ['ありがとう', '承知', '了解', 'かしこまり', 'よろしくお願い', 'お疲れ', 'はーい', 'わかりました', '失礼', 'ok'];
const BULK_SENDER_NAMES = ['事務局', 'メルマガ', 'ニュース', 'セミナー', 'Team', '通知'];
const BULK_SUBJECTS = ['【重要】', 'ご案内', '開催', '無料', 'セミナー', 'メルマガ', '特集', 'お知らせ'];
const BULK_SENDERS = ['Gemini', 'orgiast.remote', 'PRONIアイミツ', 'イプロス', 'アスメル', '日本テクノ', 'EO Tokyo'];

const arrayOf = value => Array.isArray(value) ? value : (value?.items || value?.data || value?.chats || value?.messages || value?.accounts || []);
const textOf = message => String(message?.text ?? message?.body ?? message?.content?.text ?? message?.snippet ?? '').replace(/\s+/g, ' ').trim();
const rawTimeOf = value => value?.timestamp ?? value?.date ?? value?.createdAt ?? value?.internalDate;
const timeOf = value => {
  const raw = rawTimeOf(value);
  return new Date(typeof raw === 'string' && /^\d{11,}$/.test(raw) ? Number(raw) : (raw ?? 0));
};
const lower = value => String(value || '').toLowerCase();
const containsAny = (value, terms = []) => terms.some(term => lower(value).includes(lower(term)));
const senderName = value => String(value?.senderName ?? value?.sender?.name ?? value?.fromName ?? value?.from ?? value?.sender ?? '不明');
const shortId = value => String(value || 'unknown').replace(/[^a-zA-Z0-9_-]/g, '').slice(-24) || 'unknown';
const iso = date => new Date(date).toISOString();

export function maskSummary(value, limit = 120) {
  return String(value || '').replace(/https?:\/\/\S+/gi, '[URL]').replace(/\d{6,}/g, '[数字]').replace(/\s+/g, ' ').trim().slice(0, limit);
}

export function loadConfig(file = path.join(HERE, '..', 'config', 'customer-reply-watch.json')) {
  try {
    const custom = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    return { ...DEFAULT_CONFIG, ...custom };
  } catch { return { ...DEFAULT_CONFIG }; }
}

function excluded({ name = '', subject = '', sender = '', body = '' }, config) {
  const header = `${name} ${subject} ${sender}`;
  const all = `${header} ${body}`;
  if (containsAny(header, config.automatic) || containsAny(all, config.recruitment) || containsAny(all, config.noise)) return true;
  if (containsAny(header, config.commercialNoise)) return true;
  if (/東邦|toho/i.test(header)) return true;
  if (/@orgiast\.jp\b/i.test(sender) || containsAny(sender, config.internalNames) || containsAny(name, config.internalNames)) return true;
  if (containsAny(header, config.nexus) && !containsAny(body, config.nexusIncidents)) return true;
  if (/\b(?:sms|short message)\b/i.test(header) && /(?:認証|verification|code|otp)|\d{4,8}/i.test(body)) return true;
  return false;
}

const isAck = (body, last) => (!body && /attach|image|photo|file/i.test(String(last?.type || ''))) || (body.length < 60 && !/[？?]/.test(body) && !/(お願い|ください|いかがでしょう)/.test(body) && containsAny(body, ACK));

function finalize(item, now, minHours) {
  const lastAt = new Date(item.lastAt);
  const elapsedHours = (now - lastAt) / 3_600_000;
  if (!Number.isFinite(elapsedHours) || elapsedHours < minHours) return null;
  const due = new Date(lastAt.getTime() + 24 * 3_600_000);
  return {
    ...item,
    lastAt: iso(lastAt),
    summary: maskSummary(item.summary),
    elapsedHours: Math.floor(elapsedHours * 10) / 10,
    urgency: item.chase ? 'chase' : 'normal',
    dueAt: iso(due),
    overdue: due < now,
  };
}

export async function collectBeeper({ api, since, minHours, now, config, includeAck = false }) {
  const accounts = await api.getAccounts();
  const channelOf = network => {
    if (network === 'Facebook/Messenger') return 'Messenger';
    if (lower(network) === 'line') return 'LINE';
    if (network === 'Discord') return 'Discord';
    return String(network || 'Beeper');
  };
  const accountMap = new Map(accounts.map(a => [String(a.accountID), channelOf(a.network)]));
  const chats = [];
  let cursor;
  for (let page = 0; page < 30; page++) {
    const response = await api.listChats({ limit: 200, cursor, direction: cursor ? 'before' : undefined });
    chats.push(...(response.items || []));
    if (!response.hasMore || !response.oldestCursor) break;
    cursor = response.oldestCursor;
  }
  const results = [], unchecked = [];
  for (const chat of chats) {
    if (chat.isArchived) continue;
    const chatAt = new Date(chat.lastActivity || 0);
    if (!Number.isFinite(chatAt.getTime()) || chatAt < since) continue;
    let response;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        response = await api.listMessages(String(chat.id), { limit: 50, direction: 'before' });
        break;
      } catch (error) {
        if (attempt === 1) unchecked.push({ chatId: String(chat.id), title: String(chat.title || '名称不明'), reason: error.message });
      }
    }
    if (!response) continue;
    const real = (response.items || []).filter(m => !m.isHidden && !m.isDeleted && String(m.type || 'TEXT').toUpperCase() !== 'REACTION')
      .sort((a, b) => timeOf(a) - timeOf(b));
    if (!real.length) continue;
    const last = real.at(-1);
    if (last.isSender === true || last.isMine === true) continue;
    const name = String(chat.title ?? chat.name ?? chat.displayName ?? '名称不明');
    const body = textOf(last);
    const sender = senderName(last);
    const accountId = String(chat.accountID || '');
    const channel = accountMap.get(accountId) || 'Beeper';
    if (channel === 'Google Messages' && /^\+?[\d\s()-]{7,}$/.test(sender.trim())) continue;
    const customerMarked = containsAny(name, config.customerMarkers);
    if (customerMarked && containsAny(sender, config.internalNames)) continue;
    if (!customerMarked && excluded({ name, sender, body }, config)) continue;
    const ack = isAck(body, last);
    if (ack && !includeAck) continue;
    const consecutiveTimes = [];
    for (let i = real.length - 1; i >= 0 && real[i].isSender !== true && real[i].isMine !== true; i--) consecutiveTimes.push(timeOf(real[i]).getTime());
    const spacedConsecutive = consecutiveTimes.some((time, i) => i > 0 && consecutiveTimes[i - 1] - time >= 3 * 3_600_000);
    const item = finalize({ id: `crw-${shortId(channel)}-${shortId(chat.id)}`, source: 'beeper', channel, conversationId: String(chat.id), title: name, counterpart: sender, lastAt: timeOf(last), summary: body || `[${String(last.type || '添付')}]`, chase: !ack && (containsAny(body, CHASE) || spacedConsecutive), kind: ack ? 'ack' : (customerMarked ? 'customer' : 'unknown') }, now, minHours);
    if (item) results.push(item);
  }
  return { results, unchecked };
}

export async function collectGmail({ gmailThreads, users, since, minHours, now, config, maxThreadPages = 20 }) {
  const results = [], failures = [];
  for (const user of users) {
    try {
      const days = Math.max(1, Math.ceil((now - since) / 86_400_000));
      const reader = gmailThreads(user);
      const query = `in:anywhere -in:sent -in:drafts -in:spam -in:trash -category:promotions -category:social -category:forums -category:updates -from:orgiast.jp -from:google.com newer_than:${days}d`;
      const threadIds = [];
      let pageToken;
      for (let page = 0; page < maxThreadPages; page++) {
        const found = await reader.listThreads({ query, max: 100, pageToken });
        threadIds.push(...arrayOf(found?.threads ?? found).map(thread => String(thread.id)));
        pageToken = found?.nextPageToken;
        if (!pageToken) break;
      }

      let offset = 0, failed = 0, oldestLatest;
      async function worker() {
        while (offset < threadIds.length) {
          const threadId = threadIds[offset++];
          try {
            const thread = await reader.getThread({ threadId, withBody: false });
            const messages = arrayOf(thread?.messages ?? thread).sort((a, b) => timeOf(a) - timeOf(b));
            const threadLatest = messages.map(timeOf).filter(at => Number.isFinite(at.getTime())).at(-1);
            if (threadLatest && (!oldestLatest || threadLatest < oldestLatest)) oldestLatest = threadLatest;
            const isDraft = entry => (entry.labels || []).includes('DRAFT');
            const hasDraft = messages.some(isDraft);
            const message = messages.filter(entry => !isDraft(entry)).at(-1);
            if (!message) continue;
            const sender = String(message.from || '不明');
            if ((message.labels || []).includes('SENT') || /@orgiast\.jp\b/i.test(sender)) continue;
            if ((now - timeOf(message)) / 3_600_000 < minHours) continue;

            const subject = String(message.subject || '件名なし');
            const isReply = /^(?:re|返信)\s*:/i.test(subject.trim());
            const senderNameOnly = sender.replace(/\s*<[^>]+>.*/, '');
            const bulk = Boolean(message.listUnsubscribe)
              || containsAny(sender, BULK_SENDERS)
              || (!isReply && (containsAny(senderNameOnly, BULK_SENDER_NAMES) || containsAny(subject, BULK_SUBJECTS)));
            if (bulk) continue;

            const fullThread = await reader.getThread({ threadId, withBody: true, bodyLimit: 2000 });
            const fullMessage = arrayOf(fullThread?.messages ?? fullThread).find(entry => String(entry.id) === String(message.id));
            const body = String(fullMessage?.body || message.body || message.snippet || '');
            if (excluded({ subject, sender, body }, config)) continue;
            const repliedByUs = messages.some(entry => !isDraft(entry) && ((entry.labels || []).includes('SENT') || /@orgiast\.jp\b/i.test(String(entry.from || ''))));
            const kind = repliedByUs || isReply ? 'customer' : 'unknown';
            const counterpartEmail = sender.match(/<([^<>\s]+@[^<>\s]+)>/)?.[1] || sender.match(/\b[^\s<>]+@[^\s<>]+\b/)?.[0];
            const item = finalize({ id: `crw-mail-${shortId(message.threadId || threadId)}`, source: 'gmail', channel: 'メール', conversationId: String(message.threadId || threadId), title: subject, counterpart: senderNameOnly, counterpartEmail, lastAt: timeOf(message), summary: body, chase: containsAny(body, CHASE), kind, hasDraft, mailboxes: [user] }, now, minHours);
            if (item) results.push(item);
          } catch { failed++; }
        }
      }
      await Promise.all(Array.from({ length: Math.min(5, Math.max(1, threadIds.length)) }, worker));
      if (pageToken) failures.push(`${user}: スレッド${threadIds.length}件で打ち切り（${oldestLatest ? `${jst(oldestLatest)}より前` : 'それ以前'}は未確認）`);
      if (failed > 0) failures.push(`${user}: スレッド${failed}件の取得に失敗（未確認）`);
    } catch (error) { failures.push(`${user}: ${error.message}`); }
  }
  const deduplicated = new Map();
  for (const item of results) {
    const counterpartKey = String(item.counterpartEmail || item.counterpart).trim().toLowerCase();
    const subjectKey = String(item.title).replace(/^(?:(?:re|fwd|返信)\s*:\s*)+/i, '').replace(/\s+/g, '').toLowerCase();
    const key = `${counterpartKey}\n${subjectKey}`;
    const existing = deduplicated.get(key);
    if (!existing) {
      deduplicated.set(key, item);
      continue;
    }
    const mailboxes = [...new Set([...existing.mailboxes, ...item.mailboxes])];
    if (new Date(item.lastAt) > new Date(existing.lastAt)) deduplicated.set(key, { ...item, mailboxes });
    else existing.mailboxes = mailboxes;
  }
  return { results: [...deduplicated.values()], failures };
}

const PENDING_MARK = /(?:返事|返信|返答|回答)[^。\n]{0,20}(?:待|未送信)|未送信|カード待ち|承認待ち|送信可否|カード(?:が)?(?:飛ばさ|スキップ|未回答)|答えがない/;
const INTERNAL_SCOPES = ['internal', '社内'];

export function spawnLedgerRows({ spawnImpl = spawn } = {}) {
  return new Promise(resolve => {
    const child = spawnImpl(process.execPath, [path.join(HERE, 'followup-ledger.mjs'), 'status', '--json'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    child.stdout?.on('data', chunk => { out += chunk; });
    child.stderr?.on('data', chunk => { err += chunk; });
    child.on('error', error => resolve({ rows: [], error: error.message }));
    child.on('close', code => {
      if (code !== 0) return resolve({ rows: [], error: err.trim() || `exit ${code}` });
      try { resolve({ rows: JSON.parse(out), error: '' }); } catch (error) { resolve({ rows: [], error: `台帳JSON解析失敗: ${error.message}` }); }
    });
  });
}

// 台帳の「返事待ち・未送信」行を、約束した期限の2時間前を過ぎたら社内・社外を問わず拾う。
export function collectLedgerPending({ rows = [], now }) {
  const results = [];
  for (const row of rows) {
    if (!row || row.status === '完了' || !row.id) continue;
    if (row.lastSentAt) continue;
    const text = [row.task, row.statusReason, row.note, row.doneWhen].join(' ');
    if (row.status !== '承認待ち' && !PENDING_MARK.test(text)) continue;
    const due = new Date(row.dueAt);
    if (!Number.isFinite(due.getTime())) continue;
    if (new Date(due.getTime() - 2 * 3_600_000) > now) continue;
    // requestedAt/updatedAt が日付として読めない行でも全体を止めない（2026-12-10 Invalid time value で exit 2）。
    const since = [row.requestedAt, row.updatedAt].map(v => new Date(v || NaN)).find(d => Number.isFinite(d.getTime())) || due;
    const internal = INTERNAL_SCOPES.includes(String(row.scope || '').toLowerCase());
    results.push({
      id: `crw-ledger-${shortId(row.id)}`, ledgerId: String(row.id), source: 'ledger', channel: String(row.channel || '台帳'),
      conversationId: String(row.chatId || ''), title: String(row.task || row.id), counterpart: String(row.to || '不明'),
      lastAt: iso(since), summary: maskSummary(`${row.status}: ${row.task || ''} ${row.statusReason || ''}`),
      elapsedHours: Math.floor(((now - since) / 3_600_000) * 10) / 10 || 0,
      chase: true, urgency: 'chase', dueAt: iso(due), overdue: due < now, kind: 'pending', scope: internal ? 'internal' : 'external',
    });
  }
  return results;
}

export async function runWatch(options = {}, deps = {}) {
  const now = new Date(options.now || Date.now());
  const since = new Date(now.getTime() - (options.sinceDays ?? 14) * 86_400_000);
  const config = options.config || loadConfig(options.configFile);
  const api = deps.beeper || { getAccounts, listChats, listMessages };
  const beeper = await collectBeeper({ api, since, minHours: options.minHours ?? 24, now, config, includeAck: options.includeAck });
  const gmailThreads = deps.gmailThreads || (user => createGmailReader({ user }));
  const mail = await collectGmail({ gmailThreads, users: options.mailUsers || ['seisaku-team@orgiast.jp', 'kim@orgiast.jp'], since, minHours: options.minHours ?? 24, now, config, maxThreadPages: options.maxThreadPages ?? 20 });
  let ledgerPending = [], ledgerError = '';
  const loadLedger = deps.ledgerRows || (deps.beeper ? null : spawnLedgerRows);
  if (options.ledgerPending !== false && loadLedger) {
    const loaded = await loadLedger();
    ledgerError = loaded.error || '';
    ledgerPending = collectLedgerPending({ rows: loaded.rows || [], now });
  }
  const items = [...beeper.results, ...mail.results, ...ledgerPending].sort((a, b) => Number(!['customer', 'pending'].includes(a.kind)) - Number(!['customer', 'pending'].includes(b.kind)) || Number(b.chase) - Number(a.chase) || new Date(a.dueAt) - new Date(b.dueAt));
  return { generatedAt: iso(now), count: items.length, customerCount: items.filter(i => i.kind === 'customer').length, pendingCount: items.filter(i => i.kind === 'pending').length, ledgerError, unknownCount: items.filter(i => i.kind === 'unknown').length, mailCount: items.filter(i => i.source === 'gmail').length, chaseCount: items.filter(i => i.chase).length, mailUnchecked: mail.failures, unchecked: beeper.unchecked, items };
}

const jst = value => new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
export function toMarkdown(result, { includeUnknown = false } = {}) {
  const isShown = item => item.kind === 'customer' || item.kind === 'pending';
  const shown = result.items.filter(item => isShown(item) || includeUnknown);
  const lines = [`# お客様返事待ち ${shown.length}件（催促あり ${shown.filter(item => item.chase).length}件）`, ''];
  for (const reason of result.mailUnchecked || []) lines.push(`> メール未確認: ${reason}`, '');
  if (result.ledgerError) lines.push(`> 台帳未確認: ${result.ledgerError}`, '');
  const customers = result.items.filter(isShown);
  const unknown = includeUnknown ? result.items.filter(item => !isShown(item)) : [];
  const render = (items, offset = 0) => items.forEach((item, index) => lines.push(`## ${offset + index + 1}. ${item.title}`, `- 経路: ${item.channel}`, `- 相手: ${item.counterpart}`, ...(item.mailboxes?.length ? [`- 受信箱: ${item.mailboxes.join(', ')}`] : []), `- 最後の相手発言: ${jst(item.lastAt)} — ${item.summary}`, ...(item.hasDraft ? ['- 下書きあり・未送信'] : []), `- 経過時間: ${item.elapsedHours}時間`, `- 催促: ${item.chase ? 'あり' : 'なし'}`, `- 一次返事の期限: ${jst(item.dueAt)}${item.overdue ? '（期限超過）' : ''}`, `- 分類: ${item.kind === 'pending' ? `台帳・返事待ち未送信（${item.scope === 'internal' ? '社内' : '社外'}）` : item.kind}`, ''));
  render(customers);
  if (unknown.length) lines.push('# 要確認（社外か不明）', '');
  render(unknown, customers.length);
  lines.push(`Beeper未確認: ${(result.unchecked || []).length}件`);
  return `${lines.join('\n').trimEnd()}\n`;
}

export function notifyKim(result, { spawnImpl = spawn, tempDir = os.tmpdir() } = {}) {
  const targets = result.items.filter(item => (item.kind === 'customer' || item.kind === 'pending') && (item.chase || item.overdue));
  if (!targets.length) return Promise.resolve({ ok: true, skipped: true });
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo' }).format(new Date(result.generatedAt));
  const title = `返事待ち ${targets.length}件（催促あり ${targets.filter(item => item.chase).length}件）`;
  const body = [title, '', ...targets.slice(0, 10).map(item => `- ${item.channel} / ${item.counterpart} / ${item.elapsedHours}時間 / ${item.title}`)].join('\n');
  const file = path.join(tempDir, `customer-reply-watch-${process.pid}.md`);
  fs.writeFileSync(file, body, 'utf8');
  return new Promise(resolve => {
    const child = spawnImpl(process.execPath, [path.join(HERE, 'kim-inbox.mjs'), '--add', '--kind', 'info', '--force-kind', '--source', 'customer-reply-watch', '--dedupe-key', `customer-reply-watch:${day}:${targets.map(item => item.id).sort().join(',')}`, '--body-file', file], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr?.on('data', chunk => { stderr += chunk; });
    child.on('error', error => { try { fs.unlinkSync(file); } catch {} resolve({ ok: false, error: error.message }); });
    child.on('close', code => { try { fs.unlinkSync(file); } catch {} resolve({ ok: code === 0, error: code ? stderr.trim() : '' }); });
  });
}

export function spawnLedger(args, { spawnImpl = spawn } = {}) {
  return new Promise(resolve => {
    const child = spawnImpl(process.execPath, [path.join(HERE, 'followup-ledger.mjs'), 'add', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr?.on('data', chunk => { stderr += chunk; });
    child.on('error', error => resolve({ ok: false, skipped: false, error: error.message }));
    child.on('close', code => resolve({ ok: code === 0, skipped: code !== 0 && /既に|duplicate|重複/i.test(stderr), error: code === 0 ? '' : stderr.trim() }));
  });
}

export async function addToLedger(result, deps = {}) {
  const now = new Date(result.generatedAt);
  for (const item of result.items.filter(item => item.kind === 'customer' && item.source !== 'ledger')) {
    const due = item.overdue ? new Date(now.getTime() + 4 * 3_600_000) : new Date(item.dueAt);
    const next = new Date(Math.max(now.getTime(), new Date(item.dueAt).getTime() - 2 * 3_600_000));
    await (deps.spawnLedger || spawnLedger)(['--id', item.id, '--to', item.counterpart, '--channel', item.channel, '--scope', 'external', '--task', `お客様返事待ち: ${item.summary}`, '--done-when', 'こちらから返事を送った（送信済みの読み戻し）', '--due', iso(due), '--next-check-at', iso(next), '--kind', 'human', '--requested-by', 'customer-reply-watch', '--tema-check', '[TEMA-CHECK] AIが見回り・台帳化し、人には返信判断だけをまとめて求める。[/TEMA-CHECK]']);
  }
}

function parseArgs(argv) {
  const value = (flag, fallback) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : fallback; };
  const sinceRaw = value('--since', '14d');
  return { out: value('--out'), json: value('--json'), ledger: argv.includes('--ledger'), notifyKim: argv.includes('--notify-kim'), includeAck: argv.includes('--include-ack'), includeUnknown: argv.includes('--include-unknown'), noLatest: argv.includes('--no-latest'), sinceDays: Number(String(sinceRaw).replace(/d$/i, '')) || 14, minHours: Number(value('--min-hours', 24)) || 24, maxThreadPages: Number(value('--max-thread-pages', 20)) || 20, mailUsers: String(value('--mail-users', 'seisaku-team@orgiast.jp,kim@orgiast.jp')).split(',').map(v => v.trim()).filter(Boolean) };
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  const options = parseArgs(argv);
  let result;
  try { result = await runWatch(options, deps); }
  catch (error) { console.error(`Beeper停止: ${error.message}`); return 2; }
  const markdown = toMarkdown(result, { includeUnknown: options.includeUnknown });
  if (options.out) {
    fs.mkdirSync(path.dirname(options.out), { recursive: true });
    fs.writeFileSync(options.out, markdown, 'utf8');
    if (!options.noLatest) {
      const latest = path.join(os.homedir(), 'gb-reports', 'session-status', 'customer-reply-watch-latest.md');
      fs.mkdirSync(path.dirname(latest), { recursive: true });
      fs.writeFileSync(latest, markdown, 'utf8');
    }
  } else process.stdout.write(markdown);
  if (options.json) { fs.mkdirSync(path.dirname(options.json), { recursive: true }); fs.writeFileSync(options.json, `${JSON.stringify(result, null, 2)}\n`, 'utf8'); }
  if (options.ledger) await addToLedger(result, deps);
  if (options.notifyKim) await (deps.notifyKim || notifyKim)(result);
  return 0;
}

if (isEntry(import.meta.url)) process.exitCode = await main();
