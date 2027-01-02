import test from 'node:test';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { EventEmitter } from 'node:events';
import { recover, record } from './claude-code-recover.mjs';
import { renew } from './claude-login-renew.mjs';
import { bootCheck } from './boot-check.mjs';
import { stateDir, history } from './lib/recovery-windows.mjs';

const now = Date.parse('2026-12-23T02:00:00Z');
const at = minutes => new Date(now + minutes * 60000).toISOString();
function fixture() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(),'ladder-'));
  fs.mkdirSync(stateDir(home), { recursive:true });
  const events = [];
  const facts = { idle:30, uptime:1441, workerBusy:false, codexBusy:false, signIn:true };
  const f = { home, events, facts, worker:'absent', expired:true, screen:'input', app:'failed',
    save(name, data) { fs.writeFileSync(path.join(stateDir(home),name+'.json'),data); },
    async run(file,args,{env}) {
      if (file === 'claude') return JSON.stringify({loggedIn:true,loginExpiresAt:at(f.expired ? -1 : 5000)});
      if (file === 'git') return '0 0';
      if (file === 'shutdown.exe') { events.push('shutdown'); f.args = args; return ''; }
      if (file === process.execPath) {
        if (args[0].endsWith('kim-inbox.mjs')) {
          events.push('info');
          assert.equal(history(home,'reboot-pending').status,'pending');
          if (f.noInbox) throw Error();
          return '{}';
        }
        events.push('login');
        return JSON.stringify({state:f.screen === 'approved' ? 'fixed' : 'needs-login', screen:f.screen, loginExpiresAt:at(5000)});
      }
      assert.equal(file,'powershell.exe');
      if (env.RECOVER_APPS) {
        events.push('apps');
        f.targets=JSON.parse(env.RECOVER_APPS).map(a=>a.name);
        return JSON.stringify(JSON.parse(env.RECOVER_APPS).map(({name}) => ({name,status:name === 'Muse' ? f.app :
          name === 'Beeper' ? 'unavailable' : 'running'})));
      }
      if (!env.RECOVER_RUNNER) { events.push('safety'); return JSON.stringify(facts); }
      events.push(env.RECOVER_START ? 'tasks' : 'diagnosis');
      return JSON.stringify({worker:f.worker,running:['Grok Bot','tailscale-ipn','chrome'],tasks:[env.RECOVER_RUNNER,env.RECOVER_ORDER,'OrgiastFleetAgent']
        .map(name => ({name,state:'Ready',last:at(-1),interval:300,started:!!f.started}))});
    },
    check(options={}) { return recover({home,now,platform:'win32',pc:'000',run:f.run,env:{},
      disk:()=>({bavail:10,bsize:2**30}),allowReboot:true,stalledMinutes:30,
      diskErrors:async()=>({status:'ok',faults:[]}),...options}); },
  };
  return f;
}

test('全条件成立で予告後に1回だけ予約する', async () => {
  const f = fixture();
  const r = await f.check();
  assert.deepEqual(f.events,['diagnosis','login','tasks','apps','safety','info','shutdown']);
  assert.deepEqual(f.args.slice(0,3),['/g','/t','120']);
  assert.match(r.reboot.cancel,/shutdown \/a/);
  assert.ok(r.ladder.every(s=>s.tried && s.seconds >= 0));
  assert.equal((await f.check()).reboot.result,'blocked');
  assert.equal(f.events.filter(x=>x==='shutdown').length,1);
});
test('明示許可なし・診断のみ・前段成功で打ち切る', async () => {
  const f = fixture();
  await f.check({allowReboot:false});
  assert.deepEqual(f.events,['diagnosis','login','tasks','apps']);
  f.events.length=0;
  await f.check({diagnoseOnly:true});
  assert.deepEqual(f.events,['diagnosis']);
  f.events.length=0;
  f.screen='approved';
  assert.equal((await f.check()).state,'fixed');
  assert.deepEqual(f.events,['diagnosis','login']);
  f.events.length=0;
  f.expired=false; f.started=true;
  await f.check();
  assert.deepEqual(f.events,['diagnosis','tasks']);
});
for (const [key,value] of Object.entries({idle:29,uptime:1439,workerBusy:true,codexBusy:true,signIn:false})) {
  test('再起動を禁止 '+key, async () => {
    const f=fixture(); f.facts[key]=value;
    assert.equal((await f.check()).reboot.missing.length,1);
    assert.ok(!f.events.includes('shutdown'));
  });
}
for (const [reason,change] of [
  ['ログインだけ',f=>{f.worker='alive';f.app='running';}],
  ['段2未実施',f=>{f.expired=false;}],
  ['段4未実施',f=>{f.app='running';}],
  ['履歴破損',f=>f.save('last','{')],
  ['予約破損',f=>f.save('reboot-pending','{}')],
  ['24時間以内',f=>f.save('reboot-pending',JSON.stringify({at:at(-1439),status:'done'}))],
  ['予告失敗',f=>{f.noInbox=true;}],
]) test('再起動を禁止 '+reason,async()=>{
  const f=fixture();change(f);
  assert.ok((await f.check()).reboot.missing.length);
  assert.ok(!f.events.includes('shutdown'));
});
test('停止時間は初回検知から。直近60分の全段失敗を参照',async()=>{
  const f=fixture();
  const first=await f.check({stalledMinutes:undefined});
  assert.equal(first.reboot.result,'blocked');
  record(first,f.home);
  f.expired=false;
  assert.equal((await f.check({now:now+31*60000,stalledMinutes:undefined})).reboot.result,'scheduled');
});
test('起動後は5アプリを点検し、pendingを1回だけ報告。未確認を維持',async()=>{
  const f=fixture(); f.app='started'; f.screen='approved'; f.started=true;
  f.save('reboot-pending',JSON.stringify({pc:'000',at:at(-10),status:'pending'}));
  const reports=[];
  const check=()=>bootCheck({home:f.home,now,bootAt:now-180000,inspect:f.check,notify:async(...args)=>reports.push(args.at(-1))});
  const result=await check();
  assert.equal(result.apps.length,5);
  assert.deepEqual(f.targets,['Muse','Beeper']);
  assert.deepEqual(result.apps.filter(x=>x.status==='起動').map(x=>x.name),['Muse']);
  assert.equal(result.apps.find(x=>x.name==='Beeper').status,'対象外');
  assert.equal(result.apps.filter(x=>x.signIn==='未確認').length,2);
  assert.equal(history(f.home,'reboot-pending').status,'done');
  await check();
  assert.equal(reports.length,1);
  assert.match(reports[0],/未確認/);
  assert.ok(!f.events.includes('safety'));
});
function login(screen, longer=true) {
  let count=0;
  const killed=[], calls=[];
  const launch=(file,args)=>{
    const child=new EventEmitter();
    child.stdout=new EventEmitter(); child.stderr=new EventEmitter();
    child.kill=()=>killed.push(file);
    calls.push(file);
    queueMicrotask(()=>{
      if (args[1]==='login') {
        child.stdout.emit('data','https://claude.ai/oauth/authorize?state=abcdefgh&x=1');
        if (screen!=='approved') return;
      } else if (file==='powershell.exe') child.stdout.emit('data',screen);
      else child.stdout.emit('data',JSON.stringify({loggedIn:true,loginExpiresAt:at(count++ && longer ? 5000 : 1)}));
      child.emit('close',0);
    });
    return child;
  };
  return {launch,killed,calls,now:()=>now};
}
test('承認後の期限延長を検証',async()=>{
  assert.equal((await renew(login('approved'))).state,'fixed');
  assert.equal((await renew(login('approved',false))).state,'needs-login');
});
test('入力・アカウント選択・ボタンなしは操作を中断',async()=>{
  for (const screen of ['input','account','no-button']) {
    const f=login(screen,false);
    const result=await renew(f);
    assert.equal(result.screen,screen);
    assert.equal(result.state,'needs-login');
    assert.deepEqual(f.killed,['claude']);
  }
});
test('時間切れは自分の子だけ終了、dry-runは起動なし',async()=>{
  const f=login('input');
  await renew({...f,dryRun:true});
  assert.deepEqual(f.calls,[]);
  const result=await renew({...f,timeout:20,launch:()=>{
    const c=new EventEmitter();c.stdout=c.stderr=new EventEmitter();c.kill=()=>f.killed.push('own');return c;
  }});
  assert.equal(result.screen,'timeout');
  assert.deepEqual(f.killed,['own']);
});
test('UIスクリプトはASCIIかつInvokeのみ。入力欄判定が先',()=>{
  const ps=fs.readFileSync(new URL('./claude-login-approve.ps1',import.meta.url),'utf8');
  assert.doesNotMatch(ps,/[^\x00-\x7f]|SendKeys|SendInput|SetValue/);
  assert.ok(ps.indexOf('::Edit') < ps.indexOf('$invoke.Invoke()'));
  assert.match(ps,/LOGIN_STATE/);
});
test('再起動なしの再サインインと通知失敗ではpendingを保持', async () => {
  const f=fixture();
  f.save('reboot-pending',JSON.stringify({pc:'000',at:at(-10),status:'pending'}));
  let calls=0;
  const check=bootAt=>bootCheck({home:f.home,now,bootAt,inspect:f.check,notify:async()=>{calls++;throw Error();}});
  assert.equal((await check(now-3600000)).afterRecovery,false);
  assert.equal(calls,0);
  assert.equal((await check(now-60000)).pendingError,true);
  assert.equal(calls,1);
  assert.equal(history(f.home,'reboot-pending').status,'pending');
});
test('61分前の失敗だけでは再起動しない',async()=>{
  const f=fixture();
  record(await f.check({allowReboot:false}),f.home);
  f.expired=false;
  const result=await f.check({now:now+61*60000});
  assert.equal(result.reboot.result,'blocked');
  assert.ok(!f.events.includes('shutdown'));
});
test('タスク登録は対話サインインの3分後に1回',()=>{
  const manifest=JSON.parse(fs.readFileSync(new URL('./setup-manifest.json',import.meta.url),'utf8'));
  const item=manifest.items.find(i=>i.spec.name==='OrgiastBootCheck');
  assert.deepEqual(item.repair,['register-boot-check.mjs']);
  const ps=fs.readFileSync(new URL('./register-boot-check.ps1',import.meta.url),'utf8');
  assert.match(ps,/-AtLogOn -User/);
  assert.match(ps,/Delay = 'PT3M'/);
  assert.match(ps,/REQUESTED-BY: 金功勇 2026-12-23/);
  assert.doesNotMatch(ps,/RepetitionInterval/);
});

test('偽のclaudeの子がパイプを保持しても更新結果を書いて終了する',()=>{
  // 試験用プロセスだけでWindowsの経路を通し、外部コマンドはすべて偽物に置き換える。
  const preload=`
    import cp from 'node:child_process';
    import { syncBuiltinESMExports } from 'node:module';
    const spawn=cp.spawn;
    let expiry=Date.now()+3600000;
    cp.spawn=(file,args,opts)=>{
      if (file!=='claude') throw Error();
      const script=args[1]==='login' ?
        "require('node:child_process').spawn(process.execPath,['-e','setTimeout(()=>{},8000)'],{stdio:'inherit'}).unref()" :
        'console.log(JSON.stringify('+JSON.stringify({loggedIn:true,loginExpiresAt:expiry+=Number(process.env.EXTEND)})+'))';
      return spawn(process.execPath,['-e',script],opts);
    };
    syncBuiltinESMExports();
    Object.defineProperty(process,'platform',{value:'win32'});
  `;
  const cli=path.join(import.meta.dirname,'claude-login-renew.mjs');
  for (const [code,state] of [[0,'fixed'],[10,'needs-login']]) {
    const result=spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(preload),cli],
      {encoding:'utf8',timeout:5000,windowsHide:true,env:{...process.env,EXTEND:code?'0':'3600000'}});
    assert.ifError(result.error);
    assert.equal(result.status,code,result.stdout+result.stderr);
    assert.equal(JSON.parse(result.stdout).state,state);
  }
});
