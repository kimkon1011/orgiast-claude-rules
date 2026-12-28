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
    const child = spawn(file,args,{...options,windowsHide:true});
    child.once('error',reject);
    child.once('exit',code=>code===0 ? resolve() : reject(Error('claude exit '+code)));
  });
}

// 別経路から同時に復旧を要求されても同じ会話を二重に起動しない。
export async function reconnect(options) {
  const file = pendingPath(options.home);
  if (!fs.existsSync(file)) return {count:0};
  if (options.diagnoseOnly) return attempt(options);
  const lock = file+'.lock';
  if (fs.existsSync(lock) && Date.now()-fs.statSync(lock).mtimeMs>120000) fs.unlinkSync(lock);
  try { fs.writeFileSync(lock,'',{flag:'wx'}); }
  catch (error) {
    if (error.code==='EEXIST') return {count:0,busy:true};
    throw error;
  }
  try { return await attempt(options); }
  finally { fs.unlinkSync(lock); }
}

// 全件で同じ締切を共有。ページ取得や起動が応答しない場合も次の段へ進む。
async function attempt({home,now,end,env,diagnoseOnly,api=sessions,start=launch,pollMs=20000,processes=liveSessionIds}) {
  const file = pendingPath(home);
  const rows = readRows(file);
  const targets = new Map();
  for (const row of rows) {
    const age = now-Date.parse(row?.createdAt ?? row?.disconnectedSince);
    if (row?.resolvedAt || row?.result==='fixed' || !(age>=0 && age<=21600000) ||
        typeof row.id!=='string' || !uuid.test(row.id) || typeof row.cwd!=='string' ||
        !path.isAbsolute(row.cwd)) continue;
    try { if (!fs.statSync(row.cwd).isDirectory()) continue; }
    catch { continue; }
    targets.set(row.id,row);
  }
  if (!targets.size) return {count:0};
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
  if (!count) return {count};
  const live=await bounded(Math.min(end,Date.now()+10000),processes);
  if (!live) return {count,unknown:count};
  for (const id of targets.keys()) if (live.has(id.toLowerCase())) targets.delete(id);
  const running=count-targets.size;
  if (!targets.size || diagnoseOnly) return {count,running};
  const launched = new Set(), fixed = new Set();
  await Promise.all([...targets.values()].map(async row=>{
    const ok = await bounded(Math.min(end,Date.now()+15000),async ()=>{
      await start('claude',['--bg','--resume',row.id,'--remote-control'],
        {cwd:row.cwd,env,windowsHide:true,stdio:'ignore'});
      return true;
    });
    if (ok) launched.add(row.id);
  }));
  const deadline = Math.min(end,Date.now()+Math.min(20000,pollMs));
  while (fixed.size<launched.size && Date.now()<deadline) {
    const current = await inspect(deadline);
    for (const id of launched) {
      if (current?.get(stripId(targets.get(id).rcId))?.connection_status==='connected') fixed.add(id);
    }
    if (fixed.size<launched.size) await wait(Math.max(0,Math.min(1500,deadline-Date.now())));
  }
  // 起動中に監視側が別の切断を記録した場合は上書きしない。
  const latest = readRows(file);
  for (const row of latest) {
    const original = targets.get(row?.id);
    if (original && original.disconnectedSince===row.disconnectedSince && original.rcId===row.rcId && !row.resolvedAt) {
      row.attemptedAt = new Date(now).toISOString();
      row.result = fixed.has(row.id) ? 'fixed' : 'failed';
    }
  }
  writeJson(file,latest);
  return {count,running,fixed:fixed.size};
}
