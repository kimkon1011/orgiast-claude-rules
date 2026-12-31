import test from 'node:test';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { requestCandidates, validateResults, vote, writeReport, run, stripQuotedLines, isHoldingReply, dueAtOf } from './outbound-answer-watch.mjs';

const box = 'team@orgiast.jp', peer = 'client@example.org';
const request = '完了時期の目安も連絡ください';
const ack = '大変失礼いたしました。\n状況確認して、ご連絡させていただきます。\n何卒よろしくお願い致します。';
const answer = '1月8日までに完了予定です';
const late = '2026-12-18T18:00:01+09:00';
function mail(id,text,from=box,to=peer,subject='確認',date='2026-12-15') {
  return {id,internalDate:String(Date.parse(date+'T00:06:00+09:00')+Number(id)*1000),
    payload:{mimeType:'text/plain',body:{data:Buffer.from(text).toString('base64url')},
      headers:Object.entries({from,to,subject}).map(([name,value])=>({name,value}))}};
}
const sent = mail(1,request);
const reply = (text=ack,id=2)=>mail(id,text,peer,box);
const item = (overrides={})=>({id:1,state:'answered',reply:2,what:'完了時期',...overrides});
const pending = item({state:'unanswered',reply:null});
const first = s=>Object.values(s.records)[0];

function setup() {
  const calls = {heartbeats:[],routes:[],providers:[],reports:[],adds:[],completed:[],inbox:[],saved:0,runs:0};
  const env = {messages:[sent,reply()],historyId:'1',items:[item()],calls,other:[]};
  const deps = {
    heartbeat:args=>calls.heartbeats.push(args),
    staff:new Set(),clock:()=>0,sleep:async()=>{},
    connect:async ()=>async route=>{
      calls.routes.push(route);
      if (env.fail) throw new Error('secret');
      if (route.startsWith('threads?')) return {threads:env.list ?? [{id:'t',historyId:env.historyId}]};
      if (route.startsWith('messages?')) return {messages:env.other.map(m=>({id:m.id,threadId:'else'}))};
      if (route.startsWith('messages/')) return env.other[0];
      return {messages:env.messages,historyId:env.historyId};
    },
    ask:async (p,input)=>{
      calls.providers.push(p);
      return env.model ? env.model(input,p) : {results:env.items};
    },
    save:()=>{calls.saved++;},recordRun:()=>{calls.runs++;},writeReport:(file,s)=>{calls.reports.push(s);},
    cmdAdd:(f,c)=>{calls.adds.push([f,c]);return env.addCode || 0;},
    cmdComplete:f=>{calls.completed.push(f);return 0;},addItem:(home,o)=>{calls.inbox.push(o);}
  };
  env.deps = deps;
  env.step = async (now=late,options={})=>{
    const s = await run({now,previous:env.state,config:{mailboxes:[box]},...options},deps);
    if (!options.dryRun) env.state = s;
    return s;
  };
  return env;
}

const recordArgs = ['record','--job','outbound-answer-watch','--pc','000','--interval-min','60','--core'];
test('心拍は通常・対象なし・一部の一覧取得失敗でも ran、dry-run は記録なし',async()=>{
  const e=setup();
  await e.step(late,{dryRun:true});
  assert.deepEqual(e.calls.heartbeats,[]);
  await e.step();
  const partial=setup();
  partial.deps.connect=async mailbox=>{
    if (mailbox===box) throw Error('secret');
    return async()=>({threads:[]});
  };
  await partial.step(late,{config:{mailboxes:[box,'other@example.org']}});
  for (const env of [e,partial]) assert.deepEqual(env.calls.heartbeats,[[...recordArgs,'ran']]);
});

test('一覧取得または判定が全件失敗した心拍は固定理由で skipped',async()=>{
  const list=setup(), model=setup();
  list.fail=true;
  model.model=()=>{throw Error('secret');};
  for (const [env,reason] of [[list,'Gmail一覧未取得'],[model,'判定全件失敗']]) {
    await env.step();
    assert.deepEqual(env.calls.heartbeats,[[...recordArgs,'skipped','--reason',reason]]);
  }
});

test('心拍の記録失敗は本体の成功に影響しない',async()=>{
  const e=setup();
  e.deps.heartbeat=async()=>{throw Error('secret');};
  const state=await e.step();
  assert.equal(state.exitCode,0);
  assert.equal(state.stats.errors,0);
  assert.equal(state.stats.evaluated,1);
});

test('受領連絡のみのケース。18時を過ぎて初めて通知',async()=>{
  const e=setup(), s=await e.step('2026-12-18T18:00:00+09:00');
  assert.equal(first(s).items[0].state,'ack_only');
  assert.equal(first(s).dueAt,'2026-12-18T18:00:00+09:00');
  assert.match(e.calls.reports[0],/監視: 正常 ／ 未回収 0 件（うち新規 0 件）/);
  assert.match(e.calls.reports[0],/## 期限前で回答待ち\n1 件/);
  assert.doesNotMatch(e.calls.reports[0],/対応のお願い/);
  await e.step();
  assert.match(e.calls.reports[1],/受領だけ 12\/15「大変失礼/);
  assert.match(e.calls.reports[1],/oa-[a-f0-9]{10}/);
  assert.deepEqual(e.calls.providers,['openrouter','deepseek']);
  assert.equal(e.calls.routes.filter(r=>r.startsWith('threads/')).length,1);
});
test('具体的な回答で完了。台帳の登録と完了は各1回',async()=>{
  const e=setup();
  await e.step(); await e.step();
  e.messages.push(reply(answer,3)); e.historyId='2';
  e.items=[item({reply:3})];
  assert.equal(first(await e.step()).state,'closed');
  await e.step();
  assert.equal(e.calls.adds.length,1);
  assert.deepEqual(e.calls.adds[0][1],{onlyIfMissing:true});
  assert.deepEqual(e.calls.completed,[{id:e.calls.adds[0][0].id,evidence:'gmail 3: '+answer}]);
});
test('返信なし、金さんへ1営業日後に1回、ふわへ2営業日後に再通知',async()=>{
  const e=setup(); e.messages=[sent]; e.items=[pending];
  await e.step(); await e.step();
  assert.match(e.calls.reports[0],/返信=返信なし/);
  assert.equal(e.calls.inbox.length,0);
  await e.step('2026-12-21T19:00+09:00');
  assert.match(e.calls.reports.at(-1),/新しく知らせる分\nなし/);
  assert.equal((await e.step('2026-12-22T19:00+09:00')).stats.pushed,1);
  assert.equal(first(e.state).pushCount,2);
  assert.equal(e.calls.inbox.length,1);
  assert.equal(e.calls.inbox[0].dedupeKey,'outbound-answer-watch:2026-12-21');
});
test('dry-run は書き込みなし。指定スレッドは除外しない',async()=>{
  const e=setup(); e.messages=[mail(1,request,box,peer,'面接')]; e.items=[pending];
  const s=await e.step(late,{dryRun:true,targets:[box+':t']});
  assert.equal(first(s).state,'open');
  assert.deepEqual([e.calls.saved,e.calls.runs,e.calls.reports.length,e.calls.adds.length,e.calls.completed.length,e.calls.inbox.length],[0,0,0,0,0,0]);
});
test('年末年始と明示期限',()=>{
  assert.equal(dueAtOf('2026-12-27T15:01Z',null),'2027-01-06T18:00:00+09:00');
  assert.equal(dueAtOf(late,'2026-12-31'),'2026-12-31T18:00:00+09:00');
});
test('取得不能でも維持し、同一障害も毎回表示',async()=>{
  const e=setup(); const prev=await e.step(); e.fail=true;
  const s=await e.step(); await e.step();
  assert.deepEqual(s.records,prev.records); assert.equal(s.sources[box].ok,false);
  assert.equal(s.exitCode,1); assert.equal(e.calls.reports.length,3);
  assert.match(e.calls.reports.at(-1),/監視: 失敗（list 1件）/);
  assert.ok(!JSON.stringify(s).includes('secret'));
});
test('改行を保ち引用・署名を切る',()=>{
  for (const marker of ['2026/12/15 0:06、相手のメール:','> 2026/12/15 0:06、相手のメール:','> 引用','2026年12月15日 A:','On Fri, A wrote:','-----Original Message-----','差出人: A','＝=―─━_-']) {
    assert.equal(stripQuotedLines('本文\n次行\n'+marker+'\n元の依頼'),'本文\n次行');
  }
});
for (const s of [ack,'承知しました','かしこまりました','了解いたしました','受領しました','拝受しました','後ほどご返信します','調整の上ご報告します','相談次第お返事します','検討します']) {
  test('受領のみ '+s.slice(0,7),()=>assert.equal(isHoldingReply(s),true));
}
for (const s of [answer,'承知しました。完了しました','了解、送付いたしました','拝受、添付します','確認してご連絡します。可能です','承知しましたが難しい','了解、できません','後ほど15時です','追って3件','改めて500円']) {
  test('具体回答 '+s,()=>assert.equal(isHoldingReply(s),false));
}
test('期限後に別スレッドへ届いた回答で閉じる',async()=>{
  const e=setup(); await e.step();
  e.other=[reply(answer,3)];
  e.model=input=>{assert.match(input,/1月8日/);return {results:[item({reply:3})]};};
  assert.equal(first(await e.step()).state,'closed');
  assert.equal(e.calls.completed.length,1);
});
test('台帳失敗でも通知し登録だけ再試行',async()=>{
  const e=setup(); e.addCode=2;
  assert.equal((await e.step()).stats.errors,1);
  e.addCode=0; await e.step();
  assert.equal(e.calls.reports.length,2); assert.equal(e.calls.adds.length,2);
});
test('期間外のopenも取得する',async()=>{
  const e=setup(); await e.step(); e.list=[]; e.historyId='3'; e.messages.push(reply(answer,3));
  assert.equal((await e.step()).stats.evaluated,1);
});
test('一斉送信は除外し、返信があるものは通す',async()=>{
  const e=setup();
  e.deps.connect=async()=>async route=>{
    if(route.startsWith('threads?')) return {threads:Array.from({length:8},(_,id)=>({id:String(id)}))};
    if(route.startsWith('messages?')) return {};
    const n=route[8];
    return {messages:[mail(1,request,box,n+'@example.org','案件'+n),...(n==='1'?[reply()]:[])]};
  };
  const s=await e.step();
  assert.equal(s.stats.excluded,7); assert.equal(s.stats.evaluated,1);
});
test('社内のみ・自動宛・除外件名を判定しない',async()=>{
  for(const m of [mail(1,request,box,box),mail(1,request,box,'no-reply@example.org'),mail(1,request,box,peer,'面談')]){
    const e=setup(); e.messages=[m]; await e.step(); assert.equal(e.calls.providers.length,0);
  }
});

test('全ページの重複を除き、金さんへの通知を1件に集約',async()=>{
  const e=setup(); const connect=e.deps.connect;
  e.deps.connect=async()=>{
    const get=await connect();
    return route=>{
      if(!route.startsWith('threads?')) return get(route);
      const params=new URLSearchParams(route.split('?')[1]);
      if(params.get('pageToken')) return {threads:[{id:'t',historyId:'1'},{id:'b',historyId:'1'}]};
      return {threads:[{id:'t',historyId:'1'}],nextPageToken:'more'};
    };
  };
  await e.step(); await e.step('2026-12-21T19:00+09:00');
  assert.equal(e.calls.adds.length,2);
  assert.equal(e.calls.inbox.length,1);
  assert.equal(e.calls.inbox[0].text.match(/oa-[a-f0-9]{10}/g).length,2);
});
test('一部の箱だけ失敗しても仕事を続け、3時間超で異常を知らせる',async()=>{
  const e=setup(); await e.step();
  const connect=e.deps.connect;
  e.deps.connect=async mailbox=>{if(mailbox!==box) throw new Error(); return connect();};
  const options={config:{mailboxes:[box,'other@orgiast.jp']}};
  assert.equal((await e.step(late,options)).exitCode,0);
  assert.equal((await e.step('2026-12-18T21:01+09:00',options)).exitCode,1);
  assert.equal(e.calls.reports.length,3);
  assert.match(e.calls.reports.at(-1),/監視: 失敗（list 1件）/);
});

test('上限10件を超えた分は次回に通知・登録する',async()=>{
  const e=setup();
  e.list=Array.from({length:12},(_,n)=>({id:String(n),historyId:'1'}));
  const s=await e.step();
  assert.equal(s.stats.pushed,10);
  assert.match(e.calls.reports[0],/ほか 2 件/);
  assert.equal(e.calls.adds.length,10);
  const next=await e.step();
  assert.equal(next.stats.pushed,2);
  assert.equal(new Set(e.calls.adds.map(([f])=>f.id)).size,12);
  assert.ok(Object.values(next.records).every(r=>r.pushCount===1));
});
test('可否を確認する予告と確定した可否を区別',()=>{
  assert.equal(isHoldingReply('可能か確認してご連絡します'),true);
  assert.equal(isHoldingReply('対応可能です。追ってご連絡します'),false);
});

test('通常巡回も指定スレッドも自社発の社外 To/Cc が必要。Bcc・相手発だけは除外',async()=>{
  for (const options of [{},{dryRun:true,targets:[box+':t']}]) {
    for (const name of ['Bcc','Cc']) {
      const e=setup(), m=mail(1,request,box,box);
      m.payload.headers.push({name,value:peer});
      const incoming=mail(2,ack,box,peer);
      incoming.payload.headers.push({name:'X-Original-From',value:peer});
      e.messages=[m,incoming];
      const s=await e.step(late,options);
      if(name==='Cc') assert.equal(first(s).to,peer);
      else {
        assert.equal(s.stats.excluded,1);
        assert.equal(e.calls.providers.length,0);
        assert.deepEqual(s.records,{});
      }
    }
  }
});
test('24時間未満だけ新規欄に再掲し、再掲で通知時刻や回数を変えない',async()=>{
  const e=setup();
  const initial=first(await e.step());
  e.fail=true;
  await e.step('2026-12-19T18:00:00+09:00');
  assert.match(e.calls.reports.at(-1),/未回収 1 件（うち新規 0 件）[\s\S]*新しく知らせる分\n.*\n- .*oa-/);
  await e.step('2026-12-19T18:00:01+09:00');
  assert.match(e.calls.reports.at(-1),/新しく知らせる分\nなし\n\n## 継続中の未回収\n.*\n- .*oa-/);
  assert.deepEqual(first(e.state),initial);
});

function tempHome(t) {
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'oa-test-'));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  return home;
}

test('置換時の一時障害を3回再試行し、失敗時は旧版だけ残す',async t=>{
  const home=tempHome(t), file=path.join(home,'report.md');
  fs.writeFileSync(file,'旧版');
  for (const code of ['EBUSY','EPERM','EIO']) {
    let calls=0;
    await assert.rejects(writeReport(file,'失敗',()=>{calls++;throw Object.assign(new Error(),{code});}));
    assert.equal(calls,code==='EIO'?1:4);
    assert.equal(fs.readFileSync(file,'utf8'),'旧版');
    assert.deepEqual(fs.readdirSync(home),['report.md']);
  }
  let calls=0;
  await writeReport(file,'新版',(a,b)=>{
    if (++calls<=3) throw Object.assign(new Error(),{code:'EPERM'});
    fs.renameSync(a,b);
  });
  assert.equal(fs.readFileSync(file,'utf8'),'新版');
});

test('報告書の書き込み失敗を通知済みにせず次回に送る',async()=>{
  const e=setup(), write=e.deps.writeReport;
  e.deps.writeReport=()=>{throw new Error();};
  assert.equal(first(await e.step()).pushCount,0);
  e.deps.writeReport=write;
  assert.equal((await e.step()).stats.pushed,1);
});

test('判定プロセスの上限と終了理由を実プロセスなしで確認',async()=>{
  const e=setup(), launches=[];
  delete e.deps.ask;
  e.deps.spawn=(_exe,args,options)=>{
    launches.push({args,options});
    const child=new EventEmitter();
    child.stdout=new PassThrough();
    child.killed=args.includes('deepseek');
    queueMicrotask(()=>child.emit('close',child.killed ? null : 1));
    return child;
  };
  const s=await e.step();
  assert.deepEqual(s.errors[0].reason,['exit','timeout','exit']);
  assert.equal(launches.length,6);
  for (const {args,options} of launches) {
    assert.equal(args[args.indexOf('--max')+1],'8000');
    assert.equal(options.timeout,120000);
  }
});
const own = text=>({side:'自社',text,at:+sent.internalDate});
const incoming = text=>({...own(text),side:'相手'});
const none = item({state:'not_request',reply:null});

test('定型・自社予定・URL・引用・相手の質問は除き、条件つきと質問を区別する',()=>{
  const text = ['何卒よろしくお願いいたします。','後ほどお知らせします。','https://example.org/?a=1',
    'ご不明点はお気軽にご連絡ください。','決まり次第お知らせください。','可能でしたらお願いできますか？',
    '決まり次第ご連絡いただけるでしょうか','> '+request].join('\n');
  assert.deepEqual(requestCandidates([incoming(request),own(text)]),[
    {msg:2,text:'決まり次第お知らせください。',conditional:true},
    {msg:2,text:'可能でしたらお願いできますか？',conditional:false},
    {msg:2,text:'決まり次第ご連絡いただけるでしょうか',conditional:false}]);
});
test('新しい候補を60件、原文は150字まで',()=>{
  const c=requestCandidates(Array.from({length:65},()=>own('ご回答ください'+'あ'.repeat(200))));
  assert.equal(c.length,60); assert.equal(c[0].msg,6); assert.equal(c[59].text.length,150);
});
test('長い会話は最初の送信と直近14通に絞り、両者に同じ番号で渡す',async()=>{
  const e=setup(), inputs=[];
  e.messages=[sent,...Array.from({length:16},(_,i)=>reply('返信'+i,i+2)),mail(18,request)];
  e.model=input=>{inputs.push(input);return {results:[pending]};};
  const r=first(await e.step());
  assert.equal(inputs[0],inputs[1]);
  const [ms,c]=inputs[0].split('\n').slice(-2).map(x=>JSON.parse(x.split(': ')[1]));
  assert.equal(ms.length,15); assert.equal(ms[1].本文,'返信3');
  assert.deepEqual(c.map(x=>x.自社メール番号),[1,15]);
  assert.deepEqual(r.items.map(x=>x.msg),[1,15]);
});
test('欠落・未知・過去・範囲外・不達・自社を回答に使わない。後続自社で取り下げ可',()=>{
  const ms=[incoming(answer),own(request),own('不要です'),{...incoming(answer),side:'不達通知'},incoming(answer)];
  const check = v=>validateResults(ms,requestCandidates(ms),[v])[0];
  for (const v of [null,item({id:2}),item({state:'invalid'}),...[1,2,3,4,6,'5'].map(reply=>item({reply})),
    item({state:'superseded',reply:2})]) assert.equal(check(v).state,'unanswered');
  assert.equal(check(item({state:'superseded',reply:3})).state,'superseded');
  assert.equal(check(item({reply:5})).state,'answered');
  for (const deadline of ['2026-12-14','2027-02-29','12/15','2026-12-15'])
    assert.equal(check(item({deadline})).deadline,deadline==='2026-12-15'?deadline:null);
});
test('引用を除いた400字未満だけ受領に補正する',()=>{
  for (const n of [399,400]) {
    const ms=[own(request),incoming(ack.padEnd(n,'あ')+'\n> '+answer.repeat(100))];
    assert.equal(validateResults(ms,requestCandidates(ms),[item()])[0].state,n===399?'ack_only':'answered');
  }
});
for (const hasReply of [false,true]) for (const conditional of [false,true]) {
  for (const [states,expected] of [
    [['unanswered','ack_only'],conditional?'split':'confirmed'],
    [['not_request','unanswered'],conditional || hasReply?'split':'confirmed'],
    [['ack_only'],conditional || hasReply?'split':'confirmed'],
    [['answered','not_request'],'resolved'],[['superseded'],'resolved'],[['not_request','not_request'],'none']
  ]) test('合議 '+JSON.stringify({hasReply,conditional,states,expected}),()=>{
    const ms=[incoming(answer),own(request),...(hasReply?[incoming(answer)]:[])];
    const v=vote(ms,states.map(state=>[{msg:2,state,conditional}]));
    assert.equal(Object.keys(v).find(k=>v[k].length) || 'none',expected);
  });
}
test('候補なしは呼び出しゼロ。全員が依頼なしでも記録しない',async()=>{
  for (const n of [0,2]) {
    const e=setup(); e.messages=n?[sent]:[mail(1,'よろしくお願いします。')]; e.items=[none];
    const s=await e.step(); assert.equal(s.stats.llmCalls,n); assert.deepEqual(s.records,{});
  }
});
test('1スレッド1件。最古の送信と最早期限を採り、回収分・判定割れを通知から外す',async()=>{
  const e=setup();
  e.messages=[mail(1,request+'。資料もお送りください。'),mail(2,'見積をください。可否を教えてください。',box,peer,'確認','2026-12-16'),reply(answer,90000)];
  e.model=(_,p)=>({results:[pending,item({id:2,reply:3,what:'資料'}),
    {...pending,id:3,what:'見積',deadline:'2026-12-17'},item({id:4,what:'可否',state:p==='deepseek'?'not_request':'unanswered'})]});
  const s=await e.step(), r=first(s);
  assert.deepEqual(Object.keys(s.records),[box+':t']);
  assert.equal(r.sentAt,new Date(+sent.internalDate).toISOString());
  assert.equal(r.dueAt,'2026-12-17T18:00:00+09:00');
  assert.deepEqual(r.items.map(x=>x.what),['完了時期','見積']);
  assert.match(e.calls.reports[0],/催促文を作る時は.*\n.*完了時期 \/ 見積.*一部だけ.*authuser=team%40orgiast.jp#all\/t/);
});
test('片方が2回失敗して返信ありなら念のため確認だけ。返信なしなら確定',async()=>{
  for (const hasReply of [true,false]) {
    const e=setup(); e.messages=hasReply?[sent,reply(answer)]:[sent];
    e.model=(_,p)=>p==='openrouter'?{results:[pending]}:{results:[]};
    const s=await e.step(); await e.step('2026-12-21T19:00+09:00');
    assert.equal(s.stats.singleOpinion,1); assert.equal(s.stats.llmCalls,5);
    assert.equal(first(s).confidence,hasReply?'low':'confirmed');
    assert.equal(e.calls.adds.length,hasReply?0:1); assert.equal(e.calls.inbox.length,hasReply?0:1);
    if (hasReply) assert.match(e.calls.reports[0],/新しく知らせる分\nなし[\s\S]*念のため確認[\s\S]*完了時期/);
  }
});
test('不正JSON・空結果から各1回待って復帰。全員失敗なら前回を維持し次回再判定',async()=>{
  const e=setup(); let waits=0;
  e.deps.sleep=async()=>{waits++;};
  e.model=(_,p)=>e.calls.providers.filter(x=>x===p).length===1?(p==='deepseek'?'broken':{results:[]}):JSON.stringify({results:[pending]});
  const prev=await e.step(); assert.equal(waits,2);
  e.messages.push(reply(answer,3)); e.historyId='2'; e.model=()=>{throw Error('exit');};
  const s=await e.step(); assert.deepEqual(s.records,prev.records); assert.deepEqual(s.errors[0].reason,['exit','exit','exit']);
  e.model=null; e.items=[item({reply:3})]; assert.equal(first(await e.step()).state,'closed');
});
test('通知後は同履歴・件数不変で再判定せず、新しい回答なら台帳完了',async()=>{
  const e=setup(); await e.step();
  e.items=[none]; await e.step(); e.historyId='2'; await e.step();
  assert.equal(e.calls.providers.length,2); assert.equal(first(e.state).state,'open');
  await e.step('2026-12-21T19:00+09:00');
  assert.equal(e.calls.inbox.length,1); assert.equal(e.calls.adds.length,1);
  e.messages.push(reply(answer,3)); e.historyId='3'; e.items=[item({reply:3})];
  await e.step('2026-12-21T20:00+09:00'); assert.equal(e.calls.completed.length,1);
});
test('不達なら即時通知、再送後は通常期限',async()=>{
  const e=setup(); e.messages=[sent,mail(2,'不達','mailer-daemon@example.org',box)];
  const now='2026-12-15T12:00+09:00';
  assert.equal((await e.step(now)).stats.pushed,1); assert.match(e.calls.reports[0],/不達/);
  e.messages.push(mail(3,request)); e.historyId='2';
  assert.equal(first(await e.step(now)).bounced,false);
});
test('手動終了後は以前の依頼を復活させず、新規だけを通す',async()=>{
  const e=setup(), r=first(await e.step());
  Object.assign(r,{state:'closed',skipReason:'電話で回収',closedThrough:+sent.internalDate+1500,ledgerCompletedAt:late});
  e.historyId='2'; e.messages.push(reply(answer,3));
  assert.equal(first(await e.step()).skipReason,'電話で回収');
  e.historyId='3'; e.messages.push(mail(4,'見積をください')); e.items=[pending];
  const next=first(await e.step()); assert.deepEqual(next.items.map(x=>x.msg),[4]);
  assert.notEqual(r.ledgerId,next.ledgerId);
});
test('対象外になった依頼は再通知・完了しない。新しい社外依頼は通す',async()=>{
  const e=setup(); await e.step(); e.messages=[mail(1,request,box,box)]; e.historyId='2';
  const s=await e.step('2026-12-22T19:00+09:00');
  assert.ok(first(s).outOfScope); assert.equal(s.stats.pushed,0);
  assert.equal(e.calls.completed.length+e.calls.inbox.length,0);
  e.messages.push(mail(3,request)); e.historyId='3'; e.items=[pending];
  assert.equal(first(await e.step()).messageId,3);
});

const limit = n=>({config:{mailboxes:[box],maxLlmCalls:n}});
test('新着は新しい順、翌回は追加の新着より持ち越しを古い順に優先する',async()=>{
  const e=setup(), ids=[1,3,2];
  e.deps.connect=async()=>async route=>{
    if (route.startsWith('threads?')) return {threads:ids.map(id=>({id:String(id),historyId:'1'}))};
    if (route.startsWith('messages?')) return {};
    return {historyId:'1',messages:[mail(Number(route[8]),request)]};
  };
  for (const [n,id] of [[3,3],[3,1],[2,2],[1,4]]) {
    if (id===1) ids.push(4);
    const s=await e.step(late,limit(2));
    assert.equal(s.stats.deferred,n-1); assert.equal(s.stats.errors,0); assert.equal(s.stats.llmCalls,2);
    assert.equal(s.partial,n>1); assert.ok(s.records[box+':'+id]);
    if (n>1) assert.ok(e.calls.reports.at(-1).includes('次回へ回した送信 '+(n-1)+'件'));
  }
});
test('上限1でも両者の判定と別スレッドの再判定を完走する',async()=>{
  const e=setup(); e.other=[reply(answer,3)];
  e.model=input=>({results:[input.includes(answer)?item({reply:3}):pending]});
  for (let i=0;i<4;i++) {
    const s=await e.step(late,limit(1));
    assert.equal(s.stats.llmCalls,1); assert.equal(s.stats.deferred,i<3?1:0);
  }
  assert.equal(first(e.state).state,'closed');
  assert.deepEqual(e.calls.providers,['openrouter','deepseek','openrouter','deepseek']);
});
for (const [code,err] of [[75,''],[1,'[run-cap]'],[1,'[rate-cap]']]) {
  test('上限で即持ち越す '+code+err,async()=>{
    const e=setup(); delete e.deps.ask; const caps=[];
    e.list=['t','u'].map(id=>({id,historyId:'1'}));
    e.deps.spawn=(_exe,_args,opts)=>{
      caps.push(opts.env.ORGIAST_LLM_RUN_CAP);
      const child=Object.assign(new EventEmitter(),{stdout:new PassThrough(),stderr:new PassThrough()});
      queueMicrotask(()=>{child.stderr.write(err); child.emit('close',code);});
      return child;
    };
    for (const dryRun of [true,false]) {
      const s=await e.step(late,{dryRun,...limit(7)});
      assert.equal(s.stats.errors,0); assert.equal(s.stats.deferred,2); assert.ok(s.partial);
    }
    assert.deepEqual(caps,['12','12']);
  });
}
test('上限1で最初の判定先が故障しても、再試行を1回で終えて次の判定先へ進む',async()=>{
  const e=setup(); e.model=(_,p)=>p==='openrouter'?{results:[]}:{results:[pending]};
  for (let i=0;i<4;i++) await e.step(late,limit(1));
  assert.deepEqual(e.calls.providers,['openrouter','openrouter','deepseek','groq']);
  assert.equal(first(e.state).confidence,'confirmed');
});
test('長い通知でも30KB以内に収めてリンクと手動終了IDを残す',async()=>{
  const e=setup(); e.list=Array.from({length:40},(_,i)=>({id:'t'+i,historyId:'1'}));
  e.messages=[mail(1,(request+'。').repeat(6)),reply('あ'.repeat(50))];
  e.items=Array.from({length:6},(_,i)=>({...pending,id:i+1,what:String(i)+'あ'.repeat(24)}));
  await e.step(late,{config:{mailboxes:[box],maxLlmCalls:80,maxPushItems:40}});
  const report=e.calls.reports[0];
  assert.ok(Buffer.byteLength(report)<=30000);
  assert.equal(report.match(/authuser=team%40orgiast.jp#all\/t\d+ oa-[a-f0-9]{10}/g).length,40);
  assert.doesNotMatch(report,/5あ/);
});

async function notificationFixture(subjects) {
  const e=setup();
  e.list=subjects.map((_,i)=>({id:'t'+i,historyId:'1'}));
  await e.step('2026-12-16T10:00+09:00');
  subjects.forEach((subject,i)=>{
    Object.assign(e.state.records[box+':t'+i],{subject,dueAt:'2026-12-'+(10+i%9)+'T09:00:00Z'});
  });
  return e;
}
const subjectsIn = text=>Array.from(text.matchAll(/^- 「([^」]+)」/gm),m=>m[1]);

test('金さんには受領優先・期限の新しい順で5件だけ載せ、省略分も成功後に通知済みにする',async()=>{
  const e=await notificationFixture(['無1','無2','受1','無3','受2','受3','無4']);
  for (const r of Object.values(e.state.records)) if (r.subject.startsWith('無')) r.lastReplyAt=null;
  await e.step();
  e.deps.addItem=(_,o)=>({text:o.text,forwardError:true});
  await e.step('2026-12-21T10:00+09:00');
  assert.ok(Object.values(e.state.records).every(r=>!r.kimEscalatedAt));
  e.deps.addItem=(_,o)=>{e.calls.inbox.push(o);return {text:o.text};};
  await e.step('2026-12-21T11:00+09:00');
  const {text}=e.calls.inbox[0];
  assert.deepEqual(subjectsIn(text),['受3','受2','受1','無4','無3']);
  assert.ok(text.includes('ほか 2 件は Drive の latest-outbound-answer-watch-000.md にあります。ふわが確認します'));
  assert.ok(Object.values(e.state.records).every(r=>r.kimEscalatedAt));
  await e.step('2026-12-22T11:00+09:00');
  assert.equal(e.calls.inbox.length,1);
});

test('通知枠・24時間以内の再掲との混在・継続欄で同じ順序を使う',async()=>{
  const e=await notificationFixture(['無1','受1','無2','受2']);
  for (const r of Object.values(e.state.records)) if (r.subject.startsWith('無')) r.lastReplyAt=null;
  const options={config:{mailboxes:[box],maxPushItems:2}};
  await e.step(late,options);
  assert.deepEqual(subjectsIn(e.calls.reports.at(-1)),['受2','受1']);
  await e.step(late,options);
  const order=['受2','受1','無2','無1'];
  assert.deepEqual(subjectsIn(e.calls.reports.at(-1)),order);
  await e.step('2026-12-19T19:00+09:00',options);
  assert.deepEqual(subjectsIn(e.calls.reports.at(-1).split('## 継続中の未回収')[1]),order);
});

test('学会・協賛は別節10件と残数にまとめ、通常の通知・台帳・金さんの枠を使わない',async()=>{
  const inquiries=['Re: 企業展示の出展','協賛趣意書',...Array.from({length:10},(_,i)=>'趣意書'+i)];
  const e=await notificationFixture([...inquiries,'通常の照会']);
  const options={config:{mailboxes:[box],maxPushItems:1}};
  const s=await e.step(late,options);
  const [regular,special]=e.calls.reports.at(-1).split('## 学会・協賛の照会（担当: 018）');
  assert.deepEqual(subjectsIn(regular),['通常の照会']);
  assert.equal(subjectsIn(special).length,10);
  assert.match(special,/ほか 2 件/);
  assert.equal(Object.keys(s.records).length,13);
  assert.equal(s.stats.pushed,1);
  assert.equal(e.calls.adds.length,1);
  assert.ok(s.records[box+':t12'].ledgerId);
  const previous=s.records[box+':t0'];
  previous.firstPushedAt=previous.lastPushedAt=late;
  await e.step('2026-12-21T11:00+09:00',options);
  assert.deepEqual(subjectsIn(e.calls.inbox[0].text),['通常の照会']);
  assert.equal(e.calls.adds.length,1);
  assert.equal(e.state.records[box+':t0'].kimEscalatedAt,null);
});

test('状況確認の予告だけなら単独票・判定割れでも受領だけと確定する',async()=>{
  for (const second of [null,none,item()]) {
    const e=setup();
    e.messages=[sent,reply('状況確認して、ご連絡させていただきます。')];
    e.model=(_,p)=>({results:p==='openrouter'?[pending]:second?[second]:[]});
    const r=first(await e.step());
    assert.equal(r.confidence,'confirmed');
    assert.equal(r.items[0].state,'ack_only');
    assert.ok(!r.singleOpinion);
    assert.equal((await e.step()).stats.llmCalls,0);
  }
});
test('受領だけの判定は依頼後の相手本文に限定し、条件つきや具体回答を除く',()=>{
  const ms=[incoming(answer),own(request),incoming(ack+'\n> '+answer.repeat(100)),{side:'不達通知'},incoming(ack)];
  const check=(messages,conditional=false)=>vote(messages,[[{msg:2,state:'unanswered',conditional}],[{msg:2,state:'answered'}]]);
  assert.equal(check(ms).confirmed[0].state,'ack_only');
  assert.equal(check(ms,true).split.length,1);
  for (const text of [answer,ack.padEnd(400,'あ')]) assert.equal(check([...ms,incoming(text)]).split.length,1);
});
test('省略された具体回答があれば受領だけにしない',async()=>{
  const e=setup();
  e.messages=[sent,reply(answer),...Array.from({length:15},(_,i)=>reply(ack,i+3))];
  e.model=(_,p)=>({results:[p==='openrouter'?pending:none]});
  const r=first(await e.step());
  assert.equal(r.confidence,'low');
  assert.ok(!r.singleOpinion);
});
test('控えで2票を集め、連続2スレッド失敗した判定先を実行中だけ飛ばす',async()=>{
  const e=setup();
  e.list=['a','b','c'].map(id=>({id,historyId:'1'}));
  e.model=(_,p)=>p==='openrouter'?'broken':{results:[pending]};
  const s=await e.step();
  const fallback=['openrouter','openrouter','deepseek','groq'];
  assert.deepEqual(e.calls.providers,[...fallback,...fallback,'deepseek','groq']);
  assert.deepEqual(s.stats.skippedProviders,['openrouter']);
  assert.equal(s.stats.llmCalls,10);
  e.list.push({id:'d',historyId:'1'});
  e.model=null;
  assert.deepEqual((await e.step()).stats.skippedProviders,[]);
  assert.deepEqual(e.calls.providers.slice(-2),['openrouter','deepseek']);
});
test('控えの再試行中でも上限1で再開し、禁止先を除いて最後の判定先まで進む',async()=>{
  const e=setup();
  const config={mailboxes:[box],providers:['claude','openrouter','Anthropic','deepseek','groq','mistral'],maxLlmCalls:1};
  e.model=(_,p)=>{
    if (p==='deepseek') throw Error('timeout');
    return {results:p==='groq'?[]:[pending]};
  };
  for (let i=0;i<6;i++) assert.equal((await e.step(late,{config})).stats.llmCalls,1);
  assert.deepEqual(e.calls.providers,['openrouter','deepseek','deepseek','groq','groq','mistral']);
  assert.equal(first(e.state).confidence,'confirmed');
});
test('単独票の要確認は新規の後に同じ履歴で一度だけ再判定する',async()=>{
  for (const recover of [true,false]) {
    const e=setup();
    e.messages=[sent,reply(answer)];
    e.model=(_,p)=>({results:p==='openrouter'?[pending]:[]});
    assert.equal(first(await e.step()).singleOpinion,true);
    e.list=['t','u'].map(id=>({id,historyId:'1'}));
    e.model=null;
    const s=await e.step(late,limit(2));
    assert.equal(s.records[box+':u'].state,'closed');
    assert.equal(first(s).singleOpinion,true);
    e.model=(_,p)=>({results:recover || p==='openrouter'?[pending]:[]});
    assert.equal((await e.step(late,limit(1))).stats.llmCalls,1);
    const r=first(await e.step());
    assert.equal(r.singleOpinion,recover?undefined:true);
    assert.equal(r.confidence,recover?'confirmed':'low');
    assert.equal((await e.step()).stats.llmCalls,0);
  }
});
test('有効な候補がない判定は控えに回し、途中の成功で連続失敗をリセットする',async()=>{
  const e=setup();
  e.list=['a','b','c','d'].map(id=>({id,historyId:'1'}));
  let attempts=0;
  e.model=(_,p)=>{
    if (p==='openrouter' && [1,2,4,5].includes(++attempts)) return {results:[item({id:999})]};
    return {results:[pending]};
  };
  const s=await e.step();
  assert.equal(attempts,6);
  assert.equal(e.calls.providers.filter(p=>p==='groq').length,2);
  assert.deepEqual(s.stats.skippedProviders,[]);
  assert.equal(s.stats.evaluated,4);
});

test('負担の通告を除き、同じメールの質問と回答依頼を残す',()=>{
  const notice='やり直しの費用につきましては、貴社のご負担にてお願いいたします。';
  const questions=['2,541円をご負担いただけますでしょうか。','ご負担いただけます？','ご負担いただけます?',
    '負担額をご回答ください。','負担額をご返信ください。','費用負担の可否をお知らせください。'];
  assert.deepEqual(requestCandidates([own(notice+questions.join(''))]).map(c=>c.text),questions);
});

function withFiles(text,parts) {
  const m=reply(text);
  m.payload={headers:m.payload.headers,mimeType:'multipart/mixed',parts:[m.payload,{mimeType:'multipart/related',parts}]};
  return m;
}
const quoteFile={mimeType:'application/pdf',filename:'見積.pdf'};
const signatureFiles=[
  {mimeType:'image/png',filename:'logo.png',headers:[{name:'content-disposition',value:'Inline; filename=logo.png'}]},
  {mimeType:'image/jpeg',filename:'image002.jpg'}
];
async function checkConversation(e,expected) {
  let conversation;
  e.model=input=>{
    conversation=JSON.parse(input.match(/^会話: (.+)$/m)[1]);
    return {results:[item({what:'見積書'})]};
  };
  const r=first(await e.step());
  assert.equal('添付' in conversation[0],false);
  assert.deepEqual(conversation[1].添付,expected);
  return r;
}

test('見積の短い返信は添付名を判定に渡し、回答済みなら閉じる',async()=>{
  const e=setup();
  e.messages=[mail(1,'見積書をお送りください。'),withFiles('見積書をお送りします。よろしくお願いいたします。',[...signatureFiles,quoteFile])];
  assert.equal((await checkConversation(e,['見積.pdf'])).state,'closed');
});

test('受領文に署名画像しかなければ受領だけ、実添付があれば回答済みや判定割れを維持する',async()=>{
  const e=setup();
  e.messages=[sent,withFiles(ack,signatureFiles)];
  assert.equal((await checkConversation(e,undefined)).items[0].state,'ack_only');
  const attached=setup();
  attached.messages=[sent,withFiles(ack,[quoteFile])];
  assert.equal((await checkConversation(attached,['見積.pdf'])).state,'closed');
  const split=setup();
  split.messages=attached.messages;
  split.model=(_,p)=>({results:[p==='openrouter'?pending:item()]});
  assert.equal(first(await split.step()).confidence,'low');
});

test('実画像と連番名のPDFを残し、署名を除いた先頭10件を各80字まで渡す',async()=>{
  const e=setup();
  const files=[...signatureFiles,{mimeType:'image/png',filename:'施工写真.png'},
    {...quoteFile,filename:'image001.pdf'},...Array.from({length:10},(_,i)=>({...quoteFile,filename:i+'あ'.repeat(80)+'.pdf'}))];
  e.messages=[sent,withFiles(ack,files)];
  await checkConversation(e,['施工写真.png','image001.pdf',...Array.from({length:8},(_,i)=>i+'あ'.repeat(79))]);
});

test('受領だけで止まった依頼を先頭にし、通知待ちも一覧で隠さない',async()=>{
  const e=await notificationFixture(['古','部分','受領だけ','新']);
  for (const r of Object.values(e.state.records)) r.items.forEach(i=>{i.state=r.subject==='受領だけ'?'ack_only':'partial';});
  await e.step(late,{config:{mailboxes:[box],maxPushItems:1}});
  const [news,waiting]=e.calls.reports.at(-1).split('## 通知待ち（');
  assert.deepEqual(subjectsIn(news),['受領だけ']);
  assert.match(news,/ほか 3 件（下の「通知待ち」に一覧）/);
  assert.deepEqual([...waiting.matchAll(/「([^」]+)」 oa-/g)].map(m=>m[1]),['新','部分','古']);
});
