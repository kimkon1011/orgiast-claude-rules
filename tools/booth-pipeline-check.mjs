#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readSheet, CASES_SHEET } from './lib/inquiry-sheet.mjs';
import { searchGmail as defaultSearchGmail } from './gmail-search.mjs';
import { isEntry } from './is-entry.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CONFIG = path.join(ROOT, 'config', 'booth-pipeline-check.json');

const union = (base, local) => [...new Set([...base, ...local])];

export function mergeConfig(base, local) {
  const config = { ...base };
  if (!local || typeof local !== 'object' || Array.isArray(local)) return config;
  for (const [key, value] of Object.entries(local)) {
    if (key === 'gmailSeparateLanes' && Array.isArray(value)) {
      const lanes = [...(base[key] || [])];
      for (const lane of value) {
        const index = lanes.findIndex(item => item.label === lane.label);
        if (index < 0) {
          lanes.push(lane);
          continue;
        }
        const current = lanes[index];
        lanes[index] = {
          ...current,
          recipients:union(current.recipients || [], lane.recipients || []),
          subjectRegex:union(current.subjectRegex || [], lane.subjectRegex || []),
        };
      }
      config[key] = lanes;
    } else {
      config[key] = Array.isArray(base[key]) && Array.isArray(value) ? union(base[key], value) : value;
    }
  }
  return config;
}

export function loadConfig({ configPath = CONFIG, localPath } = {}) {
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  if (localPath === undefined) return { config, local:undefined };
  const file = path.basename(localPath);
  try {
    const settings = JSON.parse(fs.readFileSync(localPath, 'utf8'));
    return { config:mergeConfig(config, settings), local:{ file, status:'読み込み済み' } };
  } catch (error) {
    if (error.code === 'ENOENT') return { config, local:{ file, status:'なし' } };
    const reason = error.message.replaceAll(path.resolve(localPath), file).replaceAll(localPath, file);
    return { config, local:{ file, status:'読めなかった', reason } };
  }
}
const MAILBOX = 'seisaku-team@orgiast.jp';
const GMAIL_CONCURRENCY = 4;
const GMAIL_BUDGET_MS = 12 * 60 * 1000;
const NAMES = { A:'A 請求の滞り', B:'B 入金の滞り', C:'C 納期経過・結果未記録', D:'D 追客中', E:'E 社外から未返信（Gmail）', F:'F Beeper 未返信' };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const text = value => String(value ?? '').trim();
const norm = value => text(value).normalize('NFKC').toLowerCase();
const yen = value => `${Number(value || 0).toLocaleString('ja-JP')}円`;
const amount = value => Number(text(value).replace(/[^\d.-]/g, '')) || 0;
const isoDay = value => {
  const match = text(value).match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  return match ? `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}` : '';
};
const escaped = value => text(value).replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
const done = value => /[○〇◯⚪]|不要|済/.test(text(value));
const stopped = value => /ストップ|[?？]/.test(text(value));
const jst = value => new Intl.DateTimeFormat('ja-JP', { timeZone:'Asia/Tokyo', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23' }).format(new Date(value));

export function validateCases(rows) {
  if (!Array.isArray(rows) || !Array.isArray(rows[0])) return { ok:false, reason:'列の並びが想定と違う: ヘッダー行なし' };
  const checks = new Map([
    [1, value => value === '予算項目'], [8, value => value.includes('コード')], [9, value => value === 'クライアント名'],
    [10, value => value === '案件名'], [12, value => value === '納品日'], [13, value => value === '請求日'],
    [14, value => value === '入金日'], [15, value => value === '売上'], [21, value => value === '請求書発行'],
    [22, value => value === '入金確認'], [23, value => value === '商品カテゴリ'],
  ]);
  const wrong = [];
  for (const [index, check] of checks) {
    const actual = text(rows[0][index]).normalize('NFKC');
    if (!check(actual)) wrong.push(`${index}:${actual || '(空)'}`);
  }
  if (wrong.length) return { ok:false, reason:`列の並びが想定と違う: ${wrong.join(', ')}` };
  const populated = rows.slice(1).filter(row => text(row[1]));
  const readable = populated.filter(row => isoDay(row[12])).length;
  if (populated.length && readable / populated.length < 0.5) return { ok:false, reason:'日付が表示値で読めない（XLSX 経路の可能性）' };
  return { ok:true };
}

const externalCase = row => {
  const code = norm(row[8]);
  const client = norm(row[9]);
  return norm(row[23]) !== '学会' && !code.includes('nxa') && !client.includes('オージャスト') && !client.includes('nextfoward')
    && !/(souko|cafe|shokyaku|orgiast|__e2e_test)/.test(code) && !client.includes('__e2e_test') && !norm(row.join(' ')).includes('__e2e_test');
};
const record = row => ({ code:text(row[8]), client:text(row[9]), caseName:text(row[10]), issueDate:isoDay(row[11]), deliveryDate:isoDay(row[12]), billingDate:isoDay(row[13]), paymentDate:isoDay(row[14]), amount:amount(row[15]), sales:text(row[19]), invoice:text(row[21]), payment:text(row[22]) });

export function classifyCases(rows, today) {
  const sections = { A:[], B:[], C:[], D:[] };
  for (const row of rows.slice(1).filter(externalCase)) {
    const budget = text(row[1]);
    const item = record(row);
    const invoiceDone = done(row[21]);
    const paymentDone = done(row[22]);
    if (['確定', '納品完了'].includes(budget) && item.deliveryDate && item.deliveryDate < today && item.amount > 0 && !invoiceDone) {
      item.status = stopped(row[21]) ? '停止中' : item.billingDate && item.billingDate > today ? '請求日未到来' : '未請求';
      item.nextAction = item.status === '停止中' ? 'ストップ理由確認' : '請求書発行';
      sections.A.push(item);
    }
    if (invoiceDone && !/不要/.test(text(row[21])) && !paymentDone && item.paymentDate && item.paymentDate < today && item.amount > 0) {
      item.status = stopped(row[22]) ? '停止中' : '未入金';
      item.nextAction = item.status === '停止中' ? 'ストップ理由確認' : 'freee で入金確認→未入金なら督促下書き';
      sections.B.push({ ...item });
    }
    if (budget === 'アプローチリスト' && /^(26|27)/.test(item.code) && item.deliveryDate) {
      if (item.deliveryDate < today) {
        item.status = '結果未記録';
        item.nextAction = '受注/失注をシートに反映';
        sections.C.push({ ...item });
      } else {
        item.status = item.amount <= 60000 ? '金額未入力（仮）' : '追客中';
        item.nextAction = '見積提示の有無を確認→追客';
        sections.D.push({ ...item });
      }
    }
  }
  for (const key of Object.keys(sections)) sections[key].sort((a, b) => b.amount - a.amount || a.code.localeCompare(b.code));
  sections.A.sort((a, b) => (a.status === '請求日未到来') - (b.status === '請求日未到来') || b.amount - a.amount);
  return sections;
}

const when = message => Number(message.internalDate) || Date.parse(message.date || message.receivedAt || 0) || 0;
export function classifyGmailDetailed(inbound, outbound, config) {
  const internalSenders = (config.gmailInternalSenders || []).map(norm);
  const subjectRegexes = (config.gmailExcludeSubjectRegex || []).map(p => new RegExp(p, 'i'));
  const fromRegexes = (config.gmailExcludeFromRegex || []).map(p => new RegExp(p, 'i'));
  const separateLanes = (config.gmailSeparateLanes || []).map(lane => ({
    label:lane.label, recipients:(lane.recipients || []).map(norm),
    subjects:(lane.subjectRegex || []).map(pattern => new RegExp(pattern, 'i')),
  }));

  // 1. Internal sender messages → outbound for timing
  const allOutbound = [...outbound];
  const externalInbound = [];
  for (const msg of inbound) {
    if (internalSenders.some(s => norm(msg.from).includes(s))) {
      allOutbound.push(msg);
    } else {
      externalInbound.push(msg);
    }
  }

  // Latest outbound time per thread
  const latestOut = new Map();
  for (const msg of allOutbound) {
    const t = when(msg);
    const existing = latestOut.get(msg.threadId) || 0;
    if (t > existing) latestOut.set(msg.threadId, t);
  }

  // Latest external inbound per thread
  const latestIn = new Map();
  for (const msg of externalInbound) {
    if (!latestIn.has(msg.threadId) || when(msg) > when(latestIn.get(msg.threadId))) {
      latestIn.set(msg.threadId, msg);
    }
  }

  // A later company reply already closes the thread without the internal rule.
  const latestInAll = new Map();
  for (const msg of inbound) {
    if (!latestInAll.has(msg.threadId) || when(msg) > when(latestInAll.get(msg.threadId))) {
      latestInAll.set(msg.threadId, msg);
    }
  }
  let internalSenderLatest = 0;
  for (const msg of latestInAll.values()) {
    if (latestOut.get(msg.threadId) > when(msg)) continue;
    if (internalSenders.some(s => norm(msg.from).includes(s))) {
      internalSenderLatest++;
    }
  }

  // Candidates: threads where latest outbound <= latest external inbound
  const candidates = [...latestIn.values()].filter(msg =>
    (latestOut.get(msg.threadId) || 0) <= when(msg)
  );

  // Exclude by rules
  const excluded = {};
  const rows = [];

  for (const msg of candidates) {
    const haystack = norm(`${msg.from} ${msg.to} ${msg.cc}`);

    // a) Exclude recipients
    if ((config.gmailExcludeRecipients || []).some(v => haystack.includes(norm(v)))) {
      excluded['対象外の宛先'] = (excluded['対象外の宛先'] || 0) + 1;
      continue;
    }

    // b) Exclude senders / subject / from regex
    const fromNorm = norm(msg.from);
    const fromNfkc = text(msg.from).normalize('NFKC');
    if ((config.gmailExcludeSenders || []).some(v => fromNorm.includes(norm(v))) ||
        subjectRegexes.some(r => r.test(text(msg.subject))) ||
        fromRegexes.some(r => r.test(fromNfkc))) {
      excluded['配信・通知'] = (excluded['配信・通知'] || 0) + 1;
      continue;
    }

    // c) Separate lanes
    const toCc = norm(`${text(msg.to)} ${text(msg.cc)}`);
    const lane = separateLanes.find(item => item.recipients.some(r => toCc.includes(r)) ||
      item.subjects.some(r => r.test(text(msg.subject))));
    if (lane) {
      excluded[lane.label] = (excluded[lane.label] || 0) + 1;
      continue;
    }

    // Passed all filters
    const receivedAt = new Date(when(msg)).toISOString();
    const isPersonal = (config.gmailPersonalRecipients || []).some(v => toCc.includes(norm(v)));
    rows.push({
      threadId: msg.threadId, from: text(msg.from), to: text(msg.to),
      subject: text(msg.subject) || '(件名なし)',
      receivedAt, receivedAtJst: jst(receivedAt),
      status: isPersonal ? '個人メールの返信は未確認' : '未返信',
      nextAction: '返信',
    });
  }

  // Sort: 未返信 first, then 個人メールの返信は未確認; within each, newest first
  rows.sort((a, b) => {
    const aRank = a.status === '未返信' ? 0 : 1;
    const bRank = b.status === '未返信' ? 0 : 1;
    return aRank - bRank || Date.parse(b.receivedAt) - Date.parse(a.receivedAt);
  });

  if (internalSenderLatest > 0) excluded['こちら側の送信'] = internalSenderLatest;
  const order = ['配信・通知', ...separateLanes.map(lane => lane.label), 'こちら側の送信', '対象外の宛先'];
  return { rows, excluded:Object.fromEntries(order.filter(key => excluded[key] > 0).map(key => [key, excluded[key]])) };
}
export function classifyGmail(inbound, outbound, config) {
  return classifyGmailDetailed(inbound, outbound, config).rows;
}

export function cleanBeeperBody(value) {
  return text(value).replace(/<br\s*\/?\s*>/gi, ' / ').replace(/<a\b[^>]*>(.*?)<\/a>/gis, '$1').replace(/<[^>]+>/g, '')
    .replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;/gi, "'").replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
}
export function classifyBeeper(items, config = {}) {
  return items.map(item => ({ item, body:cleanBeeperBody(item.body), sender:text(item.from?.name || item.senderName) })).filter(({ body, sender }) => {
    if ((config.beeperExcludeBodyPatterns || []).some(pattern => body.includes(pattern))) return false;
    return !(config.beeperExcludeSenderPatterns || []).some(pattern => norm(sender).includes(norm(pattern)));
  }).map(({ item, body, sender }) => ({ channel:text(item.channel), thread:text(item.thread), from:sender, body, receivedAt:item.receivedAt, receivedAtJst:jst(item.receivedAt), nextAction:'返信' }))
    .sort((a, b) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt));
}

const rateLimited = error => error?.status === 429 || /Quota exceeded|rateLimitExceeded|userRateLimitExceeded/i.test(error?.message || '');
export async function searchGmailWithRetry(args, { searchGmail = defaultSearchGmail, wait = sleep, now = Date.now, deadline = Infinity } = {}) {
  const delays = [20000, 40000, 60000];
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await searchGmail(args);
    } catch (error) {
      if (!rateLimited(error) || attempt >= delays.length) throw error;
      if (now() + delays[attempt] >= deadline) {
        const budgetError = Error('Gmail budget exceeded before quota retry');
        budgetError.code = 'GMAIL_BUDGET';
        throw budgetError;
      }
      await wait(delays[attempt]);
    }
  }
}
const gmailWindows = [
  { name:'5d', days:5, query:'newer_than:5d' },
  { name:'14d', days:14, query:'newer_than:14d older_than:5d' },
  { name:'45d', days:45, query:'newer_than:45d older_than:14d' },
];
const timeoutFailure = error => error?.code === 'GMAIL_BUDGET' || error?.name === 'AbortError' || /aborted|timeout|上限時間|budget exceeded/i.test(error?.message || '');
const gmailReason = (error, budgetMinutes, deadlineReached) => timeoutFailure(error)
  ? (error?.code === 'GMAIL_BUDGET' || deadlineReached
    ? `Gmail の取得が上限時間（${budgetMinutes}分）を超えた`
    : 'Gmail の検索1回が上限（120秒）を超えた')
  : rateLimited(error) ? 'Gmail の割当超過（やり直し3回でも解消せず）' : `Gmail の取得に失敗: ${error?.message || error}`;

async function segmentedGmail(baseQuery, window, direction, deadline, dependencies) {
  const now = dependencies.now || Date.now;
  const started = now();
  const messages = [];
  let pages = 0;
  let pageToken;
  try {
    do {
      if (now() >= deadline) { const error = Error('Gmail budget exceeded'); error.code = 'GMAIL_BUDGET'; throw error; }
      const page = await searchGmailWithRetry({ user:MAILBOX, query:`${baseQuery} ${window.query}`, max:100, pageToken, concurrency:GMAIL_CONCURRENCY, signal:AbortSignal.timeout(Math.max(1, Math.min(120000, deadline - now()))) }, { ...dependencies, now, deadline });
      messages.push(...page.messages);
      pages += 1;
      pageToken = page.nextPageToken;
    } while (pageToken);
    const stat = { window:window.name, direction, pages, messages:messages.length, ms:now() - started };
    console.error(`[gmail] ${direction} ${window.name}: ${pages}ページ ${messages.length}通 ${(stat.ms / 1000).toFixed(1)}秒`);
    return { messages, stat };
  } catch (error) {
    error.gmailStat = { window:window.name, direction, pages, messages:messages.length, ms:now() - started };
    throw error;
  }
}
export async function loadGmail(inboundQuery, dependencies = {}) {
  const now = dependencies.now || Date.now;
  const budgetMs = dependencies.gmailBudgetMs ?? GMAIL_BUDGET_MS;
  const deadline = now() + budgetMs;
  const inbound = [];
  const outbound = [];
  const stats = [];
  let verifiedDays = 0;
  for (const window of gmailWindows) {
    try {
      const inboundWindow = await segmentedGmail(inboundQuery, window, '受信', deadline, dependencies);
      stats.push(inboundWindow.stat);
      const outboundWindow = await segmentedGmail('from:orgiast.jp', window, '送信', deadline, dependencies);
      stats.push(outboundWindow.stat);
      inbound.push(...inboundWindow.messages);
      outbound.push(...outboundWindow.messages);
      verifiedDays = window.days;
    } catch (error) {
      if (error.gmailStat) stats.push(error.gmailStat);
      const reason = gmailReason(error, Math.round(budgetMs / 60000), now() >= deadline - 1000);
      console.error(`[gmail] 中断: ${reason}`);
      return { inbound, outbound, verifiedDays, complete:false, reason, stats };
    }
  }
  return { inbound, outbound, verifiedDays, complete:true, reason:'', stats };
}
export function gmailSourceState(gmail) {
  const state = gmail.complete
    ? { status: '確認済み', verifiedDays: 45 }
    : gmail.verifiedDays > 0
      ? { status: '一部確認', verifiedDays: gmail.verifiedDays, reason: gmail.reason }
      : { status: '未確認', reason: gmail.reason };
  state.stats = gmail.stats || [];
  return state;
}

function runBeeper(outFile) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'tools', 'beeper-unreplied.mjs'), '--since', '14d', '--out', outFile], { cwd:ROOT, windowsHide:true, stdio:['ignore', 'pipe', 'pipe'] });
    let errorText = '';
    child.stderr.on('data', data => errorText += data);
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve(JSON.parse(fs.readFileSync(outFile, 'utf8'))) : reject(Error(errorText.trim() || `exit ${code}`)));
  });
}
async function loadInputs(fixtures, dependencies = {}) {
  if (fixtures) {
    const fixtureGmail = dependencies.fixtureGmail || {};
    const sources = { Sheet:{status:'確認済み'}, Gmail:gmailSourceState({ complete:true, ...fixtureGmail }), Beeper:{status:'確認済み'}, ...dependencies.fixtureSources };
    return { cases:JSON.parse(fs.readFileSync(path.join(fixtures, 'cases.json'))), inbound:fixtureGmail.inbound || JSON.parse(fs.readFileSync(path.join(fixtures, 'gmail-inbound.json'))), outbound:fixtureGmail.outbound || JSON.parse(fs.readFileSync(path.join(fixtures, 'gmail-outbound.json'))), beeper:JSON.parse(fs.readFileSync(path.join(fixtures, 'beeper.json'))), sources };
  }
  const data = { cases:[], inbound:[], outbound:[], beeper:[], sources:{} };
  const tmp = path.join(os.tmpdir(), `booth-beeper-${process.pid}-${Date.now()}.json`);
  try {
    data.cases = await readSheet(CASES_SHEET, '案件一覧', { range:'A:Z', signal:AbortSignal.timeout(120000) });
    const validation = validateCases(data.cases);
    data.sources.Sheet = validation.ok ? { status:'確認済み' } : { status:'未確認', reason:validation.reason };
    if (!validation.ok) data.cases = [];
  } catch (error) {
    data.sources.Sheet = { status:'未確認', reason:error.message };
  }
  try {
    const gmail = await loadGmail('-from:orgiast.jp -category:promotions -category:updates -category:social -from:tldv.io -from:noreply -from:no-reply -from:notifications@github.com', dependencies);
    data.inbound = gmail.inbound;
    data.outbound = gmail.outbound;
    data.sources.Gmail = gmailSourceState(gmail);
  } catch (error) {
    data.sources.Gmail = gmailSourceState({ reason:error.message });
  }
  try {
    data.beeper = await runBeeper(tmp);
    data.sources.Beeper = { status:'確認済み' };
  } catch (error) {
    data.sources.Beeper = { status:'未確認', reason:error.message };
  }
  try { fs.unlinkSync(tmp); } catch {}
  return data;
}

const sumAmount = rows => rows.reduce((total, row) => total + row.amount, 0);
function makeSummary(sections, sources, excluded) {
  const sourceFor = { A:'Sheet', B:'Sheet', C:'Sheet', D:'Sheet', E:'Gmail', F:'Beeper' };
  return Object.fromEntries(Object.keys(sourceFor).map(key => {
    const source = sources[sourceFor[key]];
    if (source?.status === '未確認') return [key, { count:null, amount:null, unverified:true, breakdown:'' }];
    const rows = sections[key];
    let breakdown = '';
    if (key === 'A') breakdown = ['未請求', '停止中', '請求日未到来'].map(status => { const found = rows.filter(row => row.status === status); return `${status} ${found.length}件 ${yen(sumAmount(found))}`; }).join(' / ');
    if (key === 'B') breakdown = ['未入金', '停止中'].map(status => { const found = rows.filter(row => row.status === status); return `${status} ${found.length}件 ${yen(sumAmount(found))}`; }).join(' / ');
    if (key === 'D') {
      const withAmount = rows.filter(row => row.status !== '金額未入力（仮）');
      const withoutAmount = rows.filter(row => row.status === '金額未入力（仮）');
      breakdown = `金額あり ${withAmount.length}件 ${yen(sumAmount(withAmount))} / 金額未入力（仮） ${withoutAmount.length}件`;
    }
    if (['C', 'D'].includes(key)) {
      const large = rows.filter(row => row.amount >= 100000000);
      if (large.length) breakdown = [breakdown, `1億円以上 ${large.length}件 ${yen(sumAmount(large))}（入力値の確認が必要）`].filter(Boolean).join(' / ');
    }
    if (key === 'E') {
      const partial = source?.status === '一部確認';
      const pending = rows.filter(row => row.status === '未返信').length;
      breakdown = `未返信 ${pending}件 / 返信未確認（個人宛） ${rows.length - pending}件`;
      if (partial) breakdown += ` / 直近${source.verifiedDays}日分だけ確認（それより前は未確認）`;
      const excludedTotal = Object.values(excluded).reduce((sum, count) => sum + count, 0);
      return [key, { count:rows.length, amount:null, unverified:false, partial, verifiedDays:source?.verifiedDays || 45, breakdown, excluded, excludedTotal }];
    }
    return [key, { count:rows.length, amount:['A', 'B', 'C', 'D'].includes(key) ? sumAmount(rows) : null, unverified:false, breakdown }];
  }));
}
const table = (headers, rows) => [`| ${headers.join(' | ')} |`, `| ${headers.map(() => '---').join(' | ')} |`, ...rows.map(row => `| ${row.map(escaped).join(' | ')} |`)];
export function renderMarkdown(result) {
  const lines = [`# ブース・イベント営業 取りこぼし点検 ${result.date}`, '', `生成: ${result.generatedAt}`, '', ...table(['区分', '件数', '合計', '内訳'], Object.keys(NAMES).map(key => { const item = result.summary[key]; return [NAMES[key], item.unverified ? '未確認' : item.count, item.unverified ? '未確認' : item.amount == null ? '—' : yen(item.amount), item.breakdown]; })), ''];
  for (const [source, state] of Object.entries(result.sources)) {
    if (state.status === '一部確認') lines.push(`> ${source}: 直近${state.verifiedDays}日分だけ確認。それより前は未確認（${state.reason}）`, '');
    else if (state.status !== '確認済み') lines.push(`> ${source}: 未確認（${state.reason}）`, '');
  }
  for (const key of ['A', 'B', 'C', 'D']) {
    const dateHead = key === 'B' ? '入金予定日' : '納品日';
    lines.push(`## ${NAMES[key]}`, '', ...table(['コード', '会社・案件', dateHead, '金額', '状態', '次の一手'], result.sections[key].map(row => [row.code, `${row.client} ${row.caseName}`, key === 'B' ? row.paymentDate || '—' : row.deliveryDate || '—', yen(row.amount), row.status, row.nextAction])), '');
  }
  lines.push(`## ${NAMES.E}`, '');
  if (result.sources.Gmail?.status === '一部確認') lines.push(`> Gmail: 直近${result.sources.Gmail.verifiedDays}日分だけ確認。それより前は未確認（${result.sources.Gmail.reason}）`, '');
  if (result.localConfig && result.localConfig.status !== '読み込み済み') {
    lines.push(`> 非公開の除外設定（${result.localConfig.file}）: ${result.localConfig.status}。公開設定だけで判定したため、配信・通知が多く残る`, '');
  }
  const { excluded, excludedTotal } = result.summary.E;
  if (excludedTotal > 0) {
    const reasons = Object.entries(excluded).map(([label, count]) => `${label} ${count}件`);
    lines.push(`> 一覧から外した ${excludedTotal}件: ${reasons.join(' / ')}`, '');
  }
  lines.push(...table(['日時', '差出人', '宛先', '件名', '状態', '次の一手'], result.sections.E.map(row => [row.receivedAtJst, row.from, row.to, row.subject, row.status, row.nextAction])), '');
  lines.push(`## ${NAMES.F}`, '', ...table(['日時', '媒体', '差出人', '本文', '状態', '次の一手'], result.sections.F.map(row => [row.receivedAtJst, row.channel, row.from, row.body.slice(0, 120), '未返信', row.nextAction])), '');
  return `${lines.join('\n')}\n`;
}

export async function run({ today, out, fixtures, kimInbox = false, dependencies = {} }) {
  const localPath = dependencies.localConfigPath ?? (fixtures ? undefined :
    process.env.BOOTH_PIPELINE_LOCAL_CONFIG || path.join(os.homedir(), '.claude', 'booth-pipeline-check.local.json'));
  const { config, local } = loadConfig({ localPath });
  if (!fixtures) console.error(`[config] 非公開の除外設定: ${local.status}（${local.file}）`);
  const input = await loadInputs(fixtures, dependencies);
  const { rows, excluded } = classifyGmailDetailed(input.inbound, input.outbound, config);
  const sections = { ...classifyCases(input.cases, today), E:rows, F:classifyBeeper(input.beeper, config) };
  const result = { date:today, generatedAt:new Date().toISOString(), sources:input.sources, summary:makeSummary(sections, input.sources, excluded), sections };
  if (local !== undefined) result.localConfig = local;
  fs.mkdirSync(out, { recursive:true });
  const base = path.join(out, today);
  const jsonPath = `${base}.json`;
  const mdPath = `${base}.md`;
  fs.writeFileSync(jsonPath, `${JSON.stringify(result, null, 2)}\n`);
  fs.writeFileSync(mdPath, renderMarkdown(result));
  if (kimInbox) {
    const body = path.join(os.tmpdir(), `booth-inbox-${process.pid}.txt`);
    const verified = Object.values(result.summary).filter(item => !item.unverified);
    const total = verified.reduce((value, item) => value + item.count, 0);
    const money = verified.reduce((value, item) => value + (item.amount || 0), 0);
    const missing = Object.entries(input.sources).filter(([, state]) => state.status === '未確認').map(([source]) => source);
    const partial = input.sources.Gmail?.status === '一部確認' ? `Gmail は直近${input.sources.Gmail.verifiedDays}日分だけ確認\n` : '';
    fs.writeFileSync(body, `ブース営業取りこぼし点検: ${total}件 / ${yen(money)}\n${partial}${missing.length ? `未確認: ${missing.join(', ')}\n` : ''}${mdPath}\n`);
    await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [path.join(ROOT, 'tools', 'kim-inbox.mjs'), '--add', '--kind', 'info', '--body-file', body, '--source', 'booth-pipeline-check'], { cwd:ROOT, windowsHide:true, stdio:'inherit' });
      child.on('close', code => code === 0 ? resolve() : reject(Error(`kim-inbox exit ${code}`)));
    });
    fs.unlinkSync(body);
  }
  return { result, mdPath, jsonPath, exitCode:Object.values(input.sources).every(state => state.status === '未確認') ? 2 : 0 };
}
export function parseArgs(args) {
  const value = flag => { const index = args.indexOf(flag); if (index < 0 || !args[index + 1] || args[index + 1].startsWith('--')) throw Error(`${flag} に値が必要です`); return args[index + 1]; };
  const known = new Set(['--today', '--out', '--fixtures']);
  for (const arg of args) if (arg.startsWith('--') && !known.has(arg) && arg !== '--kim-inbox') throw Error(`不明な引数: ${arg}`);
  return { today:args.includes('--today') ? value('--today') : new Intl.DateTimeFormat('sv-SE', { timeZone:'Asia/Tokyo' }).format(new Date()), out:args.includes('--out') ? path.resolve(value('--out')) : path.join(os.homedir(), 'gb-reports', 'booth-pipeline'), fixtures:args.includes('--fixtures') ? path.resolve(value('--fixtures')) : null, kimInbox:args.includes('--kim-inbox') };
}
if (isEntry(import.meta.url)) {
  try {
    const execution = await run(parseArgs(process.argv.slice(2)));
    console.log(execution.mdPath);
    console.log(execution.jsonPath);
    process.exitCode = execution.exitCode;
  } catch (error) {
    console.error(error.stack || error.message);
    process.exitCode = 2;
  }
}
