#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { getAccounts, listChats, listMessages } from './beeper-api.mjs';
import { searchGmail } from './gmail-search.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CONFIG = {
  internalNames: [],
  automatic: ['noreply', 'no-reply', 'notifications', 'mailer-daemon', 'postmaster', '公式アカウント', 'bot'],
  recruitment: ['応募', '面接', '履歴書', 'トライアル雇用', 'saiyo@'],
  noise: ['newsletter', 'ニュースレター', '広告', 'プロモーション', '認証コード', 'verification code', 'ワンタイムパスワード'],
  nexus: ['ネクサス', 'nxa'],
  nexusIncidents: ['トラブル', '障害', '不具合', 'クレーム', '遅延'],
};
const CHASE = ['催促', 'リマインド', 'いかがでしょうか', 'ご確認いただけましたか', 'お待ちしております', 'まだ'];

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
  if (/東邦|toho/i.test(header)) return true;
  if (/@orgiast\.jp\b/i.test(sender) || containsAny(sender, config.internalNames) || containsAny(name, config.internalNames)) return true;
  if (containsAny(header, config.nexus) && !containsAny(body, config.nexusIncidents)) return true;
  if (/\b(?:sms|short message)\b/i.test(header) && /(?:認証|verification|code|otp)|\d{4,8}/i.test(body)) return true;
  return false;
}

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

export async function collectBeeper({ api, since, minHours, now, config }) {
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
    if (excluded({ name, sender, body }, config)) continue;
    let consecutive = 0;
    for (let i = real.length - 1; i >= 0 && real[i].isSender !== true && real[i].isMine !== true; i--) consecutive++;
    const accountId = String(chat.accountID || '');
    const channel = accountMap.get(accountId) || 'Beeper';
    const item = finalize({ id: `crw-${shortId(channel)}-${shortId(chat.id)}`, source: 'beeper', channel, conversationId: String(chat.id), title: name, counterpart: sender, lastAt: timeOf(last), summary: body || `[${String(last.type || '添付')}]`, chase: containsAny(body, CHASE) || consecutive >= 2, kind: 'unknown' }, now, minHours);
    if (item) results.push(item);
  }
  return { results, unchecked };
}

export async function collectGmail({ gmailSearch, users, since, minHours, now, config }) {
  const all = [], failures = [];
  for (const user of users) {
    try {
      const days = Math.max(1, Math.ceil((now - since) / 86_400_000));
      const found = await gmailSearch({ user, query: `in:anywhere -in:spam -in:trash newer_than:${days}d`, max: 300, withBody: true, bodyLimit: 2000 });
      all.push(...arrayOf(found?.messages).map(message => ({ ...message, mailbox: user })));
    } catch (error) { failures.push(`${user}: ${error.message}`); }
  }
  const latest = new Map();
  for (const message of all) {
    const key = `${message.mailbox}:${String(message.threadId || message.id)}`;
    if (!latest.has(key) || timeOf(message) > timeOf(latest.get(key))) latest.set(key, message);
  }
  const results = [];
  for (const message of latest.values()) {
    const sender = String(message.from || '不明');
    const sent = (message.labels || []).includes('SENT');
    if (sent || /@orgiast\.jp\b/i.test(sender)) continue;
    const subject = String(message.subject || '件名なし');
    const body = String(message.body || message.snippet || '');
    if (excluded({ subject, sender, body }, config)) continue;
    const item = finalize({ id: `crw-mail-${shortId(message.threadId || message.id)}`, source: 'gmail', channel: 'メール', conversationId: String(message.threadId || message.id), title: subject, counterpart: sender.replace(/\s*<[^>]+>.*/, ''), lastAt: timeOf(message), summary: body, chase: containsAny(body, CHASE), kind: 'customer' }, now, minHours);
    if (item) results.push(item);
  }
  return { results, failures };
}

export async function runWatch(options = {}, deps = {}) {
  const now = new Date(options.now || Date.now());
  const since = new Date(now.getTime() - (options.sinceDays ?? 14) * 86_400_000);
  const config = options.config || loadConfig(options.configFile);
  const api = deps.beeper || { getAccounts, listChats, listMessages };
  const beeper = await collectBeeper({ api, since, minHours: options.minHours ?? 24, now, config });
  const mail = await collectGmail({ gmailSearch: deps.gmailSearch || searchGmail, users: options.mailUsers || ['seisaku-team@orgiast.jp', 'kim@orgiast.jp'], since, minHours: options.minHours ?? 24, now, config });
  const items = [...beeper.results, ...mail.results].sort((a, b) => Number(b.chase) - Number(a.chase) || new Date(a.dueAt) - new Date(b.dueAt));
  return { generatedAt: iso(now), count: items.length, chaseCount: items.filter(i => i.chase).length, mailUnchecked: mail.failures, unchecked: beeper.unchecked, items };
}

const jst = value => new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
export function toMarkdown(result) {
  const lines = [`# お客様返事待ち ${result.count}件（催促あり ${result.chaseCount}件）`, ''];
  for (const reason of result.mailUnchecked || []) lines.push(`> メール未確認: ${reason}`, '');
  result.items.forEach((item, index) => {
    lines.push(`## ${index + 1}. ${item.title}`, `- 経路: ${item.channel}`, `- 相手: ${item.counterpart}`, `- 最後の相手発言: ${jst(item.lastAt)} — ${item.summary}`, `- 経過時間: ${item.elapsedHours}時間`, `- 催促: ${item.chase ? 'あり' : 'なし'}`, `- 一次返事の期限: ${jst(item.dueAt)}${item.overdue ? '（期限超過）' : ''}`, `- 分類: ${item.kind}`, '');
  });
  lines.push(`Beeper未確認: ${(result.unchecked || []).length}件`);
  return `${lines.join('\n').trimEnd()}\n`;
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
  for (const item of result.items) {
    const due = item.overdue ? new Date(now.getTime() + 4 * 3_600_000) : new Date(item.dueAt);
    const next = new Date(Math.max(now.getTime(), new Date(item.dueAt).getTime() - 2 * 3_600_000));
    await (deps.spawnLedger || spawnLedger)(['--id', item.id, '--to', item.counterpart, '--channel', item.channel, '--scope', 'external', '--task', `お客様返事待ち: ${item.summary}`, '--done-when', 'こちらから返事を送った（送信済みの読み戻し）', '--due', iso(due), '--next-check-at', iso(next), '--kind', 'human', '--requested-by', 'customer-reply-watch', '--tema-check', '[TEMA-CHECK] AIが見回り・台帳化し、人には返信判断だけをまとめて求める。[/TEMA-CHECK]']);
  }
}

function parseArgs(argv) {
  const value = (flag, fallback) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : fallback; };
  const sinceRaw = value('--since', '14d');
  return { out: value('--out'), json: value('--json'), ledger: argv.includes('--ledger'), sinceDays: Number(String(sinceRaw).replace(/d$/i, '')) || 14, minHours: Number(value('--min-hours', 24)) || 24, mailUsers: String(value('--mail-users', 'seisaku-team@orgiast.jp,kim@orgiast.jp')).split(',').map(v => v.trim()).filter(Boolean) };
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  const options = parseArgs(argv);
  let result;
  try { result = await runWatch(options, deps); }
  catch (error) { console.error(`Beeper停止: ${error.message}`); return 2; }
  const markdown = toMarkdown(result);
  if (options.out) fs.writeFileSync(options.out, markdown, 'utf8'); else process.stdout.write(markdown);
  if (options.json) fs.writeFileSync(options.json, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  if (options.ledger) await addToLedger(result, deps);
  return 0;
}

if (path.resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) process.exitCode = await main();
