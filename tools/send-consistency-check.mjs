#!/usr/bin/env node
import { homeDir, track, reconcileSent } from './lib/send-hold.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { taskList } from './lib/send-task-list.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { isAiRecipient } from './lib/pre-send-reply-check.mjs';
import { redactAll } from './lib/redact.mjs';
import { isEntry } from './is-entry.mjs';
import { gwsFetch, proxyCredential } from './lib/gws-proxy.mjs';
import { readContextMarker } from './lib/send-context.mjs';
import { checkSendConsistency, formatConsistencyFindings, normalizeSubject, addresses, orgDomains, CHANNEL_ITEM_SUPPORT } from './lib/send-consistency.mjs';

import { collect as collectFleet, publish as publishFleet } from './send-consistency-fleet.mjs';
import { markCardSent, CARD_NOTICE } from './lib/approval-cards.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const ACCOUNTS = ['seisaku-team@orgiast.jp', 'kim@orgiast.jp', 'cr@orgiast.jp'];
export function isGmailUnavailable(account) {
  try {
    proxyCredential({ impersonate: account, scope: 'https://www.googleapis.com/auth/gmail.readonly' });
    return null;
  } catch (error) {
    return { account, reason: error.message };
  }
}
const aiRoom = input => input.channel === 'beeper' && isAiRecipient([input.to]);
const bodyHash = text => createHash('sha256').update(text).digest('hex');
const homeOf = deps => deps.home ?? process.env.ORGIAST_HOME ?? os.homedir();
// 通常時は空文字を含め従来の保存先を維持し、試験時は止め置きだけを隔離する。
const holdHomeOf = deps => deps.home ?? homeDir(() => homeOf(deps));
export const subjectHash = subject => createHash('sha256').update(normalizeSubject(subject)).digest('hex');
export const registryPath = home => path.join(home, '.claude', 'sent-registry.jsonl');
export function readSentRegistry(home) {
  try { return fs.readFileSync(registryPath(home), 'utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}
function jsonFile(file, absent) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (error) { if (error.code === 'ENOENT' && absent !== undefined) return absent; throw error; }
}
export function sendStage(label) {
  if (process.env.SEND_CHECK_TIMING !== '1') return () => {};
  const start = performance.now();
  return () => console.error(`[send-check] ${label} ${Math.round(performance.now()-start)}ms`);
}

// 書き換え・同名ファイルの置換を区別し、確認できなければ必ず正本を読む。
function ledgerVersion(file) {
  try {
    const { dev, ino, size, mtimeNs, ctimeNs } = fs.statSync(file, { bigint:true });
    return [dev, ino, size, mtimeNs, ctimeNs].join('/');
  } catch { return null; }
}
const ledgerReads = new WeakMap();
function localLedger(file, data) {
  const version = ledgerVersion(file);
  const copy = file + '.send-rows';
  if (version) {
    try {
      const saved = jsonFile(copy);
      if (saved.version === version && typeof saved.rows === 'string' &&
          bodyHash(saved.rows) === saved.hash && ledgerVersion(file) === version) {
        const rows = JSON.parse(saved.rows);
        if (Array.isArray(rows)) {
          ledgerReads.set(data, { file, version, rows });
          return { rows };
        }
      }
    } catch { /* 未生成・破損時は正本へ */ }
  }
  const store = jsonFile(file, { rows:[] });
  const rows = store.items || store.rows || [];
  if (version && Array.isArray(rows) && ledgerVersion(file) === version) {
    ledgerReads.set(data, { file, version, rows, store });
    // 大きな履歴を含む場合だけ、正常に解析した行を次回用に保存する。
    if (store.history?.length) {
      const tmp = copy + '.' + randomUUID();
      try {
        const json = JSON.stringify(rows);
        fs.writeFileSync(tmp, JSON.stringify({ version, rows:json, hash:bodyHash(json) }), { mode:0o600 });
        fs.renameSync(tmp, copy);
      } catch { try { fs.unlinkSync(tmp); } catch {} }
    }
  }
  return store;
}

function ledgerForCleanup(file, checked, draftId) {
  const cached = ledgerReads.get(checked);
  if (cached?.file === file && cached.version === ledgerVersion(file)) {
    if (cached.store) return cached.store;
    // 更新対象がある場合だけ履歴も含む正本を取得する。部分コピーは書き戻さない。
    if (!draftId || !cached.rows.some(r => (r.draftId || r.id) === draftId)) return { rows:[] };
  }
  return jsonFile(file, { rows:[] });
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

export function isLedger429(error) {
  return /\b429\b/.test(error?.message ?? String(error));
}

async function readLedgerWithRetry(read, sleep) {
  const delays = [1000, 2000, 4000];
  for (let retry = 0; ; retry++) {
    try {
      return await read();
    } catch (error) {
      if (retry >= delays.length || !isLedger429(error)) throw error;
      console.error(`[send-consistency] followupLedger 429: ${retry + 1}回目の再試行`);
      await sleep(delays[retry]);
    }
  }
}
const decode = p => p?.filename ? '' : p?.body?.data ? Buffer.from(p.body.data, 'base64url').toString('utf8') : (p?.parts || []).map(decode).join('\n');
export function gmailRow(message, extra = {}) {
  const h = Object.fromEntries((message?.payload?.headers || []).map(v => [v.name.toLowerCase(), v.value]));
  return { ...extra, to: h.to, cc: h.cc, sender: h.from, subject: h.subject, text: decode(message?.payload), at: message?.internalDate ? new Date(Number(message.internalDate)).toISOString() : undefined, threadId: message?.threadId, id: message?.id };
}
const destinationDomains = input => orgDomains([...addresses(input.to), ...addresses(input.cc)]);
export async function gmailData(input, deps = {}) {
  const fetchImpl = deps.fetchImpl ?? gwsFetch;
  const getToken = deps.getToken ?? (await import('./lib/gmail-auth.mjs')).mintDwdToken;
  const isUnavailable = deps.isGmailUnavailable ?? isGmailUnavailable;
  const sentHistory = [], otherDrafts = [], threadMessages = [], failures = [], unavailable = [];
  const seen = new Set();
  let refreshThread;
  for (const account of new Set([...ACCOUNTS, ...(input.account ? [input.account] : [])])) {
    const unavail = isUnavailable(account);
    if (unavail) { unavailable.push(unavail); continue; }
    try {
      const token = await getToken({ user: account, scope: 'https://www.googleapis.com/auth/gmail.readonly', fetchImpl });
      const get = async suffix => {
        const r = await fetchImpl(`https://gmail.googleapis.com/gmail/v1/users/me/${suffix}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(25000) });
        if (!r.ok) throw Error(`Gmail HTTP ${r.status}`);
        return r.json();
      };
      const list = async (kind, q) => {
        let pageToken, rows = [];
        do { const data = await get(`${kind}?${new URLSearchParams({ q, maxResults:'100', ...(pageToken ? {pageToken} : {}) })}`); rows.push(...(data[kind] || [])); pageToken = data.nextPageToken; } while (pageToken);
        return rows;
      };
      const query = addresses(input.to).map(to => `to:${to}`).join(' ');
      for (const target of [`{${query}}`, ...[...destinationDomains(input)].map(domain => `to:${domain}`)]) {
        try {
          for (const { id } of await list('messages', `in:sent ${target} newer_than:14d`)) {
            if (seen.has(id)) continue;
            sentHistory.push(gmailRow(await get(`messages/${id}?format=full`), { account, side:'self' }));
            seen.add(id);
          }
        } catch { failures.push('sentHistory'); }
      }
      try {
        for (const row of await list('drafts', `{${query}}`)) {
          const draft = await get(`drafts/${row.id}?format=full`);
          otherDrafts.push(gmailRow(draft.message, { account, draftId:row.id }));
        }
      } catch { failures.push('otherDrafts'); }
      if (account === (input.account || ACCOUNTS[0])) {
        try {
          // 宛先全体の最新メールで代用せず、送る下書きのスレッドを読む。
          let threadId = input.threadId;
          if (!threadId && input.draftId) threadId = (await get(`drafts/${input.draftId}?format=full`)).message?.threadId;
          if (!threadId) throw Error('スレッド未指定');
          refreshThread=async()=>{
            const data = await get(`threads/${encodeURIComponent(threadId)}?format=full`);
            return (data.messages || []).filter(m=>!(m.labelIds || []).includes('DRAFT')).map(m=>{
              const row=gmailRow(m,{account});return {...row,side:addresses(row.sender).includes(account)?'self':'external'};
            });
          };
          threadMessages.push(...await refreshThread());
        } catch { failures.push('threadMessages'); }
      }
    } catch { failures.push('sentHistory','otherDrafts', ...(account === (input.account || ACCOUNTS[0]) ? ['threadMessages'] : [])); }
  }
  return { sentHistory, otherDrafts, threadMessages, failures, refreshThread, unavailable };
}

// 14日照合とは別の最終検索。キャッシュを使用せず、全送信アカウントを読む。
export async function readRecentSent(input, deps = {}) {
  const fetchImpl = deps.fetchImpl ?? gwsFetch;
  const getToken = deps.getToken ?? (await import('./lib/gmail-auth.mjs')).mintDwdToken;
  const isUnavailable = deps.isGmailUnavailable ?? isGmailUnavailable;
  const now = new Date(input.now ?? Date.now()).getTime();
  const rows = [], seen = new Set();
  for (const account of new Set([...ACCOUNTS, ...(input.account ? [input.account] : [])])) {
    if (isUnavailable(account)) continue;
    const token = await getToken({ user: account, scope: 'https://www.googleapis.com/auth/gmail.readonly', fetchImpl });
    const get = async suffix => {
      const res = await fetchImpl(`https://gmail.googleapis.com/gmail/v1/users/me/${suffix}`, { cache: 'no-store', headers: { Authorization: `Bearer ${token}`, 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(25000) });
      if (!res.ok) throw Error(`直前の送信済み確認 HTTP ${res.status}`);
      return res.json();
    };
    for (const to of new Set([...addresses(input.to), ...destinationDomains(input)])) {
      let pageToken;
      do {
        const query = new URLSearchParams({ q: `in:sent to:${to} after:${Math.floor((now - 600000) / 1000)}`, maxResults: '100', ...(pageToken ? { pageToken } : {}) });
        const data = await get(`messages?${query}`);
        for (const { id } of data.messages || []) {
          if (seen.has(id)) continue;
          rows.push(gmailRow(await get(`messages/${id}?format=full`), { account }));
          seen.add(id);
        }
        pageToken = data.nextPageToken;
      } while (pageToken);
    }
  }
  return rows;
}

// CSVの引用符内のカンマ・改行・二重引用符を保持する。
export function parseTaskCsv(csv) {
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i=0;i<csv.length;i++) {
    const c=csv[i];
    if (c === '"') {
      // schtasks /v は「実行するタスク」を約260字で切り、引用符を閉じずに出すことがある（RFC 4180 違反）。
      // 引用中の " は、直後が「,"」「,」+行末・行末・終端のときだけセルの終わりとして扱い、それ以外は本文の引用符にする。
      // これを守らないと、1行の切れた引用符が後続の全行をのみ込み、別タスクの説明文のパスを誤って読んで「取得不能」になる（2026-12-06 008）。
      if (quoted) {
        const n1 = csv[i+1], n2 = csv[i+2];
        if (n1 === '"' && !(n2 === ',' || n2 === '\r' || n2 === '\n' || n2 === undefined)) { cell+='"'; i++; }
        else if (n1 === undefined || n1 === '\r' || n1 === '\n' || (n1 === ',' && (n2 === '"' || n2 === '\r' || n2 === '\n' || n2 === undefined))) quoted=false;
        else if (n1 === '"') { cell+='"'; i++; }
        else cell+='"';
      } else quoted=true;
    }
    else if (!quoted && (c === ',' || c === '\n')) {row.push(cell.replace(/\r$/, ''));cell='';if(c==='\n'){rows.push(row);row=[];}}
    else cell+=c;
  }
  if(cell || row.length){row.push(cell);rows.push(row);}
  return rows;
}
export function decodeTaskOutput(value) {
  if(typeof value==='string')return value;
  const bytes=Buffer.from(value);
  if(bytes[0]===0xff && bytes[1]===0xfe)return bytes.subarray(2).toString('utf16le');
  try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{return new TextDecoder('shift_jis').decode(bytes);}
}
export function scanScheduled(input, { home, taskCsv, readFile = file => fs.readFileSync(file,'utf8'), cwd = root } = {}) {
  const found = [], seen = new Set(), failures = [];
  function scan(text, where, base, depth=0, failSink=failures) {
    if(seen.size > 20000) {failSink.push('scheduledSends');return;}
    const draftMatch = input.draftId && text.includes(input.draftId);
    const sendCommand = /gmail-draft(\.mjs)?[^\n]*--send|seisaku-mail(\.mjs)?[^\n]*\bsend\b|discord-dm|beeper[^\n]*send|sendMessage/i;
    if (draftMatch || ((depth === 0 || sendCommand.test(text)) && addresses(input.to).some(to => text.toLowerCase().includes(to)))) {
      found.push({ to:input.to, subject:input.subject, draftId:draftMatch ? input.draftId : undefined, where, status:'pending' });
    }
    const paths = [...text.matchAll(/(?:"([^"\r\n]+\.(?:md|txt|ps1))"|'([^'\r\n]+\.(?:md|txt|ps1))'|([^\s"'`<>|]+\.(?:md|txt|ps1)(?![\p{L}\p{N}_])))/giu)].map(m=>m[1]||m[2]||m[3]);
    for(let file of paths) {
      file=file.replace(/^~(?=[\\/])/,home).replace(/%USERPROFILE%/gi,home);
      file=path.resolve(base,file);
      if(seen.has(file))continue;seen.add(file);
      try{scan(readFile(file),file,path.dirname(file),depth+1,failSink);}catch{
        // The scheduler command itself is authoritative.  A missing file named by that
        // command makes its payload unreadable; a missing file merely mentioned inside
        // an already-read script cannot produce a send and is commonly stale prose.
        if(depth === 0)failSink.push('scheduledSends');
      }
    }
  }
  const rows=parseTaskCsv(taskCsv || '');
  const actionColumn=(rows[0] || []).findIndex(cell=>/^(Task To Run|実行するタスク)$/i.test(cell.trim()));
  const stateColumns=(rows[0] || []).map((cell,i)=>/^(Status|Scheduled Task State|ステータス|スケジュールされたタスクの状態)$/i.test(cell.trim())?i:-1).filter(i=>i>=0);
  const isDisabled=row=>stateColumns.some(i=>/^(無効|disabled)$/i.test(String(row[i]||'').trim()));
  const executable=/(?:^|[\\/"'\s])(?:claude|node)(?:\.exe)?(?:["'\s]|$)/i;
  const wrapper=/(?:powershell|pwsh)(?:\.exe)?(?:["'\s]|$)/i;
  for(const row of rows.slice(actionColumn>=0?1:0)) {
    const command = actionColumn>=0 ? row[actionColumn] : row.find(cell => executable.test(cell) || (wrapper.test(cell) && /\.ps1(?:["'\s]|$)/i.test(cell)));
    if(command && (executable.test(command) || (wrapper.test(command) && /\.ps1(?:["'\s]|$)/i.test(command)))) scan(command,row.join(' | '),cwd,0,isDisabled(row)?[]:failures);
  }
  return { rows:found, failures };
}
export async function collectSendConsistency(input, deps = {}) {
  const ai = aiRoom(input);
  const home = homeOf(deps), now = input.now ?? new Date().toISOString();
  const data = { ...input, now, degraded:[...(input.degraded || [])], sentHistory:[], scheduledSends:[], otherDrafts:[], threadMessages:[], calendarEvents:[], unverified:[...(input.unverified || [])], unsupported:[...(input.unsupported || [])], unavailable:[...(input.unavailable || [])] };
  const missing = key => data.unverified.push(key);
  let refreshThread=deps.refreshThread;
  if(!addresses(input.to).length) missing('to');
  const acquire = async (key, fn) => { try { data[key] = await fn(); } catch { missing(key); } };
  let finish = sendStage('history');
  try { data.sentHistory.push(...readSentRegistry(home)); } catch { missing('sentHistory'); }
  data.subjectHash = subjectHash(input.subject);
  if (deps.gmailData || input.channel === 'gmail') {
    try { const g = await (deps.gmailData ?? gmailData)(input,deps); data.sentHistory.push(...g.sentHistory);data.otherDrafts.push(...g.otherDrafts);data.threadMessages=g.threadMessages;data.unverified.push(...g.failures);if(g.unavailable)data.unavailable.push(...g.unavailable);refreshThread ??= g.refreshThread; } catch { ['sentHistory','otherDrafts','threadMessages'].forEach(missing); }
  } else if (ai && deps.fetchHistory === null) {
    missing('threadMessages');
    missing('sentHistory');
  } else if (deps.fetchHistory === null && CHANNEL_ITEM_SUPPORT[input.channel]?.threadMessages === 'optional') {
    // readerを持たない接続経路を明示的に表す。通信失敗からここへフォールバックしない。
    data.unsupported.push('threadMessages', 'draftReadAt');
  } else {
    try {
      const reader=deps.fetchHistory ?? (await import('./send-context-check.mjs')).fetchHistory;
      const history = await reader(input.channel, input.threadId || String(input.to), { home, fetchImpl:deps.fetchImpl });
      refreshThread ??= async()=> (await reader(input.channel,history.target,{home,fetchImpl:deps.fetchImpl})).messages;
      data.threadMessages=history.messages;
      data.sentHistory.push(...history.messages.filter(m=>m.side==='self').map(m=>({...m,to:input.to})));
    } catch { missing('threadMessages');missing('sentHistory'); }
  }
  finish();
  finish = sendStage('tasks');
  // Windows のタスク一覧は将来の予約のみ。送信済みの履歴・台帳とキューは引き続き読む。
  if (ai) data.unavailable.push({field:'windowsTasks', reason:'Windows定期タスク一覧は対象外（AI あて）'});
  else try {
    let taskOutput = deps.taskCsv;
    if (taskOutput === undefined && (deps.platform ?? process.platform) !== 'win32') {
      data.unsupported.push('scheduledSends');
      taskOutput = '';
    } else if (taskOutput === undefined) {
      taskOutput = taskList(home, deps);
    }
    const csv = decodeTaskOutput(taskOutput);
    const scheduled=scanScheduled(input,{home,taskCsv:csv,...deps});data.scheduledSends.push(...scheduled.rows);data.unverified.push(...scheduled.failures);
  } catch (error) {
    // タスク機能なし・一覧取得の時間切れは警告。reply-queue・followup台帳・送信済み履歴の重複照合は残る。
    if (error?.code === 'ENOENT') data.unsupported.push('scheduledSends');
    else if (error?.schtasksTimeout) data.degraded.push('scheduledSends'); else missing('scheduledSends');
  }
  finish();
  finish = sendStage('ledger');
  try {
    const store = deps.followupStore ?? localLedger(path.join(home,'.claude','followup-ledger','ledger.json'), data);
    const localRows=store.items || store.rows || [];
    let remoteRows=[];
    try {
      const sleep = deps.wait ?? wait;
      if(deps.followupRows) remoteRows=await readLedgerWithRetry(() => deps.followupRows(), sleep);
      else {
        const {createSheetsClient}=deps.createSheetsClient?{createSheetsClient:deps.createSheetsClient}:await import('./lib/sheets-dwd.mjs');
        const {valuesToRow}=await import('./lib/followup-schema.mjs');
        const cfg=jsonFile(path.join(root,'config','followup-ledger.json'));
        // Discord REST 用 fetch を Google Workspace クライアントへ混入させない。
        const sheets=createSheetsClient({fetchImpl:deps.sheetsFetchImpl,getToken:deps.sheetsToken,maxRetries:0,max429Retries:0});
        const values = await readLedgerWithRetry(() => sheets.get(cfg.spreadsheetId,"'ledger'!A2:AE"), sleep);
        remoteRows=values.map(valuesToRow);
      }
    }catch{missing('followupLedger');}
    for(const row of [...localRows,...remoteRows]) {
      if(row.lastSentAt) data.sentHistory.push({...row,at:row.lastSentAt,text:row.nudgeText || row.task,where:`followup:${row.id}`});
      if(!['完了','sent','done','送信済み'].includes(row.status)) data.scheduledSends.push({...row,subject:row.subject || row.task,where:`followup:${row.id}`});
    }
  } catch { missing('followupLedger'); }
  finish();
  finish = sendStage('queue');
  try {
    let queue=deps.sendQueue;
    if (queue === undefined) {
      const readQueue = deps.readJsonFile ?? jsonFile;
      try { queue=readQueue(path.join(home,'.claude','reply-queue','queue.json'),{items:{}}); }
      catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        await (deps.wait ?? wait)(500);
        queue=readQueue(path.join(home,'.claude','reply-queue','queue.json'),{items:{}});
      }
    }
    for(const row of Object.values(queue.items || {})) if(!['sent','done','rejected','expired'].includes(row.state) && row.id !== input.draftId) {
      data.scheduledSends.push({to:row.to || row.thread,subject:row.subject,draftId:row.draftId || row.id,text:row.draft?.text,where:`reply-queue:${row.id}`,status:row.state});
    }
  }catch{missing('scheduledSends');}
  finish();
  finish = sendStage('fleet');
  const fleetFile = path.join(home,'.claude','send-consistency-fleet.json');
  const reasons = [];
  if (!deps.fleetSnapshot) {
    try { await (deps.collectFleet ?? collectFleet)({ ...deps, home, now:input.now ?? new Date().toISOString(), preserveCache:true, skipLocalQueue:true }); }
    catch (error) {
      if (error.code !== 'ENOENT' || fs.existsSync(fleetFile)) reasons.push('他PCの収集失敗（' + (error.code || 'collect') + '）');
    }
  }
  try {
    const fleet = deps.fleetSnapshot ?? jsonFile(fleetFile);
    const pcMap = deps.pcMap ?? jsonFile(path.join(root,'fleet-pc-map.json'));
    const absent = Object.keys(pcMap).filter(k => !k.startsWith('_') && !fleet.labels.includes(k));
    const unchecked = [...new Set([...absent, ...(fleet.missing || []), ...(fleet.stale || [])])];
    if (unchecked.length) reasons.push('未照合PC: ' + unchecked.join(', '));
    const age = new Date(input.now ?? Date.now()) - Date.parse(fleet.checkedAt);
    if (!(age >= 0 && age <= 30*60000)) reasons.push('他PCの収集時刻が30分以内ではありません');
    else for (const key of ['sentHistory','scheduledSends','otherDrafts']) {
      if (!Array.isArray(fleet[key])) throw Error('欠落');
      data[key].push(...fleet[key]);
    }
  } catch (error) {
    if (error.code !== 'ENOENT') missing('otherPcState');
    else if (CHANNEL_ITEM_SUPPORT[input.channel]?.otherPcState === 'unsupported') data.unsupported.push('otherPcState');
    else reasons.push('他PCの送信状況スナップショット（~/.claude/send-consistency-fleet.json）が未生成のため他PCとの重複は未照合（警告のみ・送信は止めない）。生成: node tools/send-consistency-fleet.mjs collect');
  }
  if (reasons.length) data.unavailable.push({ field:'otherPcState', reason:reasons.join('。') });
  finish();
  finish = sendStage('directives');
  await acquire('directives',async()=>deps.directives ?? jsonFile(path.join(root,'config','send-directives.json')));
  finish();
  finish = sendStage('calendar');
  if (ai) data.unavailable.push({field:'calendarEvents', reason:'カレンダーは対象外（AI あて）'});
  else await acquire('calendarEvents',async()=> {
    if (deps.calendarEvents) return deps.calendarEvents(input);
    const {listCalendarEvents}=deps.listCalendarEvents?{listCalendarEvents:deps.listCalendarEvents}:await import('./calendar-events-list.mjs');
    const result=await listCalendarEvents({from:new Date(new Date(now).getTime()-86400000).toISOString().slice(0,10),to:new Date(new Date(now).getTime()+366*86400000).toISOString().slice(0,10),fetchImpl:deps.calendarFetchImpl,getToken:deps.calendarToken});
    return result.map(e=>({...e,subject:e.summary}));
  });
  finish();
  finish = sendStage('history-refresh');
  // カレンダー・台帳の取得待ち中に届いた新着も、返す直前に再取得する。
  if(refreshThread)await acquire('threadMessages',refreshThread);
  finish();
  data.sentHistory.push(...data.threadMessages.filter(m=>m.side==='self').map(m=>({...m,to:m.to || input.to})));
  data.requiredCc=addresses(input.requiredCc);
  try {
    if(input.channel==='gmail') for (const file of ['booth-sales-cc.json','invoice-cc.json']) {
      const rule=jsonFile(path.join(root,'config',file));
      if((rule.keywords || rule.subjectKeywords || []).some(k=>`${input.subject}\n${input.text}`.toLowerCase().includes(k.toLowerCase()))) data.requiredCc.push(...addresses(rule.cc));
    }
    data.requiredCc.push(...data.threadMessages.flatMap(m=>addresses(m.cc)).filter(a=>!ACCOUNTS.includes(a)));
  } catch { missing('requiredCc'); }
  data.knownNames=input.knownNames ?? [...new Set(data.threadMessages
    .filter(m=>m.side!=='self' && addresses(m.sender).some(a=>addresses(input.to).includes(a)))
    .flatMap(m=>{
      const display=String(m.sender).split('<')[0].replace(/"/g,'').trim();
      const bodyNames=[...String(m.text ?? m.body ?? '').matchAll(/(?:^|[\s、。〒])([一-龠々]{1,4})[ 　]+([一-龠々]{1,4})(?=$|[\s、。様])/gmu)].map(match=>`${match[1]} ${match[2]}`);
      return [display,...bodyNames];
    })
    .filter(n=>n&&!n.includes('@')))];
  const marker=readContextMarker(input.text,home);
  // send-context-check に宣言された意図的な変更は、過去の自社送信との「矛盾」扱いにしない（2026-12-03 金さん判断）。
  data.intendedChanges=input.intendedChanges ?? (marker?.channel===input.channel && String(marker.target)===String(input.threadId || input.to) ? marker.intendedChanges : undefined);
  data.draftReadAt=input.draftReadAt ?? (marker?.channel===input.channel && String(marker.target)===String(input.threadId || input.to) ? marker.checkedAt : undefined);
  if(!data.unsupported.includes('draftReadAt') && (!Number.isFinite(Date.parse(data.draftReadAt)) || Date.parse(data.draftReadAt)>new Date(now).getTime())) missing('draftReadAt');
  if (CHANNEL_ITEM_SUPPORT[input.channel]?.otherDrafts === 'unsupported') data.unsupported.push('otherDrafts');
  data.unsupported=[...new Set(data.unsupported)];
  data.unverified=[...new Set(data.unverified)];
  data.unavailable=[...new Map(data.unavailable.map(u=>[u.account||u.field,u])).values()];
  if(input.now===undefined)data.now=new Date().toISOString();
  return data;
}
export async function assertSendConsistency(input, deps = {}) {
  const record = (ok, reasons) => track({ ...input, repairOf:deps.repairOf, home:holdHomeOf(deps), check:'send-consistency-check',
    caseId:input.draftId || input.threadId, reasons }, ok, deps.stderr);
  try {
    const result = await evaluateConsistency(input, deps);
    record(true);
    return result;
  } catch (error) {
    if (error.code === 'SEND_CONSISTENCY_BLOCKED') record(false, error.findings.filter(f => f.severity !== 'warning'));
    throw error;
  }
}
async function evaluateConsistency(input, deps) {
  const ai = aiRoom(input);
  if (ai && redactAll(input.text) !== String(input.text ?? '')) {
    const message = '送信前の整合性チェック: 停止（AI宛て・秘密情報の疑い）';
    throw Object.assign(Error(message), {code:'SEND_CONSISTENCY_BLOCKED', exitCode:2, findings:[{code:'SECRET_DETECTED',message}]});
  }
  const data=await (deps.collect ?? collectSendConsistency)(input,deps);
  if (input.channel === 'gmail') {
    try { data.recentSent = await (deps.readRecentSent ?? readRecentSent)({ ...input, now: input.now ?? new Date().toISOString() }, deps); }
    catch { data.unverified = [...(data.unverified || []), 'recentSent']; }
  }
  // 全チャネルで、収集中に別プロセスが送信した分まで直前に再読込する。
  try { data.recentSent = [...(data.recentSent || []), ...readSentRegistry(homeOf(deps))]; }
  catch { data.unverified = [...(data.unverified || []), 'recentSent']; }
  if (input.now === undefined) data.now = new Date().toISOString();
  const result=checkSendConsistency(data, ai ? { ...deps.opts, aiBodyHash:bodyHash(input.text ?? '') } : deps.opts);
  if (ai) {
    for (const finding of result.findings) {
      if (finding.code === 'CONTRADICTS_PAST') finding.severity = 'warning';
    }
    result.ok = result.findings.every(f => f.severity === 'warning');
    const count = result.findings.filter(f => f.severity === 'warning').length;
    (deps.warn ?? console.error)(`送信前の整合性チェック: ${result.ok ? '合格' : '停止'}（AI宛て・注意 ${count} 件）`);
  }
  const blocking = result.findings.filter(f => f.severity !== 'warning');
  const reason = typeof input.ackConsistency === 'string' ? input.ackConsistency.trim() : '';
  if (input.channel === 'gmail' && reason && blocking.length && blocking.every(f => f.code === 'UNVERIFIED_otherPcState')) {
    const record = { t:new Date().toISOString(), draftId:input.draftId, user:input.account, reason, findings:result.findings, source:'send-consistency-check' };
    const file = path.join(homeOf(deps), '.claude', 'state', 'mail-consistency', 'ack-ledger.jsonl');
    (deps.appendLedger ?? ((p,s) => { fs.mkdirSync(path.dirname(p), {recursive:true}); fs.appendFileSync(p,s,'utf8'); }))(file, JSON.stringify(record)+'\n');
    for (const finding of blocking) finding.severity = 'warning';
    result.ok = true;
  }
  const warnings = result.findings.filter(f => f.code.startsWith('UNSUPPORTED_') || f.code.startsWith('UNAVAILABLE_'));
  if (warnings.length) {
    const file = path.join(homeOf(deps), '.claude', 'send-consistency', 'unsupported.jsonl');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    for (const finding of warnings) {
      fs.appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), channel: input.channel, to: input.to, ...finding }) + '\n', 'utf8');
      (deps.warn ?? console.error)(finding.message);
    }
  }
  if(!result.ok) throw Object.assign(new Error(formatConsistencyFindings(result.findings)),{code:'SEND_CONSISTENCY_BLOCKED',exitCode:result.findings.some(f=>f.code.startsWith('UNVERIFIED_')&&f.severity!=='warning')?3:2,findings:result.findings});
  return { ...result, input:data };
}
export async function afterSendCleanup(input, deps = {}) {
  if(!input.sentMessageId) throw Error('送信成功IDが無いため後始末できません');
  const home=homeOf(deps), at=input.sentAt || new Date().toISOString();
  const record={...(input.readbackPending ? {readbackPending:true} : {}),...(input.holdId ? {holdId:input.holdId} : {}),
    channel:input.channel,to:input.to,subjectHash:subjectHash(input.subject),draftId:input.draftId,account:input.account,at,messageId:input.sentMessageId,status:'sent',...(typeof input.text === 'string' ? {bodyHash:bodyHash(input.text)} : {}),...(input.dedupeKey ? { dedupeKey: input.dedupeKey } : {})};
  const result={ok:true,registry:true,draft:'対象なし',scheduledSends:[],followupLedger:'sent-registryで再送抑止'};
  try {
    const file=registryPath(home);fs.mkdirSync(path.dirname(file),{recursive:true});fs.appendFileSync(file,JSON.stringify(record)+'\n','utf8');
    if(!readSentRegistry(home).some(r=>r.messageId===record.messageId && r.at===at))throw Error('送信済み記録の読み戻し失敗');
  }catch(error){result.ok=false;result.registry=false;result.error=error.message;(deps.stdout ?? console.log)(JSON.stringify({afterSendCleanup:result}));return result;}
  try { reconcileSent({...record,text:input.text},holdHomeOf(deps)); } catch (e) { console.error('止め置き照合失敗: ' + (e.code || e.name)); }
  // 成功済み送信はカード台帳の破損・書込失敗に関係なく先に永続化する。
  try {
    const marked = markCardSent(input, { home, by: input.account || input.channel || 'AI', at });
    if (marked.length) result.cardNotice = CARD_NOTICE;
  } catch (error) {
    result.ok = false; result.cardError = error.message; result.cardNotice = CARD_NOTICE;
  }
  if(input.channel==='gmail' && input.draftId) {
    try {
      if(!deps.getDraft || !deps.deleteDraft) throw Error('下書き読み戻し依存がありません');
      let r=await deps.getDraft(input.draftId);
      if(r.status!==404){if(!r.ok)throw Error(`下書き確認 HTTP ${r.status}`);const removed=await deps.deleteDraft(input.draftId);if(!removed.ok && removed.status!==404)throw Error('下書き削除失敗');r=await deps.getDraft(input.draftId);}
      if(r.status!==404)throw Error('元の下書きが残っています');result.draft='削除済み・404読み戻し';
    }catch(error){result.ok=false;result.draft=error.message;}
  }
  // 手順本文を編集せず、同じdraftIdの予定は共通入口の台帳照合で止める。
  result.scheduledSends=(input.scheduledSends || []).filter(r=>input.draftId && r.draftId===input.draftId).map(r=>({where:r.where || r.path,status:'送信済み',via:'sent-registry'}));
  try {
    const ledgerFile=path.join(home,'.claude','followup-ledger','ledger.json');
    const store=ledgerForCleanup(ledgerFile, deps.checkedInput, input.draftId);let changed=false;
    for(const row of store.items || store.rows || []) if(input.draftId && (row.draftId || row.id)===input.draftId) {row.lastSentAt=at;row.lastSentId=input.sentMessageId;row.sendStatus='送信済み';changed=true;}
    if(changed){fs.writeFileSync(ledgerFile,JSON.stringify(store,null,2)+'\n','utf8');const back=jsonFile(ledgerFile);if(!(back.items||back.rows||[]).filter(r=>(r.draftId||r.id)===input.draftId).every(r=>r.lastSentId===input.sentMessageId))throw Error('台帳読み戻し不一致');result.followupLedger='送信済み・読み戻し済み';}
  }catch(error){result.ok=false;result.followupLedger=error.message;}
  try { await (deps.publishFleet ?? publishFleet)({ ...deps, home }); }
  catch (error) { (deps.stdout ?? console.log)('警告: 送信状況の公開失敗 ' + String(error.message).replace(/[\r\n]+/g,' ')); }
  (deps.stdout ?? console.log)(JSON.stringify({afterSendCleanup:result}));
  return result;
}
export async function main(argv=process.argv.slice(2),deps={}) {
  const args={};const out=deps.stdout ?? console.log;
  const notes = [];
  try {
    for(let i=0;i<argv.length;i++){const key=argv[i];if(key==='--json'){args.json=true;continue;}if(!['--channel','--to','--cc','--subject','--body-file','--draft-id','--draft-read-at','--dedupe-key','--hold-id'].includes(key)||!argv[i+1]||argv[i+1].startsWith('--'))throw Error('引数が不正');args[key.slice(2)]=argv[++i];}
    if(!['gmail','discord','line','beeper'].includes(args.channel)||!args.to||!args['body-file'])throw Error('--channel --to --body-file が必要');
    const input={channel:args.channel,to:args.to,cc:args.cc,subject:args.subject,text:fs.readFileSync(args['body-file'],'utf8'),draftId:args['draft-id'],draftReadAt:args['draft-read-at'],dedupeKey:args['dedupe-key'],holdId:args['hold-id']};
    const result=await assertSendConsistency(input,{...deps,stderr:line=>notes.push(line)});out(args.json?JSON.stringify({ok:true,findings:result.findings}):'送信前の整合性チェック: 合格');return 0;
  }catch(error){out(args.json?JSON.stringify({ok:false,findings:error.findings || [],message:error.message}):error.message);return error.exitCode || 3;}
  finally { for (const note of notes) (deps.stderr ?? console.error)(note); }
}
if(isEntry(import.meta.url))process.exitCode=await main();
