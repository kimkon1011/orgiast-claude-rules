#!/usr/bin/env node
import { isKimDelivered } from './lib/kim-delivery.mjs';
// 社外の人を待たせている返信（受信の最後が社外）と、未送信のまま残った下書きを集めて状態ファイルへ書く。
// 走査は DWD 読み取り専用。削除は --delete-cleared --approved-by kim の明示承認時だけ。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { getDriveToken, defaultDriveKeyPath } from './lib/drive-auth.mjs';
import { gwsFetch } from './lib/gws-proxy.mjs';
import { headerValue, extractBody } from './gmail-search.mjs';
import { isEntry } from './is-entry.mjs';
import { classifyEstimate, withEstimateSites } from './lib/estimate-sites.mjs';
import { patrolEstimates } from './estimate-site-patrol.mjs';
import { gmailNotificationOwned } from './lib/external-monitor-state.mjs';
import { displayPcNames } from './lib/pc-display.mjs';
import { draftBody, nonHumanRecipient, mailboxDraftLabel, allPages, filterClearedDrafts, notifyClearedDrafts, deleteClearedDrafts } from './lib/drafts-auto-cleared.mjs';
import { defaultHome, externalFile, stateDir, readJsonSafe, writeJsonAtomic, readSkips, isSkipped, addSkip } from './lib/external-waiting-state.mjs';
import { gmailFetchWithRetry, isRetryableFetchError } from './lib/gmail-retry.mjs';
import { recordRun } from './lib/change-gate.mjs';

export const MAILBOXES = ['kim@orgiast.jp', 'seisaku-team@orgiast.jp'];
export const KIM = 'kim@orgiast.jp';
export const THREAD_QUERY = withEstimateSites('in:inbox newer_than:30d -category:promotions -category:social -category:forums');
export const HOUR = 3600_000;
export const WAIT_LIMIT_MS = 24 * HOUR;
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const META = ['From', 'To', 'Cc', 'Bcc', 'Subject', 'Date', 'Message-ID', 'List-Unsubscribe', 'Auto-Submitted', 'Precedence'].map(h => `metadataHeaders=${h}`).join('&');
const MAX_PAGES = 5;
const toolsDir = path.dirname(fileURLToPath(import.meta.url));
export const staffFile = path.join(toolsDir, '..', 'config', 'staff-addresses.json');

export const addressesOf = text => (String(text || '').toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g) || []);
export const isInternal = (address, staff) => /@orgiast\.jp$/.test(address) || staff.has(address);
export const normSubject = subject => String(subject || '').replace(/^\s*(?:(?:re|fw|fwd|返信|転送)\s*[:：]\s*)+/gi, '').replace(/\s+/g, ' ').trim();
function displayName(from) {
  const name = String(from).replace(/<[^>]*>/, '').replace(/["']/g, '').trim();
  return name && !name.includes('@') ? name : addressesOf(from)[0] || String(from);
}
export const makeId = (mailbox, key) => 'ex:' + createHash('sha256').update(`${mailbox}|${key}`).digest('hex').slice(0, 12);
export function loadStaff(file = staffFile) {
  return new Set((readJsonSafe(file, {}).addresses || []).map(value => String(value).toLowerCase()));
}

// 自動送信（返信不要）かどうか。
// 実データ（2026-11）で、ヘッダーに自動送信の印が無いまま届いた通知・領収・メルマガの送信元。
const AUTOMATED_DOMAINS = /@(?:[a-z0-9-]+\.)*(?:google\.com|stripe\.com|vercel\.com|supabase\.com|anthropic\.com|amazon\.co\.jp|paypay-bank\.co\.jp|povo\.jp|networkprint\.ne\.jp|makeleaps\.com|vpass\.ne\.jp|smbc\.co\.jp|eyez\.jp|seino\.co\.jp|jinjibu\.jp|jes24\.co\.jp|dekiteru\.jp)$/;
const AUTOMATED_SUBJECT = /自動返信|自動送信|auto-?reply|お問い合わせ(?:を)?受付|受付(?:完了|のお知らせ)/i;
export function isAutomated(headers) {
  const from = addressesOf(headers.from)[0] || '';
  if (/(?:no[-_.]?reply|do[-_.]?not[-_.]?reply|mailer-daemon|postmaster|notifications?|bounces?)|^(?:invoice|receipts?|failed-payments)\+/.test(from.split('@')[0] || '')) return true;
  if (AUTOMATED_DOMAINS.test(from) || AUTOMATED_SUBJECT.test(headers.subject || '')) return true;
  if (headers.listUnsubscribe) return true;
  if (headers.autoSubmitted && headers.autoSubmitted.toLowerCase() !== 'no') return true;
  return /^(?:bulk|list|junk)$/i.test(headers.precedence.trim());
}
const headersOf = message => ({
  from: headerValue(message.payload, 'from'), to: headerValue(message.payload, 'to'), cc: headerValue(message.payload, 'cc'), bcc: headerValue(message.payload, 'bcc'),
  subject: headerValue(message.payload, 'subject'), messageIdHeader: headerValue(message.payload, 'message-id'),
  listUnsubscribe: headerValue(message.payload, 'list-unsubscribe'), autoSubmitted: headerValue(message.payload, 'auto-submitted'), precedence: headerValue(message.payload, 'precedence'),
});
const dateOf = message => Number(message.internalDate) || Date.parse(headerValue(message.payload, 'date')) || 0;
const clean = text => String(text || '').replace(/\s+/g, ' ').trim();

// お礼・了承だけの短文は返信が不要なことが多い。LLM に聞く対象かどうか。
export const SHORT_BODY_MAX = 150;
// 引用（> 行・「…wrote:」「…のメッセージ:」以降）と署名を除いた本文。
export function stripQuoted(body) {
  const out = [];
  for (const line of String(body || '').split(/\r?\n/)) {
    if (/^\s*>/.test(line) || /^\s*(?:On .{0,200}wrote:|\d{4}年.{0,120}(?:書きました|wrote|のメッセージ|[:：]\s*$)|.{0,120}のメッセージ[:：]|-{2,}\s*(?:Original Message|元のメッセージ)|差出人[:：]|From:\s)/i.test(line)) break;
    if (/^\s*(?:--\s*$|[―ー━─=_\-]{5,}\s*$)/.test(line)) break;
    out.push(line);
  }
  return out.join('\n').replace(/\s+/g, ' ').trim();
}
// 疑問・依頼が無く、了承・お礼の表現がある短文。LLM が使えないときの予備判定。
export const isAckOnly = text => !/[?？]|いかが|ご確認|いただけ|頂け|ください|下さい|でしょうか|お願いできますか|ご教示/.test(text) && /承知|押さえ|かしこまり|ありがとうございま|よろしくお願い|宜しくお願い|拝受|受領/.test(text);

// スレッド1件を判定する。返信待ちなら項目、そうでなければ null。
export function analyzeThread(thread, { mailbox, staff = new Set() }) {
  const messages = (thread.messages || []).filter(message => !(message.labelIds || []).includes('DRAFT'));
  if (!messages.length) return null;
  const last = messages.reduce((a, b) => (dateOf(b) >= dateOf(a) ? b : a));
  const headers = headersOf(last), sender = addressesOf(headers.from)[0] || '';
  if (!sender || sender === mailbox || isInternal(sender, staff) || (last.labelIds || []).includes('SENT')) return null;
  const estimate = classifyEstimate({ ...headers, id: last.id, threadId: thread.id, internalDate: last.internalDate, labels: last.labelIds, body: extractBody(last.payload, 30000) });
  if (!estimate && (isAutomated(headers) || nonHumanRecipient(sender))) return null;
  if (!estimate && !addressesOf(headers.to).includes(mailbox)) return null;
  const snippet = clean(last.snippet);
  return {
    id: makeId(mailbox, thread.id), kind: 'reply', group: mailbox === KIM ? 'kim' : 'window', mailbox, who: displayName(headers.from), sender,
    subject: clean(headers.subject), since: new Date(dateOf(last)).toISOString(), ask: snippet.slice(0, 60) || '返信内容を決める',
    threadId: String(thread.id), lastMessageId: String(last.id), messageIdHeader: headers.messageIdHeader.trim(),
  };
}

// 24時間を超えて残る、社外宛の下書き。
export function analyzeDraft(draft, { mailbox, now = Date.now(), includeNonHuman = false }) {
  const message = draft.message || {};
  const headers = headersOf(message), since = dateOf(message);
  // 受信側と同じ30日窓に限る（数年前に放置された下書きまで通知しない）。
  if (!since || now - since <= WAIT_LIMIT_MS || now - since > 30 * 24 * HOUR) return null;
  const external = [headers.to, headers.cc, headers.bcc].flatMap(addressesOf).filter(address => !/@orgiast\.jp$/.test(address) && (includeNonHuman || !nonHumanRecipient(address)));
  if (!external.length) return null;
  return {
    id: makeId(mailbox, draft.id), kind: 'draft', group: mailbox === KIM ? 'kim' : 'window', mailbox, who: external[0], sender: external[0],
    draftId: String(draft.id), draftMessage: message,
    subject: clean(headers.subject) || Array.from(draftBody(message)).slice(0, 20).join(''), since: new Date(since).toISOString(), ask: '送信するか決める', threadId: String(message.threadId || ''), lastMessageId: String(message.id || draft.id), messageIdHeader: '',
  };
}

// 窓口宛のメールは本文冒頭の宛名（「大平様」等）を担当として付ける。
export function addressee(body) {
  for (const line of String(body || '').split(/\r?\n/).map(clean).filter(Boolean).slice(0, 6)) {
    if (/御中/.test(line)) continue;
    const found = line.match(/([^\s　、,。「」()（）]{1,10}?)(様|さん)(?![ぁ-んァ-ヶ一-龠])/);
    if (found) return found[1] + found[2];
  }
  return '';
}

const DEFAULT_BUDGET_MS = 14 * 60_000;
class BudgetExceeded extends Error {}
async function mapLimit(values, limit, fn, budget) {
  const out = new Array(values.length); let next = 0;
  const results = await Promise.allSettled(Array.from({ length: Math.min(limit, values.length) }, async () => {
    while (next < values.length && (!budget || budget.remaining())) {
      const i = next++;
      try { out[i] = await fn(values[i]); }
      catch (error) { if (!(error instanceof BudgetExceeded)) throw error; budget.skip(1); }
    }
  }));
  budget?.skip(values.length - next);
  const failed = results.find(result => result.status === 'rejected');
  if (failed) throw failed.reason;
  return out;
}

// 毎時0分は複数の定期タスクが同時に通信する。通常1秒前後の token endpoint でも
// 20秒では混雑時に3回とも中断したため、1試行60秒 + 指数バックオフで再試行する。
async function getTokenWithRetry(getToken, mailbox, { sleep = ms => new Promise(r => setTimeout(r, ms)), onRetry = () => {} } = {}) {
  const MAX_ATTEMPTS = 3;
  const RETRY_DELAYS = [5000, 15000];
  for (let attempt = 0; ; attempt++) {
    try {
      return await getToken({ scope: SCOPE, impersonate: mailbox, signal: AbortSignal.timeout(60_000) });
    } catch (error) {
      if (!isRetryableFetchError(error) || attempt >= MAX_ATTEMPTS - 1) throw error;
      onRetry(error, attempt + 1, RETRY_DELAYS[attempt]);
      await sleep(RETRY_DELAYS[attempt]);
    }
  }
}

export async function scanMailbox(mailbox, { fetchImpl = gwsFetch, getToken = getDriveToken, staff, now = Date.now(), stats = { answeredElsewhere: 0 }, sleep, random, budget } = {}) {
  let token;
  try {
    token = await getTokenWithRetry(getToken, mailbox, { sleep, onRetry: () => { stats.tokenRetries = (stats.tokenRetries || 0) + 1; } });
  } catch (error) {
    if (error instanceof BudgetExceeded) throw error;
    throw new Error(`Gmail ${mailbox} token: ${error.message || error}`, { cause: error });
  }
  const get = async (route, { optional = false, tolerateTransient = false } = {}) => {
    try {
      // parse:'json' で本文読み取り中の TimeoutError も gmailFetchWithRetry 内でリトライする
      return await gmailFetchWithRetry(`${API}${route}`, { headers: { Authorization: `Bearer ${token}` } }, { fetchImpl, sleep, random, parse: 'json', onRetry: () => { stats.gmailRetries = (stats.gmailRetries || 0) + 1; } });
    } catch (error) {
      if (budget && !budget.remaining()) throw new BudgetExceeded('budget_exceeded');
      if (optional && error.status && [404, 410].includes(error.status)) return null;
      if (tolerateTransient && isRetryableFetchError(error)) {
        stats.threadErrors = (stats.threadErrors || 0) + 1;
        return null;
      }
      throw error;
    }
  };
  const timed = (key, fn) => budget ? budget.time(key, fn) : fn();
  const stubs = []; let pageToken = '';
  for (let page = 0; page < MAX_PAGES; page++) {
    const list = await timed('threadListMs', () => get(`/threads?q=${encodeURIComponent(THREAD_QUERY)}&maxResults=100${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`));
    stubs.push(...(list.threads || []));
    if (!(pageToken = list.nextPageToken || '')) break;
  }
  const threads = (await timed('threadBodyMs', () => mapLimit(stubs, 3, stub => get(`/threads/${stub.id}?format=metadata&${META}`, { optional: true, tolerateTransient: true }), budget))).filter(Boolean);
  const items = threads.map(thread => analyzeThread(thread, { mailbox, staff })).filter(Boolean);
  // 別スレッドで返信済み: 同じ相手宛ての送信済みが since より後にあれば除外する（相手ごとに1回検索）。
  const bySender = new Map();
  for (const item of items) bySender.set(item.sender, [...(bySender.get(item.sender) || []), item]);
  const answered = new Set();
  await mapLimit([...bySender], 3, async ([sender, group]) => {
    const earliest = Math.min(...group.map(item => Date.parse(item.since)));
    const list = await get(`/messages?q=${encodeURIComponent(`in:sent to:${sender} after:${Math.floor(earliest / 1000)}`)}&maxResults=50`, { tolerateTransient: true });
    if (!list) return;
    const sent = (await mapLimit(list.messages || [], 3, stub => get(`/messages/${stub.id}?format=minimal`, { optional: true, tolerateTransient: true }), budget)).filter(Boolean).map(m => Number(m.internalDate) || 0);
    for (const item of group) if (sent.some(at => at > Date.parse(item.since))) answered.add(item.id);
  }, budget);
  stats.answeredElsewhere += answered.size;
  const replies = items.filter(item => item.kind === 'reply' && !answered.has(item.id));
  await timed('threadBodyMs', () => mapLimit(replies, 3, async item => {
    const full = await get(`/messages/${item.lastMessageId}?format=full`, { optional: true, tolerateTransient: true });
    const body = full ? extractBody(full.payload, 4000) : '';
    if (mailbox !== KIM) item.assignee = addressee(body);
    const text = stripQuoted(body);
    item.shortBody = text && text.length <= SHORT_BODY_MAX ? text : null;
  }, budget));
  items.splice(0, items.length, ...items.filter(item => !answered.has(item.id)));
  if (budget && !budget.remaining()) { budget.skip(1); return items; }
  let drafts;
  try { drafts = await allPages(get, '/drafts?maxResults=100', 'drafts'); }
  catch (error) { if (!(error instanceof BudgetExceeded)) throw error; budget.skip(1); return items; }
  const detailed = await mapLimit(drafts, 3, stub => get(`/drafts/${stub.id}?format=full`, { optional: true, tolerateTransient: true }), budget);
  items.push(...detailed.filter(Boolean).map(draft => analyzeDraft(draft, { mailbox, now, includeNonHuman: true })).filter(Boolean));
  return items;
}

// 同じメールが kim@ と seisaku-team@ の両方に届いている場合は1件にまとめる（kim 宛を優先）。
export function dedupe(items) {
  const seen = new Map();
  for (const item of [...items].sort((a, b) => (a.group === 'kim' ? 0 : 1) - (b.group === 'kim' ? 0 : 1))) {
    const key = item.kind === 'draft' ? `draft:${item.id}` : item.messageIdHeader || `${normSubject(item.subject)}|${item.sender}`;
    if (!seen.has(key)) seen.set(key, item);
  }
  return [...seen.values()].sort((a, b) => Date.parse(a.since) - Date.parse(b.since));
}

// 安価レーンに「返信が必要か」を聞く。true=必要 / false=不要 / null=失敗（呼び出し側が正規表現で判定する）。
export function askLlm(item, { spawnImpl = spawnSync, tmpDir = os.tmpdir(), timeout = 60_000 } = {}) {
  const file = path.join(tmpDir, `external-waiting-${process.pid}-${item.lastMessageId}.txt`);
  try {
    fs.writeFileSync(file, `次の受信メールに、こちらから返信する必要はありますか。お礼や了承だけで返信不要なら no、質問・依頼・日程・確認などがあるなら yes。yes か no の1語だけで答えてください。\n\n件名: ${item.subject}\n本文: ${item.shortBody || item.ask}\n`);
    const result = spawnImpl(process.execPath, [path.join(toolsDir, 'llm-ask.mjs'), '--provider', 'groq', '--category', 'classification', '--max', '300', '--prompt-file', file], { env: { ...process.env, ORGIAST_CALLER: 'external-waiting.mjs' }, encoding: 'utf8', timeout, windowsHide: true });
    const answer = String(result.stdout || '').trim().toLowerCase();
    if (result.status !== 0) return null;
    return /^no\b/.test(answer) ? false : /^yes\b/.test(answer) ? true : null;
  } catch { return null; }
  finally { fs.rmSync(file, { force: true }); }
}

export function notifyText(items, now) {
  const mask = text => text.replace(/failed|failure|失敗|停止|異常|エラー|timeout|timed out|タイムアウト|未計測|取得不可/gi, '○');
  const lines = items.slice(0, 10).map(item => {
    const label = item.kind === 'draft' ? `下書きのまま未送信: ${item.who}${mailboxDraftLabel(item.mailbox)}` : item.who;
    return `・${mask(`${label}「${item.subject.slice(0, 40)}」`)}（${Math.floor((now - Date.parse(item.since)) / HOUR)}時間待ち・${item.group === 'kim' ? 'kim宛' : '制作チーム窓口'}）`;
  });
  return displayPcNames(`【社外返信待ち】24時間以上お待たせしている社外の方が ${items.length} 件あります。\n${lines.join('\n')}${items.length > 10 ? `\nほか ${items.length - 10} 件` : ''}\n次のセッションの冒頭で返信下書きを用意します。`);
}

async function scanInternal({ home = defaultHome(), now = Date.now(), mailboxes = MAILBOXES, push = true, deps = {}, staff = loadStaff(), notify, classify = askLlm, budgetMs = Number(process.env.EXTERNAL_WAITING_BUDGET_MS ?? DEFAULT_BUDGET_MS), clock = Date.now } = {}) {
  const previous = readJsonSafe(externalFile(home), {});
  const cacheFile = path.join(stateDir(home), 'external-waiting-llm-cache.json');
  const cache = readJsonSafe(cacheFile, {});
  const sources = {}, collected = [], stats = { llmCalls: 0, llmFailures: 0, ackSkipped: 0, answeredElsewhere: 0, gmailRetries: 0, tokenRetries: 0, threadErrors: 0, mailboxRetries: 0 };
  if (!Number.isFinite(budgetMs) || budgetMs < 0) throw new Error('invalid budget-ms');
  Object.assign(stats, { threadListMs: 0, threadBodyMs: 0, draftMatchMs: 0, llmMs: 0, totalMs: 0 });
  const start = clock();
  let unprocessedCount = 0;
  const budget = {
    remaining: () => Math.max(0, budgetMs - (clock() - start)),
    skip: count => { unprocessedCount += count; },
    check() { if (!this.remaining()) throw new BudgetExceeded('budget_exceeded'); },
    async time(key, fn) {
      const at = clock();
      try { return await fn(); } finally { stats[key] += clock() - at; }
    },
  };
  const rawSleep = deps.sleep || (ms => new Promise(r => setTimeout(r, ms)));
  const sleep = async ms => { budget.check(); await rawSleep(Math.min(ms, budget.remaining())); budget.check(); };
  const rawFetch = deps.fetchImpl || gwsFetch;
  const rawToken = deps.getToken || getDriveToken;
  const signal = original => AbortSignal.any([original, AbortSignal.timeout(Math.max(1, Math.min(2147483647, Math.ceil(budget.remaining()))))].filter(Boolean));
  deps = { ...deps, sleep,
    fetchImpl: (url, options) => { budget.check(); return rawFetch(url, { ...options, signal: signal(options.signal) }); },
    getToken: options => { budget.check(); return rawToken({ ...options, signal: signal(options.signal) }); },
  };
  for (const mailbox of mailboxes) {
    const skippedBefore = unprocessedCount;
    if (!budget.remaining()) {
      budget.skip(1);
      sources[mailbox] = { ...previous.sources?.[mailbox], partial: true };
      collected.push(...(previous.items || []).filter(item => item.mailbox === mailbox));
      continue;
    }
    const previousSource = (previous.sources || {})[mailbox] || {};
    let lastError = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        collected.push(...await scanMailbox(mailbox, { ...deps, staff, now, stats, sleep, budget }));
        sources[mailbox] = { ok: true, consecutiveFailures: 0 };
        if (unprocessedCount > skippedBefore) {
          sources[mailbox].partial = true;
          const ids = new Set(collected.map(item => item.id));
          collected.push(...(previous.items || []).filter(item => item.mailbox === mailbox && !ids.has(item.id)));
        }
        lastError = null;
        break;
      } catch (error) {
        if (error instanceof BudgetExceeded || !budget.remaining()) {
          budget.skip(1);
          sources[mailbox] = { ...previousSource, partial: true };
          collected.push(...(previous.items || []).filter(item => item.mailbox === mailbox));
          lastError = null;
          break;
        }
        lastError = error;
        // リトライ可能な一時失敗は 30 秒待ってメールボックス全体を1回だけやり直す
        if (attempt === 0 && isRetryableFetchError(error)) {
          stats.mailboxRetries++;
          try { await sleep(30_000); }
          catch (error) {
            if (!(error instanceof BudgetExceeded)) throw error;
            budget.skip(1);
            sources[mailbox] = { ...previousSource, partial: true };
            collected.push(...(previous.items || []).filter(item => item.mailbox === mailbox));
            lastError = null;
            break;
          }
          continue;
        }
        break;
      }
    }
    if (lastError) {
      const prevCount = Number.isFinite(previousSource.consecutiveFailures)
        ? previousSource.consecutiveFailures
        : (previousSource.ok === false ? 1 : 0);
      sources[mailbox] = { ok: false, error: String(lastError.message || lastError).slice(0, 300), consecutiveFailures: prevCount + 1 };
      collected.push(...(previous.items || []).filter(item => item.mailbox === mailbox)); // 取得失敗を 0 件扱いにしない
    }
  }
  const verified = await budget.time('draftMatchMs', () => filterClearedDrafts(collected, { home, now, deps, stats, shouldContinue: () => budget.remaining() > 0, onSkip: budget.skip }));
  const skips = readSkips(home), kept = [];
  for (const item of dedupe(verified)) {
    if (isSkipped(skips, item)) continue;
    const { shortBody, ...rest } = item;
    if (shortBody) {
      // 引用・署名を除いた本文が短い返信。了承・お礼だけ（疑問・依頼なし）と判る文は正規表現で除外し、
      // 残りは LLM に聞く。LLM が失敗したら表示側に倒す。
      let verdict = true;
      if (isAckOnly(shortBody)) verdict = false;
      else {
        verdict = cache[item.lastMessageId];
        if (typeof verdict !== 'boolean') {
          if (!budget.remaining()) { budget.skip(1); kept.push(rest); continue; }
          stats.llmCalls++;
          verdict = await budget.time('llmMs', () => classify({ ...item, shortBody }, { timeout: Math.max(1, Math.min(60_000, Math.ceil(budget.remaining()))) }));
          if (typeof verdict === 'boolean') cache[item.lastMessageId] = verdict;
          else { stats.llmFailures++; verdict = true; }
        }
      }
      if (verdict === false) { stats.ackSkipped++; continue; }
    }
    kept.push(rest);
  }
  writeJsonAtomic(cacheFile, Object.fromEntries(Object.entries(cache).slice(-500)));
  const ids = new Set(kept.map(item => item.id));
  const pushed = Object.fromEntries(Object.entries(previous.pushed || {}).filter(([id, at]) => ids.has(id) && now - at < 7 * 24 * HOUR));
  let notified = null;
  const snapshot = () => {
    stats.totalMs = clock() - start;
    const partial = unprocessedCount > 0 || !budget.remaining();
    const lastError = Object.entries(sources).filter(([, source]) => source.ok === false && !source.partial).map(([mailbox, source]) => mailbox + ': ' + source.error).join('; ');
    return { generatedAt: new Date(now + stats.totalMs).toISOString(), sources, stats, items: kept, pushed,
      ...(partial ? { partial: true, partialReason: 'budget_exceeded', unprocessedCount } : {}),
      ...(lastError ? { lastError } : {}) };
  };
  // 通知の待ち時間でタスクが強制終了されても、巡回結果は残す。
  writeJsonAtomic(externalFile(home), snapshot());
  if (push && budget.remaining() && !unprocessedCount) {
    const monitored = gmailNotificationOwned(home, now);
    const due = kept.filter(item => !monitored(item) && now - Date.parse(item.since) >= WAIT_LIMIT_MS && !(pushed[item.id] && now - pushed[item.id] < WAIT_LIMIT_MS));
    if (due.length) {
      const send = notify || (async text => (await import('./notify-kim.mjs')).notifyKim(text, { kind: 'info', source: 'external-waiting', plainJa: false }));
      notified = await send(notifyText(due, now));
      if (isKimDelivered(notified, { extra: ['webhook'] })) for (const item of due) pushed[item.id] = now;
    }
  }
  const state = snapshot();
  if (state.lastError) console.error('external-waiting: ' + state.lastError.replace(/\s+/g, ' '));
  writeJsonAtomic(externalFile(home), state);
  if (push && !state.partial && budget.remaining()) await notifyClearedDrafts(home, { now, add: deps.addKimInboxItem });
  recordRun('external-waiting', { changed: kept.length > 0, llmInvoked: stats.llmCalls > 0, items: kept.length, note: kept.length ? 'waiting items' : 'no waiting items' });
  return { state, notified };
}

export async function scan(options = {}) {
  try { return await scanInternal(options); }
  catch (error) {
    const home = options.home ?? defaultHome();
    const previous = readJsonSafe(externalFile(home), {});
    writeJsonAtomic(externalFile(home), { ...previous, lastError: String(error.message || error) });
    throw error;
  }
}

export function summarize(state) {
  const count = key => kept => kept.reduce((acc, item) => ({ ...acc, [item[key]]: (acc[item[key]] || 0) + 1 }), {});
  return { sources: state.sources, stats: state.stats, ...(state.partial ? { partial: true, partialReason: state.partialReason, unprocessedCount: state.unprocessedCount } : {}), total: state.items.length, byKind: count('kind')(state.items), byMailbox: count('mailbox')(state.items) };
}

if (isEntry(import.meta.url)) {
  try {
    const args = process.argv.slice(2), value = flag => args[args.indexOf(flag) + 1];
    if (args.includes('--delete-cleared')) {
      const approvedAt = args.includes('--approved-at') ? (value('--approved-at') ?? '') : undefined;
      const result = await deleteClearedDrafts({ home: defaultHome(), approvedBy: value('--approved-by'), approvedAt });
      console.log(JSON.stringify(result));
      if (result.failed) {
        const reason = 'delete-cleared: ' + JSON.stringify(result.failed);
        const home = defaultHome();
        writeJsonAtomic(externalFile(home), { ...readJsonSafe(externalFile(home), {}), lastError: reason });
        console.error(reason);
        process.exitCode = 1;
      }
    } else if (args.includes('--skip')) {
      if (!value('--reason')) throw new Error('--reason required');
      addSkip(defaultHome(), value('--skip'), value('--reason'));
    } else if (args.includes('--scan')) {
      let estimates;
      let estimateSitesOutput;
      try {
        estimates = await patrolEstimates({ home: defaultHome(), dryRun: args.includes('--no-push'), signal: AbortSignal.timeout(180_000) });
        estimateSitesOutput = { overdue: estimates.overdue.length, sources: estimates.sources };
        if (estimates.inboxError) {
          console.error(`estimate-site-patrol: ${estimates.inboxError}`);
          estimateSitesOutput.error = estimates.inboxError;
        }
      } catch (error) {
        const reason = String(error.message || error).replace(/\s+/g, ' ');
        console.error(`estimate-site-patrol: ${reason}`);
        estimateSitesOutput = { error: reason };
      }
      console.log(JSON.stringify({ estimateSites: estimateSitesOutput }));
      // DWD の鍵が無い PC では何もしない（鍵ありの PC だけが走査する）。
      if (!fs.existsSync(process.env.GOOGLE_SA_KEY ?? defaultDriveKeyPath())) { console.log('external-waiting: DWD の鍵が無いため何もしません'); }
      else {
        const { state, notified } = await scan({ push: !args.includes('--no-push'), ...(args.includes('--budget-ms') ? { budgetMs: Number(value('--budget-ms')) } : {}) });
        console.log(JSON.stringify({ ...summarize(state), notified: notified?.delivered ?? null }, null, 1));
      }
    } else { console.error('使い方: node tools/external-waiting.mjs --scan [--no-push] | --skip <id> --reason <text>\n        node tools/external-waiting.mjs --delete-cleared --approved-by kim [--approved-at <ISO>]'); process.exitCode = 2; }
  } catch (error) {
    const reason = String(error.message || error).replace(/\s+/g, ' ');
    console.error(reason);
    process.exitCode = 1;
    try {
      const home = defaultHome();
      writeJsonAtomic(externalFile(home), { ...readJsonSafe(externalFile(home), {}), lastError: reason });
    } catch { /* 元のエラーは stderr に記録済み */ }
  }
}
