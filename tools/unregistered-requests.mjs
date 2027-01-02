#!/usr/bin/env node
// Beeper の直接依頼を点検する。書き込み先はローカルの報告、既出記録、実行状況だけ。
import fs from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { isEntry } from './is-entry.mjs';
import { readJson, reports, writeAtomic } from './lib/watch-files.mjs';
import { redactAll } from './lib/redact.mjs';
import { redactSecrets } from './redact-secrets.mjs';
import { parseEnvText } from './env-kv.mjs';
import { loadConfig, loadStore, toIsoJst } from './followup-ledger.mjs';
import { createSheetsClient } from './lib/sheets-dwd.mjs';
import * as beeper from './beeper-api.mjs';

const targets = ['Muse', 'Grok Bot'];
const routerFile = new URL('../config/inbound-router.json', import.meta.url);
const label = /(?:受付|指示)\s*ID\s*[:=#]?\s*([a-z0-9][\w.-]*)/ig;
const direct = /(?:して|調べて|見て|教えて|直して|作って|まとめて|探して|送って|進めて|お願い|頼む|やって|読んで|書いて|出して|止めて|せよ|しろ|調べろ|直せ|作れ|探せ|送れ|進めろ|やれ|見ろ)(?:おいて|みて|くれ|ほしい|欲しい|くれる|もらえる)?[ねよ]?$/;
const polite = /(?:て|で|ご確認|ご対応|ご連絡)(?:ください|いただけ(?:ます|ません)か|もらえますか|くれますか)|お願い(?:します|いたします|できますか|申し上げます)/;
const notice = /^(?:【|\[)?(?:自動(?:通知|送信|配信)|通知|システム通知|リマインダー|定期報告|no-reply)(?:】|\]|[:\s]|です)|自動の知らせです|このメッセージは自動/i;
const hiringNotice = /^(?:【|\[)?(?:応募通知|採用通知|面接のお知らせ|Airワーク)(?:からのお知らせ|】|\]|[:\s])|応募が(?:ありました|届きました)|(?:面接|面談)の?日程が確定しました/i;

function plainText(text) {
  // 属性中の > ではタグを閉じない。段落境界は依頼の文末として残す。
  return text.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<\/?([a-z][\w:-]*)(?=[\s/>])(?:[^<>"']|"[^"]*"|'[^']*')*>/gi,
      (_, tag) => /^(?:p|br|div|li|h[1-6])$/i.test(tag) ? '\n' : '')
    .replace(/&(?:nbsp|amp|lt|gt|quot|apos|#39);/gi, entity => ({
      '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&#39;': "'",
    })[entity.toLowerCase()]).normalize('NFKC').trim();
}

// 「ください」の後に句点なしで依頼が続くこともある。通常の資料を読んで行う作業は残す。
const ruleInstruction = /作業前に\s*<?https?:\/\/[^\s()。、<>]+?>?\s*(?:\([^)\n]*\)\s*)?を読(?:み|んで)[、,]?\s*(該当[^。!?\n]*?(?:ください|下さい|(?:従い|守り|適用し)[、,]|(?=[。!?\n]|$)))[。!?]?/gi;
function stripRules(text) {
  return text.replace(ruleInstruction, (sentence, instruction) => {
    const compliance = /守|従|適用|に沿/.test(instruction);
    const readRules = /決まり|ルール|規則|正本|rules/i.test(sentence) && /読|確認|参照|反映/.test(instruction);
    return compliance || readRules ? '\n' : sentence;
  }).trim();
}

function ownText(text) {
  return stripRules(plainText(text).replace(/```[\s\S]*?```|^\s*>.*$|「[^」]*」|『[^』]*』|“[^”]*”|"[^"\n]*"/gm, ' '));
}

// 見出しや定型文に限る。本文で AI に言及しただけなら本人の依頼。
const heading = /^【([^】\n]+)】(?![ \t]*(?:という|と書いた|の(?:見出し|表現|文面)|を(?:探|調べ|直|確認)))/;
const relayHeading = /^(?:(?:ふわ|Claude)からの.+|依頼\s*:.*|AI廃人部の取り込み)$/i;
const relayIntro = /^(?:(?:ふわ|Claude)からの依頼|AI廃人部の取り込み)(?:です)?(?:$|[。:\n]|[ \t]+[-【])/i;
const relayPrompt = /^正本[\s:]+.+を\s*1\s*行で答えてください[。!]*$/;
const grokIntro = /^(?:グロボへ(?:依頼|確認のお願い)です|グロボさん[、,]\s*[^。!?\n]*承認が出ました|\d{3}\s*です)(?:$|[。!:\s])/;
const grokImport = /^AI廃人部の取り込み\s*\([^)\n]+[、,]\s*ふわ\s*\)(?:$|[。:\s])/;
const grokPrompt = /^正本[\s:][\s\S]*?直近の変更点を\s*1\s*行で答えてください/;
const continuation = /^(?:(?:この|その)(?:文面|内容|案|まま)で?|(?:これ|それ)(?:で|を)?|\d+(?:番|つ目)?(?:は|を|で))?(?:全部)?(?:AI側で)?(?:送って|進めて|承認して|やって)(?:ください|下さい|くれ|ほしい)?[ねよ]?$/i;

function classify(body, name) {
  if (!body || body.match(label) || notice.test(body)) return null;
  // 採用の通知や転送文は見回らない。本人が明示した新しい作業は残す。
  const hiring = hiringNotice.test(body) && !/(?:新規依頼|別件|改めて|ここから依頼)/.test(body);
  if (hiring && /^(?:【|\[)/.test(body)) return null;
  const title = body.match(heading)?.[1];
  if ((title && relayHeading.test(title)) || relayIntro.test(body) || relayPrompt.test(body)) return 'AIからの取り次ぎ';
  if (name === 'Grok Bot' && ((title && !hiringNotice.test(body)) ||
      grokIntro.test(body) || grokImport.test(body) || grokPrompt.test(body))) return 'AIからの取り次ぎ';
  if (continuation.test(body.replace(/[\s、,]+/g, '').replace(/[。!?]+$/, ''))) return '続きの指示';
  return body.split(/[。!?、,\n]+/).some(part => {
    const s = part.trim().replace(/下さい/g, 'ください').replace(/頂け/g, 'いただけ').replace(/致します/g, 'いたします');
    if (/^(?:どうぞ|引き続き|今後とも|こちらこそ)?よろしくお願い(?:します|いたします)?$|(?:して|いただき|くれて)ありがとう/.test(s)) return false;
    if (/^(?:どうして|そして|もしかして|何して)$/.test(s)) return false;
    return direct.test(s) || (!hiring && polite.test(s));
  }) ? '本人' : null;
}

export function isRequest(text, name) {
  return classify(ownText(text), name) === '本人';
}

class ReadFailure extends Error {}

function reason(error) {
  for (let e = error, depth = 0; e && depth < 5; e = e.cause, depth++) {
    if (e instanceof ReadFailure) return e.message;
    const status = Number(e.status || e.statusCode || e.code);
    if (e instanceof SyntaxError) return '形式不正';
    if ([408, 504].includes(status)) return '時間切れ';
    if (status >= 400 && status < 500) return '拒否';
    const detail = [e.name, e.code, e.message ?? (typeof e === 'string' ? e : '')].join(' ');
    if (/\b(?:408|504)\b|timeout|timed?\s*out|aborterror|ETIMEDOUT|時間切れ/i.test(detail)) return '時間切れ';
    if (/\b(?:401|403|429|unauthorized|forbidden)\b|拒否|権限なし/i.test(detail)) return '拒否';
    if (/invalid (?:response|json)|形式不正/i.test(detail)) return '形式不正';
  }
  return '通信';
}

const ledgerTimeoutMs = 180_000;
export async function readLedger({ config = loadConfig(), sheets, createClient: makeSheets = createSheetsClient } = {}) {
  const signal = AbortSignal.timeout(ledgerTimeoutMs);
  const malformed = [];
  // loadStore は失敗時にローカルへ退避するため、読み取り時点で分類だけを残す。
  let failure;
  const result = await loadStore({ config, storeMode: 'sheet', readOnly: true, loadHistory: false, signal,
    createClient(options) {
      const client = sheets ?? makeSheets({ ...options, timeoutMs: ledgerTimeoutMs });
      async function get(...args) {
        try {
          const rows = await client.get(...args);
          if (!Array.isArray(rows)) throw new ReadFailure('形式不正');
          // loadStore には空行として渡し、実際の空行と違って後で不正行に数える。
          return rows.map(row => {
            if (Array.isArray(row)) return row;
            malformed.push(null);
            return [];
          });
        } catch (error) {
          failure = new ReadFailure(reason(error));
          throw failure;
        }
      }
      return { get };
    },
  });
  if (result.mode !== 'sheet') throw failure ?? new ReadFailure(signal.aborted ? '時間切れ' : '形式不正');
  return result.store.items.filter(row => row._sheetRow && !row._pendingSheet).concat(malformed);
}

export function deskClient(home) {
  const env = {};
  for (const file of ['telegram-desk-runner.env', 'telegram-desk.env']) {
    const path = join(home, '.claude', file);
    if (!fs.existsSync(path)) continue;
    const values = parseEnvText(fs.readFileSync(path, 'utf8'));
    for (const key of ['WORKER_URL', 'WORKER_SECRET', 'RUNNER_SECRET']) env[key] ||= values[key]?.trim();
  }
  const secret = env.WORKER_SECRET || env.RUNNER_SECRET;
  if (!secret || !env.WORKER_URL?.endsWith('/api/worker')) throw new ReadFailure('形式不正');
  let url;
  try { url = new URL(env.WORKER_URL); }
  catch { throw new ReadFailure('形式不正'); }
  if (url.protocol !== 'https:' || url.username || url.password) throw new ReadFailure('形式不正');

  return async (op, args = {}, signal) => {
    if (op !== 'changes') throw new ReadFailure('拒否');
    try {
      signal?.throwIfAborted();
      const timeout = AbortSignal.timeout(10_000);
      const body = { ...args, op };
      // JSON.stringify のフックによる操作の差し替えも防ぐ。
      if (typeof body.toJSON === 'function') throw new ReadFailure('拒否');
      const response = await fetch(url, {
        method: 'POST', body: JSON.stringify(body), redirect: 'error',
        signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
        headers: { authorization: 'Bearer ' + secret, 'content-type': 'application/json' },
      });
      if (!response.ok) {
        const failure = new ReadFailure(reason(response));
        try { await response.body?.cancel(); } catch { /* HTTP の分類を優先 */ }
        throw failure;
      }
      return await response.json();
    } catch (error) {
      throw new ReadFailure(reason(error));
    }
  };
}

// 受付ランナーと同じ読み取り操作。途中のページが欠けたら全件取得とは扱わない。
export async function readTickets({ home = process.env.ORGIAST_HOME || os.homedir(), call } = {}) {
  call ??= deskClient(home);
  const rows = [], visited = new Set();
  const signal = AbortSignal.timeout(60_000);
  let since = null;
  for (;;) {
    const page = await call('changes', { since }, signal);
    if (page?.ok === false || !Array.isArray(page?.rows) || typeof page.hasMore !== 'boolean') throw new ReadFailure('形式不正');
    rows.push(...page.rows);
    if (!page.hasMore) return rows;
    const last = page.rows.at(-1);
    if (!last?.id || !last.updatedAt || last.id !== page.cursor?.id || last.updatedAt !== page.cursor.updatedAt ||
        visited.has(last.id)) throw new ReadFailure('形式不正');
    visited.add(last.id);
    since = page.cursor;
  }
}

async function* pages(fetchPage) {
  const visited = new Set();
  let cursor;
  for (;;) {
    const page = await fetchPage(cursor);
    if (page?.ok === false || !Array.isArray(page?.items) || typeof page.hasMore !== 'boolean') throw new ReadFailure('形式不正');
    yield page.items;
    if (!page.hasMore) return;
    cursor = page.oldestCursor;
    if (!cursor || visited.has(cursor)) throw new ReadFailure('形式不正');
    visited.add(cursor);
  }
}

async function collect({ api, router, now, since }, failures) {
  const messages = new Map(), accounts = new Map(), found = new Set();
  const identify = (...names) => names.find(n => targets.includes(n) && router.excludeNetworks.includes(n));
  try {
    router ??= readJson(routerFile);
    if (!Array.isArray(router?.excludeNetworks)) throw new ReadFailure('形式不正');
  } catch (error) { failures.push(['Beeper の識別設定', reason(error)]); return messages; }
  try {
    const list = await api.getAccounts();
    const items = Array.isArray(list) ? list : list?.items;
    if (!Array.isArray(items)) throw new ReadFailure('形式不正');
    for (const a of items) {
      if (!a) throw new ReadFailure('形式不正');
      const name = identify(a.network, a.bridge?.type, a.name, a.displayName);
      if (name && (a.accountID || a.id)) accounts.set(a.accountID || a.id, name);
    }
  } catch (error) { failures.push(['Beeper アカウント一覧', reason(error)]); }

  async function scan(chat, name) {
    if (!chat.id) throw new ReadFailure('形式不正');
    for await (const items of pages(cursor => api.listMessages(chat.id, { limit: 100, cursor, direction: 'before' }))) {
      let older = false;
      for (const m of items) {
        if (!m) throw new ReadFailure('形式不正');
        if (m.isDeleted || m.type === 'REACTION') continue;
        const at = new Date(m.timestamp).getTime();
        if (m.timestamp == null || !Number.isFinite(at) || (m.chatID && m.chatID !== chat.id)) throw new ReadFailure('形式不正');
        if (at < since) { older = true; continue; }
        if (at > now || m.isSender === false || !m.text || m.isNotification || /^(?:SYSTEM|NOTICE|NOTIFICATION)$/i.test(m.type)) continue;
        if (typeof m.text !== 'string') throw new ReadFailure('形式不正');
        const text = ownText(m.text);
        const kind = classify(text, name);
        if (!kind) continue;
        if (m.isSender !== true) throw new ReadFailure('形式不正');
        if (m.id == null || !String(m.id).trim()) throw new ReadFailure('形式不正');
        const hash = digest(messageKey('beeper', chat.id, m.id));
        const aliases = [networkKey(name, hash), ...ids(m).map(digest)];
        messages.set(hash, { text, kind, at, name, aliases });
      }
      if (older) break;
    }
  }
  try {
    for await (const chats of pages(cursor => api.listChats({ limit: 200, cursor, direction: cursor ? 'before' : undefined }))) {
      for (const chat of chats) {
        if (!chat) throw new ReadFailure('形式不正');
        const name = identify(chat.network, chat.accountName, chat.title) || accounts.get(chat.accountID);
        if (!name) continue;
        found.add(name);
        try { await scan(chat, name); } catch (error) { failures.push(['Beeper ' + name + ' の発言', reason(error)]); }
      }
    }
    for (const name of targets) if (!found.has(name)) failures.push(['Beeper ' + name + ' のチャット特定', '形式不正']);
  } catch (error) { failures.push(['Beeper チャット一覧', reason(error)]); }
  return messages;
}

const messageKey = (service, chat, id) => JSON.stringify([String(service).toLowerCase(), String(chat), String(id)]);
// 旧 state からも再現できるよう、ネットワーク名は発言ハッシュと組み合わせる。
const networkKey = (name, hash) => digest(String(name).toLowerCase() + ':' + hash);
const normalize = text => text.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu, '')
  .replace(/(?:してください|して下さい|していただけますか|を?お願い(?:いた)?します)$/, 'して');
const ids = row => [row.ticketId, row.receiptId, row.orderId, row.instructionId].filter(Boolean);
function indexRows(rows, source) {
  if (!Array.isArray(rows)) throw new ReadFailure('形式不正');
  const registered = new Set(), tasks = [];
  let missingIds = 0, invalid = 0;
  for (const row of rows) {
    const id = typeof row?.id === 'string' || Number.isFinite(row?.id) ? String(row.id).trim() : '';
    if (!id && isRecord(row)) missingIds++;
    if (!id || typeof row?.task !== 'string') invalid++;
    if (typeof row?.task !== 'string') continue;
    const body = normalize(stripRules(plainText(row.task)));
    if (body) tasks.push({ body, ref: source + ' ' + (id || 'IDなし') });
    // 主IDがない行では備考・別ID・発言元も登録の確証には使わない。
    if (!id) continue;
    for (const key of [id, ...ids(row)]) registered.add(digest(key));
    if (id.startsWith('tg-')) registered.add(digest(id.slice(3)));
    for (const match of ownText(row.task + '\n' + (row.note || '')).matchAll(label)) registered.add(digest(match[1]));
    for (const ref of [row, row.requestSource].filter(Boolean)) {
      const service = ref.service || ref.channel;
      const chat = ref.chatId ?? ref.chatID;
      const id = ref.messageId ?? ref.messageID ?? ref.lastSentId ?? ref.lastMessageId;
      if (service && chat && id) {
        const hash = digest(messageKey('beeper', chat, id));
        registered.add(String(service).toLowerCase() === 'beeper' ? hash : networkKey(service, hash));
      }
    }
  }
  return { registered, tasks, missingIds, invalid };
}

function similar(a, b) {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= 5 && long.includes(short);
}

const previewLength = 160;
const safe = value => redactAll(redactSecrets(value)).replace(/\s+/g, ' ').replace(/[<>\[\]`]/g, ' ').slice(0, previewLength);
const digest = key => createHash('sha256').update(String(key)).digest('hex');
const isHash = key => typeof key === 'string' && /^[a-f0-9]{64}$/.test(key);
const isRecord = x => x && typeof x === 'object' && !Array.isArray(x);

function savedNetwork(line, hash) {
  const prefix = line.split('　', 1)[0];
  return targets.find(n => prefix.endsWith(' ' + n + ' ' + hash.slice(0, 10)));
}

function loadState(file) {
  const state = readJson(file, { version: 1, seen: {} });
  if (state?.version !== 1 || !isRecord(state.seen) ||
      Object.entries(state.seen).some(([k, v]) => !isHash(k) || typeof v !== 'string') ||
      (state.pending !== undefined && (!isRecord(state.pending) ||
        Object.entries(state.pending).some(([k, keys]) => !Object.hasOwn(state.seen, k) ||
          !Array.isArray(keys) || !keys.every(isHash))))) {
    throw Error('state.json の形式が不正です');
  }
  // 旧版には Beeper の発言キーのハッシュと表示行だけがある。
  state.pending ??= Object.fromEntries(Object.entries(state.seen).map(([hash, line]) => {
    const name = savedNetwork(line, hash);
    return [hash, name ? [networkKey(name, hash)] : []];
  }));
  return state;
}

function lastSuccess(file) {
  try {
    const at = readJson(file)?.lastSuccessAt;
    // 前回のファイルからは、自分で出力した形式の日時だけを引き継ぐ。
    if (typeof at === 'string' && Number.isFinite(Date.parse(at)) && toIsoJst(at) === at) return at;
  } catch { /* 実行状況が壊れていても点検を続ける */ }
  return null;
}

export async function runCli(argv = process.argv.slice(2), {
  dir = process.env.GB_REPORTS_DIR || reports, now = Date.now(), ...options
} = {}) {
  const folder = join(dir, 'unregistered-requests');
  const file = join(folder, 'run-status.json');
  let result = '中止', counts = null;
  try {
    counts = await inspect(argv, folder, now, options);
    result = counts.未確認の情報源 ? '一部未確認' : '成功';
    return counts.未確認の情報源 ? 2 : 0;
  } finally {
    try {
      const runAt = toIsoJst(now);
      writeAtomic(file, { runAt, result, counts, lastSuccessAt: result === '成功' ? runAt : lastSuccess(file) });
    } catch { /* 実行状況の保存失敗で点検の終了コードや元の例外を変えない */ }
  }
}

async function inspect(argv, folder, now, {
  api = beeper, router, ledger = readLedger, tickets = readTickets, log = console.log,
}) {
  const { values } = parseArgs({ args: argv, options: { hours: { type: 'string', default: '48' } } });
  const since = now - Number(values.hours) * 3600_000;
  if (!Number.isFinite(since) || since >= now) throw Error('--hours には正の時間を指定してください');
  const file = join(folder, 'state.json');
  const state = loadState(file);
  const failures = [], warnings = [];
  async function index(source, read) {
    try {
      const rows = await read();
      const result = indexRows(rows, source);
      const name = source === '依頼台帳' ? '台帳' : source;
      if (result.missingIds) warnings.push(`IDの無い${name}の行 ${result.missingIds}件`);
      if (result.invalid > result.missingIds) warnings.push(`その他の不正な${name}の行 ${result.invalid - result.missingIds}件`);
      if (result.invalid * 100 > rows.length * 5) throw new ReadFailure('形式不正');
      return result;
    } catch (error) { failures.push([source, reason(error)]); return null; }
  }
  const [messages, sheet, desk] = await Promise.all([
    collect({ api, router, now, since }, failures), index('依頼台帳', ledger), index('受付票', tickets),
  ]);
  const sources = [sheet, desk].filter(Boolean);
  const isRegistered = key => sources.some(s => s.registered.has(key));
  const groups = { 未登録: [], 候補: [], 照合未確認: [], 前回から残っている未登録: [], AIからの取り次ぎ: [] };
  let continuations = 0;

  function check(hash, aliases, text, line, kind) {
    const previous = Object.hasOwn(state.pending, hash);
    if (isRegistered(hash) || aliases.some(isRegistered)) {
      delete state.pending[hash];
      return;
    }
    if (kind === '続きの指示' || kind === 'AIからの取り次ぎ') {
      delete state.pending[hash];
      if (kind === '続きの指示') continuations++;
      else groups[kind].push(line);
      return;
    }
    if (!previous && Object.hasOwn(state.seen, hash)) return;
    const body = normalize(text);
    const match = sources.map(s => s.tasks.find(t => similar(body, t.body))).find(Boolean);
    const group = !sheet || !desk ? '照合未確認' : match ? '候補' : previous ? '前回から残っている未登録' : '未登録';
    groups[group].push(line + (match ? `（本文類似　${safe(match.ref)}）` : ''));
    if (sheet && desk) {
      state.seen[hash] = line;
      state.pending[hash] = aliases;
    }
  }

  for (const [hash, m] of messages) {
    const aliases = [...new Set([...m.aliases, ...(state.pending[hash] ?? [])])];
    const line = `- ${toIsoJst(m.at)} ${m.name} ${hash.slice(0, 10)}　${safe(m.text)}`;
    check(hash, aliases, m.text, line, m.kind);
  }
  // 期間外の残件も保存済みの宛先で再判定する。旧版の表示は途中で切れている場合がある。
  for (const [hash, aliases] of Object.entries(state.pending)) {
    if (messages.has(hash)) continue;
    const saved = state.seen[hash].split('（本文類似　')[0];
    const start = saved.indexOf('　') + 1;
    const original = plainText(saved.slice(start));
    const text = stripRules(original);
    const kind = classify(text, savedNetwork(saved, hash));
    const onlyRules = !kind && text !== original && original.length < previewLength;
    if (kind === '続きの指示' || kind === 'AIからの取り次ぎ' || onlyRules) {
      delete state.pending[hash];
      continue;
    }
    check(hash, aliases, text, saved.slice(0, start) + safe(text), kind);
  }
  const lines = ['# 直接依頼の点検', '', `発言の取得期間　${toIsoJst(since)} ～ ${toIsoJst(now)}`];
  if (warnings.length) lines.push('', ...warnings.map(warning => '- ' + warning));
  for (const [title, entries] of Object.entries(groups)) {
    lines.push('', '## ' + title, ...(entries.length ? entries : [failures.length ? '未確認分あり' : 'なし']));
  }
  lines.push('', '## 続きの指示', continuations + '件');
  lines.push('', '## 取得できなかった情報源', ...failures.map(([source, why]) => `- ${source}　未確認（${why}）`));
  if (!failures.length) lines.push('なし');
  writeAtomic(join(folder, 'latest.md'), lines.join('\n') + '\n');
  writeAtomic(file, state);
  const counts = Object.fromEntries(Object.entries(groups).map(([kind, entries]) => [kind, entries.length]));
  const summary = Object.entries(counts).filter(([, count]) => !failures.length || count)
    .map(([kind, count]) => kind + count + '件');
  log([...summary, '続きの指示' + continuations + '件', '未確認の情報源' + failures.length + '件'].join('　'));
  return { ...counts, 続きの指示: continuations, 未確認の情報源: failures.length };
}

if (isEntry(import.meta.url)) {
  try { process.exitCode = await runCli(); }
  catch { console.error('点検を中止しました。引数と報告先、state.json を確認してください。'); process.exitCode = 2; }
}
