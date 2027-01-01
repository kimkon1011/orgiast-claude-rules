#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { listChats, listMessages } from './beeper-api.mjs';
import { isEntry } from './is-entry.mjs';
import { main as heartbeat } from './watch-core-heartbeat.mjs';
import { readJson, writeAtomic } from './lib/watch-files.mjs';
import { appendOrder, knownIds } from './order-append.mjs';
import { extractObservation, reduceCases, planActions, renderBundle } from './lib/same-route-watch.mjs';
import { jst, plainText } from './lib/purchase-watch.mjs';

const config = readJson(new URL('../config/same-route-watch.json', import.meta.url));

function acquire(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const token = randomUUID();
  for (let i = 0; i < 2; i++) {
    try {
      fs.writeFileSync(file, token, { flag: 'wx' });
      return () => {
        if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === token) fs.unlinkSync(file);
      };
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      if (Date.now() - fs.statSync(file).mtimeMs < 600000) return null;
      fs.unlinkSync(file);
    }
  }
}

function deadline(end, externalSignal) {
  const remaining = () => end - Date.now();
  const controller = new AbortController();
  const signal = externalSignal ? AbortSignal.any([controller.signal, externalSignal]) : controller.signal;
  const timer = setTimeout(() => controller.abort(), remaining());
  async function bounded(fn) {
    if (remaining() <= 0) controller.abort();
    signal.throwIfAborted();
    let abort;
    const timeout = new Promise((_,reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener('abort',abort,{once:true});
    });
    try { return await Promise.race([fn(),timeout]); }
    finally { signal.removeEventListener('abort',abort); }
  }
  return { remaining, signal, bounded, clear: () => clearTimeout(timer) };
}

// Beeper may retry several hosts. Keep every attempt inside the same deadline.
function requestOptions(signal, remaining) {
  return { signal, timeoutMs: Math.max(1, remaining()),
    fetchImpl: (url, init) => fetch(url, { ...init, signal: AbortSignal.any([signal,init.signal]) }) };
}

async function history(chat, since, now, list, signal, remaining) {
  const messages = new Map(), seen = new Set();
  let cursor;
  for (;;) {
    signal.throwIfAborted();
    if (remaining() <= 0) throw new Error('取得時間超過');
    const page = await list(chat.chatID, { limit: 100, ...(cursor && { cursor, direction: 'before' }) },
      requestOptions(signal, remaining));
    if (!Array.isArray(page.items)) throw new Error('発言一覧が不正');
    let oldest;
    for (const raw of page.items) {
      const ts = new Date(raw.ts ?? raw.timestamp).toISOString();
      if (raw.id == null) throw new Error('発言IDなし');
      if (!oldest || ts < oldest.ts) oldest = { ts, sortKey: raw.sortKey };
      if (Date.parse(ts) < since || Date.parse(ts) > +now) continue;
      const fromKim = raw.fromKim ?? raw.isSender === true;
      const sender = raw.senderName ?? raw.sender?.name ?? raw.sender?.displayName ??
        (typeof raw.sender === 'string' ? raw.sender : '');
      messages.set(String(raw.id), { chatID: chat.chatID, chatName: chat.name, id: String(raw.id), ts,
        fromKim, sender, ...(chat.aiSenderNames && { ai: !fromKim }), text: raw.text ?? '' });
    }
    if (!page.hasMore || (oldest && Date.parse(oldest.ts) < since)) break;
    cursor = page.oldestCursor || oldest?.sortKey;
    if (!cursor || seen.has(cursor) || !oldest) throw new Error('ページ送り失敗');
    seen.add(cursor);
  }
  return [...messages.values()];
}


export function markdown(input, year, source) {
  const rows = [];
  let paragraph = [];
  function flush() {
    const text = paragraph.join(' ').trim();
    paragraph = [];
    const match = text.match(/(?:(\d{4})-|(?=\d{1,2}\/))(\d{1,2})[-/](\d{1,2})\s+(\d{1,2}):(\d{2})/);
    if (!match) return;
    const [,y = year,m,d,h,min] = match;
    const pad = s => s.padStart(2,'0');
    const at = `${y}-${pad(m)}-${pad(d)}T${pad(h)}:${min}:00+09:00`;
    const cells = text.split('|').map(s => s.trim());
    const row = text.startsWith('|') && /^\d+$/.test(cells[1]);
    rows.push({text,at,source,sender:row ? cells[3] ?? '' : '',ref:row ? `${source}#${cells[1]}` : undefined});
  }
  for (const line of input.split(/\r?\n/)) {
    if (!line.trim() || /^\s*\|/.test(line)) flush();
    if (line.trim()) paragraph.push(line);
    if (/^\s*\|/.test(line)) flush();
  }
  flush();
  return rows;
}

async function beeper(now, state, deps, limit) {
  const { discoverChats } = await import('./ai-ask-interceptor.mjs');
  const { signal, remaining, bounded } = limit;
  const { chats,status } = await discoverChats(config,{
    listChats:q => bounded(() => (deps.listChats ?? listChats)(q,requestOptions(signal,remaining)))
  },now);
  if (status === '失敗') throw Error('自動発見失敗');
  const rows = [];
  state.cursors ??= {};
  let i = 0;
  async function worker() {
    while (i < chats.length) {
      const chat = chats[i++];
      const since = state.cursors[chat.chatID] ?? +now - config.discover.activeWithinHours*3600000;
      const messages = await bounded(() => history(chat,since,now,deps.listMessages ?? listMessages,signal,remaining));
      for (const m of messages) {
        if (m.fromKim) continue;
        const sender = config.aiNames.some(n => m.sender.includes(n)) ? m.sender : chat.name;
        rows.push({at:m.ts,text:plainText(m.text),sender,source:'Beeper',ref:`${m.chatID}/${m.id}`});
      }
      state.cursors[chat.chatID] = +now;
    }
  }
  await Promise.all(Array.from({length:Math.min(6,chats.length)},worker));
  return rows;
}

async function publish(actions,out,home) {
  for (const a of actions) {
    if (a.type === 'order-fuwa') writeAtomic(path.join(out,a.file),a.body);
    else if (a.type === 'order-pc') {
      const file = path.join(out,`order-${a.pc}.md`);
      const id = a.body.match(/指示ID: (\S+)/)[1];
      if (fs.existsSync(file) && knownIds(fs.readFileSync(file,'utf8')).includes(id)) continue;
      const { problems } = appendOrder(file,a.body);
      if (problems.length) throw Error(problems.join(' / '));
    } else {
      const { addItem } = await import('./kim-inbox.mjs');
      await addItem(home,{kind:'info',source:'same-route-watch',key:a.key,text:a.line},{localOnly:true,drain:false});
    }
  }
}

export async function run(options = {}, deps = {}) {
  const home = os.homedir();
  const out = options.out ?? path.join(home,'gb-reports');
  const file = options.state ?? path.join(home,'.claude','same-route-watch','state.json');
  const dry = options['dry-run'] || options.dryRun;
  const now = new Date(options.now ?? Date.now());
  const log = deps.log ?? console.log;
  const release = dry ? () => {} : acquire(file+'.lock');
  if (!release) { log('同じ経路の見張りは実行中'); return 0; }
  const limit = deadline(Date.now() + (deps.timeoutMs ?? 60000));
  let core = 'skipped', note = '監視処理失敗';
  try {
    const state = readJson(file,{});
    let rows;
    if (options.replay) rows = fs.readFileSync(options.replay,'utf8').split(/\r?\n/).filter(s => s.trim()).map(s => JSON.parse(s));
    else if (options.file) rows = markdown(fs.readFileSync(options.file,'utf8'),options.year ?? jst(now).slice(0,4),path.basename(options.file));
    else {
      try { rows = await beeper(now,state,deps,limit); }
      catch {
        note = 'Beeper未取得';
        log(JSON.stringify({summary:note,core}));
        return 0;
      }
    }
    const observations = rows.filter(r => Date.parse(r.at) <= +now).map(r => extractObservation(r,config)).filter(Boolean);
    const cases = reduceCases(observations,config,state);
    // 再現時だけ解除前の段も表示する。本番で過去の指示を出さない。
    const timeline = dry && options.replay ? cases.map(c => ({...c,status:'open'})) : cases;
    const actions = planActions(timeline,state,now,config).sort((a,b) => a.at.localeCompare(b.at));
    if (!dry) {
      writeAtomic(path.join(out,'latest-same-route-watch-000.md'),renderBundle(cases,now));
      await publish(actions,out,home);
      state.cases = cases;
      writeAtomic(file,state);
    }
    core = 'ran';
    note = rows.length ? '' : 'input0';
    const summary = cases.map(({targetKey,route,status,level,reason,observations}) =>
      ({targetKey,route,status,level,reason,count:observations.length}));
    log(JSON.stringify({input:rows.length,core,note,cases:summary,actions}));
    return 0;
  } finally {
    limit.clear();
    try {
      if (!dry) heartbeat(['record','--job','same-route-watch','--pc','000','--interval-min','15','--core',core,
        ...(note ? ['--reason',note] : [])],{dir:path.join(out,'watch-heartbeat'),now,log:()=>{}});
    } finally { release(); }
  }
}

if (isEntry(import.meta.url)) {
  const { values } = parseArgs({options:{
    'dry-run':{type:'boolean'}, replay:{type:'string'}, file:{type:'string'}, year:{type:'string'},
    out:{type:'string'}, state:{type:'string'}, now:{type:'string'}
  }});
  process.exitCode = await run(values);
}
