#!/usr/bin/env node
import fs from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { isEntry } from './is-entry.mjs';
import { DRIVE_SCOPE, driveApi, getLocalGoogleToken } from './lib/drive-auth.mjs';
import { reportHeartbeat } from './lib/heartbeat.mjs';
import { addItem } from './kim-inbox.mjs';
import { headers, norm, compact, email, date, hash, extractName, contract, months, parseDoc, attendance, review, notification } from './lib/trial-pay-core.mjs';

const kim = 'kim@orgiast.jp', team = 'seisaku-team@orgiast.jp';
const drive = 'https://www.googleapis.com/drive/v3/files';
const sheets = 'https://sheets.googleapis.com/v4/spreadsheets/';
const tab = name => "'" + name.replaceAll("'", "''") + "'!";
const enc = encodeURIComponent;

export function google(token = getLocalGoogleToken, api = driveApi, wait = ms => new Promise(r => setTimeout(r,ms))) {
  const tokens = new Map();
  async function request(user, url, body) {
    if (!tokens.has(user)) tokens.set(user, token({ impersonate:user, scope:DRIVE_SCOPE }));
    const auth = await tokens.get(user);
    for (let i = 0; ; i++) {
      const options = { signal:AbortSignal.timeout(45000) };
      if (body) Object.assign(options, { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(body) });
      try {
        const res = await api(auth,url,options);
        if (res.status >= 400) throw Error(String(res.status));
        return res;
      } catch (err) {
        // driveApi は HTTP エラーを「ステータス 本文」の例外にする。
        const status = err.status ?? err.message?.match(/^(\d{3})\b/)?.[1];
        if (i >= 3 || !/^(429|5\d\d)$/.test(status)) throw err;
        await wait(2 ** i * 1000 + Math.random() * 1000);
      }
    }
  }
  return {
    async read(id, name, range, user = kim, unformatted = false) {
      const url = sheets + enc(id) + '/values/' + enc(tab(name) + range)
        + (unformatted ? '?valueRenderOption=UNFORMATTED_VALUE' : '');
      const data = await (await request(user,url)).json();
      if (!data.range && !Array.isArray(data.values)) throw Error();
      return data.values ?? [];
    },
    async readBatch(id, ranges, user = kim) {
      const params = new URLSearchParams();
      for (const r of ranges) params.append('ranges', tab(r) + 'A:Z');
      const data = await (await request(user, sheets + enc(id) + '/values:batchGet?' + params)).json();
      if (data.valueRanges?.length !== ranges.length) throw Error();
      return data.valueRanges.map(vr => vr.values ?? []);
    },
    async write(id, data) {
      await request(kim,sheets + enc(id) + '/values:batchUpdate',{ valueInputOption:'RAW', data });
    },
    async doc(url) {
      const id = fileId(url);
      if (!id) throw Error();
      return (await request(kim,drive + '/' + id + '/export?mimeType=text%2Fplain')).text();
    },
    async list(user) {
      // Drive の name contains は前方一致。氏名が先の出勤簿も拾う。
      const q = "trashed=false and mimeType='application/vnd.google-apps.spreadsheet'";
      const params = new URLSearchParams({ q, fields:'nextPageToken,incompleteSearch,files(id,name,modifiedTime,owners(emailAddress))', pageSize:'1000',includeItemsFromAllDrives:'true',supportsAllDrives:'true' });
      const files = [];
      for (;;) {
        const page = await (await request(user,drive + '?' + params)).json();
        if (page.incompleteSearch) throw Error();
        files.push(...page.files.filter(f => norm(f.name).includes('出勤簿')));
        if (!page.nextPageToken) return files;
        params.set('pageToken',page.nextPageToken);
      }
    },
    async tabs(id,user) {
      const data = await (await request(user,sheets + enc(id) + '?fields=sheets(properties(title))')).json();
      return data.sheets.map(s => s.properties.title);
    },
  };
}

function cached(fn) {
  const cache = new Map();
  return (...args) => {
    const key = JSON.stringify(args);
    if (!cache.has(key)) cache.set(key,fn(...args));
    return cache.get(key);
  };
}

const fileId = url => url.match(/^https:\/\/(?:docs|drive)\.google\.com\/.*?(?:\/d\/|[?&]id=)([\w-]+)/)?.[1];
async function parallel(inputs, fn) {
  const results = [];
  let next = 0;
  async function worker() {
    while (next < inputs.length) {
      const i = next++;
      results[i] = await fn(inputs[i]);
    }
  }
  await Promise.all(Array.from({length:Math.min(6,inputs.length)},worker));
  return results;
}

const owns = (f,mail) => mail && f.owners?.some(o => email(o.emailAddress) === mail);
const named = (f,name) => name && compact(f.name).includes(compact(name));
const hasDay = rows => rows.some(r => /^\d{1,2}日$/.test(compact(r[0])));
const yearOf = f => norm(f.name).match(/20\d\d/)?.[0];
const docFields = { rate:'時給', payday:'支払日', weekly:'週時間', renewal:'更新' };

async function load(io, config, rows, failures) {
  const ids = new Set((config.ignoreFileIds ?? []).map(norm).filter(Boolean));
  const ignored = new Set((config.ignoreEmails ?? []).map(email).filter(Boolean));
  const contracts = [], identities = [];
  for (const [i,row] of rows.slice(1).entries()) {
    if (!row.some(v => norm(v))) continue;
    const mail = email(row[2]);
    const c = contract(row);
    identities.push(c ?? {mail,name:norm(row[1])});
    if (ignored.has(mail) || ids.has(fileId(norm(row[12])) ?? norm(row[12]))) continue;
    if (!c) { failures.push('回答:' + hash(row[2] + '|' + row[4] + '|' + i)); continue; }
    if (c.start >= config.sinceStart) contracts.push({...c,doc:parseDoc(''),books:{},unreadable:[]});
  }

  // 一覧は代理ユーザーごとに一度だけ取得。両方から見える同一ファイルはまとめる。
  const lists = await parallel([kim,team], async user => {
    try {
      const files = (await io.list(user)).filter(f => !ids.has(f.id)
        && !f.owners?.some(o => ignored.has(email(o.emailAddress))));
      return {user,files};
    } catch { return {user,files:[],failed:true}; }
  });
  const since = Date.parse(config.sinceStart+'T00:00:00+09:00');
  const unknown = new Map();
  for (const {user,files,failed} of lists) {
    if (failed) failures.push({id:'一覧:'+hash(user),name:'一覧',reason:'出勤簿:読めない'});
    for (const f of files) {
      if (identities.some(c => owns(f,c.mail) || named(f,c.name))) continue;
      if (!(Date.parse(f.modifiedTime) >= since)) continue;
      if (!unknown.has(f.id)) unknown.set(f.id,{f,users:[]});
      unknown.get(f.id).users.push(user);
    }
  }

  const readBook = cached(async (id,user) => {
    const tabs = (await io.tabs(id,user)).filter(t => /^(?:0?[1-9]|1[012])$/.test(norm(t)));
    const values = [];
    if (tabs.length && io.readBatch) values.push(...await io.readBatch(id,tabs,user));
    else for (const t of tabs) values.push(await io.read(id,t,'A:Z',user));
    return new Map(tabs.map((t,i) => [norm(t).padStart(2,'0'),values[i]]));
  });
  const tasks = [];
  for (const c of contracts) {
    const id = hash(c.mail + '|' + c.start);
    if (c.url || c.status.startsWith('発行済')) tasks.push(async () => {
      try { c.doc = parseDoc(await io.doc(c.url)); } catch { /* 全項目を未読として扱う */ }
      const missing = Object.keys(docFields).filter(k => !c.doc[k]);
      if (missing.length) {
        c.doc.unreadable = true;
        return {id:'契約書:'+id,name:c.name,reason:'契約書:'+missing.map(k => docFields[k]).join('/')};
      }
    });
    tasks.push(async () => {
      const errors = [];
      const period = months(c);
      const checked = new Set();
      const covered = d => identities.some(b => b.mail === c.mail && b.start <= d && d <= b.end);
      c.outsideMonths = new Set();
      for (const month of period) {
        const year = month.slice(0,4);
        const candidates = new Map();
        for (const {user,files} of lists) {
          for (const f of files) {
            if (yearOf(f) && yearOf(f) !== year) continue;
            if (!owns(f,c.mail) && !named(f,c.name)) continue;
            if (!candidates.has(f.id)) candidates.set(f.id,{f,users:[],owned:false});
            const candidate = candidates.get(f.id);
            candidate.users.push(user);
            candidate.owned ||= owns(f,c.mail);
          }
        }
        const all = [...candidates.values()];
        const owned = all.filter(a => a.owned);
        const matches = owned.length ? owned : all;
        let reason = !matches.length && lists.some(l => l.failed) ? '読めない' : '';
        const books = [];
        for (const {f,users} of matches) {
          let book;
          for (const user of users) {
            try {
              const result = await readBook(f.id,user);
              const data = result.get(month.slice(5));
              if (data?.length && !hasDay(data)) continue;
              book = result;
              break;
            } catch { /* 同じ出勤簿を別の代理ユーザーで試す */ }
          }
          if (!book) { reason = '読めない'; break; }
          // 契約月のタブがなくても、同じ年の別タブに残った勤務を見逃さない。
          const source = f.id+'|'+year;
          if (!checked.has(source)) {
            checked.add(source);
            for (const [m,rows] of book) {
              const other = year+'-'+m;
              if (period.includes(other)) continue;
              if (!yearOf(f) && period.some(p => p.slice(5) === m)) continue;
              const {outsideDays} = attendance(rows,other,c);
              if (outsideDays.some(d => !covered(d.date))) {
                c.outsideMonths.add(other < period[0] ? period[0] : period.at(-1));
              }
            }
          }
          const data = book.get(month.slice(5));
          if (data?.length) books.push(attendance(data,month,c));
        }
        if (!reason) {
          const active = matches.length > 1 ? books.filter(b => b.hasInput) : books;
          if (matches.length > 1 && active.length !== 1) reason = '複数一致';
          else if (active.length) {
            const [b] = active;
            b.outsideDays = b.outsideDays.filter(d => !covered(d.date));
            c.books[month] = b;
          }
        }
        if (reason && !c.books[month]) {
          errors.push({id:'出勤簿:'+id+month,name:c.name,reason:'出勤簿:'+reason});
          c.unreadable.push(month);
        }
      }
      return errors;
    });
  }
  const extra = [];
  for (const {f,users} of unknown.values()) {
    const name = extractName(f.name);
    const year = yearOf(f) ?? new Date(Date.parse(f.modifiedTime)+9*3600000).toISOString().slice(0,4);
    const c = {fileId:f.id,name,start:'',end:'',form:'',status:'回答シートに契約なし',doc:parseDoc(''),books:{}};
    extra.push(c);
    tasks.push(async () => {
      for (const user of users) {
        try {
          const book = await readBook(f.id,user);
          let unreadable = false;
          for (const [m,data] of book) {
            const month = year+'-'+m;
            if (month < config.sinceStart.slice(0,7)) continue;
            const b = attendance(data,month,{start:month+'-01',end:month+'-31'});
            if (b.days.length) c.books[month] = b;
            else if (b.error || (data.length && !hasDay(data))) unreadable = true;
          }
          if (!unreadable) return;
        } catch { /* 別の代理ユーザーでも試す */ }
      }
      return {id:'出勤簿:'+hash(f.id),name,reason:'出勤簿:読めない'};
    });
  }
  failures.push(...(await parallel(tasks, task => task())).flat().filter(Boolean));
  return contracts.concat(extra.filter(c => Object.keys(c.books).length));
}

const roundCell = value => typeof value === 'number' ? Math.round(value * 100) / 100 : value;

function matchesCell(expected, actual) {
  if (typeof expected === 'number' && typeof actual === 'number') {
    return Math.abs(expected - roundCell(actual)) < 0.005;
  }
  return expected === actual;
}

export async function sync(io, config, before, items) {
  const { managementSheetId:id, managementTab:name } = config;
  const read = () => io.read(id,name,'A:Z');
  if (JSON.stringify(await read()) !== JSON.stringify(before)) throw Error();
  const updates = items.map(({line,cells}) => ({line,cells:cells.map(roundCell)}));
  const data = updates.map(({ line,cells }) => ({ range:tab(name) + 'A' + line + ':Q' + line, values:[cells] }));
  if (!before.length) data.unshift({ range:tab(name)+'A1:Z1',values:[headers] });
  if (!data.length) return;
  await io.write(id,data);
  const after = await io.read(id,name,'A:Z',kim,true);
  if (headers.some((v,i) => v !== after[0]?.[i])) throw Error();
  for (const { line,cells } of updates) {
    if (cells.some((v,i) => !matchesCell(v,after[line-1]?.[i] ?? ''))) throw Error();
  }
}

function validate(c) {
  if (!['contractSheetId','contractTab','managementSheetId','managementTab'].every(k => typeof c[k] === 'string' && c[k].trim())
      || [c.ignoreEmails,c.ignoreFileIds].some(v => v != null && (!Array.isArray(v) || v.some(x => typeof x !== 'string')))
      || !date(c.sinceStart) || !Array.isArray(c.minimumWages ?? [])
      || c.minimumWages?.some(w => !date(w.from) || !(w.yen > 0) || !Number.isFinite(w.yen))
      || (c.contractSheetId === c.managementSheetId && c.contractTab === c.managementTab)) throw Error();
  return { ...c, sinceStart:date(c.sinceStart), minimumWages:(c.minimumWages ?? []).map(w => ({ ...w, from:date(w.from) })) };
}

function local(home) {
  const dir = join(home,'.claude','trial-pay-watch');
  const read = name => JSON.parse(fs.readFileSync(join(dir,name),'utf8'));
  const state = join(dir,'state.json');
  return {
    config: () => read('config.json'),
    previous: () => fs.existsSync(state) ? read('state.json') : {},
    save(value) {
      const tmp = state + '.' + process.pid + '.tmp';
      fs.writeFileSync(tmp,JSON.stringify(value),{ mode:0o600 });
      fs.renameSync(tmp,state);
    },
  };
}

export async function run({ home = homedir(), io = google(), storage = local(home), notify = addItem,
  heartbeat = reportHeartbeat, log = console.log, error = console.error, dryRun = false, show = false,
  today = new Date(Date.now()+9*3600000).toISOString().slice(0,10) } = {}) {
  const startedAt = new Date().toISOString();
  let config, ok = false, summary = '', stage = '~/.claude/trial-pay-watch/config.json がないか設定が不正です';
  const send = async lines => {
    const url = 'https://docs.google.com/spreadsheets/d/' + enc(config.managementSheetId) + '/edit?authuser=' + kim;
    const item = await notify(home,{ kind:'info', forceKind:true, source:'trial-pay-watch', priority:'high',
      dedupeKey:'trial-pay-watch-' + today, replaceExisting:true,
      text:['トライアル契約・賃金点検 ' + today,...lines,url].join('\n') },{ drain:false, localOnly:true });
    if (item?.status === 'suppressed') throw Error();
  };
  try {
    config = validate(storage.config());
    stage = '契約書回答シートを読めなかった（1件）';
    const rows = await io.read(config.contractSheetId,config.contractTab,'A:M');
    if (!rows.length) throw Error();
    const failures = [];
    stage = '契約書・出勤簿の点検に失敗しました';
    const contracts = await load(io,config,rows,failures);
    stage = '管理表を読めなかった、または見出し・キーが不正です（1件）';
    const ledger = await io.read(config.managementSheetId,config.managementTab,'A:Z');
    const items = review(contracts,ledger,today,config.minimumWages);
    // 同じ開始日の重複回答は同一キー。二重に行を追加しない。
    const unique = new Map();
    for (const item of items) {
      if (unique.has(item.key)) {
        const first = unique.get(item.key);
        first.warnings = [...new Set([...first.warnings,...item.warnings])];
        first.cells[14] = first.warnings.join('、');
      } else unique.set(item.key,item);
    }
    const output = [...unique.values()];
    let next = 2;
    for (const item of output) {
      if (item.line != null) continue;
      // キーがなくても、A〜Zのどこかに記入があれば使わない。
      while (next <= ledger.length && ledger[next-1].some(v => v != null && v !== '')) next++;
      item.line = next++;
    }
    summary = '対象 ' + new Set(contracts.map(c => c.mail ?? c.fileId)).size + '人、契約 ' + contracts.filter(c => c.mail).length + '件、勤務月 ' + output.length
      + '件、警告 ' + output.reduce((n,it) => n+it.warnings.length,0) + '件、読めなかった対象 ' + failures.length + '件';
    log(summary);
    if (show) {
      for (const f of failures) if (f.reason) log(f.reason + ' ' + f.name);
      for (const item of output) log(JSON.stringify(item.cells));
    }
    if (!dryRun) {
      stage = '管理表の更新または読み戻し照合に失敗しました';
      await sync(io,config,ledger,output);
      stage = '通知履歴の読み取りに失敗しました';
      const { lines,state } = notification(output,failures,today,storage.previous());
      stage = '通知または履歴保存に失敗しました';
      if (lines.length) await send(lines);
      storage.save(state);
    }
    ok = true;
  } catch {
    summary = stage;
    error(stage);
    if (!dryRun && config && !stage.startsWith('通知または')) {
      try { await send([stage]); } catch { error('点検失敗の通知に失敗しました'); }
    }
  } finally {
    if (!dryRun) {
      try {
        await heartbeat({ job:'OrgiastTrialPayWatch', startedAt, finishedAt:new Date().toISOString(), ok, summary, cycleMinutes:1440 },
          { homeDir:home, localOnly:true });
      } catch { error('心拍の記録に失敗しました'); ok = false; }
    }
  }
  return ok ? 0 : 1;
}

if (isEntry(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.some(arg => !['--dry-run','--show'].includes(arg))) {
    console.error('使い方: node tools/trial-pay-watch.mjs [--dry-run] [--show]');
    process.exitCode = 1;
  } else {
    process.exitCode = await run({ dryRun:args.includes('--dry-run'), show:args.includes('--show') });
  }
}
