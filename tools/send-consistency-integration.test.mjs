import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertSendConsistency, gmailData, readRecentSent } from './send-consistency-check.mjs';
import { sendDraft, runCli } from './gmail-draft.mjs';
import { sendDiscordDm as realDiscordDm } from './discord-dm.mjs';
import { run as lineRun } from './line-channel.mjs';
import { main as realGroupRun } from './line-group-send.mjs';
import { beeperSend as realBeeperSend } from './beeper-send.mjs';
import { judgeLive } from './mail-send-approval-gate.mjs';
import { createBeeperAdapter as realBeeperAdapter, createDiscordAdapter } from './lib/followup-adapters.mjs';
const preSendCheck = async () => ({ ok: true, findings: [] });
const sendDiscordDm = (to, body, deps) => realDiscordDm(to, body, { preSendCheck, ...deps });
const groupRun = (args, deps) => realGroupRun(args, { preSendCheck, ...deps });
const beeperSend = (args, deps) => realBeeperSend(args, { preSendCheck, ...deps });
const createBeeperAdapter = deps => realBeeperAdapter({ preSendCheck, ...deps });
import { writeContextMarker } from './lib/send-context.mjs';
const now='2026-11-27T12:00:00+09:00';
const check = (home, extra) => input => assertSendConsistency(input,{home,readRecentSent:async()=>[],collect:async()=>({...input,now,draftReadAt:now,...extra})});
const blocked = home => check(home, {unverified:['sentHistory']});
const pass = home => check(home, {});
const cleanup=async()=>({ok:true});
const res=(data,status=200)=>new Response(JSON.stringify(data),{status});
test('Gmailの組織検索はCCを含め、個人用を除外し、期間ごとに同じIDを1回だけ取得する', async () => {
 const input = { channel: 'gmail', to: 'one@a.test', cc: 'two@b.test, three@gmail.com', now, threadId: 't' };
 const queries = [], reads = [];
 const deps = { isGmailUnavailable: () => null, getToken: async () => 'mock', fetchImpl: async url => {
   const { pathname, searchParams } = new URL(url);
   if (pathname.endsWith('/messages')) {
     const q = searchParams.get('q');
     queries.push(q);
     return res({ messages: [{ id: 'same' }, ...(q.includes('to:b.test') ? [{ id: 'cc-only' }] : [])] });
   }
   if (pathname.includes('/messages/')) {
     const id = pathname.split('/').at(-1);
     reads.push(id);
     return res({ id });
   }
   return res({});
 }};
 const history = await gmailData(input, deps);
 assert.deepEqual(history.failures, []);
 for (const rows of [history.sentHistory, await readRecentSent(input, deps)]) assert.deepEqual(rows.map(r => r.id), ['same', 'cc-only']);
 assert.deepEqual(reads, ['same', 'cc-only', 'same', 'cc-only']);
 for (const domain of ['a.test', 'b.test']) {
   assert.ok(queries.includes(`in:sent to:${domain} newer_than:14d`));
   assert.ok(queries.includes(`in:sent to:${domain} after:${Date.parse(now) / 1000 - 600}`));
 }
 assert.ok(!queries.some(q => q.includes('to:gmail.com')));
 assert.ok(queries.some(q => q.includes('to:one@a.test after:')));
});
test('ドメイン検索だけの失敗も履歴・直前とも未確認で止まる', async t => {
 const mail = { channel: 'gmail', to: 'one@a.test', text: '送信本文', now, threadId: 't' };
 const deps = { home: temp(t), isGmailUnavailable: () => null, getToken: async () => 'mock',
   fetchImpl: async url => res({}, new URL(url).searchParams.get('q')?.includes('to:a.test ') ? 503 : 200) };
 const { failures } = await gmailData(mail, deps);
 assert.ok(failures.includes('sentHistory'));
 await assert.rejects(assertSendConsistency(mail, { ...deps, collect: async () => ({ ...mail, unverified: failures }) }),
   error => ['UNVERIFIED_sentHistory', 'UNVERIFIED_recentSent'].every(code => error.findings.some(f => f.code === code)));
});
function temp(t){const home=fs.mkdtempSync(path.join(os.tmpdir(),'send-integration-'));t.after(()=>fs.rmSync(home,{recursive:true,force:true}));return home;}
test('Gmail共通入口: NGでPOSTゼロ、合格後だけ送信・後始末',async t=>{
 const home=temp(t);let posts=0,cleaned=0;
 const draft={message:{threadId:'thread',payload:{mimeType:'text/plain',headers:[{name:'To',value:'a@example.com'},{name:'Subject',value:'ご案内'}],body:{data:Buffer.from('本文').toString('base64url')}}}};
 const args={id:'draft',home,draft,ledger:{domains:[],addresses:[]},getToken:async()=> 'mock-token',fetchImpl:async()=>{posts++;return res({id:'message',threadId:'thread'});},acquireDedupe:async()=>({recordSuccess(){},release(){}}),cleanup:async()=>{cleaned++;return{ok:true};}};
 await assert.rejects(sendDraft({...args,consistencyCheck:blocked(home)}),/UNVERIFIED_sentHistory/);assert.equal(posts,0);assert.equal(cleaned,0);
 assert.equal((await sendDraft({...args,recipientHistoryCheck: async () => ({ decision: "pass" }), premiseCheck: async () => ({ decision: "pass" }), consistencyCheck:pass(home)})).sentMessageId,'message');assert.equal(posts,1);assert.equal(cleaned,1);
});
test('台帳の最終照合はGmail整合性検査後、送信POST直前に実行する', async t => {
 const calls = [], home = temp(t);
 const draft = { message: { threadId: 'thread', payload: { mimeType: 'text/plain', headers: [{ name: 'To', value: 'a@example.com' }],
   body: { data: Buffer.from('本文').toString('base64url') } } } };
 const args = { id: 'draft', home, draft, ledger: { domains: [], addresses: [] }, getToken: async () => 'mock',
   recipientHistoryCheck: async () => ({ decision: 'pass' }), premiseCheck: async () => ({ decision: 'pass' }),
   fetchImpl: async () => { calls.push('send'); return res({ id: 'msg', threadId: 't' }); },
   consistencyCheck: async () => { calls.push('consistency'); return { ok: true }; },
   acquireDedupe: async () => ({ recordSuccess() {}, release() { calls.push('release'); } }), cleanup };
 await assert.rejects(sendDraft({ ...args, beforeDispatch: async () => { calls.push('hold'); throw Error('held'); } }), /held/);
 assert.deepEqual(calls, ['consistency', 'hold', 'release']);
 calls.length = 0;
 await sendDraft({ ...args, beforeDispatch: async () => { calls.push('pass'); } });
 assert.deepEqual(calls, ['consistency', 'pass', 'send']);
});
test('Gmail --ack-consistencyでも新ゲートNGを迂回しない',async t=>{
 const home=temp(t);
 let sent=0,old=0;const output=[];
 const result=await runCli({argv:['--send','draft','--ack-consistency','旧検査の承認','--json'],deps:{stdout:v=>output.push(v),getToken:async()=> 'mock-token',fetchImpl:async(url)=>{if(url.endsWith('/send'))sent++;return res({message:{payload:{headers:[{name:'To',value:'a@example.com'}]}}});},consistencyCheck:blocked(home),inspectDraft:async()=>{old++;return{ok:true};}}});
 assert.notEqual(result,0);assert.equal(sent,0);assert.equal(old,0);
});
test('Gmail CLI: otherPcState の理由付き承認が事前・送信直前の両検査に届く',async t=>{
 const home=temp(t),records=[],checks=[],output=[];let posts=0;
 const draft={message:{threadId:'fdl',payload:{mimeType:'text/plain',headers:[{name:'To',value:'customer@example.com'},{name:'Subject',value:'ご回答'}],body:{data:Buffer.from('ご質問へ回答します。').toString('base64url')}}}};
 const result=await runCli({argv:['--send','draft','--ack-consistency','他PC収集不能を確認','--json'],deps:{
  recipientHistoryCheck: async () => ({ decision: "pass" }), premiseCheck: async () => ({ decision: "pass" }), home,stdout:v=>output.push(v),getToken:async()=> 'mock',
  fetchImpl:async(url,options)=>{if(options?.method==='POST'){posts++;return res({id:'sent',threadId:'fdl'});}return res(draft);},
  consistencyDeps:{readRecentSent:async()=>[],collect:async input=>{checks.push(input);return {...input,unverified:['otherPcState']};}},
  appendLedger:(_p,line)=>records.push(JSON.parse(line)),inspectDraft:async()=>({ok:true,findings:[]}),
  loadLedger:()=>({domains:[],addresses:[]}),skipContextCheck:true,preSendCheck,
  acquireDedupe:async()=>({recordSuccess(){},release(){}}),cleanup,
 }});
 assert.equal(result,0,output.join('\n'));assert.equal(posts,1);assert.equal(checks.length,2);
 assert.ok(checks.every(input=>input.ackConsistency==='他PC収集不能を確認'));
 const commonRecords=records.filter(record=>record.source==='send-consistency-check');
 assert.equal(commonRecords.length,2);
 assert.ok(commonRecords.every(record=>record.reason==='他PC収集不能を確認' && record.findings[0].code==='UNVERIFIED_otherPcState'));
});
test('otherPcState の承認は空理由・混在エラー・監査記録失敗では通らない',async t=>{
 const home=temp(t),input={channel:'gmail',to:'customer@example.com',subject:'ご回答',text:'回答です。',draftId:'draft',now};
 const deps={home,readRecentSent:async()=>[],collect:async i=>({...i,unverified:['otherPcState']})};
 for(const reason of [undefined,'','   ']) await assert.rejects(assertSendConsistency({...input,ackConsistency:reason},deps),/UNVERIFIED_otherPcState/);
 const passed=await assertSendConsistency({...input,ackConsistency:'確認済み'},deps);
 assert.equal(passed.ok,true);assert.equal(passed.findings[0].severity,'warning');
 for(const extra of [
  {unverified:['otherPcState','sentHistory']},
  {sentHistory:[{draftId:'draft'}]},
  {otherDrafts:[{to:input.to,subject:input.subject,draftId:'another'}]},
  {recentSent:[{to:input.to,subject:input.subject,at:now}]},
  {text:'開催: 11/29（金）'}, {text:'期限: 11/26'},
 ]) {
  await assert.rejects(assertSendConsistency({...input,ackConsistency:'確認済み'},{...deps,
   readRecentSent:async()=>extra.recentSent || [],
   collect:async i=>({...i,unverified:['otherPcState'],...extra}),
   appendLedger:()=>assert.fail('hard block must not be acknowledged'),
  }));
 }
 await assert.rejects(assertSendConsistency({...input,ackConsistency:'確認済み'},{...deps,appendLedger:()=>{throw Error('ledger unavailable');}}),/ledger unavailable/);
});
test('Discord: 社内自動許可でも新検査NGは送信しない',async t=>{
 const home=temp(t);let posts=0;const options={home,token:'mock',resolve:async()=>({id:'staff',label:'社内担当'}),noCopyKim:true,noReplyFooter:true,internalOptIn:true,assertContextApproved:async()=>{},cleanup,fetchImpl:async url=>{if(url.endsWith('/messages')){posts++;return res({id:'m1'});}return res({id:'dm1'});}};
 await assert.rejects(sendDiscordDm('staff','本文',{...options,consistencyCheck:blocked(home)}),/UNVERIFIED_sentHistory/);assert.equal(posts,0);
 const dedupeKey='job-refresh:work_1111111:2026-11-27';
 const duplicate=check(home,{sentHistory:[{to:'dm1',dedupeKey,text:'更新前のお知らせ',at:new Date().toISOString()}]});
 await assert.rejects(sendDiscordDm('staff','本文',{...options,dedupeKey,consistencyCheck:duplicate}),/DUP_ALREADY_SENT/);
 assert.equal(posts,0);
 await sendDiscordDm('staff','本文',{...options,consistencyCheck:pass(home)});assert.equal(posts,1);
});
test('LINE channel/group: 検査NGならpushゼロ、成功後に後始末',async t=>{
 const home=temp(t),file=path.join(home,'body.txt');fs.writeFileSync(file,'本文');let pushes=0,cleaned=0;
 const request=async(_channel,opts)=>opts.query?{contacts:[{id:'C1',name:'group',active:true}]}:(pushes++,{ok:true,sentMessages:[{id:'m'}]});
 await assert.rejects(lineRun(['--to','C1','--body-file',file,'--send'],request,{consistencyCheck:blocked(home)}),/UNVERIFIED_sentHistory/);assert.equal(pushes,0);
 await lineRun(['--to','C1','--body-file',file,'--send'],request,{consistencyCheck:pass(home),cleanup:async()=>{cleaned++;}});assert.equal(pushes,1);
 const deps={home,loadSecrets:async()=>({LINE_CHANNEL_ACCESS_TOKEN:'mock'}),resolveGroup:async()=> 'C1',assertContextApproved:async()=>{},cleanup:async()=>{cleaned++;},fetchImpl:async url=>url.endsWith('/summary')?res({groupName:'group'}):url.includes('/message/push')?(pushes++,res({sentMessages:[{id:'m'}]})):res([])};
 await assert.rejects(groupRun(['--group','group','--text-file',file],{...deps,consistencyCheck:blocked(home)}),/UNVERIFIED_sentHistory/);assert.equal(pushes,1);
 await groupRun(['--group','group','--text-file',file],{...deps,consistencyCheck:pass(home)});assert.equal(pushes,2);assert.equal(cleaned,2);
});
test('Beeper: 承認済みキューでもNGはsendゼロ、成功受付を先に記録',async t=>{
 const home=temp(t),file=path.join(home,'body.txt'),time=new Date().toISOString();fs.writeFileSync(file,'本文');
 fs.mkdirSync(path.join(home,'.claude','reply-queue'),{recursive:true});
 fs.writeFileSync(path.join(home,'.claude','reply-queue','queue.json'),JSON.stringify({version:1,items:{q1:{id:'q1',state:'approved',receivedAt:time,receipt:{id:'rc1',issuedAt:time,expiresAt:new Date(Date.now()+60000).toISOString()}}}}));
 writeContextMarker({channel:'beeper',target:'chat',text:'本文',latest:null,reason:'テスト',home});
 let sends=0,cleaned=0;const deps={readMessages:async()=>({items:[]}),send:async()=>{sends++;return{pendingMessageID:'pending1'};},cleanup:async()=>{cleaned++;},readbackMs:0,
  premiseJudge:async()=>'{"verdict":"PASS"}',premiseLogger:()=>{}};
 const options={home,chatID:'chat',bodyFile:file,queueID:'q1',receiptID:'rc1'};
 await assert.rejects(beeperSend(options,{...deps,consistencyCheck:blocked(home)}),/UNVERIFIED_sentHistory/);assert.equal(sends,0);
 const result=await beeperSend(options,{...deps,consistencyCheck:pass(home)});assert.equal(result.uncertain,true);assert.equal(sends,1);assert.equal(cleaned,1);
});
test('再催促アダプタの直接送信も必須検査を通る',async t=>{
 const home=temp(t);
 let sends=0;
 const b=createBeeperAdapter({resolveBeeperTarget:()=>({token:'mock',via:'test'}),sendMessage:async()=>{sends++;return{id:'m'};},consistencyCheck:blocked(home),cleanup});
 assert.equal((await b.send({chatId:'chat',id:'row'},'本文')).ok,false);
 const d=createDiscordAdapter({resolveDiscordBotToken:()=> 'mock',fetchImpl:async()=>{sends++;return res({id:'m'});},consistencyCheck:blocked(home),cleanup});
 assert.equal((await d.send({chatId:'chat',id:'row'},'本文')).ok,false);assert.equal(sends,0);
});
test('承認ゲートも整合性NGの箇所を返す',async t=>{
 const home=temp(t);
 const result=await judgeLive({tool_name:'mcp__claude_ai_Gmail__send_message',tool_input:{to:'a@example.com',body:'本文'},
  transcript:[{type:'assistant',content:'本文'},{type:'user',content:'送って'}]},
  {requireContext:false,consistencyCheck:blocked(home)});
 assert.equal(result.decision,'block');assert.match(result.reason,/UNVERIFIED_sentHistory/);
});
