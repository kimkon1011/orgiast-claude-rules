import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runProbe, registerDaily } from './send-path-probe.mjs';

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(),'k075-probe-'));
  t.after(()=>fs.rmSync(home,{ recursive:true,force:true }));
  const inbox = [], deleted = [];
  const deps = {
    home, env:{ORGIAST_PC:'014'}, now:Date.parse('2026-12-17T11:30:00Z'),
    probeScopes:async ({user}) => {
      assert.equal(user,'seisaku-team@orgiast.jp');
      return ['readonly','compose','send'].map(scope=>({scope,ok:true}));
    },
    createDraft:async ({raw}) => {
      assert.match(Buffer.from(raw,'base64url').toString(),/To: send-path-probe@example.com/);
      return {id:'mine',messageId:'m1'};
    },
    assertSendConsistency:async input => {
      assert.equal(input.draftId,'mine');
      assert.equal(input.to,'send-path-probe@example.com');
      return {ok:true,findings:[{code:'UNAVAILABLE_otherPcState',severity:'warning'}]};
    },
    getDraft:async () => ({id:'mine',message:{id:'m1'}}),
    deleteDraft:async ({id}) => {deleted.push(id);return {id,deleted:true};},
    addItem:async (_home,item,opts) => {assert.equal(opts.localOnly,true);inbox.push(item);},
  };
  return {deps,inbox,deleted,dir:path.join(home,'.claude','send-path-probe')};
}
test('成功時は自分の下書きのみ削除し、両方のstatusを読み戻せる',async t=>{
  const {deps,inbox,deleted,dir}=fixture(t);
  const status=await runProbe(deps);
  assert.equal(status.ok,true);
  assert.deepEqual(status.warnings,['UNAVAILABLE_otherPcState']);
  assert.deepEqual(deleted,['mine']);
  assert.equal(inbox.length,0);
  for (const file of [path.join(dir,'status.json'),path.join(deps.home,'gb-reports','send-path-probe','014.json')]) {
    assert.deepEqual(JSON.parse(fs.readFileSync(file)),status);
  }
});
test('ゲート停止時も削除し、同じコードは日付をまたいでも24時間抑止',async t=>{
  const {deps,inbox,deleted,dir}=fixture(t);
  deps.assertSendConsistency=async()=>{throw Object.assign(Error(),{findings:[{code:'UNVERIFIED_threadMessages'},{code:'W',severity:'warning'}]});};
  const status=await runProbe(deps);
  assert.equal(status.ok,false);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'status.json'))).ok,false);
  assert.deepEqual(status.warnings,['W']);
  assert.deepEqual(deleted,['mine']);
  assert.equal(inbox.length,1);
  assert.equal(inbox[0].text,'送信経路プローブ失敗: 014 UNVERIFIED_threadMessages');
  deps.now+=86400000-1;
  await runProbe(deps);
  assert.equal(inbox.length,1);
  deps.now++;
  await runProbe(deps);
  assert.equal(inbox.length,2);
});
test('他人のdraftIdと作成後に編集された下書きは削除しない',async t=>{
  const {deps,deleted}=fixture(t);
  for (const current of [{id:'other',message:{id:'m1'}},{id:'mine',message:{id:'changed'}}]) {
    const result=await runProbe({...deps,getDraft:async()=>current});
    assert.deepEqual(result.blocking,['DRAFT_ID_MISMATCH']);
  }
  assert.deepEqual(deleted,[]);
});
test('スコープ失敗時は下書きを作成しない',async t=>{
  const {deps,inbox}=fixture(t);
  let calls=0;
  const result=await runProbe({...deps,probeScopes:async()=>[{scope:'gmail.compose',ok:false}],createDraft:()=>calls++});
  assert.deepEqual(result.blocking,['DWD_compose_FAILED']);
  assert.equal(calls,0);
  assert.equal(inbox.length,1);
});
test('dry-run は認証後の実APIと本番statusを使わない',async t=>{
  const {deps,dir}=fixture(t);
  const {home,env,probeScopes}=deps;
  const result=await runProbe({home,env,probeScopes,dryRun:true,fetchImpl:()=>assert.fail()});
  assert.equal(result.ok,true);
  assert.equal(fs.existsSync(path.join(dir,'status.json')),false);
  assert.ok(fs.existsSync(path.join(dir,'dry-run.json')));
});
test('日次登録コマンドは本体を --daily で実行し登録を読み戻す',()=>{
  const calls=[];
  registerDaily((file,args)=>calls.push([file,...args]));
  assert.equal(calls[0][1],'/create');
  assert.ok(calls[0].includes('daily'));
  assert.match(calls[0].at(-1),/send-path-probe.mjs" --daily$/);
  assert.equal(calls[1][1],'/query');
});
test('Gmailとゲートの実装をモック通信で通し、作成・確認・削除以外の書き込みを行わない',async t=>{
  const {deps,inbox}=fixture(t);
  const calls=[];
  const fetchImpl=async (url,{method='GET'}={})=>{
    const {pathname}=new URL(url);
    calls.push([method,pathname]);
    if (method==='POST' && pathname.endsWith('/drafts')) return Response.json({id:'owned',message:{id:'msg'}});
    if (method==='DELETE' && pathname.endsWith('/drafts/owned')) return new Response(null,{status:204});
    if (method!=='GET') throw Error('unexpected write');
    if (pathname.endsWith('/drafts/owned')) return Response.json({id:'owned',message:{id:'msg',threadId:'thread'}});
    return Response.json({});
  };
  const status=await runProbe({
    home:deps.home,env:deps.env,fetchImpl,getToken:async()=> 'mock',addItem:deps.addItem,
    consistencyDeps:{isGmailUnavailable:()=>null,taskCsv:'',followupRows:async()=>[],calendarEvents:async()=>[],directives:[],
      pcMap:{},fleetSnapshot:{labels:[],checkedAt:new Date().toISOString(),sentHistory:[],otherDrafts:[],scheduledSends:[]}},
  });
  assert.deepEqual(status.blocking,[]);
  assert.equal(inbox.length,0);
  assert.deepEqual(calls.filter(([method])=>method!=='GET'),[['POST','/gmail/v1/users/me/drafts'],['DELETE','/gmail/v1/users/me/drafts/owned']]);
  assert.ok(calls.some(([,url])=>url.endsWith('/threads/thread')));
  assert.equal(fs.existsSync(path.join(deps.home,'.claude','approval-cards.jsonl')),false);
});
