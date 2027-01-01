#!/usr/bin/env node
import fs from 'node:fs';
import { createInterface } from 'node:readline';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { isEntry } from './is-entry.mjs';
import { ensureFixedWorkspace } from './lib/vscode-fixed-workspace.mjs';
import { spawnSync } from 'node:child_process';
import { pcNumber } from './claude-code-recover.mjs';
import { available, config, deliver, preflight, requestBody } from './desk-stall-relay.mjs';
import { loadRoutes } from './lib/human-ask.mjs';
import { redactAll } from './lib/redact.mjs';
import { listMessages, sendMessage } from './beeper-api.mjs';
import { afterSendCleanup } from './send-consistency-check.mjs';
import { addItem } from './kim-inbox.mjs';
import { localIndex } from './reopen-lost-sessions.mjs';
import { unusedStandby, stripId } from './mobile-standby-status.mjs';
import { sessions, byRemoteId, pendingPath, readRows, writeJson, uuid, liveSessionIds,
  awaitingConnection, resumedSession, sessionFiles, launchedRecord } from './lib/rc-sessions.mjs';

const minute = 60000;
const source = 'rc-stall-relay';
const iso = t=>new Date(t).toISOString();
const jst = t=>iso(t+9*3600000).slice(0,19).replace('T',' ');
const clean = s=>redactAll(s).replace(/[\w.+%-]+@[\w.-]+\.[a-z]+/gi,'[REDACTED]')
  .replace(/(?<![\w-])(?:\+81[- ]?|0)\d{1,4}[- (]?\d{1,4}[- )]?\d{4}(?![\w-])/g,'[REDACTED]');

export function body(batch,now) {
  const blocks = batch.map(p=>{
    const reason = p.id==='api' ? 'Remote Control の状態確認不能' : 'Remote Control 切断';
    const target = p.id==='api' ? '' : '対象: '+p.title+'（'+p.id.slice(-8)+'）。';
    const last = p.last==null ? '不明' : jst(p.last)+' 日本時間';
    return '止まっているPC: 000（理由: '+reason+'、'+Math.floor((now-p.since)/minute)+
      '分前から。'+target+'最後の応答 '+last+'）'+(p.staleProcess?'プロセスは残っているが30分以上動きがない。':'');
  });
  blocks.push('お願い: 000 で①から進めてください。①の復旧プログラムは Remote Control の再接続も行います。');
  return requestBody(blocks,'Remote Control の見張り');
}

function selected(row,now) {
  const title = String(row.title??'').trim();
  if (row.status==='archived' || title.includes('【閉じて可】')) return false;
  const standby = unusedStandby(row);
  // 別のPC番号を名乗る会話だけ除く。`claude --bg` の会話は題名が自動で付け替えられ頭の番号が消えるため、
  // 頭の無い会話も対象にし、このPCのものかは手元の会話記録の有無（candidates）で確かめる。
  if (/^\d{3}[｜|]/.test(title) && !/^000[｜|]/.test(title)) return false;
  const last = Date.parse(row.last_event_at??row.updated_at??row.created_at);
  return standby || (last<=now && now-last<=86400000);
}

// JSONL の同期読み込みを別スレッドに隔離し、大量の記録があっても監視の締切を守る。
function projectIndex(base,signal,sinceMs,includeIds) {
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL(import.meta.url),{workerData:{base,sinceMs,includeIds}});
    const stop=()=>worker.terminate();
    signal.addEventListener('abort',stop,{once:true});
    worker.once('message',resolve);
    worker.once('error',reject);
    worker.once('exit',()=>{
      signal.removeEventListener('abort',stop);
      reject(Error('index worker exited'));
    });
  });
}

function rememberBridges(state,files,list,now) {
  const entries=new Map();
  function add(rc,sessionId,cwd,startedAt) {
    const key=stripId(rc);
    if (typeof rc!=='string' || !key || typeof sessionId!=='string' || !uuid.test(sessionId) ||
        !Number.isFinite(startedAt) || startedAt>now || now-startedAt>7*86400000) return;
    if (entries.has(key) && entries.get(key).startedAt>startedAt) return;
    entries.set(key,{sessionId:sessionId.toLowerCase(),cwd:typeof cwd==='string'?cwd:'',startedAt});
  }
  for (const [key,r] of Object.entries(state.bridges??{})) add(key,r?.sessionId,r?.cwd,r?.startedAt);
  // 巡回のたびに古い復旧記録の期限を延ばさない。
  for (const r of list) if (['fixed','launched'].includes(r.result))
    add(r.resumedRcId,r.resumedAs,r.cwd,Date.parse(r.launchedAt??r.attemptedAt??r.createdAt??r.resolvedAt??r.disconnectedSince));
  for (const r of files) add(r?.bridgeSessionId,r?.sessionId,r?.cwd,r?.startedAt);
  state.bridges=Object.fromEntries([...entries].sort((a,b)=>b[1].startedAt-a[1].startedAt).slice(0,500));
}

// 複製には bridge 行がない。該当する記録だけ最初の user 行まで読む。
async function copyIndex(base,ids,signal) {
  const found=new Map(), projects=join(base,'projects');
  if (!ids.size) return found;
  for (const dir of await fs.promises.readdir(projects,{withFileTypes:true})) {
    if (!dir.isDirectory() || dir.name==='_deleted-backup' || dir.name.toLowerCase()==='private') continue;
    const path=join(projects,dir.name);
    for (const file of await fs.promises.readdir(path,{withFileTypes:true})) {
      const id=file.name.slice(0,-6).toLowerCase();
      if (!file.isFile() || !file.name.endsWith('.jsonl') || !ids.has(id)) continue;
      const name=join(path,file.name);
      try {
        const {mtimeMs}=await fs.promises.stat(name);
        const input=fs.createReadStream(name,{encoding:'utf8',signal});
        let hasConversation=false;
        try {
          for await (const line of createInterface({input,crlfDelay:Infinity})) {
            if (!/"type"\s*:\s*"user"/.test(line)) continue;
            try { if (JSON.parse(line)?.type==='user') { hasConversation=true; break; } }
            catch { /* 書き込み途中 */ }
          }
        } finally { input.destroy(); }
        found.set(id,{id,mtimeMs,hasConversation});
        ids.delete(id);
        if (!ids.size) return found;
      } catch { signal.throwIfAborted(); }
    }
  }
  return found;
}

async function candidates(rows,base,now,index,signal,bridges,files) {
  const eligible = [...rows.values()].filter(r=>selected(r,now));
  const found = new Map();
  if (!eligible.some(r=>r.connection_status==='disconnected')) return found;
  const standby=new Set(eligible.filter(unusedStandby).map(row=>stripId(row.id)));
  const includeIds=new Set(files.filter(r=>uuid.test(r?.sessionId) && r.bridgeSessionId &&
    standby.has(stripId(r.bridgeSessionId))).map(r=>r.sessionId));
  const locals = await index(base,signal,now-86400000,includeIds);
  signal.throwIfAborted();
  const direct=row=>locals.get(row.id) ?? locals.get('cse_'+stripId(row.id)) ?? locals.get('session_'+stripId(row.id));
  const copies=await copyIndex(base,new Set(eligible.filter(row=>!direct(row))
    .map(row=>bridges[stripId(row.id)]?.sessionId).filter(Boolean)),signal);
  for (const row of eligible) {
    const cached=bridges[stripId(row.id)];
    const copy=copies.get(cached?.sessionId);
    const local=direct(row) ?? (copy && {...copy,cwd:cached.cwd});
    if (!local || !uuid.test(local.id) || (!local.hasConversation && !unusedStandby(row))) continue;
    const last = Date.parse(row.last_event_at??row.updated_at??row.created_at);
    const item = {id:local.id,mtimeMs:local.mtimeMs,rcId:clean(row.id),cwd:clean(local.cwd??''),last:Number.isFinite(last)?last:null,
      title:[...clean(row.title).replace(/[\p{Cc}\p{Cf}]/gu,' ')].slice(0,30).join('')};
    // 同じ会話を再開して別の bridge が生きていれば古い切断を拾わない。
    const prev = found.get(item.id);
    if (!prev || row.connection_status==='connected' || (!prev.connected && item.last>prev.last))
      found.set(item.id,{...item,connected:row.connection_status!=='disconnected'});
  }
  return found;
}

export async function run(opts={}) {
  const {home=homedir(),pc=pcNumber(),now=Date.now,thresholdMinutes=10,dryRun=false,
    api=sessions,index=projectIndex,processes=liveSessionIds,records=sessionFiles,online=available,kim=addItem,print=console.log,
    chatID=config.relayChat,check=preflight,send=sendMessage,read=listMessages,cleanup=afterSendCleanup}=opts;
  if (pc!=='000') return 0;
  const base=join(home,'.claude'), pending=pendingPath(home);
  const file=join(dirname(pending),'state.json'), lock=file+'.lock';
  const time=now(), log={at:iso(time),events:[]};
  const event=status=>log.events.push(status);
  const controller=new AbortController(), signal=controller.signal;
  let locked=false,state;
  function save() {
    signal.throwIfAborted();
    if (!dryRun) writeJson(file,state);
  }
  async function alert(items,why) {
    const fresh=items.filter(p=>!p.notified);
    if (!fresh.length || dryRun) return;
    signal.throwIfAborted();
    const labels=fresh.map(p=>p.id==='api'?'状態確認不能':p.title+'（'+p.id.slice(-8)+'）');
    const item={kind:'info',priority:'high',forceKind:true,source,
      text:'000 Remote Control '+labels.join('、')+'。'+why,
      dedupeKey:source+':'+fresh.map(p=>p.id+':'+p.since).sort().join(',')};
    if (!(await kim(home,item,{lockWaitMs:3000}))?.id) throw Error('inbox');
    for (const p of fresh) p.notified=true;
    save();
  }
  async function tick() {
    if (!Number.isFinite(thresholdMinutes) || thresholdMinutes<0) return 1;
    if (!dryRun) {
      fs.mkdirSync(dirname(file),{recursive:true});
      if (fs.existsSync(lock) && time-fs.statSync(lock).mtimeMs>120000) fs.unlinkSync(lock);
      try { fs.writeFileSync(lock,'',{flag:'wx'}); locked=true; }
      catch (e) { if (e.code==='EEXIST') return 0; throw e; }
    }
    state=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{pcs:{},errors:0};
    const {pcs}=state;
    const recordsNow=await Promise.resolve().then(()=>records(home,signal)).catch(()=>[]);
    const files=Array.isArray(recordsNow)?recordsNow:[];
    rememberBridges(state,files,readRows(pending),time);
    let rows;
    try { rows=byRemoteId(await api(home,AbortSignal.any([signal,AbortSignal.timeout(45000)]))); }
    catch {
      event('Remote Control の状態確認不能');
      state.errors++;
      pcs.api??={id:'api',since:time,relayCount:0,last:state.lastOk};
    }
    signal.throwIfAborted();
    const active=[];
    const found=rows && await candidates(rows,base,time,index,signal,state.bridges,files);
    const live=found && [...found.values()].some(item=>!item.connected) ? await processes(signal) : null;
    signal.throwIfAborted();
    const list=readRows(pending);
    const recovered=state.recovered??={};
    const waiting=new Set();
    const lookupDeadline=Date.now()+10000;
    const connected=rc=>rows?.get(stripId(rc))?.connection_status==='connected';
    let changed=false;
    for (const row of list) {
      const p=pcs[row.id];
      if (!rows || row.resolvedAt || !['fixed','launched'].includes(row.result) ||
          !p || p.rcId!==row.rcId || row.disconnectedSince!==iso(p.since)) continue;
      let bridge;
      if (!connected(row.rcId)) {
        if (row.resumedRcId && connected(row.resumedRcId)) bridge=row.resumedRcId;
        else if (uuid.test(row.resumedAs) || /^[\da-f]{8}$/i.test(row.resumedAs)) {
          const actual=await resumedSession(home,row.cwd??'',row.resumedAs.toLowerCase(),lookupDeadline,connected);
          signal.throwIfAborted();
          bridge=actual.bridges.find(connected);
          if (bridge) row.resumedAs=actual.id;
        }
        // 起動時に記録が間に合わなかった確認待ちは、作業場所と起動時刻で複製先を探す（他の行が使った会話は除く）。
        if (!bridge && row.result==='launched') {
          const claimed=new Set(list.filter(r=>r!==row && r.resumedAs).map(r=>String(r.resumedAs).toLowerCase()));
          const found=launchedRecord(files.filter(r=>!claimed.has(String(r?.sessionId).toLowerCase())),row);
          if (found && connected(found.bridgeSessionId)) {
            bridge=found.bridgeSessionId;
            row.resumedAs=found.sessionId.toLowerCase();
          }
        }
        if (!bridge) {
          if (awaitingConnection(row,time)) waiting.add(row.id);
          continue;
        }
        row.resumedRcId=bridge;
      }
      event('復旧 '+row.id.slice(-8));
      recovered[row.id]=row.rcId;
      delete pcs[row.id];
      if (!row.resolvedAt) {
        row.resolvedAt=iso(time);
        changed=true;
      }
    }
    if (rows) {
      state.errors=0;
      state.lastOk=time;
      // 複製後も元の切断はAPIに残る。元RCの再接続を観測したら次の切断を拾う。
      for (const [id,rcId] of Object.entries(recovered)) {
        const remote=rows.get(stripId(rcId));
        if (remote?.connection_status==='connected' || remote?.status==='archived') delete recovered[id];
        else if (found.get(id)?.rcId===rcId) found.delete(id);
      }
      if ([...found.values()].some(item=>!item.connected)) {
        for (const [id,item] of found) {
          if (item.connected) continue;
          const running=live?.has(id.toLowerCase());
          const recent=time-item.mtimeMs<30*minute;
          if (running!==false && recent) {
            event('作業中のため見送り '+id);
            found.delete(id);
          } else item.staleProcess=running===true && !recent;
        }
      }
      for (const [id,p] of Object.entries(pcs)) {
        // 起動直後はプロセスだけが先に現れる。候補から外れても確認待ちを消さない。
        if (waiting.has(id) && !found.has(id)) continue;
        if (id==='api' || !found.has(id) || found.get(id).connected || found.get(id).rcId!==p.rcId) {
          if (id==='api' || found.get(id)?.connected || rows.get(stripId(p.rcId))?.connection_status==='connected')
            event('復旧 '+id.slice(-8));
          delete pcs[id];
        }
      }
      for (const item of found.values()) {
        if (item.connected) continue;
        const p=pcs[item.id]??={since:time,relayCount:0};
        Object.assign(p,item);
        if (!waiting.has(item.id) && time-p.since>=thresholdMinutes*minute) active.push(p);
      }
      if (!dryRun) {
        for (const row of list) {
          if (!row.resolvedAt && (!pcs[row.id] || pcs[row.id].rcId!==row.rcId)) {
            row.resolvedAt=iso(time);
            changed=true;
          }
        }
        for (const {id,rcId,cwd,title,since} of active) {
          const old=list.find(r=>r.id===id && !r.resolvedAt);
          if (old && old.disconnectedSince===iso(since)) continue;
          if (old) old.resolvedAt=iso(time);
          list.push({id,rcId,cwd,title,disconnectedSince:iso(since),createdAt:iso(time)});
          changed=true;
        }
      }
    } else if (state.errors>=3) active.push(pcs.api);
    if (changed && !dryRun) writeJson(pending,list);
    save();
    await alert(Object.values(pcs).filter(p=>p.firstRelayAt!=null && time-p.firstRelayAt>=30*minute),
      '初回の復旧依頼から30分以上経過し、復旧を確認できていません。');
    const batch=active.filter(p=>!p.uncertain && (!p.relayCount || p.relayCount<3 && time-p.relayedAt>=60*minute));
    if (!batch.length) return !rows && state.errors<3 ? 1 : 0;
    const text=body(batch,time);
    if (dryRun) { log.body=text; return 0; }
    let ready=false;
    try { ready=await online(); } catch { /* 通知へ切り替える */ }
    if (!ready) {
      event('Beeper 利用不可');
      await alert(batch,'Beeper が使えず自動復旧を依頼できません。');
      return 2;
    }
    const routesConfig=opts.routesConfig??loadRoutes();
    if (!chatID || !routesConfig.aiChats?.includes(chatID)) return 2;
    signal.throwIfAborted();
    const ids=batch.map(p=>p.id).sort();
    const attempts=ids.map(id=>[id,pcs[id].since,pcs[id].relayCount+1]);
    return deliver({source,chatID,text,attempts,check,home,routesConfig,signal,ids,pcs,now,save,
      checkpoint:async()=>{},send,read,readWait:opts.readWait,cleanup,event,state,
      failure:async(key,why,code)=>{
        event(why);
        state[key]=(state[key]??0)+1;
        save();
        if (state[key]>=3) await alert(batch,'復旧依頼を送信前の点検で保留しました。');
        return code;
      }});
  }
  let timer;
  try {
    const timeout=new Promise((_,reject)=>{
      timer=setTimeout(()=>{controller.abort();reject(Error());},109000);
    });
    log.exitCode=await Promise.race([tick(),timeout]);
  } catch { event(signal.aborted?'制限時間超過':'処理失敗'); log.exitCode=1; }
  finally {
    clearTimeout(timer);
    if (locked) fs.unlinkSync(lock);
  }
  const line=JSON.stringify(log,(_,v)=>typeof v==='string'?clean(v):v);
  if (!dryRun && locked) {
    fs.mkdirSync(join(base,'logs'),{recursive:true});
    fs.appendFileSync(join(base,'logs',source+'-'+jst(time).slice(0,10)+'.log'),line+'\n',{mode:0o600});
  }
  print(line);
  return log.exitCode;
}

if (!isMainThread && isEntry(import.meta.url)) {
  const {base,sinceMs,includeIds}=workerData;
  parentPort.postMessage(localIndex(base,undefined,{sinceMs,includeIds}));
} else if (isEntry(import.meta.url)) {
  const {values}=parseArgs({options:{'dry-run':{type:'boolean'},json:{type:'boolean'},
    'threshold-minutes':{type:'string',default:'10'}}});
  // 既存の5分ごとの見張りで、000 の VS Code の開き先も確認・修正する。
  try {
    const workspaceResult=await ensureFixedWorkspace({
      dryRun:values['dry-run'],
      nightlyRunning:()=>{
        const psQuery="@(@(Get-ScheduledTask -TaskName OrgiastNightlyReloadVSCode -ErrorAction SilentlyContinue | Where-Object State -eq 'Running').Count)";
        const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',psQuery],
          {encoding:'utf8',windowsHide:true,timeout:15000});
        if(r.error || r.status!==0)return true;
        return Number(String(r.stdout).trim())>0;
      }
    });
    if(!values['dry-run'] && workspaceResult.status!=='other-pc'){
      const h=homedir();
      fs.mkdirSync(join(h,'.claude','logs'),{recursive:true});
      fs.appendFileSync(join(h,'.claude','logs','vscode-fixed-workspace-'+jst(Date.now()).slice(0,10)+'.log'),
        JSON.stringify({at:iso(Date.now()),...workspaceResult}) + String.fromCharCode(10));
    }else if(values['dry-run']) console.error(JSON.stringify({workspace:workspaceResult}));
  }catch(e){
    try{
      const h=homedir();
      fs.mkdirSync(join(h,'.claude','logs'),{recursive:true});
      fs.appendFileSync(join(h,'.claude','logs','vscode-fixed-workspace-'+jst(Date.now()).slice(0,10)+'.log'),
        JSON.stringify({at:iso(Date.now()),status:'error',reason:String(e.message||e)}) + String.fromCharCode(10));
    }catch{}
  }
  const code=await run({dryRun:values['dry-run'],thresholdMinutes:Number(values['threshold-minutes'])});
  process.stdout.write('',()=>process.exit(code));
}
