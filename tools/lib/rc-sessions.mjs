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
      // 複製（--fork-session）は --resume の元IDを読むだけで、動いているのは --session-id の会話。
      const fork=args.includes('--fork-session');
      for (const [i,arg] of args.entries()) {
        if (!i) continue;
        if (fork && (/^--resume=/.test(arg) || args[i-1]==='--resume')) continue;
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

// サービスの応答を待たず、起動コマンドだけを追跡する。
export function launch(file,args,options,spawnImpl=spawn) {
  return new Promise((resolve,reject)=>{
    const child=spawnImpl(file,args,{...options,stdio:'ignore',windowsHide:true});
    child.once('error',reject);
    child.once('spawn',()=>resolve(child));
  });
}

export async function sessionFiles(home,signal,io=fs.promises) {
  const dir=path.join(home,'.claude','sessions');
  const rows=[];
  for (const name of await io.readdir(dir)) {
    if (signal?.aborted) break;
    if (!name.endsWith('.json')) continue;
    try { rows.push(JSON.parse(await io.readFile(path.join(dir,name),{encoding:'utf8',signal}))); }
    catch { /* 書き込み途中や終了直後は次の巡回へ */ }
  }
  return rows;
}

// 見張り用: 確認待ちの行について、元IDか、同じ作業場所で launchedAt 以降に始まった記録を探す。
export function launchedRecord(rows,row) {
  const started=Date.parse(row.launchedAt);
  if (!Array.isArray(rows) || !Number.isFinite(started) || typeof row.cwd!=='string') return;
  const commands=new Map([[row.id,{started}]]);
  return matchSessions(rows.filter(r=>typeof r?.bridgeSessionId==='string' && r.bridgeSessionId),commands,
    new Map([[row.id,row]])).get(row.id);
}

function matchSessions(rows,commands,targets) {
  const matches=new Map();
  const cwdKey=dir=>dir.replaceAll('\\','/').replace(/\/+$/,'').toLowerCase();
  const candidates=rows.filter(row=>typeof row?.sessionId==='string' && uuid.test(row.sessionId) &&
    Number.isFinite(row.startedAt)).sort((a,b)=>b.startedAt-a.startedAt);
  // 元IDを予約してから、同じ作業場所の複製を新しい順に割り当てる。
  const used=new Set([...targets.keys()].map(id=>id.toLowerCase()));
  for (const [id,cmd] of commands) {
    if (cmd.failed) continue;
    const recent=row=>row.startedAt>=cmd.started-5000;
    const cwd=cwdKey(targets.get(id).cwd);
    const match=candidates.find(row=>recent(row) && row.sessionId.toLowerCase()===id.toLowerCase()) ??
      candidates.find(row=>recent(row) && !used.has(row.sessionId.toLowerCase()) &&
        typeof row.cwd==='string' && cwdKey(row.cwd)===cwd);
    if (match) {
      used.add(match.sessionId.toLowerCase());
      matches.set(id,match);
    }
  }
  return matches;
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

// 裏のサービスに記録がある会話へ --remote-control を付けて開くと、同じ会話ではなく写しになる。
// フラグは記録の respawnFlags から引き継がれる。記録に無い会話はスマホから見えなくなるので付けて開く。
function resumeFlags(home, id, now) {
  const jobsDir = path.join(home, '.claude', 'jobs', id.slice(0, 8).toLowerCase());
  const statePath = path.join(jobsDir, 'state.json');
  try {
    const raw = fs.readFileSync(statePath, 'utf8');
    const state = JSON.parse(raw);
    if (state && typeof state === 'object' && typeof state.sessionId === 'string' &&
        state.sessionId.toLowerCase() === id.toLowerCase() &&
        Array.isArray(state.respawnFlags) && state.respawnFlags.includes('--remote-control')) {
      // 止まり切る前（15秒以内）に開くと写しができるので次の回へ回す
      const lastAt = state.lastTerminalAt || state.updatedAt;
      if (lastAt) {
        const lastMs = new Date(lastAt).getTime();
        if (Number.isFinite(lastMs) && now - lastMs < 15000) return null;
      }
      return ['--bg', '--resume', id];
    }
  } catch { /* ファイルなし・壊れ・不一致 → 従来の引数 */ }
  return ['--bg', '--resume', id, '--remote-control'];
}

// 全件で同じ締切を共有。ページ取得や起動が応答しない場合も次の段へ進む。
async function attempt({home,now,end,env,diagnoseOnly,clock=()=>now,api=sessions,start=launch,
  files=sessionFiles,pollMs=1500,waitMs=45000,sleep=wait,processes=liveSessionIds}) {
  // 起動前の確認（API・プロセス一覧）は最大25秒。記録ファイルを待つ45秒は起動後から数える。
  let deadline=Math.min(end,Date.now()+25000);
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
  const inspect = ()=>bounded(Math.min(deadline,Date.now()+12000),
    async signal=>byRemoteId(await api(home,signal)));
  const before = await inspect();
  for (const [id,row] of targets) {
    const session = before?.get(stripId(row.rcId));
    if (session && (session.connection_status!=='disconnected' || session.status==='archived' ||
        session.title?.includes('【閉じて可】'))) targets.delete(id);
  }
  const count = targets.size;
  if (!count) return {count,launched:0};
  const live=await bounded(Math.min(deadline,Date.now()+10000),processes);
  if (!live) return {count,launched:0,unknown:count};
  for (const id of targets.keys()) if (live.has(id.toLowerCase())) targets.delete(id);
  let running=count-targets.size;
  if (!targets.size || diagnoseOnly) return {count,running,launched:0};
  deadline=Math.min(end,Date.now()+Math.min(45000,waitMs));
  const commands=new Map(), launched=new Map(), fixed=new Map();
  const stop=child=>{
    if (child && child.exitCode==null && child.signalCode==null && !child.killed) child.kill();
  };
  let matches=new Map();
  try {
    await Promise.all([...targets.values()].map(async row=>{
      const started=clock();
      // 止まり切る前（15秒以内）に開くと写しができるので次の回へ回す
      const resumeArgs = resumeFlags(home, row.id, now);
      if (resumeArgs === null) {
        running++;
        targets.delete(row.id); // 結果の書き込みからも外し、pending を変えない
        return;
      }
      const child=await bounded(Math.min(deadline,Date.now()+15000),async signal=>{
        const handle=await start('claude',resumeArgs,
          {cwd:row.cwd,env,windowsHide:true,stdio:'ignore'});
        if (signal.aborted) stop(handle);
        return handle;
      });
      if (!child) return;
      const cmd={child,started,failed:child.signalCode!=null || (child.exitCode!=null && child.exitCode!==0)};
      child.once('exit',code=>{ if (code!==0) cmd.failed=true; });
      child.once('error',()=>{ cmd.failed=true; });
      commands.set(row.id,cmd);
    }));
    // 一部だけ起動した場合も、残りを待つ間に接続を確認する。
    let checking;
    const checkedBridges=new Set();
    // 裏のサービスが詰まると起動コマンドは異常終了しても会話は立ち上がるため、記録ファイルが出るまで待つ。
    // 起動コマンドが自分で異常終了した会話（存在しないID等）は待たない。
    const waiting=()=>[...commands].some(([id,cmd])=>!cmd.failed && !matches.has(id));
    while (Date.now()<deadline && waiting()) {
      const records=await bounded(deadline,signal=>files(home,signal));
      if (Array.isArray(records)) matches=matchSessions([...records,...matches.values()],commands,targets);
      if (matches.size && !checking) {
        for (const row of matches.values()) checkedBridges.add(row.bridgeSessionId);
        checking=inspect();
      }
      if (!waiting()) break;
      await sleep(Math.max(0,Math.min(pollMs,deadline-Date.now())));
    }
    let current=await checking;
    if ([...matches.values()].some(row=>!checkedBridges.has(row.bridgeSessionId))) {
      current=await inspect() ?? current;
    }
    for (const [id,record] of matches) {
      const resumedAs=record.sessionId.toLowerCase();
      const resumedRcId=record.bridgeSessionId;
      launched.set(id,resumedAs);
      if (typeof resumedRcId==='string' && resumedRcId &&
          current?.get(stripId(resumedRcId))?.connection_status==='connected') {
        fixed.set(id,{resumedAs,resumedRcId});
      }
    }
    // 裏のサービスが遅いと会話の記録は数分後に出る（000 実測 12/28: 1分半〜6分半）。
    // 起動コマンドを出せた会話は確認待ちにし、見張りが launchedAt 以降の記録で照合する。
    for (const [id,cmd] of commands) if (!launched.has(id) && !cmd.failed) launched.set(id,id.toLowerCase());
  } finally {
    for (const {child} of commands.values()) stop(child);
  }
  // 起動中に監視側が別の切断を記録した場合は上書きしない。
  const latest = readRows(file);
  for (const row of latest) {
    const original = targets.get(row?.id);
    if (original && original.disconnectedSince===row.disconnectedSince && original.rcId===row.rcId && !row.resolvedAt) {
      row.attemptedAt = new Date(now).toISOString();
      row.result = fixed.has(row.id) ? 'fixed' : launched.has(row.id) ? 'launched' : 'failed';
      if (row.result==='launched') {
        row.launchedAt=new Date(commands.get(row.id).started).toISOString();
        row.resumedAs=launched.get(row.id);
      }
      if (fixed.has(row.id)) Object.assign(row,fixed.get(row.id));
    }
  }
  writeJson(file,latest);
  return {count,running,fixed:fixed.size,launched:launched.size-fixed.size};
}
