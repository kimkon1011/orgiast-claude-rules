import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { writeContextMarker, assertContextApproved } from './lib/send-context.mjs';
import { recordHold, show, updateOpen, listOpen, resolveByPass } from './lib/send-hold.mjs';
import { afterSendCleanup } from './send-consistency-check.mjs';
import { chase } from './send-hold-chase.mjs';

function setup(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sample-send-'));
  t.after(() => fs.rmSync(home, {recursive:true, force:true}));
  return {home, channel:'beeper', to:'sample-room', check:'sample-check',
    text:'展示用の図面の修正箇所をまとめました。入口の配置をご覧ください。'};
}
const cleanup = input => afterSendCleanup({...input, sentMessageId:'sample-message'},
  {home:input.home, stdout:()=>{}, publishFleet:()=>{}});
const other = '来週の研修の参加人数を集計しました。';

test('証跡・本人限定・手間記録は送信本文と同じ承認になり、一文字の差と期限超過は拒否', async t => {
  const input = setup(t);
  for (const channel of ['beeper','line','discord','gmail']) {
    const base = {...input, channel, target:input.to, getLatest:async()=>null};
    const now = Date.now();
    writeContextMarker({...base, now:new Date(now), text:input.text +
      ' [証跡: drive#sample] [HUMAN-ONLY: 本人確認]\n[TEMA-CHECK]\n記録\n[/TEMA-CHECK]'});
    await assertContextApproved({...base,now:now+30*60000});
    for (const patch of [{text:input.text+'。'}, {now:now+30*60000+1}, {target:'other-room'}])
      await assert.rejects(assertContextApproved({...base,...patch}), {code:'SEND_CONTEXT_REQUIRED'});
  }
});

test('同じ宛先の別件には合格も解消も付けず、類似した修正文だけ解消', async t => {
  const input = setup(t);
  const a = recordHold(input), b = recordHold({...input,text:other});
  const revised = {...input,text:input.text.replace('入口','出口')};
  resolveByPass(revised);
  assert.ok(show(a.id,input.home).lastPass);
  assert.equal(show(b.id,input.home).lastPass,undefined);
  assert.equal(show(a.id,input.home).state,'held');
  await cleanup(revised);
  assert.equal(show(a.id,input.home).state,'resent');
  assert.equal(show(b.id,input.home).state,'held');
  await cleanup({...input,to:'other-room',text:other});
  assert.equal(show(b.id,input.home).state,'held');
});

test('明示した止め置きだけに送信理由・確定ID・時刻を残す', async t => {
  const input = setup(t);
  const a = recordHold(input), b = recordHold({...input,text:other});
  const sent = {...input,holdId:a.id,text:'修正案を添付しました。'};
  await cleanup({...sent,to:'other-room'});
  assert.equal(show(a.id,input.home).state,'held');
  await cleanup(sent);
  const row = show(a.id,input.home);
  assert.equal(row.state,'resent');
  assert.equal(row.evidence.messageId,'sample-message');
  assert.match(row.evidence.reason,/送信/);
  assert.ok(Number.isFinite(Date.parse(row.closedAt)));
  assert.equal(show(b.id,input.home).state,'held');
});

test('受付だけでは追いかけ時も解消しない', async t => {
  const input = setup(t);
  const row = recordHold(input);
  await cleanup({...input,readbackPending:true});
  await chase({home:input.home});
  assert.equal(show(row.id,input.home).state,'held');
});

test('手動のファイル検査は記録せず、宛先か経路があれば記録する', t => {
  const {home,to} = setup(t);
  const file = path.join(home,'sample');
  fs.writeFileSync(file,'質問します。');
  for (const args of [[],['--target',to],['--channel','beeper']]) {
    const result = spawnSync(process.execPath,[path.join(import.meta.dirname,'delegation-prompt-check.mjs'),'--file',file,...args],
      {env:{...process.env,HOME:home,USERPROFILE:home,ORGIAST_HOME:home},windowsHide:true,encoding:'utf8'});
    assert.equal(result.status,2);
    assert.equal(JSON.parse(result.stdout).verdict,'block');
    assert.equal(listOpen(home).length,args.length ? (args[0]==='--target' ? 1 : 2) : 0);
  }
});

test('AI記録と登録済みの部屋は一度だけinfo、社内外の人にはaskと追跡台帳', async t => {
  const input = setup(t);
  const items = [], ledgers = [];
  for (const party of ['ai','internal','external','registered']) {
    const to = 'sample-'+party;
    const row = recordHold({...input,to,routesConfig:{aiChats:party==='ai'?[to]:[]}});
    if (party==='internal') {
      updateOpen(row.id,r=>{r.party='internal';},input.home);
    }
  }
  const opts = {home:input.home,now:Date.now()+60*60000,routesConfig:{aiChats:['sample-registered']},
    addItem:async (_,item)=>{items.push(item);return {...item,id:item.dedupeKey};},
    ledger:rows=>ledgers.push(rows[0].to)};
  await chase(opts);
  await chase(opts);
  assert.deepEqual(ledgers.sort(),['sample-external','sample-internal']);
  assert.deepEqual(items.map(i=>i.kind).sort(),['ask','ask','info','info']);
  for (const item of items.filter(i=>i.kind==='info')) {
    assert.match(item.text,/作った席/);
    assert.doesNotMatch(item.text,/取り下げ/);
  }
});

test('Beeperは印を外して送り、受付時には閉じず、読み戻したIDで解消', async t => {
  const {beeperSend} = await import('./beeper-send.mjs');
  const input = setup(t);
  const {home,to:chatID,text} = input;
  const row = recordHold({...input,text:other});
  const queueID = 'sample-queue', receiptID = 'sample-receipt';
  const dir = path.join(home,'.claude','reply-queue');
  fs.mkdirSync(dir,{recursive:true});
  const receipt = {id:receiptID, issuedAt:new Date().toISOString(), expiresAt:new Date(Date.now()+60000).toISOString()};
  fs.writeFileSync(path.join(dir,'queue.json'),JSON.stringify({items:{[queueID]:{state:'approved',receipt}}}));
  const bodyFile = path.join(home,'sample-body');
  const tagged = text+' [証跡: beeper#sample]';
  fs.writeFileSync(bodyFile,tagged);
  writeContextMarker({...input,target:chatID,text:tagged});
  let posted = false, stateAtReadback;
  const result = await beeperSend({home,chatID,queueID,receiptID,bodyFile,holdId:row.id,
    skipHandbackGuard:true,env:{PREMISE_GATE:'off'}}, {
    preSendCheck:async()=>({ok:true,findings:[]}), consistencyCheck:async()=>({ok:true}),
    readChat:async()=>({id:chatID,participants:[]}), sleep:async()=>{},
    send:async (_,body)=>{assert.equal(body,text);posted=true;return {pendingMessageID:'sample-pending'};},
    cleanup:(data,deps)=>afterSendCleanup(data,{...deps,publishFleet:()=>{},stdout:()=>{}}),
    readMessages:async()=>{
      if (!posted) return {items:[]};
      stateAtReadback = show(row.id,home).state;
      return {items:[{isSender:true,text,id:'sample-confirmed'}]};
    },
  });
  assert.equal(result.ok,true);
  assert.equal(stateAtReadback,'held');
  assert.equal(show(row.id,home).evidence.messageId,'sample-confirmed');
});
