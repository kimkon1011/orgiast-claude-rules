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
import { candidateMessage, createReducer, recordNotification, reduceCases, evaluateCase, planNotifications, renderBundle, jst } from './lib/purchase-watch.mjs';

const defaults = readJson(new URL('../config/purchase-watch.json', import.meta.url));
const day = 86400000;
const bundleName = at => 'purchase-watch-' + jst(at).replace(/[-:]/g, '').replace(' ', '-') + '.md';
const keyOf = m => JSON.stringify([m.chatID, m.id]);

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

async function publishDrive({ name, text, folderId, signal }, deps) {
  const { getDriveToken, driveApi } = deps.drive ?? await import('./lib/drive-auth.mjs');
  const { GWS_USER } = await import('./lib/gws-proxy.mjs');
  const token = await getDriveToken({ impersonate: GWS_USER, signal });
  const boundary = randomUUID();
  const meta = JSON.stringify({ name, parents: [folderId], mimeType: 'text/markdown' });
  const body = [`--${boundary}`, 'Content-Type: application/json; charset=UTF-8', '', meta,
    `--${boundary}`, 'Content-Type: text/markdown; charset=UTF-8', '', text, `--${boundary}--`, ''].join('\r\n');
  const response = await driveApi(token, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true', {
    method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body, signal });
  const { id } = await response.json();
  if (!id) throw new Error('作成IDなし');
  const check = await driveApi(token, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`, { signal });
  if (await check.text() !== text) throw new Error('本文不一致');
}

function localSettings(file) {
  const raw = readJson(file);
  if (Array.isArray(raw)) return {chats:raw};
  return Object.fromEntries(['chats','projects','otherProjects','driveOutboxFolderId','discover','promiseHours','genericStop']
    .filter(k => raw?.[k] !== undefined).map(k => [k,raw[k]]));
}

export async function run(options = {}, deps = {}) {
  const started = Date.now();
  const home = options.home ?? os.homedir();
  const reports = options.reports ?? path.join(home, 'gb-reports');
  const dry = options.dryRun || options['dry-run'];
  // Use the existing owner directory for the salutation, never store it in state.
  const owner = readJson(new URL('../fleet-pc-map.json', import.meta.url), {})['kim-PC']?.person;
  const requesterLabel = owner && /^\p{Script=Han}/u.test(owner) ? Array.from(owner)[0] + 'さん' : '依頼者';
  const now = new Date(typeof deps.now === 'function' ? deps.now() : deps.now ?? Date.now());
  const at = now.toISOString();
  const log = deps.log ?? console.log;
  const dir = path.join(reports, 'purchase-watch');
  const file = path.join(dir, 'state.json');
  const release = dry ? () => {} : acquire(path.join(dir, 'run.lock'));
  if (!release) { log('購入監視は実行中'); return 0; }
  const budget = Math.min(60000, deps.timeoutMs ?? 60000);
  const end = started + budget;
  const runLimit = deadline(end);
  const { remaining, bounded, signal } = runLimit;
  let count = 0, total = 0, checked = 0, ran = false;
  const failures = [], notes = [], summary = [];
  try {
    const local = localSettings(path.join(home, '.claude', 'purchase-watch-chats.json'));
    const config = { ...defaults, requesterLabel, ...local, ...deps.config };
    const missing = !dry && !deps.publish && !config.driveOutboxFolderId?.trim();
    if (missing) notes.push('共有フォルダへの通知: 未設定');
    const fixed = config.chats ?? [];
    if (!Array.isArray(fixed) || fixed.some(c => !c?.chatID || !c.name)) {
      failures.push('purchase-watch-chats.json が無いか、対象チャットの設定が不正です');
      return 2;
    }
    const { discoverChats } = await import('./ai-ask-interceptor.mjs');
    // Leave time for fixed chats even when discovery hangs.
    const discovery = deadline(Date.now() + Math.floor(remaining()/3), deps.discoverySignal);
    const { chats, discovered, status } = await discoverChats({ ...config, chats: fixed }, {
      listChats: query => discovery.bounded(() => (deps.listChats ?? listChats)(query,
        requestOptions(discovery.signal, discovery.remaining)))
    }, now).finally(discovery.clear);
    if (status === '失敗') notes.push(`チャットの自動発見: 失敗（固定${fixed.length}本だけ確認）`);
    else summary.push(`自動発見${discovered.length}本`);
    total = chats.length;
    if (!total) {
      failures.push('purchase-watch-chats.json と自動発見に対象チャットがありません');
      return status === '失敗' ? 1 : 2;
    }
    const state = readJson(file, { cursors: {}, sent: {}, messages: [] });
    state.cursors ??= {};
    state.sent ??= {};
    state.messages ??= [];
    const list = deps.listMessages ?? deps.fetch ?? listMessages;
    // Reserve the end of the run for reducing completed histories and persisting cursors.
    const fetching = deadline(end - Math.min(2000, Math.floor(budget/10)), deps.fetchSignal);
    const results = Array(total).fill({status:'rejected'});
    let next = 0;
    async function worker() {
      while (next < total && fetching.remaining() > 0 && !fetching.signal.aborted) {
        const i = next++, chat = chats[i];
        const cursor = state.cursors[chat.chatID];
        try {
          const value = await fetching.bounded(() => history(chat, cursor ? Date.parse(cursor) : +now - 14 * day,
            now, list, fetching.signal, fetching.remaining));
          if (fetching.remaining() > 0) results[i] = {status:'fulfilled',value};
        } catch { /* Keep the previous cursor for failed or incomplete histories. */ }
      }
    }
    await Promise.all(Array.from({length:Math.min(6,total)},worker));
    fetching.clear();
    if (next < total || fetching.signal.aborted || fetching.remaining() <= 0) notes.push('チャット取得時間超過');
    const messages = new Map(state.messages.map(m => [keyOf(m), m]));
    for (const [i, result] of results.entries()) {
      const chat = chats[i];
      if (result.status === 'rejected') { failures.push(chat.name); continue; }
      checked++;
      state.cursors[chat.chatID] = at;
      for (const m of result.value) {
        count++;
        m.ai ??= !m.fromKim && config.aiNames.some(n => m.sender === n || m.chatName?.includes(n));
        const candidate = candidateMessage(m, config);
        if (candidate) messages.set(keyOf(m),candidate);
      }
    }
    if (!checked) {
      const known = reduceCases(state.messages, config, state.base).filter(c => c.status === 'open');
      summary.push('未完了の購入は今回確認できません', ...known.map(c => `- 前回まで未完了 ${c.project ?? ''} ${c.item}`));
      return 1;
    }
    const cutoff = +now - 21 * day;
    const sorted = [...messages.values()].sort((a,b) => a.ts.localeCompare(b.ts));
    state.base = reduceCases(sorted.filter(m => Date.parse(m.ts) < cutoff), config, state.base)
      .filter(c => c.status === 'open');
    state.messages = sorted.filter(m => Date.parse(m.ts) >= cutoff);
    const cases = reduceCases(state.messages, config, state.base);
    const open = cases.filter(c => c.status === 'open');
    const active = [], old = [];
    const describe = c => `- ${c.project ?? '案件未指定'} ${c.item}（最終更新 ${jst(c.lastAt)}）`;
    for (const c of open) {
      if (!state.initialized && +now - Date.parse(c.lastAt) > 3 * day) {
        (state.initialOld ??= {})[c.id] = c.lastAt;
        // Record all current conditions before night filtering, without counting a delivery.
        for (const alert of evaluateCase(c, now, config)) {
          state.sent[alert.key] = { at, count: 0, level: alert.level, initial: true };
        }
      }
      if (state.initialOld?.[c.id] === c.lastAt) {
        old.push(c);
        continue;
      }
      active.push(c);
    }
    // Drop synthetic history on update, completion or merge so it never consumes a daily slot.
    if (state.initialOld) {
      state.initialOld = Object.fromEntries(old.map(c => [c.id,c.lastAt]));
      for (const [key, entry] of Object.entries(state.sent)) {
        if (entry.initial && !state.initialOld[key.split(':')[0]]) delete state.sent[key];
      }
    }
    if (active.length) summary.push('未完了の購入', ...active.map(describe));
    if (old.length) summary.push('初回に見つけた古い件（通知なし）', ...old.map(describe));
    if (!open.length) {
      if (!failures.length && status !== '失敗') summary.push(`未完了の購入は0件（確認したチャット${checked}件・発言${count}件）`);
      else summary.push('未取得があるため全体の件数は未確定');
    }
    const plans = planNotifications(active, state, now, config, {render:false});
    ran = true;
    state.initialized = true;
    if (!dry) writeAtomic(file, state);
    if (missing) return 1;
    if (plans.length && dry) log(renderBundle(plans, now, config));
    if (plans.length && !dry) {
      const text = renderBundle(plans, now, config, {quotes:false});
      const name = bundleName(at);
      let stage = '公開';
      try {
        signal.throwIfAborted();
        const payload = { name, text, folderId: config.driveOutboxFolderId, signal };
        const result = await bounded(() => deps.publish ? deps.publish(payload) : publishDrive(payload, deps));
        if (result === false) throw new Error('公開失敗');
        const repeat = plans.flatMap(p => p.alerts).find(a => a.type === 'SWITCH' && a.previousCount);
        if (repeat) {
          stage = 'inbox 登録';
          const add = deps.addItem ?? deps.inbox ?? (await import('./kim-inbox.mjs')).addItem;
          const item = await bounded(() => add(home, { kind: 'ask', source: 'purchase-watch', key: repeat.key, text, signal }));
          if (item?.forwardError) throw new Error('転送失敗');
        }
        try {
          writeAtomic(path.join(reports, 'push-outbox', name), renderBundle(plans, now, config));
        } catch (e) { notes.push(`手元の写しの書き込み失敗（${e.code ?? e.name}）`); }
        stage = '通知状態の保存';
        for (const plan of plans) recordNotification(plan,state,at);
        writeAtomic(file, state);
      } catch { notes.push(`${stage}失敗（${plans.length}件）次回再送`); }
    }
    return notes.length || remaining() <= 0 ? 1 : 0;
  } catch (e) {
    notes.push('監視処理失敗 ' + (e.code ?? e.name));
    return 1;
  } finally {
    runLimit.clear();
    try {
      let status = [`確認時刻 ${jst(at)} JST`, `取得できたチャット ${checked}/${total}`,
        ...summary, '未取得: ' + (failures.join('、') || 'なし'), ...notes, ''].join('\n');
      const errors = [];
      if (!dry) {
        try {
          writeAtomic(path.join(reports, 'latest-purchase-watch-000.md'), status);
        } catch (e) {
          if (['EPERM','EBUSY','EACCES'].includes(e.code)) status += '状況ファイルは使用中のため次回更新\n';
          else errors.push(`状況ファイルの書き込み失敗（${e.code ?? e.name}）\n`);
        }
        try {
          heartbeat(['record','--job','purchase-watch','--pc','000','--interval-min','15','--core',ran ? 'ran' : 'skipped',
            ...(!ran ? ['--reason', failures.length ? 'チャット未取得' : '監視処理失敗'] : [])],
            { dir: path.join(reports, 'watch-heartbeat'), now, log: () => {} });
        } catch (e) { errors.push(`心拍の記録失敗（${e.code ?? e.name}）\n`); }
      }
      log(status + errors.join(''));
      if (errors.length) return 1;
    } finally { release(); }
  }
}

function simulate(messages,config,options) {
  const step = 15*60000;
  const from = options.from ? Date.parse(options.from) : Date.parse(messages[0]?.ts);
  const to = options.to ? Date.parse(options.to) : Math.ceil(Date.parse(messages.at(-1)?.ts)/step)*step;
  if (!Number.isFinite(from+to) || from > to) throw Error('再生期間が不正です');
  const reducer = createReducer(config);
  const notifications = [], files = [], state = {};
  let i = 0;
  for (let tick = Math.ceil(from/step)*step; tick <= to; tick += step) {
    while (i < messages.length && Date.parse(messages[i].ts) <= tick) reducer.push(messages[i++]);
    const at = new Date(tick).toISOString();
    const plans = planNotifications(reducer.cases(),state,at,config,{render:false});
    if (plans.length) files.push({at,name:bundleName(at),count:plans.length});
    for (const plan of plans) {
      const {id,item,project} = plan.case;
      notifications.push({ at,id,item,project,types:plan.alerts.map(a => a.type),
        reasons:plan.alerts.find(a => a.type === 'SWITCH')?.reasons ?? [],recommendation:plan.recommendation });
      recordNotification(plan,state,at);
    }
  }
  const counts = reducer.cases().map(({id,item,project,mergedIds=[]}) => ({
    id,item,project,count:notifications.filter(n => n.id === id || mergedIds.includes(n.id)).length
  }));
  const total = files.length, totalCases = notifications.length;
  const days = Math.max(1,Math.ceil((to-from)/day));
  const dailyAverage = total/days;
  if (options.json) console.log(JSON.stringify({notifications,files,counts,total,totalCases,days,dailyAverage},null,2));
  else {
    let i = 0;
    for (const file of files) {
      console.log(file.name,'1通',file.count+'件');
      for (const n of notifications.slice(i,i+file.count)) console.log(jst(n.at),'JST',n.item,n.project ?? '案件未指定',n.types.join('、'),n.reasons.join('、'),'推奨',n.recommendation);
      i += file.count;
    }
    for (const c of counts) console.log(c.item,c.project ?? '案件未指定',c.id,c.count+'回');
    console.log('合計',total+'通',totalCases+'件','1日平均',dailyAverage.toFixed(2)+'通');
  }
}

function replay(options) {
  const local = options.local ? localSettings(options.local) : {};
  const config = {...defaults,...local};
  const chats = new Map(local.chats?.map(c => [c.chatID,c.name]));
  const messages = readJson(options.file).map(m => ({...m,chatName:chats.get(m.chatID) ?? m.chatName}))
    .sort((a,b) => Date.parse(a.ts)-Date.parse(b.ts));
  if (options.simulate) return simulate(messages,config,options);
  const times = options.timeline ? [...new Set(messages.map(m => m.ts))] : options.at.split(',');
  const reducer = createReducer(config);
  const first = new Map(), snapshots = [], seenPings = new WeakMap();
  const ordered = times.map((time,index) => ({tick:Date.parse(time),index})).sort((a,b) => a.tick-b.tick);
  let i = 0;
  for (const {tick,index} of ordered) {
    const at = new Date(tick).toISOString();
    while (i < messages.length && Date.parse(messages[i].ts) <= tick) reducer.push(messages[i++]);
    const cases = reducer.cases();
    if (!options.timeline) {
      snapshots[index] = {at,cases:structuredClone(cases),alerts:cases.flatMap(c => evaluateCase(c,at,config))};
      continue;
    }
    for (const c of cases) {
      if (c.status !== 'open') continue;
      // Merging replaces the array, so previously unseen pings are replayed under the surviving ID.
      const alerts = evaluateCase(c,at,config,seenPings.get(c.pings) ?? 0);
      seenPings.set(c.pings,c.pings.length);
      for (const {key} of alerts) if (!first.has(key)) first.set(key,{key,at});
    }
  }
  const rows = options.timeline ? [...first.values()] : snapshots;
  if (options.json) console.log(JSON.stringify(rows, null, 2));
  else for (const row of rows) console.log(jst(row.at), 'JST', row.key ??
    [row.cases.map(c => c.item + ' ' + c.status).join('、'), row.alerts.map(a => a.key).join('、')].join(' '));
}

if (isEntry(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2);
  const { values } = parseArgs({ args, options: {
    'dry-run': { type: 'boolean' }, home: { type: 'string' }, reports: { type: 'string' },
    simulate: { type:'boolean' }, local: { type:'string' }, from: { type:'string' }, to: { type:'string' },
    file: { type: 'string' }, at: { type: 'string' }, json: { type: 'boolean' }, timeline: { type: 'boolean' }
  } });
  if (command === 'run') process.exitCode = await run(values);
  else if (command === 'replay' && values.file && (values.at || values.timeline || values.simulate)) replay(values);
  else { console.error('run または replay --file <file> (--at <ISO,...> | --timeline | --simulate [--from ISO] [--to ISO]) [--local <file>] [--json]'); process.exitCode = 2; }
}
