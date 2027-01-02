#!/usr/bin/env node
import { categoryCandidates } from './lib/cheap-ai-routing.mjs';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { getAccounts, listChats, listMessages } from './beeper-api.mjs';
import { searchGmail } from './gmail-search.mjs';
import { isEntry } from './is-entry.mjs';
import { appendDriveOrder, findOrderDriveFile, getOrderDriveToken } from './lib/drive-order-append.mjs';
import { caseRoute, readCaseRoutes } from './lib/case-route.mjs';
import { classifyExclusion, EXCLUSION_CATEGORIES, hasMessageText, isSelfSent, recipientCategory, senderEmail } from './lib/inbound-exclude.mjs';
import { recordRun } from './lib/change-gate.mjs';

const DEFAULT_SOURCES = {
  beeper: { mode: 'on' },
  'gmail:kim@orgiast.jp': { mode: 'on' },
  'gmail:seisaku-team@orgiast.jp': { mode: 'on' },
};
const sourceSettings = config => config.sources ?? DEFAULT_SOURCES;
const isGmailSource = source => /^gmail:[^:\s]+$/.test(source);
const mailboxNames = sources => Object.keys(sources).filter(isGmailSource).map(source => source.slice(6));
export const MAILBOXES = mailboxNames(DEFAULT_SOURCES);
const entrance = item => item.kind === 'beeper' ? 'beeper' : item.source;
const modeOf = (sources, source) => sources[source]?.mode;
const canRead = mode => mode === 'on' || mode === 'shadow';
const jstTime = now => new Date(now + 9 * 3600_000).toISOString();
const exclusionCounts = () => Object.fromEntries(EXCLUSION_CATEGORIES.map(category => [category, 0]));

function rememberExclusion(state, now, item, category) {
  const excluded = state.excluded ??= { daily: {}, recent: [] };
  const today = excluded.daily[jstTime(now).slice(0, 10)] ??= exclusionCounts();
  today[category] = (today[category] ?? 0) + 1;
  excluded.recent.push({ itemKey: itemKey(item), category });
  if (excluded.recent.length > 200) excluded.recent.shift();
}
const repoRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return structuredClone(fallback); throw e; } };
export function writeJson(file, value) { fs.mkdirSync(path.dirname(file), { recursive: true }); const tmp = `${file}.${process.pid}.tmp`; fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`); fs.renameSync(tmp, file); }
function withFileLock(file, action) { let fd; for (let i = 0; i < 300; i++) { try { fd = fs.openSync(file, 'wx', 0o600); break; } catch (e) { if (e.code !== 'EEXIST') throw e; try { if (Date.now() - fs.statSync(file).mtimeMs > 60_000) fs.unlinkSync(file); } catch {} Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100); } } if (fd === undefined) throw new Error('summary_lock_busy'); try { return action(); } finally { fs.closeSync(fd); try { fs.unlinkSync(file); } catch {} } }
const arr = v => Array.isArray(v) ? v : v?.items || [];
const ts = v => Number.isFinite(Number(v)) ? Number(v) : Date.parse(v);
const safeCode = e => String(e?.status || e?.code || e?.message || 'read_failed').slice(0, 80);
const itemKey = i => `${i.source}:${i.id}`;
const threadKey = i => {
  if (i.kind === 'beeper' && i.chatId) return `beeper:${i.chatId}`;
  if (i.kind === 'gmail' && i.threadId) return `gmail:${i.mailbox}:${i.threadId}`;
  return `item:${itemKey(i)}`;
};
export const initialState = () => ({ version: 1, sources: {}, seen: {}, mailIds: {}, lastDeliveredText: {}, threadRoutes: {}, dispatches: [], unknown: [], digests: {}, excluded: { daily: {}, recent: [] } });

function mergeSeatState(state, incoming) {
  for (const field of ['seen', 'sources', 'lastDeliveredText', 'mailIds']) {
    state[field] ??= {};
    const timestamp = value => ts(field === 'mailIds' ? value.at : value);
    for (const [key, value] of Object.entries(incoming[field] ?? {})) {
      if (!Object.hasOwn(state[field], key) || timestamp(value) > timestamp(state[field][key])) {
        state[field][key] = value;
      }
    }
  }
  state.threadRoutes = { ...incoming.threadRoutes, ...state.threadRoutes };
  state.digests = { ...incoming.digests, ...state.digests };
  for (const field of ['dispatches', 'unknown']) {
    const records = new Map();
    for (const record of [...state[field], ...(incoming[field] ?? [])]) {
      if (!records.has(record.id)) records.set(record.id, record);
    }
    state[field] = [...records.values()];
  }
  const excluded = state.excluded ??= { daily: {}, recent: [] };
  for (const [date, counts] of Object.entries(incoming.excluded?.daily ?? {})) {
    const daily = excluded.daily[date] ??= exclusionCounts();
    for (const [category, count] of Object.entries(counts)) {
      daily[category] = (daily[category] ?? 0) + count;
    }
  }
  excluded.recent = [...excluded.recent, ...(incoming.excluded?.recent ?? [])].slice(-200);
}

function migrateSeatState({ state, source, rawSeat, now, dryRun, save }) {
  if (!fs.existsSync(source)) return;
  const contents = fs.readFileSync(source);
  const fingerprint = createHash('sha256').update(contents).digest('hex');
  // Save the fingerprint with the merge so an interrupted rename cannot double the counts.
  if (state.seatStateMigrations?.[rawSeat] !== fingerprint) {
    mergeSeatState(state, JSON.parse(contents));
    if (!dryRun) {
      state.seatStateMigrations = { ...state.seatStateMigrations, [rawSeat]: fingerprint };
      save();
    }
  }
  if (dryRun) return;
  for (let minute = now; ; minute += 60_000) {
    const timestamp = jstTime(minute).slice(0, 16).replace(/\D/g, '');
    const archive = `${source}.merged-${timestamp}`;
    if (!fs.existsSync(archive)) {
      fs.renameSync(source, archive);
      return source;
    }
  }
}

// Clean up old state entries
export function cleanupState(state, now) {
  // Remove seen entries older than 14 days
  const fourteenDaysAgo = now - 14 * 24 * 60 * 60_000;
  for (const [key, timestamp] of Object.entries(state.seen)) {
    if (timestamp < fourteenDaysAgo) {
      delete state.seen[key];
    }
  }

  for (const [id, entry] of Object.entries(state.mailIds ?? {})) {
    if (entry.at < fourteenDaysAgo) delete state.mailIds[id];
  }
  for (const [key, time] of Object.entries(state.lastDeliveredText ?? {})) {
    if (time < now - 3600_000) delete state.lastDeliveredText[key];
  }

  for (const date of Object.keys(state.excluded?.daily ?? {})) {
    if (date < jstTime(fourteenDaysAgo).slice(0, 10)) delete state.excluded.daily[date];
  }

  // Remove unknown entries older than 14 days based on reportedAt
  state.unknown = state.unknown.filter(entry => {
    const reportedAt = entry.reportedAt || entry.time;
    if (!reportedAt) return true; // Keep entries without timestamps
    return Date.parse(reportedAt) >= fourteenDaysAgo;
  });
}

const DODA_APPLICANT_RE = /応募者|応募がありました|応募通知|候補者|推薦者|履歴書|職務経歴/;
const DODA_SALES_AGENCY_RE = /@(?:prdaily\.jp|p-hope\.jp)\b|client@doda\.jp/i;
const DODA_CAMPAIGN_RE = /キャンペーン|掲載プラン|掲載のご案内|12週間|3ヶ月掲載|特別価格|御申込限定|通常実施価格|B企画|有料プラン/;

/** dodaの営業・キャンペーン案内は対応不要。応募者のメールは対象外（通常どおり振り分ける）。 */
export function isDodaCampaignNoise(m) {
  const from = String(m.from || '');
  const subject = String(m.subject || '');
  const body = String(m.body || m.snippet || m.text || '');
  const text = `${subject}\n${body}`;
  if (DODA_APPLICANT_RE.test(text)) return false;
  const mentionsDoda = /doda/i.test(from + '\n' + text);
  const salesAgency = DODA_SALES_AGENCY_RE.test(from);
  const campaign = DODA_CAMPAIGN_RE.test(text);
  if (salesAgency && (mentionsDoda || campaign)) return true;
  if (mentionsDoda && campaign) return true;
  if (/@doda\.jp/i.test(from) && campaign) return true;
  return false;
}

export function isGmailNoise(m, config) {
  const from = String(m.from || '').toLowerCase();
  const subject = String(m.subject || '');
  const labels = (m.labels || []).map(x => String(x).toUpperCase());
  // DRAFT is never a real inbound message — check before selfSenders early return.
  if (labels.some(x => x === 'DRAFT')) return true;
  const selfSenders = ['seisaku-team@orgiast.jp', 'kim@orgiast.jp'];
  if (selfSenders.some(s => from.includes(s))) return false;
  if (isDodaCampaignNoise(m)) return true;
  if (!!m.listUnsubscribe) return true;
  if (/(^|[<@._+-])(no-?reply|noreply|do-?not-?reply)/i.test(from)) return true;
  if (labels.some(x => x === 'CATEGORY_PROMOTIONS' || x === 'CATEGORY_SOCIAL')) return true;
  const address = (from.match(/<([^<>]+)>\s*$/)?.[1] ?? from).trim();
  if ((config.noiseSenderSubjectPairs || []).some(({ sender, subjectIncludes }) =>
    sender && subjectIncludes && address === sender.toLowerCase() && subject.includes(subjectIncludes)
  )) return true;
  const senders = config.noiseSenders || [];
  if (senders.some(p => new RegExp(p, 'i').test(from))) return true;
  const subjects = config.noiseSubjects || [];
  if (subjects.some(p => new RegExp(p, 'i').test(subject))) return true;
  const body = String(m.body || m.snippet || m.text || '');
  return (config.noiseBodies || []).some(p => new RegExp(p, 'i').test(body));
}

export async function collectNew({ state, config, since, until, deps, checkpoint = () => {}, stop = () => {} }) {
  const items = [], read = [], exclusions = new Map(), failures = [];
  const counts = { beeper: 0, gmail: 0, noise: 0 };
  const sources = sourceSettings(config);
  const readCounts = Object.fromEntries(Object.keys(sources).map(source => [source, 0]));
  for (const [source, entry] of Object.entries(sources)) {
    if (!canRead(entry?.mode) && entry?.mode !== 'off') failures.push({ source, code: 'invalid_source_mode' });
    else if (source !== 'beeper' && !isGmailSource(source)) failures.push({ source, code: 'invalid_source' });
  }
  const latestSelf = new Map();
  const add = item => {
    const key = itemKey(item);
    readCounts[entrance(item)]++;
    const selfReply = item.kind === 'beeper' ? isSelfSent(item, config) : item.labels?.includes('SENT');
    if ((item.chatId || item.threadId) && selfReply) {
      const thread = threadKey(item);
      latestSelf.set(thread, Math.max(latestSelf.get(thread) ?? -Infinity, Date.parse(item.time)));
    }
    if (!state.seen[key]) {
      state.seen[key] = until;
      read.push(item);
    }
  };
  const beeperFrom = state.sources.beeper ?? since;
  if (canRead(modeOf(sources, 'beeper'))) try {
    stop(); const accounts = arr(await deps.getAccounts());
    const excluded = new Set(config.excludeNetworks || []), isExcluded = value => excluded.has(String(value || ''));
    const excludedIds = new Set(accounts.filter(a => [a.network, a.bridge?.type, a.name, a.displayName].some(isExcluded)).map(a => a.accountID || a.id).filter(Boolean));
    const allowedIds = new Set(accounts.filter(a => !excludedIds.has(a.accountID || a.id)).map(a => a.accountID || a.id).filter(Boolean));
    let cursor; const cursors = new Set(); let beeperFailed = false;
    do {
      stop(); const page = await deps.listChats({ limit: 200, cursor, direction: cursor ? 'before' : undefined });
      for (const chat of arr(page)) {
        const network = chat.network || accounts.find(a => (a.accountID || a.id) === chat.accountID)?.network || '';
        if (isExcluded(network) || isExcluded(chat.accountName) || isExcluded(chat.title) || excludedIds.has(chat.accountID) || (allowedIds.size && chat.accountID && !allowedIds.has(chat.accountID))) continue;
        if (!chat.lastActivity) continue;
        if (ts(chat.lastActivity) < beeperFrom - 60_000) continue;
        try {
          let mc; const seenCursors = new Set();
          do {
            stop(); const mp = await deps.listMessages(chat.id, { limit: 100, cursor: mc, direction: 'before' }); const rows = arr(mp);
            for (const m of rows) {
              const at = ts(m.timestamp || m.sortKey);
              if (m.isDeleted || !Number.isFinite(at) || at < beeperFrom - 60_000 || at > until) continue;
              // 他人のREACTION（絵文字リアクション）は配送対象外。自分のREACTIONはlatestSelf追跡に使うため残す
              if (String(m.type || '').toUpperCase() === 'REACTION' && !m.isSender) continue;
              add({ kind: 'beeper', source: `beeper:${chat.id}`, id: String(m.id || m.sortKey), chatId: chat.id, network, isSender: m.isSender, senderId: m.senderID, title: chat.title || '', sender: m.senderName || m.senderID || '', time: new Date(at).toISOString(), text: String(m.text || '') });
            }
            if (!mp.hasMore || rows.some(m => ts(m.timestamp || m.sortKey) < beeperFrom - 60_000)) break;
            mc = mp.oldestCursor; if (!mc || seenCursors.has(mc)) throw new Error('invalid_message_cursor'); seenCursors.add(mc);
          } while (mc);
        } catch (e) { beeperFailed = true; failures.push({ source: `beeper:${chat.id}`, code: safeCode(e) }); }
      }
      if (!page.hasMore) break; cursor = page.oldestCursor; if (!cursor || cursors.has(cursor)) throw new Error('invalid_chat_cursor'); cursors.add(cursor);
    } while (cursor);
    if (!beeperFailed) { state.sources.beeper = until; }
  } catch (e) { failures.push({ source: 'beeper', code: safeCode(e) }); }

  for (const mailbox of mailboxNames(sources)) {
    const source = `gmail:${mailbox}`, from = state.sources[source] ?? since;
    if (!canRead(modeOf(sources, source))) continue;
    try {
      let pageToken; const pageTokens = new Set();
      do {
        stop(); const result = await deps.searchGmail({ user: mailbox, query: `after:${Math.floor((from - 60_000) / 1000)} -in:chats -in:spam -in:trash`, max: 100, pageToken, withBody: true, bodyLimit: 12000, concurrency: 5, skipId: id => !!state.seen[`${source}:${id}`] });
        for (const m of result.messages || []) {
          const at = Number(m.internalDate) || Date.parse(m.date); if (!Number.isFinite(at) || at < from - 60_000 || at > until) continue;
          add({ kind: 'gmail', source, id: m.id, mailbox, rfcMessageId: m.rfcMessageId || null, threadId: m.threadId, title: m.subject || '',
            sender: m.from || '', to: m.to || '', cc: m.cc || '', labels: m.labels, listUnsubscribe: m.listUnsubscribe,
            time: new Date(at).toISOString(), text: String(m.body || m.snippet || '') });
        }
        pageToken = result.nextPageToken;
        if (pageToken && pageTokens.has(pageToken)) throw new Error('repeated_gmail_cursor');
        if (pageToken) pageTokens.add(pageToken);
      } while (pageToken);
      state.sources[source] = until;
    } catch (e) { failures.push({ source, code: safeCode(e) }); }
  }
  const shadowMailIds = Object.create(null);
  for (const item of read) {
    const result = classifyExclusion(item, {
      config,
      laterSelfReply: row => (latestSelf.get(threadKey(row)) ?? -Infinity) > Date.parse(row.time),
      isNotification: row => row.kind === 'gmail'
        ? isGmailNoise({ ...row, from: row.sender, subject: row.title }, config)
        : /^(?:Missed voice call|\([^()\r\n]+ started a call\. Use the Discord app to answer\.\))$/i.test(row.text.trim()),
    });
    let category = result.category;
    if (!category && item.kind === 'gmail' && item.rfcMessageId) {
      const ids = modeOf(sources, item.source) === 'shadow' ? shadowMailIds : (state.mailIds ??= {});
      const id = item.rfcMessageId;
      if (Object.hasOwn(ids, id) && ids[id].mailbox !== item.mailbox) category = 'duplicate-mailbox';
      else ids[id] = { mailbox: item.mailbox, at: until };
    }
    if (category) {
      exclusions.set(item, category);
      rememberExclusion(state, until, item, category);
      if (category === 'notification') counts.noise++;
    } else {
      items.push(item);
      counts[item.kind]++;
    }
  }
  checkpoint();
  return { items, read, exclusions, failures, counts, readCounts };
}

const includesAny = (text, values) => values.some(value => text.includes(String(value).toLowerCase()));

export function ruleRoute(item, config, state) {
  const rules = (config.rules || []).filter(rule => !rule.networks?.length
    || rule.networks.some(v => String(v).toLowerCase() === String(item.network || '').toLowerCase()));
  // Explicit chat assignments override stale thread classifications.
  for (const rule of rules) {
    if ((rule.chatIds || []).includes(item.chatId)) return rule.route;
    if ((rule.chatTitles || []).some(title =>
      String(title).normalize('NFKC').trim() === String(item.title || '').normalize('NFKC').trim()
    )) return rule.route;
  }
  const sender = String(item.sender ?? '').toLowerCase();
  const title = String(item.title ?? '').normalize('NFKC').toLowerCase();
  const domain = item.kind === 'gmail' ? senderEmail(sender).split('@')[1] : undefined;
  for (const rule of rules) {
    if (rule.senders?.length && includesAny(sender, rule.senders)) return rule.route;
    if (domain && rule.subjects?.length && rule.senderDomains?.some(bank =>
      domain === bank || domain.endsWith(`.${bank}`)) && includesAny(title, rule.subjects)) return rule.route;
  }
  const known = state.threadRoutes[threadKey(item)]; if (known && config.routes[known]) return known;
  const titleAndSender = `${item.title}\n${item.sender}`.toLowerCase();
  const fullText = `${item.title}\n${item.sender}\n${item.text}`.toLowerCase();
  for (const rule of rules) {
    if (rule.senders?.length || rule.senderDomains?.length || rule.subjects?.length) continue;
    if ((rule.chatIds?.length || rule.chatTitles?.length) && !(rule.includes || []).length) continue;
    const haystack = rule.matchBody ? fullText : titleAndSender;
    if (!(rule.includes || []).length || rule.includes.some(v => haystack.includes(String(v).toLowerCase()))) return rule.route;
  }
  return null;
}

export function parseRoute(raw, config) {
  try {
    const data = JSON.parse(String(raw).match(/\{[\s\S]*\}/)?.[0] || raw);
    // Check confidence level - if less than 0.7, treat as unknown
    if (!Number.isFinite(Number(data.confidence)) || Number(data.confidence) < 0.7) return 'unknown';
    return Object.hasOwn(config.routes, data.route) && !config.routes[data.route].caseId ? data.route : 'unknown';
  } catch { return 'unknown'; }
}

export async function routeItems(items, { config, state, classify, cases, stop = () => {} }) {
  const groups = {}, unknown = [];
  const threadGroups = {}, routesByItem = new Map(), casesByItem = new Map();
  for (const item of items) {
    stop();
    const result = caseRoute(item, cases);
    casesByItem.set(item, result);
    if (result.status === 'unique' && result.pc && /^[A-Za-z0-9_-]+$/.test(result.pc)) {
      const route = `case-${result.caseId}`;
      if (!config.routes[route]) config.routes[route] = {
        pc: result.pc, session: result.session, caseId: result.caseId,
        description: `案件: ${result.caseId}`, cwd: '@rules-repo',
        target: Object.values(config.routes).find(route => route.pc === result.pc && route.target)?.target ?? result.pc,
      };
      routesByItem.set(item, route);
      continue;
    }
    if (result.status === 'multiple') item.caseCandidates = result.candidates;
    const route = ruleRoute(item, config, state);
    if (route) { routesByItem.set(item, route); continue; }
    const key = threadKey(item);
    if (!threadGroups[key]) threadGroups[key] = [];
    threadGroups[key].push(item);
  }
  for (const [key, threadItems] of Object.entries(threadGroups)) {
    let route;
    try { route = parseRoute(await classify(threadItems[0], config), config); } catch { route = 'unknown'; }
    if (route !== 'unknown') state.threadRoutes[key] = route;
    for (const item of threadItems) routesByItem.set(item, route);
  }
  for (const item of items) {
    const route = routesByItem.get(item);
    if (route === 'unknown') { unknown.push(item); continue; }
    if (config.routes[route]?.dispatch === false) continue;
    (groups[route] ||= []).push(item);
  }
  return { groups, unknown, routesByItem, casesByItem };
}

const candidateLine = item => item.caseCandidates?.length ? `\n  案件候補: ${item.caseCandidates.join(', ')}` : '';

export function dispatchBody(route, items, routeConfig = {}) {
  const caseHeading = routeConfig.caseId ? `案件: ${routeConfig.caseId} / 担当セッション: ${routeConfig.session ?? '未指定'}\n\n` : '';
  const lines = items.map(i => `- [${i.kind === 'beeper' ? i.network || 'Beeper' : i.mailbox}] ${i.title || '(件名なし)'} / ${i.sender || '(送信者不明)'} / ${i.time}\n  ${i.text.slice(0, 1500)}\n  ${i.kind === 'beeper' ? `chatID: ${i.chatId}` : `mailbox: ${i.mailbox} / threadId: ${i.threadId}`}${candidateLine(i)}`);
  return `${caseHeading}受信ルーターが ${route} 宛ての新着を検出しました。\n\n${lines.join('\n\n')}\n\n経緯を確認し、返信案または次の行動を作る。社外への送信はしない（既存ルールどおり reply-queue / gmail-draft の下書き・承認経由。AI作成の一文は送信ツールが自動付与）。社内連絡も既存ルールに従う。完了したら fleet-mail の返信で「返信案あり/次の行動/不要」を1行で返す。\n`;
}

export function buildClassifyPrompt(item, config) {
  const routes = Object.entries(config.routes).filter(([, route]) => !route.caseId).map(([name, route]) => `${name}: ${route.description}`).join('\n');
  return `次の受信を担当分類してください。説明に明確に当てはまる業務の連絡だけ route を返してください。個人・家族・友人・雑談・判断がつかないものは unknown としてください。JSON {"route":"...","confidence":0.0} のみを返し、confidence は 0-1 の数値にしてください。\n\n利用可能なルート:\n${routes}\n\n件名:${item.title}\n送信者:${item.sender}\n本文:${item.text.slice(0, 3000)}`;
}

// Keep received text on a single Markdown line and prevent accidental order ID markers.
const orderField = value => String(value ?? '').replace(/\s+/g, ' ').trim().replace(/(指示ID) *[:：]/g, '$1＝');

function orderBlock({ id, route, routeConfig, body, pc, intendedPc, jst }) {
  const lines = body.map(item => {
    const source = item.kind === 'beeper' ? item.network || 'Beeper' : item.mailbox;
    const reference = item.kind === 'beeper'
      ? `chatID: ${orderField(item.chatId)}`
      : `mailbox: ${orderField(item.mailbox)} / threadId: ${orderField(item.threadId)}`;
    const excerpt = Array.from(orderField(item.text)).slice(0, 400).join('');
    return `- [${orderField(source)}] ${orderField(item.title) || '(件名なし)'} / ${orderField(item.sender) || '(送信者不明)'} / ${orderField(item.time)}  ${reference}\n  ${excerpt}${candidateLine(item)}`;
  });
  const fallback = pc === intendedPc ? [] : [`担当PC ${intendedPc} のポーラー停止のため ${pc} で代行。${intendedPc} 復旧後は ${intendedPc} に引き継ぐ`];
  return [
    `## 指示 ${id}（${jst} inbound-router 自動振り分け${routeConfig.caseId ? ` / 案件: ${routeConfig.caseId} / 担当セッション: ${orderField(routeConfig.session) || '未指定'}` : ''}）`,
    `指示ID: ${id}`,
    ...fallback,
    `- 種別: 受信の振り分け（${route}: ${orderField(routeConfig.description)}）／件数 ${body.length}`,
    '- 作業: 各項目について、まずそのチャット・スレッドを開き、すでに返信・対応済みか確認する（済みなら「不要」）。未対応なら経緯を確認し、返信案または次の行動を作る。社外への送信はしない（reply-queue / gmail-draft の下書き・承認経由）。社内宛ては既存ルールどおり。',
    `- 完了報告: summary-${pc}.md に「指示ID・項目ごとの 返信案あり/次の行動/不要」を書く。`,
    '### 項目',
    ...lines,
  ].join('\n');
}

export function makeRuntimeDeps({ home, root = repoRoot, driveDeps = {}, stateDir = path.join(home, '.claude', 'inbound-router') } = {}) {
  const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, timeout: 90_000, ...opts });
  return {
    getAccounts, listChats, listMessages, searchGmail,
    classify: (item, config) => {
      const dir = path.join(stateDir, 'prompts');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `classify-${process.pid}.txt`);
      fs.writeFileSync(file, buildClassifyPrompt(item, config));
      try {
        for (const { provider, model } of categoryCandidates('classification', { home })) {
          const r = run(process.execPath, [path.join(root, 'tools', 'llm-ask.mjs'), '--provider', provider, '--model', model, '--prefer-provider', '--no-fallback', '--category', 'classification', '--max', '300', '--per-provider-timeout-ms', '18000', '--prompt-file', file], { env: { ...process.env, ORGIAST_CALLER: 'inbound-router.mjs' } });
          if (r.status === 0) return r.stdout;
        }
        throw new Error('llm_failed');
      } finally {
        try { fs.unlinkSync(file); } catch {}
      }
    },
    sendOrder: async ({ route, routeConfig, body, now, config }) => {
      const intendedPc = routeConfig.pc;
      const token = await getOrderDriveToken(driveDeps);
      const heartbeat = await findOrderDriveFile({ name: `latest-order-poll-${intendedPc}.md`, token, deps: driveDeps });
      const fresh = Date.parse(heartbeat?.modifiedTime) >= now - (config.orderStaleMinutes ?? 180) * 60_000;
      const pc = fresh ? intendedPc : (config.orderFallbackPc ?? '000');
      const jst = new Date(now + 9 * 3600_000).toISOString().slice(0, 16).replace('T', ' ');
      const stamp = jst.replaceAll('-', '').replace(' ', '-').replace(':', '');
      const suffix = createHash('sha256').update(JSON.stringify([now, body.map(itemKey)])).digest('hex').slice(0, 6);
      const id = `${stamp}-${pc}-inbound-${route}-${suffix}`;
      const block = orderBlock({ id, route, routeConfig, body, pc, intendedPc, jst });
      const result = await appendDriveOrder({ pc, block, deps: { ...driveDeps, getDriveToken: () => token } });
      return { id: result.orderId, method: 'order', fileId: result.fileId, pc, intendedPc };
    },
    sendFleet: ({ route, routeConfig, bodyFile }) => { const args = [path.join(root, 'tools', 'fleet-mail.mjs'), '--send', '--to', routeConfig.target, '--kind', 'prompt', '--exec', 'claude', '--exec-cwd', routeConfig.cwd, '--body-file', bodyFile, '--why', `[作業依頼] inbound-router ${route}`]; if (routeConfig.session) args.push('--resume', routeConfig.session); const r = run(process.execPath, args); if (r.status !== 0) throw new Error(`fleet_mail_${r.status}: ${String(r.stderr || '').slice(0, 200)}`); const id = r.stdout.match(/送信済み:\s*([A-Za-z0-9._-]+)/)?.[1]; if (!id) throw new Error('fleet_mail_id_missing'); return { id, method: 'fleet-mail' }; },
    statusFleet: id => { const r = run(process.execPath, [path.join(root, 'tools', 'fleet-mail.mjs'), '--sent-status', id]); if (r.status !== 0) return 'failed'; if (/^reply:/m.test(r.stdout) || /^status:\s*done\s*$/mi.test(r.stdout)) return 'done'; if (/^status:\s*expired\s*$/mi.test(r.stdout)) return 'expired'; if (/^status:\s*failed\s*$/mi.test(r.stdout)) return 'failed'; return 'pending'; }
  };
}

const dispatchMethod = config => config.dispatchMethod ?? 'order';

function dispatchChunks(items, config) {
  const size = config.orderChunkSize ?? 25;
  if (!Number.isSafeInteger(size) || size < 1) throw new Error('invalid_order_chunk_size');
  const chunks = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

function dispatchDue(d, now) {
  return !['done', 'abandoned', 'delivered', 'redispatched'].includes(d.status) && d.sentAt !== now
    && (['failed', 'expired'].includes(d.status) || now - d.sentAt >= 60 * 60_000);
}

function applyDelivery(record, sent) {
  Object.assign(record, sent, { status: sent.method === 'order' ? 'delivered' : 'sent' });
  delete record.lastError;
}

function newDispatch(route, items, { config, now }) {
  const method = dispatchMethod(config);
  const pc = config.routes[route].pc;
  const itemKeys = items.map(itemKey);
  const suffix = createHash('sha256').update(JSON.stringify(itemKeys)).digest('hex').slice(0, 6);
  return {
    id: `pending-${route}-${now}-${suffix}`, method, route, pc, itemKeys, items,
    ...(config.routes[route].caseId ? { caseTarget: config.routes[route] } : {}),
    ...(method === 'order' ? { intendedPc: pc } : {}),
    sentAt: now, attempts: 0, status: 'failed',
  };
}

function canDeliverRecord(record, config) {
  const sources = sourceSettings(config);
  return (record.items ?? []).every(item => !entrance(item) || modeOf(sources, entrance(item)) === 'on');
}

export async function retryDispatches(state, { now, deps, config, dryRun, plans, failures = [], checkpoint = () => {} }) {
  for (const d of [...state.dispatches]) {
    if (d.caseTarget && !config.routes[d.route]) config.routes[d.route] = d.caseTarget;
    if (!dispatchDue(d, now) || config.routes[d.route]?.dispatch === false || !canDeliverRecord(d, config)) continue;
    const status = d.method === 'order' ? d.status : await deps.statusFleet(d.id);
    if (status === 'done') { d.status = 'done'; continue; }
    if (now - d.sentAt < 60 * 60_000 && status !== 'failed' && status !== 'expired') continue;
    if (d.attempts >= 3) {
      d.status = 'abandoned';
      state.unknown.push({ id: `abandoned:${d.id}`, reason: '渡したが未着手', route: d.route, itemKeys: d.itemKeys, time: new Date(now).toISOString() });
      continue;
    }
    const chunks = dispatchMethod(config) === 'order' ? dispatchChunks(d.items ?? [], config) : [d.items];
    for (const items of chunks) plans.push({ type: 'retry', route: d.route, itemKeys: items.map(itemKey) });
    if (dryRun) continue;

    const records = [d];
    if (chunks.length > 1) {
      Object.assign(d, { items: chunks[0], itemKeys: chunks[0].map(itemKey) });
      for (const items of chunks.slice(1)) {
        const record = newDispatch(d.route, items, { config, now });
        record.attempts = d.attempts;
        records.push(record);
        state.dispatches.push(record);
      }
      checkpoint();
    }
    for (const record of records) {
      try {
        if (!chunks.length) throw new Error('dispatch_items_missing');
        applyDelivery(record, await dispatchGroup(record.route, record.items, { state, config, deps, now }));
      } catch (e) {
        record.status = 'failed';
        record.lastError = String(e.message || e).slice(0, 200);
        failures.push({ source: `retry:${record.route}`, code: safeCode(e) });
      }
      record.attempts++;
      record.sentAt = now;
      checkpoint();
    }
  }
}

async function dispatchGroup(route, items, { state, config, deps, now }) {
  const routeConfig = config.routes[route];
  if (dispatchMethod(config) === 'order') return deps.sendOrder({ route, routeConfig, body: items, now, config });
  const dir = path.join(path.dirname(state.__file), 'prompts');
  fs.mkdirSync(dir, { recursive: true });
  const bodyFile = path.join(dir, `${route}-${now}-${process.pid}.txt`);
  fs.writeFileSync(bodyFile, dispatchBody(route, items, routeConfig));
  return deps.sendFleet({ route, routeConfig, bodyFile });
}

export async function redispatchAbandoned(state, { config, deps, now, sinceDays = 7, dryRun, checkpoint = () => {} }) {
  if (!Number.isFinite(sinceDays) || sinceDays < 0) throw new Error('invalid_since_days');
  const cutoff = now - sinceDays * 86400_000;
  const groups = new Map();
  const completed = new Set();
  for (const record of state.dispatches) {
    if (['done', 'delivered'].includes(record.status)) {
      for (const key of record.itemKeys ?? []) completed.add(key);
    }
    if (record.caseTarget && !config.routes[record.route]) config.routes[record.route] = record.caseTarget;
    if (!canDeliverRecord(record, config) || record.status !== 'abandoned' || !(ts(record.sentAt) >= cutoff && ts(record.sentAt) <= now)) continue;
    if (!config.routes[record.route] || config.routes[record.route].dispatch === false) continue;
    if (!groups.has(record.route)) groups.set(record.route, []);
    groups.get(record.route).push(record);
  }
  const previouslyCompleted = new Set(completed);
  const claimed = new Set();
  const originalKeys = new Map();
  const originalsByKey = new Map();
  for (const originals of groups.values()) {
    for (const original of originals) {
      const keys = new Set(original.itemKeys ?? (original.items ?? []).map(itemKey));
      originalKeys.set(original, keys);
      for (const key of keys) {
        if (!originalsByKey.has(key)) originalsByKey.set(key, []);
        originalsByKey.get(key).push(original);
      }
    }
  }
  const orderConfig = { ...config, dispatchMethod: 'order' };
  const report = {
    status: 'ok', routes: {},
    totals: { abandonedDispatches: 0, uniqueItems: 0, excludedDone: 0, sent: 0, orderIds: [] },
    failures: [],
  };
  for (const [route, originals] of groups) {
    const items = new Map();
    const excluded = new Set();
    for (const original of originals) {
      const originalItems = new Map((original.items ?? []).map(item => [itemKey(item), item]));
      const keys = originalKeys.get(original);
      for (const key of keys) {
        if (previouslyCompleted.has(key)) excluded.add(key);
        else if (!claimed.has(key) && originalItems.has(key)) items.set(key, originalItems.get(key));
      }
    }
    const stats = {
      abandonedDispatches: originals.length, uniqueItems: items.size, excludedDone: excluded.size,
      sent: 0, orderIds: [], targetPc: config.routes[route].pc,
    };
    report.routes[route] = stats;
    for (const key of items.keys()) claimed.add(key);
    if (!dryRun) {
      for (const chunk of dispatchChunks([...items.values()], orderConfig)) {
        const record = newDispatch(route, chunk, { config: orderConfig, now });
        let sent;
        try {
          sent = await dispatchGroup(route, chunk, { state, config: orderConfig, deps, now });
        } catch (e) {
          report.failures.push({ source: `redispatch:${route}`, code: safeCode(e) });
          continue;
        }
        applyDelivery(record, sent);
        record.attempts = 1;
        state.dispatches.push(record);
        stats.sent += chunk.length;
        stats.orderIds.push(sent.id);
        stats.targetPc = sent.pc ?? stats.targetPc;
        const affected = new Set();
        for (const key of record.itemKeys) {
          completed.add(key);
          for (const original of originalsByKey.get(key)) affected.add(original);
        }
        for (const original of affected) {
          (original.redispatchedAs ??= []).push(sent.id);
          if ([...originalKeys.get(original)].every(key => completed.has(key))) original.status = 'redispatched';
        }
        checkpoint();
      }
    }
    for (const key of ['abandonedDispatches', 'uniqueItems', 'excludedDone', 'sent']) report.totals[key] += stats[key];
    report.totals.orderIds.push(...stats.orderIds);
  }
  if (report.failures.length) report.status = 'partial';
  return report;
}

function digestSlot(now) { const d = new Date(now + 9 * 3600_000); const h = d.getUTCHours(); const slot = [21, 15, 9].find(x => h >= x); if (!slot) return null; return `${d.toISOString().slice(0, 10)}-${String(slot).padStart(2, '0')}`; }

function resolvePc(reportDir) {
  const pcFile = path.join(path.dirname(reportDir), 'gb-offload', 'pc-label.txt');
  if (fs.existsSync(pcFile)) {
    const raw = fs.readFileSync(pcFile, 'utf8');
    const stripped = raw.replace(/^\uFEFF/, '').trim();
    if (stripped) return stripped;
  }
  return os.hostname();
}

function buildDigestBody(pc, full, status, n, rows) {
  const header = `# inbound-router  PC=${pc}  ${full} JST  status=${status}  要判断=${n}`;
  const sections = `## 🚩要判断\n\n${rows.join('\n\n') || 'なし'}\n`;
  return `${header}\n\n${sections}`;
}

function escapePsQuote(s) {
  return s.replace(/'/g, "''");
}

export function writeDigest({ state, now, reportDir, force = false, alternateSeat }) {
  const slot = force ? `forced-${now}` : digestSlot(now); if (!slot || state.digests[slot]) return null;
  const pending = state.unknown.filter(x => !x.reportedAt); if (!pending.length && !force) { state.digests[slot] = now; return null; }
  fs.mkdirSync(reportDir, { recursive: true });
  const stamp = new Date(now + 9 * 3600_000).toISOString().replace(/[-:T]/g, '').slice(0, 12);
  const job = alternateSeat ? `inbound-router-${alternateSeat}` : 'inbound-router';
  const name = `${job}-${stamp.slice(0,8)}-${stamp.slice(8)}.md`;
  const file = path.join(reportDir, name);
  const jst = new Date(now + 9 * 3600_000), pad = n => String(n).padStart(2, '0');
  const short = `${pad(jst.getUTCMonth() + 1)}-${pad(jst.getUTCDate())} ${pad(jst.getUTCHours())}:${pad(jst.getUTCMinutes())}`;
  const full = `${jst.getUTCFullYear()}-${pad(jst.getUTCMonth() + 1)}-${pad(jst.getUTCDate())} ${pad(jst.getUTCHours())}:${pad(jst.getUTCMinutes())}`;
  const pc = alternateSeat ?? resolvePc(reportDir);
  const rows = pending.map(x => {
    const i = x.item || x;
    return `### ${i.title || i.reason || '要判断'}\n- 送信元: ${i.kind === 'gmail' ? i.mailbox : i.network || i.source || ''}\n- 送信者: ${i.sender || ''}\n- 時刻: ${i.time || ''}\n- 本文: ${String(i.text || '').slice(0, 200)}\n- 候補ルート: ${x.candidates?.join(', ') || x.route || 'unknown'}${candidateLine(i)}`;
  });
  const status = pending.length ? '要判断' : 'OK';
  const body = buildDigestBody(pc, full, status, pending.length, rows);
  const latest = path.join(reportDir, `latest-${job}.md`);
  // GB-WriteReport also replaces latest, so read the block before calling it.
  const { block } = splitRunSummary(latest);
  const latestBody = block ? block + '\n\n' + body : body;

  // Try to use PowerShell mutex locking if common.ps1 exists
  const commonPs1 = path.join(path.dirname(reportDir), 'gb-offload', 'common.ps1');
  if (fs.existsSync(commonPs1)) {
    const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, timeout: 90_000, ...opts });
    // Write only sections (no header) to temp for GB-WriteReport
    const sectionsOnly = `## 🚩要判断\n\n${rows.join('\n\n') || 'なし'}\n`;
    const tempBodyFile = path.join(os.tmpdir(), `inbound-router-body-${process.pid}.txt`);
    fs.writeFileSync(tempBodyFile, sectionsOnly, 'utf8');
    try {
      const psCmd = `& { . '${escapePsQuote(commonPs1)}'; GB-WriteReport -Job '${escapePsQuote(job)}' -Body (Get-Content -LiteralPath '${escapePsQuote(tempBodyFile)}' -Raw -Encoding UTF8) -Flags ${pending.length} -Status '${status}' }`;
      const psResult = run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psCmd]);
      if (psResult.status === 0) {
        // Extract report path from last non-empty line of stdout
        const stdoutLines = (psResult.stdout || '').split(/\r?\n/).filter(l => l.trim());
        const reportPath = stdoutLines.length > 0 ? stdoutLines[stdoutLines.length - 1].trim() : '';
        const targetFile = reportPath && fs.existsSync(reportPath) ? reportPath : file;
        // Write the correct body (single header + sections) to both target and latest
        fs.writeFileSync(targetFile, body, 'utf8');
        fs.writeFileSync(latest, latestBody, 'utf8');
        // Verify latest
        const verifyContent = fs.readFileSync(latest, 'utf8');
        const headerLines = verifyContent.split(/\r?\n/).filter(l => l.startsWith('# inbound-router '));
        if (headerLines.length !== 1) throw new Error(`digest_header_count: expected 1, got ${headerLines.length}`);
        if (!headerLines[0].includes(`PC=${pc}`) || !headerLines[0].includes(`PC=${pc} `)) {
          // PC= の後が空でないことを確認
          const pcMatch = headerLines[0].match(/PC=(\S*)/);
          if (!pcMatch || !pcMatch[1]) throw new Error('digest_pc_empty');
        }
        if (!headerLines[0].includes(`要判断=${pending.length}`)) throw new Error('digest_flags_mismatch');
        pending.forEach(x => { x.reportedAt = now; });
        state.digests[slot] = now;
        return targetFile;
      }
      throw new Error(`GB-WriteReport failed: ${String(psResult.stderr || psResult.stdout).trim().slice(0, 200)}`);
    } finally {
      try { fs.unlinkSync(tempBodyFile); } catch {}
    }
  }

  // Fallback: write directly (no common.ps1)
  fs.writeFileSync(file, body, 'utf8');
  fs.writeFileSync(latest, latestBody, 'utf8');
  const summary = path.join(reportDir, 'summary.md');
  withFileLock(`${summary}.lock`, () => {
    const old = fs.existsSync(summary) ? fs.readFileSync(summary, 'utf8') : '';
    const summaryRows = new Map();
    for (const line of old.split(/\r?\n/)) {
      const match = line.match(/^\|\s*([a-z][\w-]*)\s*\|/);
      if (match && match[1] !== 'job') summaryRows.set(match[1], line);
    }
    summaryRows.set(job, `| ${job} | ${short} | ${status} | ${pending.length} | ${name} |`);
    const next = `# gb-reports summary  PC=${pc}  updated ${full} JST\n(要判断>0 の行だけ latest-<job>.md の「🚩要判断」を読めばよい)\n\n| job | last | status | 要判断 | file |\n|---|---|---|---|---|\n${[...summaryRows].sort(([a],[b]) => a.localeCompare(b)).map(([,line]) => line).join('\n')}\n`;
    const tmp = `${summary}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, next, 'utf8');
    fs.renameSync(tmp, summary);
  });
  pending.forEach(x => { x.reportedAt = now; });
  state.digests[slot] = now;
  return file;
}

function loadConfig(root, seat) {
  const base = readJson(path.join(root, 'config', 'inbound-router.json'), {});
  const override = readJson(path.join(root, 'config', `inbound-router.${seat}.json`), {});
  const sources = { ...sourceSettings(base) };
  for (const [source, entry] of Object.entries(override.sources ?? {})) {
    sources[source] = entry && typeof entry === 'object' ? { ...sources[source], ...entry } : entry;
  }
  return { ...base, ...override, sources, caseRoute: { ...base.caseRoute, ...override.caseRoute } };
}

function loadCases(home, root, config) {
  const caseFile = (key, name) => {
    const file = config.caseRoute?.[key];
    if (!file) return path.join(home, '.claude', 'case-route', name);
    return file.startsWith('~/') ? path.resolve(home, file.slice(2)) : path.resolve(root, file);
  };
  return readCaseRoutes({
    catalogFile: caseFile('catalogFile', 'catalog.json'),
    contactsFile: caseFile('contactsFile', 'contacts.json'),
  });
}

function excludeAdjacentAttachments(routed, collected, state, now, config, saved = state.lastDeliveredText ??= {}) {
  const prior = new Map(Object.entries(saved));
  const delivered = new Set(Object.values(routed.groups).flat());
  const items = [...routed.routesByItem.keys()].filter(item => item.chatId && item.sender)
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  for (const item of items) {
    const key = JSON.stringify([item.chatId, item.senderId || item.sender]);
    const time = Date.parse(item.time);
    const result = classifyExclusion(item, {
      config,
      priorTextDelivered: () => prior.has(key) && time > prior.get(key) && time - prior.get(key) <= 60_000,
    });
    if (result.exclude) {
      collected.exclusions.set(item, result.category);
      rememberExclusion(state, now, item, result.category);
      collected.counts[item.kind]--;
    } else if (delivered.has(item) && hasMessageText(item)) {
      prior.set(key, time);
      saved[key] = Math.max(saved[key] ?? 0, time);
    }
  }
  routed.unknown = routed.unknown.filter(item => !collected.exclusions.has(item));
  for (const [route, group] of Object.entries(routed.groups)) {
    const kept = group.filter(item => !collected.exclusions.has(item));
    if (kept.length) routed.groups[route] = kept;
    else delete routed.groups[route];
  }
}

function writeShadowLog(dir, now, items, collected, routed, cases, config) {
  if (!items.length) return;
  const logDir = path.join(dir, 'shadow-log');
  fs.mkdirSync(logDir, { recursive: true });
  const file = path.join(logDir, `${jstTime(now).slice(0, 10)}.jsonl`);
  const logged = new Set(fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').flatMap(line => {
    try { return [JSON.parse(line).itemKey]; } catch { return []; }
  }) : []);
  const rows = items.filter(item => !logged.has(itemKey(item))).map(item => JSON.stringify({
    source: entrance(item), itemKey: itemKey(item), time: item.time, sender: item.sender,
    title: [...item.title].slice(0, 80).join(''), exclusionCategory: collected.exclusions.get(item) ?? null,
    caseRoute: routed.casesByItem.get(item) ?? caseRoute(item, cases),
    route: collected.exclusions.has(item) ? null : routed.routesByItem.get(item) ?? null,
    recipients: item.kind === 'gmail' ? recipientCategory(item, config) : undefined,
  }));
  if (rows.length) fs.appendFileSync(file, rows.join('\n') + '\n');
}

const SUMMARY_START = '<!-- inbound-router-summary:start -->';
const SUMMARY_END = '<!-- inbound-router-summary:end -->';

function splitRunSummary(file) {
  const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const end = old.startsWith(SUMMARY_START) ? old.indexOf(SUMMARY_END) : -1;
  if (end < 0) return { block: '', rest: old };
  const boundary = end + SUMMARY_END.length;
  return { block: old.slice(0, boundary), rest: old.slice(boundary).replace(/^\r?\n(?:\r?\n)?/, '') };
}

function writeRunSummary({ file, now, state, failures, sources, readCounts, exclusions }) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const { rest } = splitRunSummary(file);
  const current = exclusionCounts();
  for (const category of exclusions.values()) current[category]++;
  const today = state.excluded?.daily[jstTime(now).slice(0, 10)] ?? {};
  const pending = state.dispatches.filter(record => ['pending', 'sent', 'failed', 'expired'].includes(record.status));
  const rows = [
    SUMMARY_START,
    '## inbound-router 実行結果',
    `- 最終実行: ${jstTime(now).slice(0, 19).replace('T', ' ')} JST`,
    `- 結果: ${failures.length ? '失敗' : 'ok'}`,
    `- 失敗: ${failures.map(({ source, code }) => `${orderField(source)} (${orderField(code)})`).join('、') || 'なし'}`,
    `- 要判断: ${state.unknown.filter(item => !item.reportedAt).length}件`,
    `- 未着手の束: ${pending.length}件${pending.length ? `（${pending.slice(0, 3).map(record => record.id).join('、')}）` : ''}`,
    '- 除外件数（今回 / 本日）',
    ...EXCLUSION_CATEGORIES.map(category => `  - ${category}: ${current[category]} / ${today[category] ?? 0}`),
    '- 入口ごとの mode と読み取り件数',
    ...Object.entries(sources).map(([source, entry]) => `  - ${source}: ${orderField(entry?.mode) || '未設定'} / ${readCounts[source] ?? 0}件`),
    SUMMARY_END,
    '',
  ];
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, rows.join('\n') + (rest ? '\n' + rest : ''));
  fs.renameSync(tmp, file);
}

export async function run(options = {}, injected = {}) {
  const started = Date.now(), now = options.now ?? started, home = options.home || process.env.ORGIAST_HOME || os.homedir(), root = options.root || repoRoot;
  const reportDir = options.reportDir || path.join(home, 'gb-reports');
  const logFile = path.join(home, '.claude', 'logs', 'inbound-router.log');
  const calls = { classify: 0, fleetSend: 0, fleetStatus: 0 };
  const plans = [];
  let state = initialState(), config = {}, lock, fd, mergedSeatState;
  let summaryFile = path.join(reportDir, 'latest-inbound-router.md');
  const migrationResult = () => mergedSeatState ? { mergedSeatState } : {};
  let failures = [], readCounts = {}, exclusions = new Map();
  const deadline = started + 13 * 60_000;
  const stop = () => { if (Date.now() > deadline) throw Object.assign(new Error('budget'), { code: 'budget' }); };
  try {
    const pc = resolvePc(reportDir);
    const rawSeat = options.seat ?? process.env.INBOUND_ROUTER_SEAT ?? pc;
    if (!/^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(rawSeat)) throw new Error('invalid_seat');
    const seat = rawSeat.match(/^\d{3}/)?.[0] ?? rawSeat;
    const defaultSeat = pc.match(/^\d{3}/)?.[0] ?? pc;
    const alternateSeat = seat === defaultSeat ? undefined : seat;
    if (alternateSeat) summaryFile = path.join(reportDir, `latest-inbound-router-${alternateSeat}.md`);
    const stateRoot = path.join(home, '.claude', 'inbound-router');
    const legacy = path.join(stateRoot, 'state.json');
    const seatFile = path.join(stateRoot, seat, 'state.json');
    const stateFile = options.stateFile || (seat === '000' && !fs.existsSync(seatFile) && fs.existsSync(legacy) ? legacy : seatFile);
    const dir = path.dirname(stateFile);
    config = options.config ? { ...options.config } : loadConfig(root, seat);
    if (config.summaryFile) summaryFile = path.resolve(reportDir, config.summaryFile);
    config.routes = { ...config.routes };
    const deps = { ...makeRuntimeDeps({ home, root, stateDir: dir, driveDeps: injected }), ...injected };
    for (const [method, counter] of [['classify', 'classify'], ['sendFleet', 'fleetSend'], ['statusFleet', 'fleetStatus']]) {
      const original = deps[method];
      deps[method] = (...args) => { calls[counter]++; return original(...args); };
    }
    fs.mkdirSync(dir, { recursive: true });
    lock = path.join(dir, '.lock');
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        fd = fs.openSync(lock, 'wx', 0o600);
        fs.writeFileSync(fd, String(process.pid));
        break;
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
        try {
          const pid = Number(fs.readFileSync(lock, 'utf8'));
          // A newly created lock may still be empty while its owner writes its PID.
          if (!Number.isSafeInteger(pid) || pid <= 0) return { status: 'locked' };
          process.kill(pid, 0);
          return { status: 'locked' };
        } catch (check) {
          if (check.code === 'ENOENT') continue;
          if (check.code !== 'ESRCH') throw check;
          try { fs.unlinkSync(lock); } catch (error) { if (error.code !== 'ENOENT') throw error; }
        }
      }
    }
    if (fd === undefined) return { status: 'locked' };
    state = readJson(stateFile, initialState());
    state.__file = stateFile;
    const save = () => {
      const clean = { ...state };
      delete clean.__file;
      writeJson(stateFile, clean);
    };
    if (seat === '000' && stateFile === legacy && rawSeat !== seat) {
      mergedSeatState = migrateSeatState({
        state, source: path.join(stateRoot, rawSeat, 'state.json'), rawSeat, now, dryRun: options.dryRun, save,
      });
    }
    if (options.redispatchAbandoned) {
      const report = await redispatchAbandoned(state, { config, deps, now, sinceDays: options.sinceDays, dryRun: options.dryRun, checkpoint: save });
      failures = report.failures;
      return { ...report, ...migrationResult() };
    }
    const since = now - (options.sinceMinutes || 60) * 60_000;
    const sources = sourceSettings(config);
    if (Number.isFinite(options.sinceMinutes) && options.sinceMinutes > 0) {
      for (const [source, entry] of Object.entries(sources)) {
        if (canRead(entry?.mode)) state.sources[source] = Math.min(state.sources[source] ?? since, since);
      }
    }

    cleanupState(state, now);
    // Commit cursors together with the resulting dispatch records, after routing.
    const collected = await collectNew({ state, config, since, until: now, deps, stop });
    ({ failures, readCounts, exclusions } = collected);
    const isShadow = item => modeOf(sources, entrance(item)) === 'shadow';
    const cases = loadCases(home, root, config);
    const routeOptions = { config, state, cases, classify: deps.classify, stop };
    const routed = await routeItems(collected.items.filter(item => !isShadow(item)), routeOptions);
    const shadow = await routeItems(collected.items.filter(isShadow), {
      ...routeOptions, config: { ...config, routes: { ...config.routes } },
      state: { threadRoutes: { ...state.threadRoutes } },
    });
    excludeAdjacentAttachments(routed, collected, state, now, config);
    excludeAdjacentAttachments(shadow, collected, state, now, config, {});
    if (!options.dryRun) writeShadowLog(dir, now, collected.read.filter(isShadow), collected, shadow, cases, config);
    const generalRoutes = Object.keys(config.routes).filter(route => !config.routes[route].caseId);
    for (const item of routed.unknown) state.unknown.push({ id: itemKey(item), item, candidates: generalRoutes, time: item.time });
    const pending = [];
    for (const [route, items] of Object.entries(routed.groups)) {
      const chunks = dispatchMethod(config) === 'order' ? dispatchChunks(items, config) : [items];
      for (const chunk of chunks) {
        plans.push({ type: 'dispatch', route, pc: config.routes[route].pc, count: chunk.length, itemKeys: chunk.map(itemKey) });
        if (!options.dryRun) pending.push(newDispatch(route, chunk, { config, now }));
      }
    }
    if (pending.length) {
      state.dispatches.push(...pending);
      save();
    }
    for (const record of pending) {
      try {
        applyDelivery(record, await dispatchGroup(record.route, record.items, { state, config, deps, now }));
        record.attempts = 1;
      } catch (e) {
        if (record.method === 'order') record.attempts = 1;
        record.lastError = String(e.message || e).slice(0, 200);
        collected.failures.push({ source: `dispatch:${record.route}`, code: safeCode(e) });
      }
      save();
    }
    await retryDispatches(state, { now, deps, config, dryRun: options.dryRun, plans, failures, checkpoint: save });
    let digestFile = null; if (!options.dryRun) digestFile = writeDigest({ state, now, reportDir, force: options.digestNow, alternateSeat });
    const preview = options.dryRun ? collected.items.map(item => ({ route: (isShadow(item) ? shadow : routed).routesByItem.get(item), title: item.title.slice(0, 30), sender: item.sender.slice(0, 20) })) : undefined;
    const report = { status: collected.failures.length ? 'partial' : 'ok', new: collected.counts, routed: Object.fromEntries(Object.entries(routed.groups).map(([k,v]) => [k,v.length])), dispatches: plans.length, unknown: routed.unknown.length, failures: collected.failures, digestFile: digestFile ? path.basename(digestFile) : null, durationMs: Date.now() - started, calls, plans, ...migrationResult(), ...(preview ? { preview } : {}) };
    if (!options.dryRun) { save(); fs.mkdirSync(path.dirname(logFile), { recursive: true }); if (!options.runnerLog) fs.appendFileSync(logFile, `${JSON.stringify(report)}\n`); }
    recordRun('inbound-router', { changed: collected.items.length > 0, llmInvoked: calls.classify > 0, items: collected.items.length, note: report.status });
    return report;
  } catch (e) {
    failures.push({ source: 'run', code: safeCode(e) });
    const report = { status: 'failed', new: { beeper: 0, gmail: 0, noise: 0 }, routed: {}, dispatches: 0, unknown: 0, failures, digestFile: null, durationMs: Date.now() - started, calls, plans, ...migrationResult() };
    if (!options.dryRun) { try { fs.mkdirSync(path.dirname(logFile), { recursive: true }); if (!options.runnerLog) fs.appendFileSync(logFile, `${JSON.stringify(report)}\n`); } catch {} }
    return report;
  } finally {
    try {
      if (!options.dryRun && (fd !== undefined || failures.length)) {
        writeRunSummary({ file: summaryFile, now, state, failures, sources: sourceSettings(config), readCounts, exclusions });
      }
    } finally {
      if (fd !== undefined) {
        fs.closeSync(fd);
        try { fs.unlinkSync(lock); } catch {}
      }
    }
  }
}

if (isEntry(import.meta.url)) {
  const args = process.argv.slice(2), value = (f, d) => { const i = args.indexOf(f); return i >= 0 ? Number(args[i + 1]) : d; };
  run({ seat: args.includes('--seat') ? (args[args.indexOf('--seat') + 1] ?? '') : undefined, dryRun: args.includes('--dry-run'), runnerLog: args.includes('--runner-log'), digestNow: args.includes('--digest-now'), redispatchAbandoned: args.includes('--redispatch-abandoned'), sinceDays: value('--since-days', 7), sinceMinutes: value('--since-minutes', undefined) }).then(r => { console.log(JSON.stringify(r)); if (!['ok', 'locked'].includes(r.status)) process.exitCode = 1; }).catch(e => { console.error(`inbound-router failed: ${safeCode(e)}`); process.exitCode = 1; });
}
