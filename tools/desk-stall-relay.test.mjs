import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { run, body, desk, preflight, deliver } from './desk-stall-relay.mjs';
import { judge as delegation } from './delegation-prompt-check.mjs';
import { judge as claims } from './unverified-claim-check.mjs';
import { loadRoutes } from './lib/human-ask.mjs';

const row=(pc='008',reason='応答なし',sinceMinutes=15)=>({pc,reason,sinceMinutes,lastSeenAt:Date.UTC(2026,11,23,1)});
const secret='sk-'+'a'.repeat(24);
const email='fake@example.invalid';
function fixture(t) {
  const home=fs.mkdtempSync(join(tmpdir(),'relay-'));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const start=Date.UTC(2026,11,23,2);
  const f={rows:[row()],messages:[],notes:[],recoveries:[],lines:[],time:start,reads:0};
  const options={home,chatID:'test',routesConfig:{aiChats:['test']},now:()=>f.time,
    io:{stalls:async()=>f.rows,recover:async pc=>{ f.recoveries.push(pc); return {exitCode:3}; }},
    online:async()=>true,check:async()=>null,readWait:async()=>{},
    send:async (id,text)=>{ assert.equal(id,'test'); f.messages.push(text); return {pendingMessageID:'123'}; },
    read:async()=>{ f.reads++; return {items:[{id:'123',text:f.messages.at(-1),isSender:true}]}; },
    kim:async(_,text)=>{ f.notes.push(text); },print:s=>f.lines.push(s)};
  const file=join(home,'.claude/state/desk-stall-relay/state.json');
  return Object.assign(f,{home,options,file,state:()=>JSON.parse(fs.readFileSync(file,'utf8')),
    tick:(minutes=0,override={})=>{f.time=start+minutes*60000; return run({...options,...override});}});
}

const soon={pc:'019',reason:'ログイン期限間近',loginExpiresAt:Date.UTC(2027,0,5,2,19,38)};

test('期限間近は担当PCの成功から15分だけ一覧の反映を待つ',async t=>{
  const f=fixture(t);
  f.rows=[soon];
  const calls=[];
  f.options.io.recover=async(pc,id)=>{
    calls.push([pc,id]);
    return id ? {state:'done',output:'{"state":"fixed"}'} : {state:'running',id:'abc'};
  };
  for (const m of [0,5,19]) {
    assert.equal(await f.tick(m),0);
    assert.equal(f.messages.length,0);
  }
  await f.tick(20);
  assert.deepEqual(calls,[['019',undefined],['019','abc']]);
  assert.equal(f.messages.length,1);
  assert.deepEqual(f.notes,[]);
});

test('期限間近は失敗した回から60分ごとに3通まで。使い切っても切れたら新規に依頼',async t=>{
  const f=fixture(t);
  f.rows=[soon];
  for (const [m,n] of [[0,1],[30,1],[59,1],[60,2],[119,2],[120,3],[180,3]]) {
    assert.equal(await f.tick(m),0);
    assert.equal(f.messages.length,n);
    assert.deepEqual(f.notes,[]);
  }
  const [text]=f.messages;
  assert.ok(text.includes('更新が必要なPC: 019（理由: ログイン期限間近、期限 2027-01-05 11:19:38 日本時間。今は動いています）\nお願い: 期限が切れる前のログインのし直しです。まず①を実行し、結果が needs-login なら②で承認してください。再起動は不要です。'));
  assert.equal(claims(text).verdict,'pass');
  assert.equal(delegation(text).verdict,'pass');
  f.rows=[row('019','ログイン切れ',0)];
  await f.tick(181);
  assert.deepEqual(f.recoveries,['019']);
  assert.equal(f.messages.length,4);
  assert.equal(f.state().pcs['019'].relayCount,1);
  await f.tick(211);
  assert.equal(f.notes.length,1);
});

test('期限間近と停止の間だけ記録を作り直す',async t=>{
  const f=fixture(t);
  for (const [m,r,n] of [[0,soon,1],[1,row('019','ログイン切れ'),2],[2,row('019'),2],
    [3,soon,3],[4,row('019'),4],[5,soon,5]]) {
    f.rows=[r];
    await f.tick(m);
    assert.equal(f.messages.length,n);
  }
  assert.equal(f.recoveries.length,4);
});

test('期限間近の期限が不正なら一覧エラー。正しい行は見回りと順番取りに渡し、検査故障も通知',async t=>{
  const f=coordinated(t);
  const claims=[];
  f.options.coordinator.call=async(op,data)=>{
    if (op==='claim') { claims.push(data.stalls); return {ok:true,watch:1,id:'lease',state:{}}; }
  };
  for (const loginExpiresAt of [undefined,0,-1,1.5,'123',Number.MAX_SAFE_INTEGER+1]) {
    f.rows=[{...soon,loginExpiresAt}];
    assert.equal(await f.tick(),1);
  }
  assert.equal(f.state().listError.count,6);
  assert.deepEqual(claims,[]);
  assert.deepEqual(f.recoveries,[]);
  f.rows=[soon];
  for (const m of [0,5,10]) assert.equal(await f.tick(m,{check:async()=>'検査失敗'}),4);
  assert.deepEqual(claims[0],{'019':soon.reason});
  assert.match(fs.readFileSync(join(f.home,'gb-reports/latest-desk-stalls.md'),'utf8'),/019 ログイン期限間近 期限 2027-01-05 11:19:38 日本時間/);
  assert.equal(f.notes.length,2);
  assert.match(f.notes[1],/検査失敗/);
});

test('除外理由と14分、15分の境界',async t=>{
  const f=fixture(t);
  f.rows=[row('001','準備中'),row('002','未導入',null),row('003','使用量の調整中'),row('004','応答なし',14)];
  await f.tick();
  assert.deepEqual(f.messages,[]);
  f.rows.push(row());
  assert.equal(await f.tick(5),0);
  assert.deepEqual(f.recoveries,['008']);
  assert.equal(f.messages.length,1);
  assert.equal(f.state().pcs['008'].lastMessageId,'123');
});

for (const state of ['healthy','fixed']) test(state+' は予備の写しの出力でも渡さない',async t=>{
  const f=fixture(t);
  f.options.io.recover=async()=>({state:'done',exitCode:0,output:'復旧ツール: 予備の写し\n'+JSON.stringify({state})});
  await f.tick();
  assert.equal(f.messages.length,0);
  f.rows=[];
  await f.tick(5);
  assert.deepEqual(f.state().pcs,{});
});

test('受け取りなしとログイン切れをまとめ、注意文を重複させない',async t=>{
  const f=fixture(t);
  f.rows.push(row('000','ログイン切れ',1));
  await f.tick();
  assert.deepEqual(f.recoveries,['008']);
  assert.equal(f.messages.length,1);
  const [text]=f.messages;
  for(const token of ['【依頼】','お願い: 008','お願い: ログイン切れです','お願い以外の操作','--json','止まっているPC: 000','■ 調べものが必要になったとき'])
    assert.equal(text.split(token).length,2);
  assert.match(text,/2026-12-23 10:00:00 日本時間/);
  assert.match(text,/nightly-repo/);
});

test('60分間隔で3通まで。30分で通知し、復旧後は新規に扱う',async t=>{
  const f=fixture(t);
  for(const [minute,count,notes] of [[0,1,0],[29,1,0],[30,1,1],[59,1,1],[60,2,1],[119,2,1],[120,3,1],[240,3,1]]) {
    await f.tick(minute);
    assert.equal(f.messages.length,count);
    assert.equal(f.notes.length,notes);
  }
  assert.equal(f.recoveries.length,1);
  f.rows=[];
  await f.tick(250);
  assert.match(f.lines.at(-1),/復旧/);
  assert.deepEqual(f.state().pcs,{});
  f.rows=[row()];
  await f.tick(255);
  assert.equal(f.messages.length,4);
  assert.equal(f.recoveries.length,2);
  assert.equal(f.notes.length,1);
});

test('処理中の命令は次の回に同じIDで照会し、受け取りなしで渡す',async t=>{
  const f=fixture(t);
  const calls=[];
  f.options.io.recover=async(pc,id)=>{calls.push(id);return id ? {state:'noack'} : {id:'abc',state:'queued',exitCode:5};};
  await f.tick();
  assert.equal(f.messages.length,0);
  await f.tick(5);
  assert.deepEqual(calls,[undefined,'abc']);
  assert.equal(f.messages.length,1);
});

test('未登録の宛先は2、BeeperのないPCは0',async t=>{
  const f=fixture(t);
  assert.equal(await f.tick(0,{routesConfig:{aiChats:[]}}),2);
  assert.deepEqual(f.recoveries,['008']);
  assert.equal(f.reads,0);
  assert.equal(await f.tick(5,{online:async()=>false}),0);
  assert.match(f.lines.at(-1),/このPCは送信役ではない/);
  assert.deepEqual(f.messages,[]);
});

test('検査拒否は4。3回連続で1回通知し、合格後に配信',async t=>{
  const f=fixture(t);
  for(let i=0;i<4;i++) {
    assert.equal(await f.tick(i*5,{check:async()=>'照合で停止'}),4);
    assert.equal(f.notes.length,Number(i>=2));
  }
  assert.equal(f.messages.length,0);
  assert.equal(await f.tick(20),0);
  assert.equal(f.messages.length,1);
  assert.equal(f.recoveries.length,1);
});

test('固定文は根拠と委任文の検査に通る。照合が不合格なら止まり、合格印を作らない',async t=>{
  const f=fixture(t);
  const routesConfig=loadRoutes();
  // 1台・2台（応答なし＋ログイン切れ）のどちらの本文も、既存の検査をそのまま通る
  for (const rows of [f.rows,[...f.rows,row('000','ログイン切れ',1)]]) {
    const text=body(rows);
    assert.equal(claims(text).verdict,'pass');
    assert.equal(delegation(text).verdict,'pass');
  }
  const text=body(f.rows);
  const args={home:f.home,chatID:routesConfig.aiChats[0],routesConfig,text,signal:new AbortController().signal};
  assert.match(await preflight(args,async()=>({ok:false})),/送信前照合/);
  assert.deepEqual(fs.readdirSync(f.home),[]);
});

test('HTMLの段落・改行・実体参照を復元して配信確認する',async t=>{
  const f=fixture(t), pcs={'008':{relayCount:0}};
  const text='依頼 & 確認\n\nPC 000\n次の行 < 2 > 1 "例" \'値\'';
  const html='<p>依頼 &amp; <b>確認</b></p><p>PC&nbsp;000<br>次の行<br/>&lt; 2 &gt; 1 &quot;&#20363;&quot; &#39;&#x5024;&#39;</p>';
  await deliver({...f.options,source:'desk-stall-relay',ids:['008'],attempts:[],pcs,text,state:{},
    signal:new AbortController().signal,save:()=>{},checkpoint:async()=>{},cleanup:async()=>({ok:true}),
    event:name=>f.lines.push(name),read:async()=>({items:[{id:'123',isSender:true,text:html}]})});
  assert.deepEqual(f.lines,['配信確認']);
  assert.equal(pcs['008'].uncertain,false);
});

test('反映が遅れたら再送せず2回目の読み戻しで配信確認する',async t=>{
  const f=fixture(t), waits=[];
  await f.tick(0,{readWait:async ms=>waits.push(ms),read:async()=>({items:++f.reads===1?[]:
    [{isSender:true,id:'new',timestamp:f.time-2000,text:f.messages[0]}]})});
  assert.deepEqual(waits,[1500]);
  assert.match(f.lines[0],/配信確認/);
  assert.equal(f.state().pcs['008'].uncertain,false);
  assert.equal(f.messages.length,1);
});

test('読み戻しが応答しなくても10秒で未確認を記録し、全体の中断時は即終了する',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date']});
  for (const abort of [false,true]) {
    const f=fixture(t), controller=new AbortController(), ready=Promise.withResolvers();
    const pcs={'008':{relayCount:0}};
    const result=deliver({...f.options,source:'desk-stall-relay',ids:['008'],attempts:[],pcs,text:'依頼',state:{},
      signal:controller.signal,save:()=>{},checkpoint:async()=>{},event:name=>f.lines.push(name),
      read:()=>{ready.resolve();return new Promise(()=>{});}});
    await ready.promise;
    if (abort) {
      controller.abort();
      await assert.rejects(result,{name:'AbortError'});
      assert.deepEqual(f.lines,[]);
    } else {
      t.mock.timers.tick(10000);
      assert.equal(await result,0);
      assert.deepEqual(f.lines,['未確認']);
    }
    assert.equal(pcs['008'].uncertain,true);
    assert.equal(f.messages.length,1);
  }
});

test('同じIDでも文言が違うと再照合後も未確認',async t=>{
  const f=fixture(t);
  await f.tick(0,{read:async()=>{
    f.reads++;
    return {items:[{id:'123',isSender:true,text:f.messages[0]+' 別件'}]};
  }});
  assert.equal(f.reads,4);
  assert.match(f.lines[0],/未確認/);
  assert.equal(f.state().pcs['008'].uncertain,true);
  assert.equal(f.messages.length,1);
});

test('読み戻せない、別人、過去の同文はいずれも未確認で再送しない',async t=>{
  for(const kind of ['error','other','old']) {
    const f=fixture(t);
    f.options.read=async()=>{
      if(kind==='error') throw Error(secret);
      return {items:[{text:f.messages[0],isSender:kind==='old',timestamp:1,id:'old'}]};
    };
    await f.tick();
    assert.match(f.lines[0],/未確認/);
    await f.tick(70);
    assert.equal(f.messages.length,1);
    assert.equal(f.notes.length,1);
  }
});

test('一覧取得失敗は記録を閉じず、連続3回で1件だけ通知する',async t=>{
  const f=fixture(t);
  await f.tick();
  f.rows={};
  for(let i=1;i<=4;i++) {
    assert.equal(await f.tick(i*5),1);
    assert.equal(f.notes.length,Number(i>=3));
  }
  assert.equal(f.state().pcs['008'].relayCount,1);
  assert.equal(f.messages.length,1);
  f.rows=[];
  await f.tick(25);
  assert.equal(f.state().listError,undefined);
});

test('秘密やメールを含む窓口のデータや例外を記録しない。ログと標準出力は一致',async t=>{
  const f=fixture(t);
  f.rows[0].version=email+secret;
  f.options.io.recover=async()=>{throw Error(secret+email);};
  await f.tick();
  f.rows=[row(email+secret)];
  assert.equal(await f.tick(5),1);
  const logs=fs.readFileSync(join(f.home,'.claude/logs/desk-stall-relay-2026-12-23.log'),'utf8');
  assert.equal(logs,f.lines.join('\n')+'\n');
  for(const value of [logs,JSON.stringify(f.state()),...f.messages]) {
    assert.ok(!value.includes(secret) && !value.includes(email));
  }
});

test('dry-run は本文だけを予告し、外部書き込みも状態変更もしない',async t=>{
  const f=fixture(t);
  await f.tick(0,{dryRun:true});
  assert.equal(JSON.parse(f.lines[0]).body,body(f.rows));
  assert.deepEqual(fs.readdirSync(f.home),[]);
  assert.deepEqual([...f.messages,...f.recoveries,...f.notes],[]);
});

test('仮想時計で60秒以内に終了し、遅れて一覧が返っても送らない',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const f=fixture(t);
  const pending=Promise.withResolvers();
  f.options.io.stalls=()=>pending.promise;
  const result=f.tick();
  t.mock.timers.tick(58000);
  assert.equal(await result,1);
  pending.resolve(f.rows);
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(f.lines[0],/制限時間超過/);
  assert.equal(f.messages.length,0);
});

test('代替CLIでenv読み込み、終了コードと非JSONを確認',async t=>{
  const f=fixture(t);
  const dir=join(f.home,'fake');
  fs.mkdirSync(join(dir,'runner'),{recursive:true});
  fs.mkdirSync(join(f.home,'.claude'));
  fs.writeFileSync(join(f.home,'.claude/telegram-desk-runner.env'),'RUNNER_SECRET=fixture\nWORKER_URL=https://example.invalid\nRUNNER_PC=000');
  const file=join(dir,'runner/cmd.mjs');
  const calls=join(dir,'calls');
  fs.writeFileSync(file,`import fs from 'node:fs';
    fs.appendFileSync(new URL('../calls',import.meta.url),process.argv.slice(2).join(' ')+'\\n');
    if(process.env.RUNNER_SECRET!=='fixture'||process.env.RUNNER_PC!=='000'||!process.env.WORKER_URL||process.argv.slice(2).join(' ')!=='stalls --json') process.exit(1); console.log('[]');`);
  const io=desk(f.home,{DESK_RUNNER_DIR:dir});
  assert.deepEqual(await io.stalls(),[]);
  assert.equal(fs.readFileSync(calls,'utf8'),'stalls --login-soon --json\nstalls --json\n');
  fs.writeFileSync(file,`console.log(process.argv.includes('--login-soon')?'[1]':'[]')`);
  assert.deepEqual(await io.stalls(),[1]);
  for(const src of ["console.log('[]');process.exitCode=2","console.log('bad')"]) {
    fs.writeFileSync(file,src);
    await assert.rejects(io.stalls());
  }
});

test('一覧失敗が続いた後のdry-runは通知もファイル更新もしない',async t=>{
  const f=fixture(t);
  f.rows=null;
  await f.tick();
  await f.tick(5);
  const before=fs.readFileSync(f.file,'utf8');
  assert.equal(await f.tick(10,{dryRun:true}),1);
  assert.equal(fs.readFileSync(f.file,'utf8'),before);
  assert.equal(f.notes.length,0);
});

test('APIで明示的に拒否されたら送信回数を戻し、次回再検査する',async t=>{
  const f=fixture(t);
  assert.equal(await f.tick(0,{send:async()=>{throw Object.assign(Error(secret),{status:403});}}),4);
  assert.equal(f.state().pcs['008'].relayCount,0);
  assert.equal(await f.tick(5),0);
  assert.equal(f.messages.length,1);
  assert.equal(f.state().pcs['008'].firstRelayAt,f.time);
});

test('拒否の再試行は同じID、催促と再発は別ID。配信確認だけ共通台帳に記録',async t=>{
  const f=fixture(t), ids=[];
  f.options.check=async args=>{ ids.push(args.draftId); return null; };
  const file=join(f.home,'.claude/sent-registry.jsonl');
  assert.equal(await f.tick(0,{send:async()=>{throw Object.assign(Error(),{status:403});}}),4);
  assert.equal(fs.existsSync(file),false);
  await f.tick(5);
  await f.tick(65);
  f.rows=[];
  await f.tick(70);
  f.rows=[row()];
  await f.tick(75);
  assert.equal(ids[0],ids[1]);
  assert.equal(new Set(ids).size,3);
  const records=fs.readFileSync(file,'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(records.map(r=>r.draftId),ids.slice(1));
  assert.ok(records.every(r=>r.channel==='beeper' && r.to==='test' && r.messageId==='123' && r.status==='sent' && !r.text));
});

test('未確認なら記録しない。配信後に記録が失敗しても即再送しない',async t=>{
  const f=fixture(t);
  assert.equal(await f.tick(0,{read:async()=>({items:[]})}),0);
  assert.equal(fs.existsSync(join(f.home,'.claude/sent-registry.jsonl')),false);
  f.rows=[row('000')];
  assert.equal(await f.tick(5,{cleanup:async()=>({ok:false})}),1);
  await f.tick(10);
  assert.equal(f.messages.length,2);
});

test('送る回は58秒を超えて検査でき、開始110秒で中止。遅れて合格しても送らない',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const f=fixture(t), pending=Promise.withResolvers(), ready=Promise.withResolvers();
  const result=f.tick(0,{check:({signal})=>{ready.resolve(signal);return pending.promise;}});
  const signal=await ready.promise;
  t.mock.timers.tick(109999);
  assert.equal(signal.aborted,false);
  t.mock.timers.tick(1);
  assert.equal(await result,1);
  assert.equal(signal.aborted,true);
  pending.resolve(null);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.messages.length,0);
});

function coordinated(t,pc='000') {
  const f=fixture(t);
  f.options.coordinator={primary:'000',secondary:'008',pc,call:async()=>{throw Error();}};
  f.health=name=>join(f.home,'.claude/state/desk-stall-relay',name+'.json');
  return f;
}

test('主は順番取りに届かなくても同じ依頼を送り、共有復帰時に古い記録で再送しない',async t=>{
  const f=coordinated(t);
  assert.equal(await f.tick(),0);
  assert.deepEqual(f.messages,[body(f.rows)]);
  assert.deepEqual(f.recoveries,['008']);
  assert.match(f.lines[0],/順番取りに届かない（主は単独で続行）/);
  assert.equal(JSON.parse(fs.readFileSync(f.health('claim'))).count,1);
  assert.equal(f.state().solo,true);
  const saves=[];
  let blocked=true;
  f.options.coordinator.call=async(op,p)=>{
    if (op==='claim') return {ok:true,watch:1,id:'lease',state:{pcs:{}}};
    if (blocked) throw Error();
    saves.push(p.state);
    return {ok:true,watch:1};
  };
  assert.equal(await f.tick(5),1);
  assert.equal(f.state().solo,true);
  blocked=false;
  assert.equal(await f.tick(10),0);
  assert.equal(saves[0].pcs['008'].relayCount,1);
  assert.equal(saves[0].solo,undefined);
  assert.equal(f.state().solo,undefined);
  assert.equal(f.messages.length,1);
});

for (const pc of ['000','008']) test(pc+' の順番取り失敗は3回目だけ通知、待機でも回数を消す',async t=>{
  const f=coordinated(t,pc);
  const primary=pc==='000';
  for (let i=0;i<4;i++) {
    assert.equal(await f.tick(i*5),primary?0:1);
    assert.equal(f.notes.length,i<2?0:1);
    assert.equal(JSON.parse(fs.readFileSync(f.health('claim'))).count,i+1);
  }
  assert.match(f.notes[0],primary?/主（000）は単独で見張りを続けています/:/副（008）は送信を控えています/);
  if (!primary) {
    assert.match(f.lines[0],/順番取りに届かない（副は送らない）/);
    assert.deepEqual([...f.recoveries,...f.messages],[]);
  }
  f.options.coordinator.call=async()=>({ok:true,watch:1});
  assert.equal(await f.tick(20),0);
  assert.match(f.lines.at(-1),/待機/);
  assert.equal(fs.existsSync(f.health('claim')),false);
  if (primary) assert.equal(f.state().solo,true);
});

test('不正な順番取りの返事は待機と区別する',async t=>{
  const f=coordinated(t);
  f.options.coordinator.call=async()=>({ok:true,watch:1,id:'lease',state:{pcs:[]}});
  assert.equal(await f.tick(),0);
  assert.match(f.lines[0],/主は単独で続行/);
  assert.equal(f.messages.length,1);
});

test('Beeper の確認例外でも ready:false で順番を問い合わせる',async t=>{
  const f=coordinated(t),calls=[];
  f.options.coordinator.call=async(op,p)=>{calls.push([op,p.ready]);return {ok:true,watch:1};};
  assert.equal(await f.tick(0,{online:()=>{throw Error();}}),0);
  assert.deepEqual(calls,[['claim',false]]);
  assert.match(f.lines[0],/Beeper の確認に失敗/);
  assert.equal(f.messages.length,0);
});

test('外側の失敗は3回目だけ通知、dryRun は記録せず、成功で解除',async t=>{
  const f=fixture(t);
  const health=join(f.home,'.claude/state/desk-stall-relay/health.json');
  f.rows=[];
  await f.tick();
  fs.writeFileSync(f.file,'{');
  for (let i=1;i<=4;i++) {
    if (i===3) {
      const before=fs.readFileSync(health,'utf8');
      assert.equal(await f.tick(i,{dryRun:true}),1);
      assert.equal(fs.readFileSync(health,'utf8'),before);
      assert.equal(f.notes.length,0);
    }
    assert.equal(await f.tick(i),1);
    assert.equal(f.notes.length,i<3?0:1);
    assert.match(f.lines.at(-1),/処理失敗/);
    assert.equal(fs.existsSync(f.file+'.lock'),false);
  }
  fs.writeFileSync(f.file,JSON.stringify({pcs:{}}));
  assert.equal(await f.tick(5),0);
  assert.equal(fs.existsSync(health),false);
});

test('外側の通知と記録が失敗してもログとロック解放を維持',async t=>{
  const f=fixture(t);
  f.rows=[];
  await f.tick();
  fs.writeFileSync(f.file,'{');
  f.options.kim=()=>{throw Error();};
  for(let i=1;i<=4;i++) {
    if(i===4) fs.writeFileSync(join(f.home,'.claude/state/desk-stall-relay/health.json'),'{');
    assert.equal(await f.tick(i),1);
    assert.equal(f.lines.length,i+1);
    assert.equal(fs.existsSync(f.file+'.lock'),false);
  }
});
