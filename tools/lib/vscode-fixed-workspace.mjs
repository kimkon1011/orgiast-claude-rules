#!/usr/bin/env node
// 000 の VS Code は常に固定ワークスペースを使う。他の PC の動作は変えない。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { isEntry } from '../is-entry.mjs';

const sleep = ms => new Promise(r => setTimeout(r, ms));
export function isFixedWorkspacePc(env = process.env) {
  return String(env.COMPUTERNAME || os.hostname()).toUpperCase() === '000KIMPC';
}
export function fixedWorkspace({ env = process.env, home = os.homedir(), fsImpl = fs } = {}) {
  if (!isFixedWorkspacePc(env)) return null;
  const file = path.join(env.USERPROFILE || home, 'Downloads', 'CLAUDE.md配布', 'orgiast.code-workspace');
  if (!fsImpl.existsSync(file)) throw Error('000 の固定ワークスペースが見つかりません: ' + file);
  return file;
}

function psListScript(closeHandles = []) {
  const closes = closeHandles.map(h => {
    if (!/^\d+$/.test(String(h.handle))) throw Error('invalid window handle');
    const encoded = Buffer.from(String(h.title), 'utf8').toString('base64');
    return "$want=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + encoded + "')); " +
      "$h=[IntPtr][long]" + h.handle + "; $sb=[Text.StringBuilder]::new(2048); " +
      "[void][OrgiastFixedWorkspaceWin32]::GetWindowText($h,$sb,2048); " +
      "if($sb.ToString() -ceq $want){[void][OrgiastFixedWorkspaceWin32]::PostMessage($h,0x10,[IntPtr]::Zero,[IntPtr]::Zero)}";
  }).join('\n');
  return [
    "$ErrorActionPreference='Stop'",
    "[Console]::OutputEncoding=[Text.Encoding]::UTF8",
    "Add-Type -TypeDefinition @'",
    "using System;",
    "using System.Text;",
    "using System.Collections.Generic;",
    "using System.Diagnostics;",
    "using System.Runtime.InteropServices;",
    "public static class OrgiastFixedWorkspaceWin32 {",
    " public delegate bool EnumProc(IntPtr h, IntPtr l);",
    ' [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);',
    ' [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h,StringBuilder s,int n);',
    ' [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);',
    ' [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);',
    ' [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h,uint m,IntPtr w,IntPtr l);',
    " public static List<string> List(){",
    "  var r=new List<string>();",
    "  EnumWindows((h,l)=>{",
    "   if(IsWindowVisible(h)){",
    "    var s=new StringBuilder(2048);GetWindowText(h,s,2048);var t=s.ToString();",
    '    if(t.EndsWith("Visual Studio Code")){',
    "     uint p;GetWindowThreadProcessId(h,out p);",
    '     try{if(Process.GetProcessById((int)p).ProcessName.Equals("Code",StringComparison.OrdinalIgnoreCase))',
    "       r.Add(h.ToInt64()+\"|\"+Convert.ToBase64String(Encoding.UTF8.GetBytes(t)));}catch{}",
    "    }",
    "   }",
    "   return true;",
    "  },IntPtr.Zero);",
    "  return r;",
    " }",
    "}",
    "'@",
    closes,
    "[OrgiastFixedWorkspaceWin32]::List()"
  ].join("\n");
}
function runPs(script) {
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  const r = spawnSync('powershell.exe', ['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand',encoded],
    {encoding:'utf8',windowsHide:true,timeout:20000});
  if (r.error || r.status !== 0) throw Error('VS Code window check failed: ' + (r.error?.message || String(r.stderr || r.status).slice(0,200)));
  return String(r.stdout || '');
}
export function listWindows() {
  return runPs(psListScript()).split(/\r?\n/).filter(l => /^\d+\|/.test(l)).map(l => {
    const i=l.indexOf('|');
    return {handle:l.slice(0,i),title:Buffer.from(l.slice(i+1),'base64').toString('utf8')};
  });
}
export function isCorrectWindow(w) {
  return /(?:^| - )orgiast \(Workspace\)(?: \[[^\]]*\])? - Visual Studio Code$/.test(w.title);
}

export function openFixedWorkspace({env=process.env,home=os.homedir()}={}) {
  const workspace=fixedWorkspace({env,home});
  const appData=env.APPDATA || path.win32.join(home,'AppData','Roaming');
  const shortcut=path.win32.join(appData,'Microsoft','Windows','Start Menu','Programs','Startup','Orgiast VSCode Workspace.lnk');
  let target=workspace;
  if(fs.existsSync(shortcut)){
    const p=shortcut.replace(/'/g,"''");
    try{
      const out=runPs("[Console]::OutputEncoding=[Text.Encoding]::UTF8\n$l=(New-Object -ComObject WScript.Shell).CreateShortcut('"+p+"')\nWrite-Output $l.TargetPath\nWrite-Output $l.Arguments");
      const ls=out.trim().split(/\r?\n/);
      if(ls.length===2 && /\\Code\.exe$/i.test(ls[0]) && ls[1].replace(/^"|"$/g,'').toLowerCase()===workspace.toLowerCase()) target=shortcut;
    }catch{}
  }
  const encoded=Buffer.from(target,'utf8').toString('base64');
  runPs("$target=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('"+encoded+"')); $q=[char]34; Start-Process -FilePath 'explorer.exe' -ArgumentList ($q+$target+$q)");
  return target;
}

function alive(pid) {
  try { process.kill(Number(pid),0); return true; } catch(e) { return e.code==='EPERM'; }
}
export function correctionBlocker({home=os.homedir(),env=process.env,windows=[],wrong=[],now=Date.now(),fsImpl=fs,isAlive=alive}={}) {
  if(windows.some(w=>/^[\s]*[●•*]/.test(w.title))) return '未保存のファイルがあります';
  const base=path.join(home,'.claude');
  const sessionsDir=path.join(base,'sessions');
  let entries=[];
  try{entries=fsImpl.readdirSync(sessionsDir);}catch(e){if(e.code!=='ENOENT')return 'セッション一覧を読めません';}
  const norm=p=>String(p||'').replace(/\//g,'\\').replace(/\\+$/,'').toLowerCase();
  const appData=env.APPDATA || path.join(home,'AppData','Roaming');

  // storage.json は遅れて保存されるため、補助情報としてのみ使う。
  let stored=[];
  try{
    const st=JSON.parse(fsImpl.readFileSync(path.join(appData,'Code','User','globalStorage','storage.json'),'utf8').replace(/^\uFEFF/,''));
    stored=[...(st.windowsState?.openedWindows||[]),st.windowsState?.lastActiveWindow].filter(Boolean);
  }catch{}
  const wrongFolders=[];
  for(const w of stored){
    if(!w.folder)continue;
    let p;
    try{
      const u=new URL(w.folder);
      p=decodeURIComponent(u.pathname).replace(/^\/([a-z]:)/i,'$1').replace(/\//g,'\\');
    }catch{continue;}
    const label=path.win32.basename(p);
    if(wrong.some(x=>x.title.includes(' - '+label+' - Visual Studio Code') || x.title===label+' - Visual Studio Code')) wrongFolders.push(norm(p));
  }

  for(const f of entries){
    if(!f.endsWith('.json'))continue;
    let s;
    try{s=JSON.parse(fsImpl.readFileSync(path.join(sessionsDir,f),'utf8').replace(/^\uFEFF/,''));}
    catch{return 'セッション情報を読めません';}
    if(s.pid && s.entrypoint==='claude-vscode' && isAlive(s.pid)){
      if(s.status!=='idle')return 'VS Code の Claude Code が作業中です';
      const cwd=norm(s.cwd);
      if(wrongFolders.some(p=>cwd===p || cwd.startsWith(p+'\\'))){
        // 作業中でなくても、直近に使われた会話や Remote Control 接続は切らない。
        const updated=Number(s.statusUpdatedAt||s.updatedAt||0);
        if(updated && now-updated<3*60000)return 'VS Code の Claude Code が直近に更新されています';
        if(s.bridgeSessionId)return '別フォルダのウィンドウで Remote Control が接続されています';
      }
    }
  }
  const backup=path.join(appData,'Code','Backups');
  try{
    for(const d of fsImpl.readdirSync(backup,{withFileTypes:true})){
      if(!d.isDirectory())continue;
      for(const f of fsImpl.readdirSync(path.join(backup,d.name))){
        const p=path.join(backup,d.name,f);
        if(fsImpl.statSync(p).isFile())return 'VS Code に未保存のバックアップがあります';
      }
    }
  }catch(e){if(e.code!=='ENOENT')return '未保存ファイルを確認できません';}
  return null;
}

export async function ensureFixedWorkspace(deps={}) {
  const env=deps.env||process.env, home=deps.home||os.homedir();
  if(!isFixedWorkspacePc(env))return {status:'other-pc'};
  const list=deps.list||listWindows;
  const open=deps.open||(()=>openFixedWorkspace({env,home}));
  const close=deps.close||(ws=>runPs(psListScript(ws)));
  const wait=deps.wait||sleep;
  const blocker=deps.blocker||((windows,wrong)=>correctionBlocker({home,env,windows,wrong}));
  fixedWorkspace({env,home,fsImpl:deps.fsImpl||fs});
  let windows=await list();
  // VS Code 自体を閉じている場合は、意図的な終了として起動しない。
  if(!windows.length)return {status:'vscode-closed'};
  let wrong=windows.filter(w=>!isCorrectWindow(w));
  if(!wrong.length)return {status:'ok'};
  const before=windows.map(w=>w.title);
  if(deps.dryRun)return {status:'would-correct',before};
  if(deps.nightlyRunning?.())return {status:'deferred',reason:'夜間再起動中',before};

  let correct=windows.some(isCorrectWindow);
  if(!correct){
    await open();
    for(let i=0;i<25;i++){
      windows=await list();
      if(windows.some(isCorrectWindow)){correct=true;break;}
      await wait(2000);
    }
  }
  if(!correct)return {status:'failed',reason:'固定ワークスペースの表示を確認できません',before};
  windows=await list();
  wrong=windows.filter(w=>!isCorrectWindow(w));
  if(!wrong.length)return {status:'corrected',before,closed:0};
  const reason=await blocker(windows,wrong);
  if(reason)return {status:'deferred',reason,before};
  await close(wrong);
  for(let i=0;i<8;i++){
    windows=await list();
    if(windows.some(isCorrectWindow) && windows.every(isCorrectWindow)){
      await open();
      return {status:'corrected',before,closed:wrong.length};
    }
    await wait(1000);
  }
  return {status:'deferred',reason:'別フォルダのウィンドウが閉じませんでした',before};
}

if(isEntry(import.meta.url)){
  const result=await ensureFixedWorkspace({dryRun:process.argv.includes('--dry-run')});
  console.log(JSON.stringify(result));
  if(result.status==='failed')process.exitCode=1;
}
