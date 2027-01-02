import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ensureFixedWorkspace, fixedWorkspace, correctionBlocker } from './lib/vscode-fixed-workspace.mjs';
import { restoreSnapshot } from './reload-snapshot.mjs';

const good={handle:'1',title:'Chat - orgiast (Workspace) - Visual Studio Code'};
const bad={handle:'2',title:'Chat - c--Users-uers-Downloads-CLAUDE-md-- - Visual Studio Code'};

function fixture(t){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'fixed-workspace-'));
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 fs.mkdirSync(path.join(home,'.claude','sessions'),{recursive:true});
 const dir=path.join(home,'Downloads','CLAUDE.md配布');
 fs.mkdirSync(dir,{recursive:true});
 const ws=path.join(dir,'orgiast.code-workspace');
 fs.writeFileSync(ws,'{}');
 const env={COMPUTERNAME:'000KIMPC',USERPROFILE:home,APPDATA:path.join(home,'AppData','Roaming')};
 return {home,env,ws};
}
function sim(f,initial){
 let windows=[...initial];const calls=[];
 return {calls,deps:{
  env:f.env,home:f.home,
  list:()=>[...windows],
  open:()=>{calls.push('open');if(!windows.includes(good))windows.push(good);},
  close:ws=>{calls.push('close');windows=windows.filter(w=>!ws.some(x=>x.handle===w.handle));},
  wait:async()=>{},
 }};
}

test('000 opens fixed workspace before closing a mismatched idle window',async t=>{
 const f=fixture(t),s=sim(f,[bad]);
 const r=await ensureFixedWorkspace(s.deps);
 assert.equal(r.status,'corrected');
 assert.deepEqual(s.calls,['open','close','open']);
});
test('correct workspace and closed VS Code are left unchanged',async t=>{
 const f=fixture(t);
 for(const initial of [[good],[]]){
  const s=sim(f,initial);await ensureFixedWorkspace(s.deps);assert.deepEqual(s.calls,[]);
 }
});
test('busy session keeps the mismatched window open',async t=>{
 const f=fixture(t),s=sim(f,[bad]);
 fs.writeFileSync(path.join(f.home,'.claude','sessions','10.json'),JSON.stringify({pid:process.pid,entrypoint:'claude-vscode',status:'busy'}));
 const r=await ensureFixedWorkspace(s.deps);
 assert.equal(r.status,'deferred');assert.deepEqual(s.calls,['open']);
});
test('unsaved backup prevents closing',async t=>{
 const f=fixture(t),s=sim(f,[bad,good]);
 const b=path.join(f.env.APPDATA,'Code','Backups','x');fs.mkdirSync(b,{recursive:true});fs.writeFileSync(path.join(b,'file'),'x');
 assert.equal((await ensureFixedWorkspace(s.deps)).status,'deferred');assert.deepEqual(s.calls,[]);
});
test('dry run and other PCs do not change windows',async t=>{
 const f=fixture(t),s=sim(f,[bad]);
 assert.equal((await ensureFixedWorkspace({...s.deps,dryRun:true})).status,'would-correct');
 assert.equal((await ensureFixedWorkspace({...s.deps,env:{...f.env,COMPUTERNAME:'011NEXT'}})).status,'other-pc');
 assert.deepEqual(s.calls,[]);
});
test('failed opening of fixed workspace never closes existing window',async t=>{
 const f=fixture(t),s=sim(f,[bad]);
 const r=await ensureFixedWorkspace({...s.deps,open:()=>s.calls.push('open')});
 assert.equal(r.status,'failed');assert.deepEqual(s.calls,['open']);
});
test('missing fixed workspace raises instead of falling back',t=>{
 const f=fixture(t);fs.unlinkSync(f.ws);
 assert.throws(()=>fixedWorkspace(f),/固定ワークスペース/);
});
test('nightly restore opens only session URIs on 000 and preserves other PCs',async t=>{
 const f=fixture(t),base=path.join(f.home,'.claude');
 const snap=path.join(f.home,'snap.json');
 const ids=['one','two'];
 fs.writeFileSync(snap,JSON.stringify({version:1,sessions:ids.map((id,i)=>({sessionId:id,cwd:i?'C:\\Users\\uers\\.claude\\telegram-desk\\rc-watch':'C:\\Users\\uers\\.claude\\projects\\records'}))}));
 for(const fixed of [f.ws,null]){
  const calls=[];
  for(const id of ids)fs.writeFileSync(path.join(base,'sessions',id+'.json'),JSON.stringify({pid:process.pid,sessionId:id}));
  const result=await restoreSnapshot(snap,{base,codeCli:'C:\\Code\\bin\\code.cmd',
   spawn:(cmd,args)=>{calls.push(args.at(-1));
    const id=ids.find(id=>args.at(-1).includes('session='+id));
    if(id)fs.writeFileSync(path.join(base,'sessions',id+'.json'),JSON.stringify({pid:process.pid,sessionId:id,bridgeSessionId:'bridge'}));
    return {status:cmd==='explorer.exe'?1:0};},
   wait:async()=>{},fixedWorkspacePath:fixed,listWorkspaceWindows:()=>[good]});
  assert.equal(result.connected.length,2);
  if(fixed){
   assert.deepEqual(calls,ids.map(id=>'vscode://anthropic.claude-code/open?session='+id));
  }else{
   assert.equal(calls.length,4);
   assert.ok(calls[0].includes('--reuse-window'));
   assert.ok(calls[0].includes('projects\\records') || calls[0].includes('projects'));
  }
 }
});
