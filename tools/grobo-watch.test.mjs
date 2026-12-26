import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {main,watch,signInEvidence} from './grobo-watch.mjs';
import {fleet,settings,report} from './lib/watch-fleet.mjs';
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

test('ロックなしで共有し、有効な予約の重複・古い保存・書き込み直後の競合を拒む',()=>{
  const data=new Map();
  let now=1000000,replace=false;
  const context=vm.createContext({Date:{now:()=>now},Utilities:{getUuid:()=>String(now)},
    PropertiesService:{getScriptProperties:()=>({
      getProperty:k=>data.get(k),
      setProperty(k,v) {
        data.set(k,v);
        if (replace && k==='watch.lease') data.set(k,JSON.stringify({id:'other',until:now+1000}));
      }
    })}});
  vm.runInContext(fs.readFileSync(new URL('../gas/fleet-status-sheet/DeskWatch.gs',import.meta.url),'utf8'),context);
  const call=(op,p)=>structuredClone(context.deskWatch({op,...p}));
  const claim=()=>call('claim',{primary:'000',secondary:'008',pc:'000',ready:true,stalls:{}});
  assert.equal(call('apps',{pc:'000',grobo:'正常',muse:'正常',beeper:'正常'}).ok,true);
  assert.equal(call('report',{pcs:['000']}).apps['000'].grobo,'正常');
  const {id}=claim();
  assert.ok(id);
  assert.deepEqual(claim(),{ok:true,watch:1});
  const state={pcs:{'011':{relayCount:1}}};
  assert.equal(call('save',{id,state}).ok,true);
  now+=150000;
  assert.equal(call('save',{id,state}).ok,false);
  assert.deepEqual(claim().state,state);
  assert.equal(call('save',{id,state}).ok,false);
  now+=150000;
  replace=true;
  assert.deepEqual(claim(),{ok:true,watch:1});
});

test('fleet は通信失敗・不正応答を1回だけ再試行し、中断を優先する',async t=>{
  const {home}=fixture();
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  fs.mkdirSync(join(home,'.claude'));
  fs.writeFileSync(join(home,'.claude/fleet-sheet.env'),['FLEET_SHEET_URL','FLEET_SHEET_TOKEN'].map(k=>k+'='+crypto.randomUUID()).join('\n'));
  const call=fleet(home);
  let calls=0;
  const controller=new AbortController();
  t.mock.method(globalThis,'fetch',async()=>{
    calls++;
    if (calls===1) throw Error();
    if (calls===5) controller.abort();
    return {ok:true,json:async()=>({ok:calls===2,watch:1})};
  });
  assert.equal((await call('report')).ok,true);
  assert.equal(calls,2);
  await assert.rejects(call('report'));
  assert.equal(calls,4);
  await assert.rejects(call('report',{},controller.signal));
  await assert.rejects(call('report',{},controller.signal));
  assert.equal(calls,5);
});

test('アプリ共有だけの失敗は3回目だけ通知し、確認結果と報告を維持する',async t=>{
  const {home,notes}=fixture();
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const opts={platform:'win32',pc:'008',inspect:()=>({running:true,signedIn:true}),
    kim:(_,item)=>notes.push(item),call:()=>{throw Error();}};
  for(let i=1;i<=4;i++) {
    assert.equal(await main(home,opts),0);
    assert.equal(notes.length,i<3?0:1);
  }
  assert.match(fs.readFileSync(join(home,'gb-reports/latest-grobo-watch.md'),'utf8'),/正常/);
  assert.match(notes[0].text,/共有できません/);
  assert.equal(await main(home,{...opts,call:async()=>({ok:true,watch:1})}),0);
  assert.equal(fs.existsSync(join(home,'.claude/state/grobo-watch-share.json')),false);
  assert.equal(await main(home,{...opts,inspect:()=>{throw Error();}}),1);
});

function appFixture(t,key) {
  const f=fixture();
  t.after(()=>fs.rmSync(f.home,{recursive:true,force:true}));
  const apps={[key]:settings().apps[key]};
  f.observe=async(minutes,check={running:false,installed:false})=>{
    const {state,failed}=await watch({home:f.home,pc:'008',apps,now:minutes*60000,
      inspect:()=>check,start:()=>{f.starts++;throw Error('起動失敗');},kim:(_,item)=>f.notes.push(item)});
    return {...state.apps[key],failed};
  };
  return f;
}

test('正常履歴のない任意アプリは未導入なら20分後も起動・通知・失敗なし',async t=>{
  const f=appFixture(t,'muse');
  for (const minutes of [0,5,10,15,20]) {
    const s=await f.observe(minutes);
    assert.equal(s.status,'未導入');
    assert.equal(s.failed,false);
    assert.deepEqual(s.attempts,[]);
    assert.equal(s.since,null);
    assert.equal(s.notified,false);
    assert.equal(s.reason,'');
  }
  assert.equal(f.starts,0);
  assert.equal(f.notes.length,0);
});

for (const key of ['beeper','grobo']) {
  test((key==='beeper'?'過去に正常だったBeeper':'必須のグロボ')+'が消えたら起動を試み15分後に一度だけ通知',async t=>{
    const f=appFixture(t,key);
    if (key==='beeper') assert.equal((await f.observe(0,{running:true})).status,'正常');
    const s=await f.observe(5);
    assert.equal(s.status,'切れている');
    assert.equal(s.failed,true);
    assert.equal(f.starts,1);
    await f.observe(19);
    assert.equal(f.notes.length,0);
    await f.observe(20);
    assert.equal(f.notes.length,1);
    await f.observe(25);
    assert.equal(f.notes.length,1);
  });
}

test('任意アプリの導入判定ができなければ起動を試み、未導入確定時に通知状態を解除',async t=>{
  const f=appFixture(t,'muse');
  const unknown={running:false};
  await f.observe(0,unknown);
  assert.equal(f.starts,1);
  assert.equal((await f.observe(15,unknown)).notified,true);
  const s=await f.observe(20);
  assert.equal(s.status,'未導入');
  assert.equal(s.notified,false);
  assert.equal(s.since,null);
  assert.equal(s.attemptCount,2);
});

test('未導入のアプリが動き始めたら正常',async t=>{
  const f=appFixture(t,'beeper');
  assert.equal((await f.observe(0)).status,'未導入');
  const s=await f.observe(5,{running:true,installed:true});
  assert.equal(s.status,'正常');
  assert.equal(s.lastOkAt,300000);
});

test('共有と朝報は未導入を許可し、不正な状態を拒否する',async()=>{
  const c=cluster();
  const data={pc:'008',grobo:'正常',muse:'未導入',beeper:'未導入'};
  await c.call('apps',data);
  await assert.rejects(c.call('apps',{...data,muse:'x'}),{code:'ERR_ASSERTION',actual:false});
  const pcs=['008'];
  const snapshot=await c.call('report',{pcs});
  assert.equal(snapshot.apps['008'].beeper,'未導入');
  assert.match(report(snapshot,pcs,c.time),/008 正常\/未導入\//);
  snapshot.apps['008'].muse='x';
  assert.match(report(snapshot,pcs,c.time),/008 正常\/未確認\//);
});

test('グロボ正常・ふわとBeeper未導入なら終了コード0でローカルと共有に記録',async t=>{
  const {home}=fixture();
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const calls=[];
  const code=await main(home,{platform:'win32',pc:'008',
    inspect:app=>app.run==='GrokBot'?{running:true,signedIn:true}:{running:false,installed:false},
    start:()=>assert.fail(),kim:()=>assert.fail(),call:(op,data)=>calls.push([op,data])});
  assert.equal(code,0);
  assert.match(fs.readFileSync(join(home,'gb-reports/latest-grobo-watch.md'),'utf8'),/ふわ 未導入.*\nBeeper 未導入/);
  assert.deepEqual(calls,[['apps',{pc:'008',grobo:'正常',muse:'未導入',beeper:'未導入'}]]);
});
