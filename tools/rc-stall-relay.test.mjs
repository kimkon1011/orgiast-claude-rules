import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { join,dirname } from 'node:path';
import { run } from './rc-stall-relay.mjs';
import { localIndex } from './reopen-lost-sessions.mjs';
import { listOpen } from './lib/send-hold.mjs';
import { pendingPath,readRows,liveSessionIds,sessionFiles } from './lib/rc-sessions.mjs';
import { judge as claims } from './unverified-claim-check.mjs';
import { judge as delegation } from './delegation-prompt-check.mjs';
import { main } from './register-rc-stall-relay.mjs';

const epoch=Date.parse('2026-12-28T01:02:00Z');
const date=m=>new Date(epoch+m*60000).toISOString();
const uuid=n=>'12345678-abcd-4321-9999-'+String(n).padStart(12,'0');
function fixture(firstId=uuid(1)) {
  const home=fs.mkdtempSync(join(os.tmpdir(),'rc-test-'));
  const pending=pendingPath(home),dir=dirname(pending);
  const projects=join(home,'.claude/projects/example');
  fs.mkdirSync(projects,{recursive:true});
  const rows=[],sent=[],items=[],logs=[],cleaned=[];
  function add(extra={}) {
    const n=rows.length+1;
    const id=n===1?firstId:uuid(n);
    const row={id:'session_'+n,title:'000｜案件'+n,status:'active',connection_status:'disconnected',
      last_event_at:date(0),...extra};
    rows.push(row);
    fs.writeFileSync(join(projects,id+'.jsonl'),[
      {type:'bridge-session',bridgeSessionId:'cse_'+n,sessionId:id},
      {type:'user',message:{content:'確認'},cwd:home},
    ].map(v=>JSON.stringify(v)).join('\n'));
    fs.utimesSync(join(projects,id+'.jsonl'),new Date(epoch),new Date(epoch));
    return row;
  }
  const first=add();
  const tick=(m,extra={})=>run({home,pc:'000',now:()=>epoch+m*60000,index:base=>localIndex(base),api:async()=>rows,
    processes:async()=>new Set(),chatID:'test',routesConfig:{aiChats:['test']},online:async()=>true,check:async()=>null,
    send:async(_,text)=>{sent.push(text);return {pendingMessageID:'abc'};},
    read:async()=>({items:[{isSender:true,id:'abc',text:sent.at(-1)}]}),
    cleanup:async data=>{cleaned.push(data);return {ok:true};},
    kim:async(_,item)=>{items.push(item);return {id:'test'};},
    print:s=>logs.push(JSON.parse(s)),...extra});
  return {home,first,add,rows,tick,sent,logs,items,cleaned,dir,pending};
}

function copyFixture(type='user') {
  const f=fixture();
  const path=join(f.home,'.claude/projects/example',uuid(1)+'.jsonl');
  fs.writeFileSync(path,JSON.stringify({type,message:{content:'確認'}}));
  fs.utimesSync(path,new Date(epoch),new Date(epoch));
  return {...f,state:()=>readRows(join(f.dir,'state.json')),
    record:{sessionId:uuid(1),bridgeSessionId:'cse_1',cwd:f.home,startedAt:epoch}};
}

test('接続中に見た複製はプロセス記録が消えても切断10分後に依頼する',async()=>{
  const f=copyFixture();
  f.first.connection_status='connected';
  const dir=join(f.home,'.claude/sessions');
  fs.mkdirSync(dir);
  fs.writeFileSync(join(dir,'123.json'),JSON.stringify(f.record));
  assert.equal(await f.tick(0),0);
  assert.equal(f.state().bridges['1'].sessionId,uuid(1));
  fs.renameSync(join(dir,'123.json'),join(dir,'123.finished'));
  f.first.connection_status='disconnected';
  assert.equal(await f.tick(1,{index:undefined}),0);
  await f.tick(10);
  assert.equal(f.sent.length,0);
  assert.equal(await f.tick(11),0);
  assert.equal(f.sent.length,1);
  assert.equal(readRows(f.pending)[0].disconnectedSince,date(1));
});

for (const result of ['fixed','launched']) test(result+' の復旧履歴だけで複製の切断を拾う',async()=>{
  const f=copyFixture();
  fs.mkdirSync(f.dir,{recursive:true});
  const row={id:uuid(9),result,attemptedAt:date(-2),resolvedAt:date(-1),cwd:f.home,
    resumedAs:uuid(1),resumedRcId:'cse_1'};
  fs.writeFileSync(f.pending,JSON.stringify([row]));
  await f.tick(0); await f.tick(9);
  assert.equal(f.sent.length,0);
  await f.tick(10);
  assert.equal(f.sent.length,1);
  const [original,copy]=readRows(f.pending);
  assert.deepEqual(original,row);
  assert.equal(copy.id,uuid(1));
  assert.equal(copy.cwd,f.home);
  assert.equal(copy.rcId,f.first.id);
});

test('7日を超えた対応は復旧履歴に残っていても使わない',async()=>{
  const f=copyFixture();
  fs.mkdirSync(f.dir,{recursive:true});
  fs.writeFileSync(f.pending,JSON.stringify([{result:'launched',resumedRcId:'cse_1',resumedAs:uuid(1),
    cwd:f.home,launchedAt:date(-7*1440),resolvedAt:date(-1)}]));
  await f.tick(0);
  assert.equal(f.state().pcs[uuid(1)].since,epoch);
  await f.tick(10);
  assert.deepEqual(f.state().bridges,{});
  assert.deepEqual(f.state().pcs,{});
  assert.equal(f.sent.length,0);
});

test('sessions の .key は開かず、新しい500件だけ残す',async()=>{
  const f=copyFixture(),opened=[];
  const records=(home,signal)=>sessionFiles(home,signal,{
    readdir:async()=>['1.json','1.key','1.json.key'],
    readFile:async path=>{opened.push(path);return JSON.stringify(f.record);},
  });
  await f.tick(0,{records});
  assert.deepEqual(opened,[join(f.home,'.claude/sessions/1.json')]);
  await f.tick(1,{records:()=>Array.from({length:500},(_,i)=>({...f.record,
    bridgeSessionId:'cse_new'+i,startedAt:epoch+i+1}))});
  assert.equal(Object.keys(f.state().bridges).length,500);
  assert.equal(f.state().bridges['1'],undefined);
});

test('複製の user 行がない場合と記録がない場合は依頼せず、作業中も見送る',async()=>{
  const f=copyFixture('assistant');
  f.rows.push({...f.first,id:'session_missing'});
  const records=()=>[f.record,{...f.record,sessionId:uuid(2),bridgeSessionId:'cse_missing'}];
  assert.equal(await f.tick(0,{records,thresholdMinutes:0}),0);
  assert.deepEqual(f.state().pcs,{});
  const g=copyFixture();
  await g.tick(0,{records:()=>[g.record],processes:async()=>new Set([uuid(1)]),thresholdMinutes:0});
  assert.deepEqual(g.state().pcs,{});
  assert.equal(g.sent.length,0);
  await g.tick(30,{processes:async()=>new Set([uuid(1)]),thresholdMinutes:0});
  assert.equal(g.sent.length,1);
});

test('点検で保留した同じ依頼を重複記録せず、合格時は送れる',async()=>{
  const f=fixture();
  await f.tick(0);
  for (const m of [10,15]) assert.equal(await f.tick(m,{check:async()=>'点検保留'}),4);
  assert.equal(f.sent.length,0);
  assert.equal(listOpen(f.home).length,1);
  assert.equal(listOpen(f.home)[0].blocks,2);
  assert.equal(await f.tick(20),0);
  assert.equal(f.sent.length,1);
});

test('作業中と取得不能は新しい記録だけ見送り、30分で依頼する',async()=>{
  for (const live of [new Set([uuid(1)]),null]) {
    const f=fixture();
    const opts={thresholdMinutes:0,processes:async()=>live};
    assert.equal(await f.tick(29,opts),0);
    assert.deepEqual(f.logs[0].events,['作業中のため見送り '+uuid(1)]);
    assert.equal(f.sent.length,0);
    assert.deepEqual(readRows(f.pending),[]);
    assert.equal(await f.tick(30,opts),0);
    assert.equal(f.sent.length,1);
    assert.equal(f.sent[0].includes('プロセスは残っているが30分以上動きがない'),!!live);
  }
});

test('24時間を超えた記録は待機枠の対応IDだけ追加で読む',async()=>{
  const f=fixture();
  f.add({title:'000｜待機中',last_event_at:date(-2000)});
  const dir=join(f.home,'.claude/sessions');
  fs.mkdirSync(dir);
  fs.writeFileSync(join(dir,'1.json'),JSON.stringify({sessionId:uuid(2),bridgeSessionId:'cse_2'}));
  for (const n of [1,2]) fs.utimesSync(join(f.home,'.claude/projects/example',uuid(n)+'.jsonl'),new Date(0),new Date(0));
  assert.equal(await f.tick(0,{index:undefined,dryRun:true,thresholdMinutes:0}),0);
  assert.match(f.logs[0].body,/対象: 000｜待機中/);
  assert.doesNotMatch(f.logs[0].body,/案件1/);
});

test('CIMはClaudeのUUID引数だけ抽出し失敗時は不明',async()=>{
  const rows=[
    {Name:'claude.exe',CommandLine:'"C:/Program Files/claude.exe" -p --resume "'+uuid(1)+'" --remote-control'},
    {Name:'node.exe',CommandLine:'node @anthropic-ai/claude-code/cli.js --session-id='+uuid(2)},
    {Name:'node.exe',CommandLine:'node other.js --resume '+uuid(3)},
    {Name:'claude.exe',CommandLine:'claude -p "確認 '+uuid(4)+'"'},
    // 一覧の取得中に終了したプロセス（000 の実測 12/28）。全体を不明にしない。
    {Name:'node.exe',CommandLine:null},
  ];
  const ids=await liveSessionIds(undefined,async(file,args,opts)=>{
    assert.equal(opts.shell,false);
    assert.equal(opts.timeout,10000);
    return {stdout:JSON.stringify(rows)};
  });
  assert.deepEqual(ids,new Set([uuid(1),uuid(2)]));
  assert.equal(await liveSessionIds(undefined,async()=>{throw Error();}),null);
});

// 000 実測 12/28: 複製は `--session-id <複製> --fork-session --resume <元>` で動き、元は止まっている。
test('複製プロセスの --resume の元IDは動作中に数えない',async()=>{
  const rows=[
    {Name:'claude.exe',CommandLine:`claude.exe --session-id ${uuid(3)} --fork-session --resume ${uuid(4)} --remote-control`},
    {Name:'claude.exe',CommandLine:`claude.exe --bg-pty-host pipe 200 50 -- claude.exe --session-id ${uuid(3)} --fork-session --resume=${uuid(4)}`},
    {Name:'claude.exe',CommandLine:`claude.exe --resume ${uuid(5)} --remote-control`},
  ];
  const ids=await liveSessionIds(undefined,async()=>({stdout:JSON.stringify(rows)}));
  assert.deepEqual(ids,new Set([uuid(3),uuid(5)]));
});

test('10分の境界、複数まとめ、両judgeと送信後の記録',async()=>{
  const f=fixture();
  f.add({title:'KimPC｜会話'});
  await f.tick(0); await f.tick(9);
  assert.equal(f.sent.length,0);
  assert.equal(await f.tick(10),0);
  assert.equal(f.sent.length,1);
  assert.equal(f.cleaned.length,1);
  const [text]=f.sent;
  assert.equal(text.match(/止まっているPC/g).length,2);
  assert.match(text,/10分前から.*00000001.*10:02:00/);
  assert.deepEqual(text.match(/^node .*$/gm),['node tools/claude-code-recover.mjs --json']);
  for (const judge of [claims,delegation]) assert.equal(judge(text).verdict,'pass');
  assert.equal(readRows(f.pending).length,2);
});

test('複製で復旧した元RCは再依頼・通知せず、複製先と再接続後の切断は拾う',async()=>{
  const original=uuid(1).slice(0,-8)+'abcd1234';
  const f=fixture(original);
  await f.tick(0); await f.tick(10);
  const [row]=readRows(f.pending);
  fs.writeFileSync(f.pending,JSON.stringify([{...row,result:'fixed',resumedAs:uuid(2),resumedRcId:'cse_2'}]));
  const copy=f.add({connection_status:'connected'});
  assert.equal(await f.tick(70),0);
  assert.deepEqual(f.logs.at(-1).events,['復旧 abcd1234']);
  assert.deepEqual(readRows(join(f.dir,'state.json')).pcs,{});
  assert.equal(readRows(f.pending)[0].resolvedAt,date(70));
  await f.tick(75); await f.tick(90);
  assert.equal(f.sent.length,1);
  assert.equal(f.items.length,0);
  copy.connection_status='disconnected';
  await f.tick(95); await f.tick(105);
  assert.deepEqual(readRows(f.pending).map(r=>r.id),[original,uuid(2)]);
  f.first.connection_status='connected';
  await f.tick(110);
  f.first.connection_status='disconnected';
  await f.tick(115); await f.tick(125);
  assert.equal(readRows(f.pending).at(-1).disconnectedSince,date(115));
  assert.equal(f.sent.length,3);
});

for (const source of ['sessions','jsonl','元RC']) {
  test('確認待ちからAPIで復旧を確認 '+source,async()=>{
    const f=fixture(uuid(1).slice(0,-8)+'abcd1234');
    await f.tick(0); await f.tick(10);
    const [row]=readRows(f.pending);
    const id='abcdef12'+uuid(2).slice(8);
    fs.writeFileSync(f.pending,JSON.stringify([{...row,result:'launched',launchedAt:date(11),resumedAs:id.slice(0,8)}]));
    await f.tick(15,{processes:async()=>new Set([row.id])});
    assert.equal(readRows(f.pending)[0].resolvedAt,undefined);
    if (source==='元RC') f.first.connection_status='connected';
    else {
      const dir=join(f.home,'.claude',source==='sessions'?'sessions':'projects/example');
      fs.mkdirSync(dir,{recursive:true});
      fs.writeFileSync(join(dir,source==='sessions'?'12.json':id+'.jsonl'),
        JSON.stringify({type:'bridge-session',sessionId:id,bridgeSessionId:'cse_new'}));
      f.rows.push({...f.first,id:'session_new',connection_status:'connected'});
    }
    assert.equal(await f.tick(20),0);
    assert.deepEqual(f.logs.at(-1).events,['復旧 abcd1234']);
    assert.equal(readRows(f.pending)[0].resolvedAt,date(20));
    await f.tick(75);
    assert.equal(f.sent.length,1);
    assert.equal(f.items.length,0);
  });
}

// 000 実測 12/28: 裏のサービスが遅いと複製の記録は起動の数分後に出る。作業場所と起動時刻で照合する。
test('確認待ちの複製は作業場所と起動時刻で見つけて復旧、起動前の記録と他の行の会話は使わない',async()=>{
  const f=fixture();
  await f.tick(0); await f.tick(10);
  const [row]=readRows(f.pending);
  const other={...row,id:uuid(7),rcId:'session_7',resumedAs:uuid(8),result:'fixed',resolvedAt:date(11)};
  fs.writeFileSync(f.pending,JSON.stringify([{...row,result:'launched',launchedAt:date(11),resumedAs:row.id},other]));
  const dir=join(f.home,'.claude','sessions');
  fs.mkdirSync(dir,{recursive:true});
  const write=(name,sessionId,startedAt,bridge)=>fs.writeFileSync(join(dir,name),
    JSON.stringify({sessionId,cwd:row.cwd,startedAt:Date.parse(startedAt),kind:'bg',bridgeSessionId:bridge}));
  write('1.json',uuid(8),date(12),'cse_claimed');
  write('2.json',uuid(9),date(1),'cse_old');
  f.rows.push({...f.first,id:'session_claimed',connection_status:'connected'},
    {...f.first,id:'session_old',connection_status:'connected'});
  await f.tick(13);
  assert.equal(readRows(f.pending)[0].resolvedAt,undefined);
  write('3.json',uuid(6),date(14),'cse_copy');
  f.rows.push({...f.first,id:'session_copy',connection_status:'connected'});
  assert.equal(await f.tick(15),0);
  assert.equal(readRows(f.pending)[0].resolvedAt,date(15));
  assert.equal(readRows(f.pending)[0].resumedAs,uuid(6));
  assert.equal(f.sent.length,1);
});

test('fixedでもAPIで接続を確認できなければ再依頼する',async()=>{
  const f=fixture();
  await f.tick(0); await f.tick(10);
  const [row]=readRows(f.pending);
  fs.writeFileSync(f.pending,JSON.stringify([{...row,result:'fixed',resumedRcId:'cse_other'}]));
  await f.tick(70);
  assert.equal(f.sent.length,2);
  assert.equal(readRows(f.pending)[0].resolvedAt,undefined);
});

test('確認待ちは再依頼のみ15分抑え、30分通知と期限後の再依頼を通す',async()=>{
  const f=fixture();
  await f.tick(0); await f.tick(10);
  const [row]=readRows(f.pending);
  fs.writeFileSync(f.pending,JSON.stringify([{...row,result:'launched',launchedAt:date(60),resumedAs:row.id}]));
  await f.tick(70); await f.tick(75);
  assert.equal(f.sent.length,1);
  assert.equal(f.items.length,1);
  assert.equal(readRows(f.pending)[0].resolvedAt,undefined);
  await f.tick(76);
  assert.equal(f.sent.length,2);
  assert.equal(f.items.length,1);
});

test('以前の切断や別RCのfixedでは現在の依頼を止めない',async()=>{
  const f=fixture();
  await f.tick(0); await f.tick(10);
  const [row]=readRows(f.pending);
  fs.writeFileSync(f.pending,JSON.stringify([{...row,result:'fixed',disconnectedSince:date(-1)},
    {...row,result:'fixed',rcId:'session_other'},row]));
  await f.tick(70);
  assert.equal(f.sent.length,2);
  assert.equal(f.items.length,1);
});

test('復旧を記録し監視を解除、再切断は新しい10分',async()=>{
  const f=fixture();
  await f.tick(0); await f.tick(10);
  f.first.connection_status='connected';
  await f.tick(15);
  assert.deepEqual(readRows(join(f.dir,'state.json')).pcs,{});
  assert.match(f.logs.at(-1).events.join(),/復旧/);
  assert.equal(readRows(f.pending)[0].resolvedAt,date(15));
  f.first.connection_status='disconnected';
  await f.tick(20); await f.tick(29);
  assert.equal(f.sent.length,1);
  await f.tick(30);
  assert.equal(f.sent.length,2);
});

test('除外条件と古い空き枠、手元に記録のない会話',async()=>{
  const f=fixture();
  f.first.title='000｜【閉じて可】';
  f.add({status:'archived'});
  f.add({last_event_at:date(-1441)});
  f.add({title:'008｜他PC'});
  f.add({title:'000｜待機中',last_event_at:date(-2000)});
  // claude --bg の会話は題名が自動で付け替えられ番号の頭が消える（000 で実測 12/28）。手元に記録があれば対象。
  f.add({title:'Remote Control 見張り試験'});
  f.rows.push({...f.first,id:'session_404',title:'000｜記録なし'});
  await f.tick(0,{thresholdMinutes:0});
  assert.deepEqual(readRows(f.pending).map(r=>r.id),[uuid(5),uuid(6)]);
});

test('30分で1回通知、60分ごとに最大3回',async()=>{
  const f=fixture();
  for (const m of [0,10,39]) await f.tick(m);
  assert.equal(f.items.length,0);
  await f.tick(40); await f.tick(69);
  assert.equal(f.items.length,1);
  assert.equal(f.sent.length,1);
  for (const m of [70,129,130,190,250]) await f.tick(m);
  assert.equal(f.sent.length,3);
  assert.equal(f.items.length,1);
  assert.equal(f.items[0].source,'rc-stall-relay');
  assert.equal(f.items[0].priority,'high');
});

test('APIの取得失敗・不正応答は連続3回で依頼、成功で解除',async()=>{
  const f=fixture();
  const bad={api:async()=>{throw Error();}};
  await f.tick(0,bad); await f.tick(5,{api:async()=>[{}]});
  assert.equal(f.sent.length,0);
  await f.tick(10,{api:async()=>null});
  assert.match(f.sent[0],/Remote Control の状態確認不能/);
  await f.tick(15,{api:async()=>[]});
  await f.tick(20,bad);
  assert.equal(f.sent.length,1);
});

test('Beeper不在で終了2と通知1回、戻れば送る',async()=>{
  const f=fixture();
  await f.tick(0);
  for (const m of [10,15]) assert.equal(await f.tick(m,{online:async()=>false}),2);
  assert.equal(f.items.length,1);
  assert.equal(f.sent.length,0);
  await f.tick(20);
  assert.equal(f.sent.length,1);
});

test('別PC、dry-run、登録コマンドは実行せずに検証',async()=>{
  const f=fixture();
  assert.equal(await f.tick(0,{pc:'008',api:assert.fail}),0);
  await f.tick(0,{index:undefined,dryRun:true,thresholdMinutes:0});
  assert.match(f.logs.at(-1).body,/切断/);
  assert.equal(fs.existsSync(f.dir),false);
  assert.equal(f.sent.length,0);
  const calls=[];
  for (const host of ['008PC','000KimPC']) main({env:{COMPUTERNAME:host},platform:'win32',
    spawnImpl:(exe,args)=>{calls.push(args.at(-1));return {status:0,stdout:'mock'};}});
  assert.equal(calls.length,1);
  assert.match(calls[0],/register-rc-stall-relay\.ps1$/);
  assert.match(fs.readFileSync(calls[0],'utf8'),/RepetitionInterval \(New-TimeSpan -Minutes 5\)/);
});

test('題名は秘密値・メール・電話を伏せてから30文字にする',async()=>{
  const f=fixture();
  f.first.title='000｜sk-ant-123456789012345678901234';
  f.add({title:'000｜a@example.org 090-1234-5678'});
  f.add({title:'000｜'+'長'.repeat(40)});
  await f.tick(0,{thresholdMinutes:0});
  const list=readRows(f.pending);
  assert.equal(list[2].title.length,30);
  assert.doesNotMatch(JSON.stringify([list,f.sent,f.logs]),/sk-ant-|example\.org|090-1234/);
});

test('同時巡回を抑止し2分を過ぎたロックは再取得する',async()=>{
  const f=fixture();
  fs.mkdirSync(f.dir,{recursive:true});
  const lock=join(f.dir,'state.json.lock');
  fs.writeFileSync(lock,'');
  fs.utimesSync(lock,new Date(epoch),new Date(epoch));
  assert.equal(await f.tick(1,{thresholdMinutes:0}),0);
  assert.equal(f.sent.length,0);
  assert.equal(await f.tick(3,{thresholdMinutes:0}),0);
  assert.equal(f.sent.length,1);
  assert.equal(fs.existsSync(lock),false);
});
