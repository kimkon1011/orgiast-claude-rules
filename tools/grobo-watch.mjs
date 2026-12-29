#!/usr/bin/env node
import fs from 'node:fs';
import { homedir } from 'node:os';
import { join,dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { isEntry } from './is-entry.mjs';
import { acquireLock } from './lib/progress-file-lock.mjs';
import { deskPc } from './telegram-desk-runner-start.mjs';
import { isKimDelivered } from './lib/kim-delivery.mjs';
import { fleet,settings,recordWatchFailure } from './lib/watch-fleet.mjs';

function powershell(command,app) {
  return execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',"$ErrorActionPreference='Stop'; "+command],
    {windowsHide:true,timeout:12000,encoding:'utf8',env:{...process.env,WATCH_NAME:app.process,WATCH_RUN:app.run||'',WATCH_PACKAGE:app.package||''}});
}

export function signInEvidence(processes,{pid,startedAtMs,signedIn}) {
  if (typeof signedIn!=='boolean') return undefined;
  // 古い「ログアウト」は無限起動を防ぐため、プロセス消失後も尊重する。
  if (!processes.length && !signedIn) return false;
  if (processes.some(p=>p.pid===pid && Math.abs(p.start-startedAtMs)<60000)) return signedIn;
}

const runPattern=String.raw`^\s*(?:"([^"]+\.exe)"|([^"]+?\.exe))(?:\s+(.*))?$`;

export function probe(app,home) {
  const {processes,installed}=JSON.parse(powershell(String.raw`
    $session=(Get-Process -Id $PID).SessionId
    $list=@(Get-Process | Where-Object { $_.SessionId -eq $session -and $_.ProcessName -eq $env:WATCH_NAME } |
      ForEach-Object { @{pid=$_.Id;start=([DateTimeOffset]$_.StartTime).ToUnixTimeMilliseconds()} })
    $result=@{processes=$list}
    # 動いていれば入っている。導入の判定は、プロセスが無いときだけ行う（毎回の負荷を増やさない）。
    if ($list.Count -eq 0) { try {
      if ($env:WATCH_PACKAGE) {
        $result.installed=[bool](Get-AppxPackage -Name $env:WATCH_PACKAGE)
      } elseif ($env:WATCH_RUN) {
        $key='HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
        $found=$false
        if (Test-Path -LiteralPath $key) {
          $run=(Get-ItemProperty -LiteralPath $key).($env:WATCH_RUN)
          if ($run -match '${runPattern}') {
            $exe=[Environment]::ExpandEnvironmentVariables([string]$Matches[1]+[string]$Matches[2])
            $found=Test-Path -LiteralPath $exe -PathType Leaf
          }
        }
        $result.installed=$found
      }
    } catch {} }
    ConvertTo-Json -InputObject $result -Compress`,app));
  const result={running:processes.length>0};
  if (typeof installed==='boolean') result.installed=installed;
  if (app.activity) {
    try { result.activity=fs.statSync(join(home,app.activity)).mtimeMs; } catch {}
  }
  if (app.status) {
    try {
      const record=JSON.parse(fs.readFileSync(join(process.env.APPDATA,app.status),'utf8'));
      result.signedIn=signInEvidence(processes,record);
    } catch { /* 起動直後や旧版は未確認 */ }
  }
  return result;
}

function launch(app) {
  powershell(String.raw`
    if ($env:WATCH_PACKAGE) {
      $pkg=Get-AppxPackage -Name $env:WATCH_PACKAGE
      $appId=($pkg | Get-AppxPackageManifest).Package.Applications.Application | Select-Object -First 1 -ExpandProperty Id
      if (!$appId) { throw 'package missing' }
      Start-Process explorer.exe -ArgumentList ("shell:AppsFolder\"+$pkg.PackageFamilyName+"!"+$appId)
    } else {
      $run=Get-ItemPropertyValue 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name $env:WATCH_RUN
      if ($run -notmatch '${runPattern}') { throw 'invalid Run entry' }
      $exe=[Environment]::ExpandEnvironmentVariables([string]$Matches[1]+[string]$Matches[2])
      $arguments=$Matches[3]
      if ([IO.Path]::GetFileNameWithoutExtension($exe) -ne $env:WATCH_NAME -or !(Test-Path -LiteralPath $exe -PathType Leaf)) { throw 'unexpected executable' }
      if ($arguments) { Start-Process -FilePath $exe -ArgumentList $arguments } else { Start-Process -FilePath $exe }
    }`,app);
}

async function notify(home,item) {
  const {addItem,spoolItem}=await import('./kim-inbox.mjs');
  try {
    const saved=await addItem(home,item,{drain:false,lockWaitMs:3000});
    if (saved?.id && !saved.forwardError) return;
  } catch {}
  if (!isKimDelivered(await spoolItem(home,item))) throw Error('通知失敗');
}

export async function watch({home,pc,apps,now=Date.now(),inspect=probe,start=launch,kim=notify}) {
  const file=join(home,'.claude/state/grobo-watch.json');
  fs.mkdirSync(dirname(file),{recursive:true});
  const previous=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{apps:{}};
  const state={pc,checkedAt:now,apps:{}};
  const save=()=>{
    fs.writeFileSync(file+'.tmp',JSON.stringify({...state,apps:{...previous.apps,...state.apps}}),{mode:0o600});
    fs.renameSync(file+'.tmp',file);
  };
  let failed=false;
  for (const [key,app] of Object.entries(apps)) {
    const old=previous.apps[key]||{};
    const s=state.apps[key]={status:'切れている',lastOkAt:old.lastOkAt??null,lastActivityAt:old.lastActivityAt??null,
      attempts:(old.attempts||[]).filter(t=>now-t<3600000),since:old.since??now,notified:old.notified??false,loginBlocked:old.loginBlocked??false};
    let check;
    try { check=await inspect(app,home); } catch { s.reason='プロセス確認失敗'; failed=true; }
    if (check?.activity) s.lastActivityAt=check.activity;
    if (check?.signedIn!==undefined) s.loginBlocked=!check.signedIn;
    if (app.optional===true && check?.running===false && check.installed===false && s.lastOkAt===null) {
      Object.assign(s,{status:'未導入',since:null,notified:false,reason:''});
    } else if (s.loginBlocked) s.reason='ログイン切れ';
    else if (check?.running) {
      if (app.status && check.signedIn!==true) s.reason='サインイン未確認';
      else Object.assign(s,{status:'正常',lastOkAt:now,since:null,notified:false});
    } else if (check?.running===false) {
      s.reason='起動回数上限';
      if (s.attempts.length<3) {
        s.attempts.push(now);
        s.reason='起動要求中';
        save();
        try { await start(app); s.status='起動し直した'; s.reason='次回確認待ち'; }
        catch { s.reason='起動失敗'; failed=true; }
      }
    }
    s.attemptCount=s.attempts.length;
    save();
    if (s.since!==null && now-s.since>=900000 && !s.notified) {
      try {
        await kim(home,{kind:'info',priority:'high',forceKind:true,source:'grobo-watch',
          text:'PC '+pc+' の'+app.label+'が15分以上復旧未確認です（'+s.reason+'）。',dedupeKey:['grobo-watch',pc,key,s.since].join(':')});
        s.notified=true;
        save();
      } catch { failed=true; }
    }
  }
  return {state,failed};
}

export async function main(home=homedir(),opts={}) {
  if ((opts.platform??process.platform)!=='win32') return 0;
  const {pc=deskPc(process.env,home),call=fleet(home),kim=notify,inspect,start}=opts;
  const config=settings();
  if (!config.pcs.includes(pc)) return 0;
  const release=acquireLock(join(home,'.claude/state/grobo-watch.lock'));
  if (!release) return 0;
  try {
    const {state,failed}=await watch({home,pc,apps:config.apps,kim,inspect,start});
    const dir=join(home,'gb-reports');
    fs.mkdirSync(dir,{recursive:true});
    const lines=Object.entries(state.apps).map(([k,s])=>config.apps[k].label+' '+s.status+' '+(s.reason||''));
    fs.writeFileSync(join(dir,'latest-grobo-watch.md'),[pc,new Date(state.checkedAt).toISOString(),...lines,'受信可否は未確認'].join('\n'));
    const data={pc,grobo:state.apps.grobo.status,muse:state.apps.muse.status,beeper:state.apps.beeper.status};
    let shareFailed=false;
    try { await call('apps',data); }
    catch { shareFailed=true; }
    await recordWatchFailure(join(home,'.claude/state/grobo-watch-share.json'),shareFailed,(count,startAt)=>
      kim(home,{kind:'info',priority:'high',forceKind:true,source:'grobo-watch',
        text:`PC ${pc} のアプリの確認結果を${count}回続けて共有できませんでした。`,
        dedupeKey:`grobo-watch:share:${pc}:${startAt}`}));
    return failed?1:0;
  } finally { release(); }
}

if (isEntry(import.meta.url)) {
  const home=homedir();
  const jobs=[main(home)];
  // 主機は既存タスクを使う。副機の巡回はアプリの確認失敗中も続ける。
  if (process.platform==='win32' && process.argv.includes('--scheduled')) {
    const {primary,secondary}=settings();
    const pc=deskPc(process.env,home);
    if (pc===secondary) jobs.push(import('./desk-stall-relay.mjs').then(({run})=>
      run({home,coordinator:{primary,secondary,pc,call:fleet(home)}})));
  }
  const results=await Promise.allSettled(jobs);
  if (results.some(r=>r.status==='rejected'||r.value!==0)) {
    console.error('アプリ監視、停止一覧の巡回または共有に失敗');
    process.exitCode=1;
  }
}
