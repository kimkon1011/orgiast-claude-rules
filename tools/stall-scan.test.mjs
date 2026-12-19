import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scan, asAnomalies, formatTable, sessionSummary, probePort } from './stall-scan.mjs';
import { writeJson } from './lib/stuck-dialog-state.mjs';
import * as watcherRepair from './lib/remediate-playbooks/stuck-dialog-watcher.mjs';
import { buildBeacon, fetchBeacons } from './fleet-beacon.mjs';
const now=Date.parse('2026-10-17T01:00:00Z');
function fixture(t){const home=fs.mkdtempSync(path.join(os.tmpdir(),'stall-scan-'));t.after(()=>fs.rmSync(home,{recursive:true,force:true}));return home;}
function put(home,file,value){writeJson(path.join(home,'.claude',file),value);}
const opts=home=>({home,now,label:'test-PC',platform:'win32',expectations:[],taskQuery:()=>[]});
const repoSyncOpts=home=>({...opts(home),platform:'linux',probe:async()=>({listening:true})});
function bootstrapLog(home,date,lines,pid=''){
 const dir=path.join(home,'.claude','logs');fs.mkdirSync(dir,{recursive:true});
 fs.writeFileSync(path.join(dir,`nightly-bootstrap-${date}${pid ? `.${pid}` : ''}.log`),lines.join('\n'));
}
function localStamp(at){
 const date=new Date(at);
 return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')} ${String(date.getHours()).padStart(2,'0')}:${String(date.getMinutes()).padStart(2,'0')}:${String(date.getSeconds()).padStart(2,'0')}`;
}
function bootstrapRepoSyncLog(home,entries,pid=''){
 const byDate=new Map();
 for(const [at,result] of entries){
  const stamp=localStamp(at),date=stamp.slice(0,10);
  if(!byDate.has(date))byDate.set(date,[]);
  byDate.get(date).push(`${stamp} / リポ同期 / ${result}`);
 }
 for(const [date,lines] of byDate)bootstrapLog(home,date,lines,pid);
}
test('aggregate actual signals with no notification or registration',async t=>{
 const home=fixture(t);
 put(home,'state/stuck-dialog-watch.json',{events:[{at:now-1000,kind:'openwith.exe'}]});
 put(home,'heartbeat/stuck-dialog-watch.json',{finishedAt:new Date(now-1000).toISOString(),ok:true});
 put(home,'heartbeat/job.json',{job:'sample',finishedAt:new Date(now-3600000).toISOString(),ok:true,cycleMinutes:5});
 put(home,'provider-cooldown.json',{codex:{until:now+60000,reason:'limit'}});
 put(home,'stalled-session-resume.json',{sessions:{abc:{noProgress:2}}});
 put(home,'stall-scan-servers.json',{servers:[{name:'local',port:4321}]});
 const result=await scan({...opts(home),save:true,expectations:[{log:'missing.log',label:'job',maxAgeHours:1,task:'OrgiastJob'}],taskQuery:()=>[{taskName:'OrgiastJob',status:1,t:new Date(now-3600000).toISOString(),nextRunTime:new Date(now-1800000).toISOString(),state:'Ready',cycleMinutes:5}],probe:async()=>({listening:false,error:'ECONNREFUSED'})});
 assert.deepEqual(new Set(result.rows.map(r=>r.kind)),new Set(['stuck_dialog','heartbeat_stale','log_stale','task_failed','task_missed','server_down']));
 assert.deepEqual(new Set(result.observations.map(r=>r.kind)),new Set(['cooldown','session_unverified']));
 assert.match(formatTable(result),/根拠\(実データ\)/);assert.match(formatTable(result),/4321 ECONNREFUSED/);
 assert.ok(!asAnomalies(result).some(r=>['cooldown','log_stale'].includes(r.type)));
 assert.match(sessionSummary(home,now),/停滞診断: 6件.*参考情報=2件/);assert.match(sessionSummary(home,now+31*3600000),/古い結果/);
});
test('healthy empty scan is silent at SessionStart; no false failure for running/never-run future task',async t=>{
 const home=fixture(t);put(home,'heartbeat/stuck-dialog-watch.json',{finishedAt:new Date(now).toISOString(),ok:true});
 const result=await scan({...opts(home),save:true,taskQuery:()=>[{taskName:'OrgiastFresh',neverRun:true,status:267011,state:'Ready',t:'1999-01-01',nextRunTime:new Date(now+60000).toISOString()},{taskName:'OrgiastBusy',status:267009,running:true,t:new Date(now-3600000).toISOString()}]});
 assert.equal(result.rows.length,0);assert.equal(sessionSummary(home,now),'');
});
test('repo sync stuck for seven hours is reported once, including PID logs',async t=>{
 const home=fixture(t),okAt=now-8*3600000,stoppedAt=now-7*3600000;
 bootstrapRepoSyncLog(home,[[okAt,'ok:origin/main'],[stoppedAt,'skip:dirty worktree preserved']],'1234');
 const result=await scan(repoSyncOpts(home));
 const rows=result.rows.filter(r=>r.kind==='repo_sync_stuck');assert.equal(rows.length,1);
 assert.match(rows[0].evidence,new RegExp(`最後のok=${localStamp(okAt)}; 停止開始=${localStamp(stoppedAt)}; 該当行=1; 最新=skip:dirty`));
 const relaxed=await scan({...repoSyncOpts(home),repoSyncStuckHours:8});
 assert.equal(relaxed.rows.some(r=>r.kind==='repo_sync_stuck'),false);
});
test('repo sync skip followed by ok is healthy',async t=>{
 const home=fixture(t);bootstrapRepoSyncLog(home,[[now-9*3600000,'skip:dirty worktree preserved'],[now-1*3600000,'ok:origin/main']]);
 const result=await scan(repoSyncOpts(home));assert.equal(result.rows.some(r=>r.kind==='repo_sync_stuck'),false);
});
test('repo sync skip for only two hours is healthy',async t=>{
 const home=fixture(t);bootstrapRepoSyncLog(home,[[now-2*3600000,'ng:HEAD mismatch']]);
 const result=await scan(repoSyncOpts(home));assert.equal(result.rows.some(r=>r.kind==='repo_sync_stuck'),false);
});
test('missing repo sync logs are healthy',async t=>{
 const home=fixture(t);const result=await scan(repoSyncOpts(home));assert.equal(result.rows.some(r=>r.kind==='repo_sync_stuck'),false);
});
test('log_stale respects scheduled-task registration for missing logs and keeps stale existing logs',async t=>{
 const home=fixture(t);put(home,'heartbeat/stuck-dialog-watch.json',{finishedAt:new Date(now).toISOString(),ok:true});
 const expectation={log:'sample-job.log',label:'sample job',maxAgeHours:1,task:'OrgiastSampleJob'};
 const task={taskName:'OrgiastSampleJob',running:true,status:267009,state:'Running',t:new Date(now).toISOString()};

 const unregistered=await scan({...opts(home),expectations:[expectation]});
 assert.equal(unregistered.rows.some(r=>r.kind==='log_stale'),false);

 const registered=await scan({...opts(home),expectations:[expectation],taskQuery:()=>[task]});
 assert.equal(registered.rows.some(r=>r.kind==='log_stale'),true);

 fs.mkdirSync(path.join(home,'.claude','logs'),{recursive:true});
 const log=path.join(home,'.claude','logs','sample-job.log');
 fs.writeFileSync(log,'old\n');
 fs.utimesSync(log,new Date(now-2*3600000),new Date(now-2*3600000));
 const stale=await scan({...opts(home),expectations:[expectation],taskQuery:()=>[task]});
 assert.equal(stale.rows.some(r=>r.kind==='log_stale'),true);
});
test('dead watcher, failed query and broken state remain visible; non-Windows skips GUI/task probes',async t=>{
 const home=fixture(t);put(home,'provider-cooldown.json',{});fs.writeFileSync(path.join(home,'.claude/provider-cooldown.json'),'broken');
 const result=await scan({...opts(home),taskQuery:()=>{throw new Error('access denied');}});
 assert.ok(result.rows.some(r=>r.kind==='watcher_dead'));assert.equal(result.rows.filter(r=>r.kind==='scan_error').length,2);
 const linux=await scan({...opts(home),platform:'linux',taskQuery:()=>assert.fail()});assert.ok(!linux.rows.some(r=>r.kind==='watcher_dead'));
});
test('invalid server configuration never probes external targets',async()=>{await assert.rejects(probePort({host:'example.com',port:80}),/不正/);});
test('watcher repair uses injected registration and verifies a new heartbeat',async()=>{
 assert.equal(await watcherRepair.match({type:'watcher_dead'}),true);assert.equal(await watcherRepair.match({type:'stuck_dialog'}),false);
 let registered=false;const ctx={repairDialogWatcher:()=>registered=true,verifyDialogWatcher:()=>registered};
 assert.equal((await watcherRepair.apply({},ctx)).outcome,'fixed');assert.equal(await watcherRepair.verify({},ctx),true);
});
test('beacon carries counts through existing steps accepted by deployed GAS',async t=>{
 const home=fixture(t);put(home,'heartbeat/stuck-dialog-watch.json',{finishedAt:new Date(now).toISOString(),ok:true});put(home,'state/stuck-dialog-watch.json',{events:[{at:now-1}]});
 const beacon=buildBeacon({home,label:'test',now,identity:{hostname:'test',username:'test'},pcMap:{}});
 assert.equal(beacon.stuckDialogs24h,1);assert.ok(beacon.failing.includes('stuck-dialog-watch'));
 assert.match(beacon.steps.find(s=>s.id==='stuck-dialog-watch').reason,/stuckDialogs24h=1/);
});

test('beacon receiver recovers count from existing GAS step payload', async t => {
 const home=fixture(t);fs.mkdirSync(path.join(home,'.claude'),{recursive:true});
 fs.writeFileSync(path.join(home,'.claude/fleet-sheet.env'),'FLEET_SHEET_URL=https://example.test\nFLEET_SHEET_TOKEN=test\n');
 const result=await fetchBeacons({home,fetchImpl:async()=>({ok:true,json:async()=>({ok:true,beacons:[{label:'pc',steps:JSON.stringify([{id:'stuck-dialog-watch',status:'fail',reason:'stuckDialogs24h=22; heartbeat=now'}])}]})})});
 assert.equal(result.ok,true);assert.equal(result.beacons[0].stuckDialogs24h,22);
});

test('closed sessions and cleared provider cooldowns are not reported as still stalled',async t=>{
 const home=fixture(t);put(home,'heartbeat/stuck-dialog-watch.json',{finishedAt:new Date(now).toISOString(),ok:true});
 put(home,'stalled-session-resume.json',{sessions:{closed:{noProgress:3}}});put(home,'session-closed-ledger.json',{sessions:{closed:{at:now}}});
 put(home,'provider-cooldown.json',{codex:{until:now-1}});
 const result=await scan(opts(home));assert.equal(result.rows.length,0);
});

test('closed sessions in stall-sweeper-log are not reported stalled; open ones still are',async t=>{
 const home=fixture(t);put(home,'heartbeat/stuck-dialog-watch.json',{finishedAt:new Date(now).toISOString(),ok:true});
 const dir=path.join(home,'.claude');fs.mkdirSync(dir,{recursive:true});
 fs.writeFileSync(path.join(dir,'stall-sweeper-log.jsonl'),[
  JSON.stringify({t:new Date(now-3600000).toISOString(),kind:'stalled_session',id:'done',action:'終了',result:'失敗',error:'codex budget'}),
  JSON.stringify({t:new Date(now-3600000).toISOString(),kind:'stalled_session',id:'live',action:'終了',result:'失敗',error:'codex budget'}),
 ].join('\n')+'\n');
 put(home,'session-closed-ledger.json',{sessions:{done:{at:now}}});
 const result=await scan(opts(home));
 const stalled=result.rows.filter(r=>r.kind==='session_stalled');
 assert.equal(stalled.length,1);
 assert.match(stalled[0].evidence,/live/);
});

test('corrupt dialog state does not prevent the existing fleet beacon',t=>{
 const home=fixture(t);put(home,'state/stuck-dialog-watch.json',{});fs.writeFileSync(path.join(home,'.claude/state/stuck-dialog-watch.json'),'broken');
 const beacon=buildBeacon({home,label:'test',now,identity:{},pcMap:{}});
 assert.equal(beacon.stuckDialogs24h,null);assert.equal(beacon.stuckDialogWatcherOk,false);
});
