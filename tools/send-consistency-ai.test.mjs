import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertSendConsistency, afterSendCleanup, readSentRegistry } from './send-consistency-check.mjs';
import { loadRoutes } from './lib/human-ask.mjs';
import { assertPreSendPass } from './lib/pre-send-marker.mjs';
import { body, preflight } from './desk-stall-relay.mjs';
import config from '../config/desk-stall-relay.json' with {type:'json'};

function fixture(t) {
  const home=fs.mkdtempSync(join(tmpdir(),'consistency-ai-'));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const calls=[], warnings=[];
  const input={channel:'beeper',to:config.relayChat,text:'センコー様の打合せは16:00です',draftId:'new',draftReadAt:new Date().toISOString()};
  const deps={home,warn:s=>warnings.push(s),platform:'win32',
    execFile:()=>{calls.push('tasks');return '';},
    calendarEvents:async()=>{calls.push('calendar');return [];},
    followupRows:async()=>{calls.push('ledger');return [];},
    collectFleet:()=>{calls.push('fleet');},
    fetchHistory:async(_,target)=>({target,messages:[{side:'self',text:'センコー様の打合せは15:00です'}]})};
  return {input,deps,calls,warnings};
}
const blocked=code=>e=>e.findings?.some(f=>f.code===code && f.severity!=='warning');

test('登録Beeperだけ矛盾を注意にし、タスク一覧・カレンダーを呼ばず注意に残す',async t=>{
  const {input,deps,calls,warnings}=fixture(t);
  const result=await assertSendConsistency(input,deps);
  assert.ok(result.findings.some(f=>f.code==='CONTRADICTS_PAST' && f.severity==='warning'));
  assert.equal(result.findings.filter(f=>f.severity==='warning' && f.message.includes('対象外（AI あて）')).length,2);
  assert.ok(warnings.some(s=>s.includes('合格（AI宛て・注意')));
  assert.deepEqual(calls,['ledger','fleet']);
  for(const patch of [{to:'!unknown:beeper.local'},{channel:'line'},{channel:'discord'}]){
    calls.length=0;
    await assert.rejects(assertSendConsistency({...input,...patch},deps),blocked('CONTRADICTS_PAST'));
    assert.deepEqual(calls,['tasks','ledger','fleet','calendar']);
  }
});

test('AIでもBeeperの同文、別本文で同じdraftId、台帳の同文は停止',async t=>{
  const {input,deps}=fixture(t);
  const at=new Date().toISOString();
  const keyed={...input,dedupeKey:'new'};
  await assert.rejects(assertSendConsistency(keyed,{...deps,fetchHistory:async()=>({messages:[{side:'self',at,text:input.text}]})}),blocked('DUP_ALREADY_SENT'));
  await afterSendCleanup({...keyed,sentMessageId:'receipt'},{home:deps.home,publishFleet:()=>{},stdout:()=>{}});
  assert.equal(readSentRegistry(deps.home)[0].text,undefined);
  await assert.rejects(assertSendConsistency({...input,text:'別の本文'},deps),blocked('DUP_ALREADY_SENT'));
  await assert.rejects(assertSendConsistency({...input,draftId:'next',dedupeKey:'next'},deps),blocked('DUP_SENT_BY_USER'));
});

test('見張りの別PCへの依頼は同じ定型文でも通る',async t=>{
  const {input,deps}=fixture(t);
  const text=pc=>body([{pc,reason:'応答なし',sinceMinutes:15}]);
  deps.fetchHistory=async()=>({messages:[{side:'self',at:new Date().toISOString(),text:text('008')}]});
  await assertSendConsistency({...input,text:text('000'),dedupeKey:'other'},deps);
});

test('現在のISO時刻は通り、未来・不正・未指定は停止。履歴と台帳の失敗も停止',async t=>{
  const {input,deps}=fixture(t);
  await assertSendConsistency({...input,draftReadAt:new Date().toISOString()},deps);
  for(const draftReadAt of [new Date(Date.now()+60000).toISOString(),'bad',undefined])
    await assert.rejects(assertSendConsistency({...input,draftReadAt},deps),blocked('UNVERIFIED_draftReadAt'));
  const fail=async()=>{throw Error();};
  await assert.rejects(assertSendConsistency(input,{...deps,fetchHistory:fail}),blocked('UNVERIFIED_sentHistory'));
  await assert.rejects(assertSendConsistency(input,{...deps,followupRows:fail}),blocked('UNVERIFIED_followupLedger'));
});

test('AI宛てでも秘密を検出し、例外に本文を含めない',async t=>{
  const {input,deps}=fixture(t);
  const text='sk-'+'x'.repeat(24);
  await assert.rejects(assertSendConsistency({...input,text},deps),e=>blocked('SECRET_DETECTED')(e) && !JSON.stringify(e).includes(text));
});

test('見張りの実際のpreflightは現在時刻で合格し、同じ依頼の履歴があれば停止',async t=>{
  const {input,deps}=fixture(t);
  const text=body([{pc:'000',reason:'応答なし',sinceMinutes:15,lastSeenAt:Date.UTC(2026,11,23,1)}]);
  const args={home:deps.home,chatID:input.to,text,draftId:'relay-test',routesConfig:loadRoutes(),signal:new AbortController().signal};
  const reply=async()=>({ok:true,findings:[]});
  const start=performance.now();
  assert.equal(await preflight(args,reply,deps),null);
  t.diagnostic('preflight（外部I/O差し替え） '+Math.round(performance.now()-start)+' ms');
  assertPreSendPass(args);
  deps.fetchHistory=async()=>({target:input.to,messages:[{side:'self',at:new Date().toISOString(),text}]});
  assert.equal(await preflight(args,reply,deps),'送信内容の整合性で停止');
});

test('他PCの同一draftId、下書き後の新着、壊れた送信台帳はAIでも停止',async t=>{
  const {input,deps}=fixture(t);
  const now=new Date().toISOString();
  const fleetSnapshot={checkedAt:now,labels:[],sentHistory:[{draftId:input.draftId}],scheduledSends:[],otherDrafts:[]};
  await assert.rejects(assertSendConsistency(input,{...deps,fleetSnapshot,pcMap:{}}),blocked('DUP_ALREADY_SENT'));
  const fetchHistory=async()=>({messages:[{side:'external',at:now,text:'確認中です'}]});
  await assert.rejects(assertSendConsistency({...input,draftReadAt:new Date(Date.now()-60000).toISOString()},{...deps,fetchHistory}),blocked('INBOUND_NEWER'));
  fs.writeFileSync(join(deps.home,'.claude/sent-registry.jsonl'),'{');
  await assert.rejects(assertSendConsistency(input,deps),blocked('UNVERIFIED_recentSent'));
});
