import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {watch,signInEvidence} from './grobo-watch.mjs';
import {settings,report} from './lib/watch-fleet.mjs';
import {run} from './desk-stall-relay.mjs';
import {main as register} from './register-grobo-watch.mjs';

function fixture() {
  const home=fs.mkdtempSync(join(tmpdir(),'grobo-'));
  const f={home,starts:0,notes:[],check:{running:false}};
  f.tick=async minutes=>{
    await watch({home,pc:'008',apps:{grobo:settings().apps.grobo},now:minutes*60000,
      inspect:()=>f.check,start:()=>{f.starts++;},kim:(_,item)=>f.notes.push(item)});
    return JSON.parse(fs.readFileSync(join(home,'.claude/state/grobo-watch.json'))).apps.grobo;
  };
  return f;
}

test('プロセスなしは1回、直近1時間で3回まで。正常時刻を保持',async()=>{
  const f=fixture();
  f.check={running:true,signedIn:true,activity:100};
  assert.equal((await f.tick(1)).status,'正常');
  f.check={running:false};
  assert.equal((await f.tick(5)).status,'起動し直した');
  assert.equal(f.starts,1);
  await f.tick(10); await f.tick(15);
  const state=await f.tick(20);
  assert.equal(state.attemptCount,3);
  assert.equal(state.lastOkAt,60000);
  assert.equal(state.lastActivityAt,100);
  assert.equal(f.starts,3);
  await f.tick(65);
  assert.equal(f.starts,4);
});

test('ログイン切れ後は停止しても再起動しない。復旧後の別件のみ再通知',async()=>{
  const f=fixture();
  f.check={running:true,signedIn:false};
  await f.tick(0);
  f.check={running:false};
  await f.tick(14);
  assert.equal(f.notes.length,0);
  await f.tick(15); await f.tick(60);
  assert.equal(f.notes.length,1);
  assert.equal(f.starts,0);
  f.check={running:true,signedIn:true};
  await f.tick(61);
  f.check={running:true};
  assert.equal((await f.tick(62)).reason,'サインイン未確認');
  await f.tick(77);
  assert.equal(f.notes.length,2);
  assert.notEqual(f.notes[0].dedupeKey,f.notes[1].dedupeKey);
});

function cluster() {
  const data=new Map();
  const c={time:1000000,commands:0,messages:0,rows:[]};
  const context=vm.createContext({Date:{now:()=>c.time},Utilities:{getUuid:()=>String(c.time)},
    LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>data.get(k),setProperty:(k,v)=>data.set(k,v)})}});
  vm.runInContext(fs.readFileSync(new URL('../gas/fleet-status-sheet/DeskWatch.gs',import.meta.url),'utf8'),context);
  const call=c.call=async(op,p)=>{
    const result=context.deskWatch({op,...p});
    assert.equal(result.ok,true);
    return structuredClone(result);
  };
  const homes={};
  c.tick=pc=>run({home:homes[pc]??=fixture().home,now:()=>c.time,coordinator:{primary:'000',secondary:'008',pc,call},
    io:{stalls:async()=>c.rows,recover:async()=>{c.commands++;return {exitCode:3};}},
    chatID:'fixture',routesConfig:{aiChats:['fixture']},online:async()=>true,check:async()=>null,
    send:async(_,text)=>{c.messages++;c.last=text;return {pendingMessageID:'1'};},
    read:async()=>({items:[{id:'1',isSender:true,text:c.last}]}),cleanup:async()=>({ok:true}),kim:async()=>{},print:()=>{}});
  return c;
}
const row=pc=>({pc,reason:'応答なし',sinceMinutes:20});
test('主の更新から15分未満なら副は待機、15分で代行',async()=>{
  const c=cluster();
  await c.tick('000');
  c.rows=[row('011')];
  c.time+=899999;
  await c.tick('008');
  assert.equal(c.commands+c.messages,0);
  c.time++;
  assert.equal(await c.tick('008'),0);
  assert.equal(c.commands,1);
  assert.equal(c.messages,1);
});
test('000が停止一覧なら副が15分を待たず復旧',async()=>{
  const c=cluster();
  await c.tick('000');c.time+=300000;
  c.rows=[row('000')];
  assert.equal(await c.tick('008'),0);
  assert.equal(c.commands,1);
});
test('主副同時巡回と次回の交代でも用件と連絡は各1回',async()=>{
  const c=cluster();
  c.rows=[row('000')];
  assert.deepEqual(await Promise.all([c.tick('008'),c.tick('000')]),[0,0]);
  c.time+=300000;
  assert.equal(await c.tick('000'),0);
  assert.deepEqual([c.commands,c.messages],[1,1]);
});
test('朝報は9台、時刻切れを正常扱いしない',async()=>{
  const c=cluster();
  const {pcs}=settings();
  await c.call('apps',{pc:'000',grobo:'正常',muse:'正常',beeper:'正常'});
  c.rows=[row('000')];
  await c.tick('000');
  const snapshot=await c.call('report',{pcs});
  assert.equal(pcs.length,9);
  assert.match(report(snapshot,pcs,c.time),/000 正常\/正常\/応答なし/);
  assert.doesNotMatch(report(snapshot,pcs,c.time+900000),/正常/);
});
test('登録は既存ラッパーと読戻しを使う',async()=>{
  const calls=[];
  await register({platform:'win32',spawnImpl:(_,args)=>{calls.push(args.at(-1));return {status:0};},
    getTaskInfo:name=>{calls.push(name);return {};}});
  assert.match(calls[0],/register-grobo-watch.ps1$/);
  assert.equal(calls[1],'OrgiastGroboWatch');
});

test('作業役のstatusは新しいサインインだけを正常表示する',async()=>{
  const {execute}=await import(new URL('../telegram-desk-runner/runner/cmds.mjs',import.meta.url));
  const f=fixture();
  f.check={running:true,signedIn:true};
  await f.tick(1);
  const status=minutes=>execute('status',{},{
    env:{},home:f.home,login:()=>({}),now:()=>minutes*60000,
    start(){ throw Error('mock'); }
  });
  assert.match((await status(2)).output,/グロボ: 正常（サインイン確認、受信未確認）/);
  assert.match((await status(16)).output,/グロボ: 未確認/);
  f.check={running:true,signedIn:false};
  await f.tick(17);
  assert.match((await status(18)).output,/グロボ: 切れている〔ログイン切れ〕/);
});

test('共有予約を保存できないときは復旧と送信をしない',async()=>{
  const c=cluster();
  let actions=0;
  const action=()=>{actions++;};
  const code=await run({home:fixture().home,coordinator:{primary:'000',secondary:'008',pc:'000',
    call:async(op,p)=>{if(op==='save') throw Error('offline');return c.call(op,p);}},
    io:{stalls:async()=>[row('011')],recover:action},online:async()=>true,check:async()=>null,
    chatID:'fixture',routesConfig:{aiChats:['fixture']},send:action,read:action,kim:action,print:()=>{}});
  assert.equal(code,1);
  assert.equal(actions,0);
});

test('PID再利用や別プロセスのサインイン記録を正常としない',()=>{
  const record={pid:42,startedAtMs:1000,signedIn:true};
  assert.equal(signInEvidence([{pid:42,start:900}],record),true);
  assert.equal(signInEvidence([{pid:42,start:90000}],record),undefined);
  assert.equal(signInEvidence([{pid:43,start:900}],record),undefined);
  assert.equal(signInEvidence([],record),undefined);
  assert.equal(signInEvidence([],{...record,signedIn:false}),false);
});

test('fleetの既存認証を通った場合だけ監視情報を返す',()=>{
  const value=crypto.randomUUID();
  const context=vm.createContext({
    LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>k==='FLEET_TOKEN'?value:null})},
    ContentService:{MimeType:{},createTextOutput:s=>({setMimeType:()=>JSON.parse(s)})}
  });
  for(const file of ['WebApp','DeskWatch']) {
    vm.runInContext(fs.readFileSync(new URL('../gas/fleet-status-sheet/'+file+'.gs',import.meta.url),'utf8'),context);
  }
  const post=token=>context.doPost({postData:{contents:JSON.stringify({kind:'fleet-beacon-list',deskWatch:1,op:'report',pcs:['000'],token})}});
  assert.equal(post().status,401);
  assert.deepEqual(post(value),{ok:true,watch:1,apps:{'000':{}}});
});
