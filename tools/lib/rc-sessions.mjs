import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as wait } from 'node:timers/promises';
import { remoteHeaders, listRemoteSessions, stripId } from '../mobile-standby-status.mjs';

export const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

// 空集合は該当なし、null は取得不能。コマンドライン自体は記録しない。
export async function liveSessionIds(signal, execute=promisify(execFile)) {
  const script = `$ErrorActionPreference='Stop'
    [Console]::OutputEncoding=[Text.Encoding]::UTF8
    $rows = @(Get-CimInstance Win32_Process -Filter "Name='claude.exe' OR Name='node.exe'" -Property Name,CommandLine |
      Select-Object Name,CommandLine)
    ConvertTo-Json -InputObject $rows -Compress`;
  try {
    const {stdout}=await execute('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],
      {shell:false,windowsHide:true,timeout:10000,signal,maxBuffer:8*1024*1024});
    const rows=JSON.parse(stdout.replace(/^\uFEFF/,''));
    if (!Array.isArray(rows)) return null;
    const ids=new Set();
    for (const {Name,CommandLine} of rows) {
      // 一覧の取得中に終了したプロセスはコマンドラインが空で返る。全体を不明にせず飛ばす。
      if (!CommandLine) continue;
      const args=CommandLine.match(/(?:"[^"]*"|[^\s"]+)+/g)?.map(s=>s.replaceAll('"','')) ?? [];
      if (/^node\.exe$/i.test(Name)) {
        const entry=args.slice(1).find(arg=>!arg.startsWith('-'));
        if (!/(?:^|[\\/])(?:claude(?:\.c?js|\.mjs)?|claude-code[\\/]cli\.js)$/i.test(entry)) continue;
      } else if (!/^claude\.exe$/i.test(Name)) return null;
      for (const arg of args.slice(1)) {
        const id=arg.replace(/^--(?:resume|session-id)=/,'');
        if (uuid.test(id)) ids.add(id.toLowerCase());
      }
    }
    return ids;
  } catch { return null; }
}
export const pendingPath = home => path.join(home,'.claude/state/rc-stall-relay/pending.json');
export function readRows(file) {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file,'utf8')) : [];
}
export function writeJson(file, value) {
  const tmp = file+'.'+process.pid+'.tmp';
  fs.writeFileSync(tmp,JSON.stringify(value),{mode:0o600});
  fs.renameSync(tmp,file);
}

export async function sessions(home, signal) {
  const result = await listRemoteSessions({
    headers:remoteHeaders(home), strict:true,
    fetchImpl:(url,opts)=>fetch(url,{...opts,signal:AbortSignal.any([signal,opts.signal])}),
  });
  if (result.error) throw Error('sessions API');
  return result.sessions;
}

export function byRemoteId(rows) {
  if (!Array.isArray(rows)) throw Error('sessions');
  const map = new Map();
  for (const row of rows) {
    if (typeof row?.id !== 'string' || !row.id ||
        (row.status !== 'archived' && (typeof row.connection_status !== 'string' || !row.connection_status))) throw Error('session');
    map.set(stripId(row.id),row);
  }
  return map;
}

// `claude --bg` は裏のサービスへ会話を渡してすぐ終了する。終了コード0を起動成功とみなす。
function launch(file,args,options) {
  return new Promise((resolve,reject)=>{
    const child = spawn(file,args,{...options,stdio:'ignore',windowsHide:true});
    child.once('error',reject);
    child.once('exit',code=>code===0 ? resolve() : reject(Error('claude exit '+code)));
  });
}

async function listAgents(signal,timeout,env) {
  const {stdout}=await promisify(execFile)('claude',['agents','--json','--all'],
    {env,signal,shell:false,windowsHide:true,timeout,maxBuffer:8*1024*1024});
  return JSON.parse(stdout.replace(/^\uFEFF/,''));
}

function matchAgents(rows,launched,targets,started) {
  if (!Array.isArray(rows)) return;
  const cwdKey=dir=>dir.replaceAll('\\','/').replace(/\/+$/,'').toLowerCase();
  const candidates=rows.filter(row=>typeof row?.sessionId==='string' && uuid.test(row.sessionId) &&
    Number.isFinite(row.startedAt)).sort((a,b)=>b.startedAt-a.startedAt);
  // 同じcwdの別の起動が、元IDで再開した会話を先に取らないようにする。
  const used=new Set([...launched.values()]);
  for (const [id,original] of launched) {
    const recent=row=>row.startedAt>=started.get(id)-5000;
    if (candidates.some(row=>recent(row) && row.sessionId.toLowerCase()===original)) continue;
    const cwd=cwdKey(targets.get(id).cwd);
    const copy=candidates.find(row=>recent(row) && !used.has(row.sessionId.toLowerCase()) &&
      typeof row.cwd==='string' && cwdKey(row.cwd)===cwd);
    if (copy) {
      const sessionId=copy.sessionId.toLowerCase();
      used.add(sessionId);
      launched.set(id,sessionId);
    }
  }
}

// 短いIDしかない場合も、会話本文を開くのは一致したファイルだけ。
export async function resumedSession(home,cwd,prefix,deadline,connected) {
  const base=path.join(home,'.claude');
  const matches=id=>typeof id==='string' && uuid.test(id) && id.toLowerCase().startsWith(prefix);
  const names=dir=>fs.promises.readdir(dir).catch(()=>[]);
  const sessionsDir=path.join(base,'sessions');
  let id=prefix;
  const bridges=[];
  for (const name of await names(sessionsDir)) {
    if (!name.endsWith('.json') || Date.now()>=deadline) continue;
    try {
      const row=JSON.parse(await fs.promises.readFile(path.join(sessionsDir,name),'utf8'));
      if (!matches(row.sessionId)) continue;
      if (uuid.test(id) && id.toLowerCase()!==row.sessionId.toLowerCase()) return {id:prefix,bridges:[]};
      id=row.sessionId;
      if (typeof row.bridgeSessionId==='string' && row.bridgeSessionId) bridges.push(row.bridgeSessionId);
    } catch { /* 終了直後や書き込み途中 */ }
  }
  if (bridges.some(connected)) return {id,bridges};
  const projects=path.join(base,'projects');
  const preferred=cwd.replace(/[^a-zA-Z0-9]/g,'-');
  async function transcript(dir) {
    if (Date.now()>=deadline) return false;
    if (!uuid.test(id)) {
      const files=(await names(dir)).filter(n=>n.endsWith('.jsonl') && matches(n.slice(0,-6)));
      if (!files.length) return false;
      if (files.length>1) return true;
      id=files[0].slice(0,-6);
    }
    try {
      const raw=await fs.promises.readFile(path.join(dir,id+'.jsonl'),'utf8');
      for (const line of raw.split('\n').reverse()) {
        if (!line.includes('"bridge-session"')) continue;
        try {
          const row=JSON.parse(line);
          if (row.type!=='bridge-session' || (row.sessionId && row.sessionId!==id)) continue;
          if (typeof row.bridgeSessionId==='string' && row.bridgeSessionId) bridges.push(row.bridgeSessionId);
          break;
        } catch { /* 末尾の書き込み途中 */ }
      }
      return true;
    } catch { return false; }
  }
  if (!await transcript(path.join(projects,preferred))) {
    const dirs=await fs.promises.readdir(projects,{withFileTypes:true}).catch(()=>[]);
    for (const dir of dirs) {
      if (Date.now()>=deadline) break;
      if (dir.isDirectory() && dir.name!==preferred && await transcript(path.join(projects,dir.name))) break;
    }
  }
  return {id,bridges};
}

export function awaitingConnection(row,now) {
  const age=now-Date.parse(row.launchedAt);
  return row.result==='launched' && age>=0 && age<=15*60000;
}

// 別経路から同時に復旧を要求されても同じ会話を二重に起動しない。
export async function reconnect(options) {
  const file = pendingPath(options.home);
  if (!fs.existsSync(file)) return {count:0,launched:0};
  if (options.diagnoseOnly) return attempt(options);
  const lock = file+'.lock';
  if (fs.existsSync(lock) && Date.now()-fs.statSync(lock).mtimeMs>120000) fs.unlinkSync(lock);
  try { fs.writeFileSync(lock,'',{flag:'wx'}); }
  catch (error) {
    if (error.code==='EEXIST') return {count:0,launched:0,busy:true};
    throw error;
  }
  try { return await attempt(options); }
  finally { fs.unlinkSync(lock); }
}

// 全件で同じ締切を共有。ページ取得や起動が応答しない場合も次の段へ進む。
async function attempt({home,now,end,env,diagnoseOnly,clock=()=>now,api=sessions,start=launch,agents=listAgents,pollMs=20000,processes=liveSessionIds}) {
  const file = pendingPath(home);
  const rows = readRows(file);
  const targets = new Map();
  for (const row of rows) {
    const age = now-Date.parse(row?.createdAt ?? row?.disconnectedSince);
    if (row?.resolvedAt || row?.result==='fixed' || !(age>=0 && age<=21600000) || awaitingConnection(row,now) ||
        typeof row.id!=='string' || !uuid.test(row.id) || typeof row.cwd!=='string' ||
        !path.isAbsolute(row.cwd)) continue;
    try { if (!fs.statSync(row.cwd).isDirectory()) continue; }
    catch { continue; }
    targets.set(row.id,row);
  }
  if (!targets.size) return {count:0,launched:0};
  async function bounded(deadline,fn) {
    const ms = deadline-Date.now();
    if (ms<=0) return;
    const controller = new AbortController();
    let timer;
    try {
      return await Promise.race([new Promise(resolve=>{
        timer=setTimeout(()=>{ controller.abort(); resolve(); },ms);
      }),fn(controller.signal)]);
    } catch { return undefined; }
    finally { clearTimeout(timer); }
  }
  const inspect = deadline=>bounded(Math.min(deadline,Date.now()+5000),
    async signal=>byRemoteId(await api(home,signal)));
  const before = await inspect(end);
  for (const [id,row] of targets) {
    const session = before?.get(stripId(row.rcId));
    if (session && (session.connection_status!=='disconnected' || session.status==='archived' ||
        session.title?.includes('【閉じて可】'))) targets.delete(id);
  }
  const count = targets.size;
  if (!count) return {count,launched:0};
  const live=await bounded(Math.min(end,Date.now()+10000),processes);
  if (!live) return {count,launched:0,unknown:count};
  for (const id of targets.keys()) if (live.has(id.toLowerCase())) targets.delete(id);
  const running=count-targets.size;
  if (!targets.size || diagnoseOnly) return {count,running,launched:0};
  const launched = new Map(), fixed = new Map(), launchedAt = new Map(), started = new Map();
  await Promise.all([...targets.values()].map(async row=>{
    const ok = await bounded(Math.min(end,Date.now()+15000),async ()=>{
      started.set(row.id,clock());
      await start('claude',['--bg','--resume',row.id,'--remote-control'],
        {cwd:row.cwd,env,windowsHide:true,stdio:'ignore'});
      return true;
    });
    if (ok) {
      launchedAt.set(row.id,new Date(clock()).toISOString());
      launched.set(row.id,row.id.toLowerCase());
    }
  }));
  if (launched.size) {
    const until=Math.min(end,Date.now()+10000);
    const rows=await bounded(until,signal=>agents(signal,Math.max(1,until-Date.now()),env));
    matchAgents(rows,launched,targets,started);
  }
  const deadline = Math.min(end,Date.now()+Math.min(20000,pollMs));
  while (fixed.size<launched.size && Date.now()<deadline) {
    const current = await inspect(deadline);
    await Promise.all([...launched].map(async ([id,prefix])=>{
      if (!current || fixed.has(id)) return;
      const {rcId,cwd}=targets.get(id);
      const connected=rc=>current.get(stripId(rc))?.connection_status==='connected';
      const actual=connected(rcId) && uuid.test(prefix)
        ? {id:prefix,bridges:[]} : await bounded(deadline,()=>resumedSession(home,cwd,prefix,deadline,connected));
      if (actual) launched.set(id,actual.id);
      const resumedRcId=actual?.bridges.find(connected) ?? (connected(rcId) ? rcId : undefined);
      if (resumedRcId) fixed.set(id,{resumedAs:actual?.id??prefix,resumedRcId});
    }));
    if (fixed.size<launched.size) await wait(Math.max(0,Math.min(1500,deadline-Date.now())));
  }
  // 起動中に監視側が別の切断を記録した場合は上書きしない。
  const latest = readRows(file);
  for (const row of latest) {
    const original = targets.get(row?.id);
    if (original && original.disconnectedSince===row.disconnectedSince && original.rcId===row.rcId && !row.resolvedAt) {
      row.attemptedAt = new Date(now).toISOString();
      row.result = fixed.has(row.id) ? 'fixed' : launched.has(row.id) ? 'launched' : 'failed';
      if (row.result==='launched') {
        row.launchedAt=launchedAt.get(row.id);
        row.resumedAs=launched.get(row.id);
      }
      if (fixed.has(row.id)) Object.assign(row,fixed.get(row.id));
    }
  }
  writeJson(file,latest);
  return {count,running,fixed:fixed.size,launched:launched.size-fixed.size};
}
