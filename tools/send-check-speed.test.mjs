import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { beeperSend } from './beeper-send.mjs';
import { collectSendConsistency, afterSendCleanup } from './send-consistency-check.mjs';
import { checkSendConsistency } from './lib/send-consistency.mjs';
import { checkPreSendReply } from './lib/pre-send-reply-check.mjs';
import { refreshTasks, taskMaxAge } from './lib/send-task-list.mjs';

const now = '2030-01-01T00:00:00Z';
const input = { channel:'beeper', to:'sample-room', text:'確認しました', draftId:'sample-draft', now, draftReadAt:now };
const duplicate = '"Task To Run"\n"node example.mjs sample-draft"';
const clear = '"Task To Run"\n"node example.mjs other"';
function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'send-check-'));
  t.after(() => fs.rmSync(home, { recursive:true, force:true }));
  const f = { home, time:Date.parse(now), calls:[], launches:[], warnings:[], csv:clear };
  f.deps = {
    home, platform:'win32', fetchHistory:async()=>({ messages:[] }), followupRows:async()=>[],
    calendarEvents:async()=>[], pcMap:{}, directives:[],
    fleetSnapshot:{ labels:[], checkedAt:now, sentHistory:[], scheduledSends:[], otherDrafts:[] },
    taskNow:()=>f.time, warn:line=>f.warnings.push(line),
    execFile(cmd, args, options) {
      f.calls.push({cmd,args,options});
      if (f.csv === null) {
        f.time += options.timeout;
        throw Object.assign(Error(), { code:'ETIMEDOUT' });
      }
      f.time += f.duration ?? 1;
      return Buffer.from(f.csv);
    },
    spawnRefresh(cmd, args, options) {
      const launch = { cmd,args,options };
      f.launches.push(launch);
      return { once() {}, unref() { launch.detached = true; } };
    },
  };
  f.collect = () => collectSendConsistency(input, f.deps);
  f.state = () => JSON.parse(fs.readFileSync(path.join(home,'.claude','send-consistency','tasks.json')));
  f.refresh = () => refreshTasks(...f.launches.at(-1).args.slice(1), f.deps);
  return f;
}

test('初回は同期取得し成功・時間切れと所要時間を保存する', async t => {
  const f = fixture(t);
  await f.collect();
  assert.equal(f.state().slow,false);
  assert.equal(f.state().status,'success');
  f.csv = null;
  const data = await f.collect();
  assert.equal(f.state().slow,true);
  assert.equal(f.state().duration,60000);
  assert.deepEqual(data.degraded,['scheduledSends']);
  assert.equal(f.calls.length,2);
});

test('速い機は保存があっても毎回同期取得する', async t => {
  const f = fixture(t);
  f.csv = duplicate;
  await f.collect();
  f.csv = clear;
  assert.equal(checkSendConsistency(await f.collect()).ok,true);
  assert.deepEqual(f.calls.map(c=>c.options), Array(2).fill({ windowsHide:true,timeout:60000 }));
  assert.equal(f.launches.length,0);
});

test('遅い機は保存で同じDUP_SCHEDULEDを検出し、取り直しを多重起動しない', async t => {
  const f = fixture(t);
  f.csv = duplicate;
  const expected = checkSendConsistency(await f.collect());
  assert.ok(expected.findings.some(v=>v.code==='DUP_SCHEDULED'));
  f.csv = null;
  await f.collect();
  for (let i=0; i<2; i++) assert.deepEqual(checkSendConsistency(await f.collect()),expected);
  assert.equal(f.calls.length,2);
  assert.deepEqual(f.warnings,Array(2).fill('タスク一覧は 1 分前の保存を使用'));
  assert.equal(f.launches.length,1);
  assert.deepEqual(f.launches[0].options,{ windowsHide:true,stdio:'ignore' });
  assert.ok(f.launches[0].detached);
  f.csv = clear;
  f.duration = 150000;
  f.refresh();
  assert.ok(f.calls.at(-1).options.timeout > f.duration);
  assert.ok(f.state().slow);
  assert.equal(checkSendConsistency(await f.collect()).ok,true);
  f.duration = 60000;
  f.refresh();
  assert.equal(f.state().slow,false);
  await f.collect();
  assert.equal(f.calls.at(-1).options.timeout,60000);
});

for (const stale of [false,true]) test(`遅い機で保存が${stale?'期限切れの':'無い'}場合も同じ警告で待たずに進む`,async t=>{
  const f = fixture(t);
  if (stale) { f.csv = duplicate; await f.collect(); }
  f.csv = null;
  const first = checkSendConsistency(await f.collect());
  assert.equal(first.ok,true);
  assert.ok(first.findings.some(v=>v.code==='DEGRADED_scheduledSends'));
  f.time += taskMaxAge+1;
  const count = f.calls.length;
  assert.deepEqual(checkSendConsistency(await f.collect()),first);
  assert.equal(f.calls.length,count);
  assert.equal(f.launches.length,1);
  assert.deepEqual(f.warnings,[]);
});

test('非Windowsと指定CSVは保存や子プロセスを使わない',async t=>{
  const f = fixture(t);
  f.deps.platform = 'linux';
  assert.ok((await f.collect()).unsupported.includes('scheduledSends'));
  f.deps.platform = 'win32';
  f.deps.taskCsv = duplicate;
  assert.ok(checkSendConsistency(await f.collect()).findings.some(v=>v.code==='DUP_SCHEDULED'));
  assert.equal(f.calls.length+f.launches.length,0);
});

test('メモ化前の数量・最新日時の指摘と文言・順序・発言が完全一致する',()=>{
  const messages = ['控えは1部で大丈夫です','明日13時に変更','明日14時に変更'].map(text=>({text}));
  const conflict = text=>({chatID:undefined,chatTitle:undefined,at:undefined,senderName:undefined,text});
  const draft = '控えを２部コピーしてください。明日15時にしてください。';
  assert.deepEqual(checkPreSendReply({draft,messages,now}),{ok:false,findings:[
    { code:'QUANTITY_CONFLICT',sentence:'控えを２部コピーしてください',conflictWith:conflict(messages[0].text),fix:'相手の発言に合わせる。相手の数量指定と異なります' },
    { code:'DATETIME_CONFLICT',sentence:'明日15時にしてください',conflictWith:conflict(messages[2].text),fix:'相手の発言に合わせる。最新の日時指定を反映してください' },
  ]});
  assert.deepEqual(checkPreSendReply({draft,messages:[],now}),{ok:true,findings:[]});
});

test('台帳は後始末まで1回だけ読み、写しの破損・正本の変更を見逃さない', async t=>{
  const f = fixture(t), dir = path.join(f.home,'.claude','followup-ledger');
  fs.mkdirSync(dir,{recursive:true});
  const file = path.join(dir,'ledger.json');
  const store = {items:[],history:[{note:'記録'}]};
  fs.writeFileSync(file,JSON.stringify(store));
  let reads = 0;
  const read = fs.readFileSync;
  t.mock.method(fs,'readFileSync',(name,...args)=>{
    if (name===file) reads++;
    return read(name,...args);
  });
  const checkedInput = await f.collect();
  const cleanup = () => afterSendCleanup({...input,sentMessageId:'sent-example'},{
    home:f.home,checkedInput,stdout:()=>{},publishFleet:async()=>{},
  });
  assert.equal((await cleanup()).ok,true);
  assert.equal(reads,1);
  await f.collect();
  assert.equal(reads,1);
  fs.writeFileSync(file+'.send-rows','{');
  await f.collect();
  assert.equal(reads,2);
  store.items.push({id:'sample',draftId:input.draftId});
  fs.writeFileSync(file,JSON.stringify(store));
  assert.ok(checkSendConsistency(await f.collect()).findings.some(v=>v.code==='DUP_SCHEDULED'));
  assert.equal((await cleanup()).ok,true);
  const back = JSON.parse(read(file));
  assert.equal(back.items[0].lastSentId,'sent-example');
  assert.deepEqual(back.history,store.history);
});

test('SEND_CHECK_TIMING=1 のときだけ各段をstderrに1行ずつ出す',async t=>{
  const previous = process.env.SEND_CHECK_TIMING;
  t.after(()=>{ if(previous===undefined) delete process.env.SEND_CHECK_TIMING; else process.env.SEND_CHECK_TIMING=previous; });
  const lines = [];
  t.mock.method(console,'error',line=>lines.push(line));
  for(const flag of ['0','1']) {
    process.env.SEND_CHECK_TIMING=flag;
    const f = fixture(t), home=f.home, dir=path.join(home,'.claude','reply-queue');
    fs.mkdirSync(dir,{recursive:true});
    const bodyFile=path.join(home,'sample.txt');
    fs.writeFileSync(bodyFile,input.text);
    const item={id:input.draftId,state:'approved',receipt:{id:'receipt',issuedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+60000).toISOString()}};
    fs.writeFileSync(path.join(dir,'queue.json'),JSON.stringify({items:{[input.draftId]:item}}));
    const result=await beeperSend({home,bodyFile,chatID:input.to,queueID:input.draftId,receiptID:'receipt',skipHandbackGuard:true},{
      readMessages:async()=>({items:[]}),readChat:async()=>({}),assertContextApproved:async()=>{},
      preSendCheck:async()=>({ok:true,findings:[]}),consistencyCheck:async()=>({input:await f.collect()}),
      premiseJudge:async()=>({verdict:'pass'}),premiseLogger:()=>{},send:async()=>({pendingMessageID:'pending'}),
      readMessage:async()=>({id:'sample',isSender:true}),cleanup:async()=>({ok:true}),sleep:async()=>{},
    });
    assert.ok(result.ok);
    const timing=lines.filter(line=>line.startsWith('[send-check]'));
    assert.deepEqual(timing.map(line=>/^\[send-check\] ([a-z-]+) \d+ms$/.exec(line)?.[1]),
      flag==='1'?['reply','history','tasks','ledger','queue','fleet','directives','calendar','history-refresh','premise','send','readback']:[]);
  }
});

test('取り直しの失敗で古い保存の取得時刻を更新しない',async t=>{
  const f=fixture(t);
  f.csv=duplicate;
  await f.collect();
  const captured=f.state().capturedAt;
  f.csv=null;
  await f.collect();
  await f.collect();
  assert.throws(f.refresh,{code:'ETIMEDOUT'});
  assert.equal(f.state().capturedAt,captured);
  assert.equal(f.state().slow,true);
  const next=await f.collect();
  assert.deepEqual(next.degraded,['scheduledSends']);
  assert.deepEqual(next.scheduledSends,[]);
  assert.equal(f.launches.length,2);
});

test('同期の一時失敗後に再試行も失敗したら従来どおり停止する',async t=>{
  const f=fixture(t);
  let calls=0;
  f.deps.execFile=()=>{
    if (++calls===1) throw Error('busy');
    throw Object.assign(Error(),{code:'ETIMEDOUT'});
  };
  const result=checkSendConsistency(await f.collect());
  assert.equal(calls,2);
  assert.equal(result.ok,false);
  assert.ok(result.findings.some(v=>v.code==='UNVERIFIED_scheduledSends'));
});
