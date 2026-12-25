import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { main as pre } from './pre-send-reply-check.mjs';
import { main as context } from './send-context-check.mjs';
import { main as consistency, afterSendCleanup } from './send-consistency-check.mjs';
import { main as unverified } from './unverified-claim-check.mjs';
import { judge } from './delegation-prompt-check.mjs';
import { loadRoutes } from './lib/human-ask.mjs';
import { homeDir, track, directory, listOpen, listAll, recordHold, show, withdraw, closeResent, resolveByPass, hash } from './lib/send-hold.mjs';
import { stats } from './send-hold.mjs';
import { chase } from './send-hold-chase.mjs';
import { delegate, repairText } from './lib/send-hold-actions.mjs';
import { assertPreSendPass } from './lib/pre-send-marker.mjs';
import { run as relay } from './desk-stall-relay.mjs';

const to = loadRoutes().aiChats[0];
const good = '推測で絞らず、表記ゆれを含めてBeeper全チャット（個人・グループ）を対象にしてください。';
const bad = good + '資料はありません。';
const make = (home, min = 10, opts = {}) => recordHold({home,channel:'beeper',to,text:bad,check:'unverified-claim-check',
  reasons:['根拠なし: 資料はありません。'],now:Date.now()-min*60000,...opts});
function temp(t) {
  const home = fs.mkdtempSync(join(os.tmpdir(),'send-hold-'));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  return home;
}
function cli(home,name,args) {
  return spawnSync(process.execPath,[join(import.meta.dirname,name+'.mjs'),...args],
    {windowsHide:true,env:{...process.env,ORGIAST_HOME:home,HOME:home,USERPROFILE:home},encoding:'utf8'});
}
const quiet = () => {};

test('試験の止め置きはプロセス専用の一時ホームを使い、環境指定と明示指定を優先する', t => {
  const previous = process.env.ORGIAST_HOME;
  t.after(() => {
    if (previous === undefined) delete process.env.ORGIAST_HOME;
    else process.env.ORGIAST_HOME = previous;
  });
  delete process.env.ORGIAST_HOME;
  assert.notEqual(process.env.NODE_TEST_CONTEXT, undefined);
  const isolated = homeDir();
  assert.notEqual(isolated, os.homedir());
  assert.equal(homeDir(), isolated);
  const input = { check:'fixture', text:'一時保存の確認' };
  track(input, false, quiet);
  const [row] = listOpen();
  assert.equal(show(row.id, isolated).bodyHash, hash(input.text));
  assert.equal(fs.existsSync(join(directory(os.homedir()), row.id + '.json')), false);

  const configured = temp(t), explicit = temp(t);
  process.env.ORGIAST_HOME = configured;
  assert.equal(homeDir(), configured);
  track({ ...input, text:'環境指定' }, false, quiet);
  track({ ...input, home:explicit, text:'明示指定' }, false, quiet);
  assert.deepEqual(listOpen(configured).map(r => r.bodyHash), [hash('環境指定')]);
  assert.deepEqual(listOpen(explicit).map(r => r.bodyHash), [hash('明示指定')]);
  delete process.env.ORGIAST_HOME;
  assert.equal(homeDir(), isolated);
  assert.deepEqual(listOpen().map(r => r.id), [row.id]);
});
const history = async (_,target) => ({target,messages:[]});
const api = { getChat:async id=>({id,participants:[]}),listMessages:async()=>({items:[]}),listChats:async()=>({items:[]}) };
for (const name of ['pre-send-reply-check','send-consistency-check','unverified-claim-check','delegation-prompt-check','send-context-check']) {
  test(name+' 停止・合格と記録失敗時の判定',async t=>{
    const home = temp(t), file = join(home,'draft');
    async function run(pass, root, bind = []) {
      const text = pass ? good : name === 'delegation-prompt-check' ? '質問します。' : bad;
      fs.writeFileSync(file,text);
      const errors = [], output = [];
      const io = {home:root,stdout:x=>output.push(x),stderr:x=>errors.push(x),fetchHistory:history,api,
        runLlm:()=>({ok:pass,reason:'検査結果'}),warn:quiet,
        collect:async input=>({...input,draftReadAt:new Date().toISOString(),unverified:pass?[]:['sentHistory']})};
      const args = ['--channel','beeper','--target',to,'--text-file',file];
      let code;
      if (name === 'delegation-prompt-check') {
        const r = cli(root,name,['--file',file,'--channel','beeper','--target',to,...bind]);
        code = r.status;
        assert.deepEqual(JSON.parse(r.stdout),judge(text));
        errors.push(r.stderr.trim());
      } else if (name === 'unverified-claim-check') code = unverified([...args,'--file',file],io);
      else if (name === 'send-context-check') code = await context(args,io);
      else if (name === 'pre-send-reply-check') code = await pre([...args,'--json'],io);
      else code = await consistency(['--channel','beeper','--to',to,'--body-file',file,'--json'],io);
      if (name === 'pre-send-reply-check' || name === 'send-consistency-check') assert.equal(JSON.parse(output[0]).ok,pass);
      if (name === 'unverified-claim-check' && !pass) assert.match(errors[0],/UNVERIFIED-CLAIM/);
      assert.equal(code,pass ? 0 : name === 'send-consistency-check' ? 3 : 2);
      return {output,errors};
    }
    const first = await run(false,home);
    const rows = listOpen(home);
    assert.equal(rows.length,1);
    assert.match(first.errors.at(-1),new RegExp('止め置き '+rows[0].id));
    // 委任文の検査だけは、止まった文と通った文が別物（似ていない）。宛先が同じだけでは結び付けないので、止め置きIDで結び付ける。
    await run(true,home,name === 'delegation-prompt-check' ? ['--hold-id',rows[0].id] : []);
    assert.equal(listOpen(home)[0].lastPass.bodyHash,hash(good));
    const broken = temp(t);
    fs.mkdirSync(join(broken,'.claude'));
    fs.writeFileSync(directory(broken),'使用不可');
    const retry = await run(false,broken);
    assert.deepEqual(retry.output,first.output);
    assert.match(retry.errors.at(-1),/止め置き記録失敗/);
  });
}
test('宛先なしの同一本文・機密を理由にも残さない・取り下げと中央値',t=>{
  const home = temp(t), now = Date.now(), text = 'Bearer ' + 'x'.repeat(25);
  const row = make(home,0,{text,to:'',reasons:[text],now});
  assert.ok(!JSON.stringify(row).includes(text));
  assert.equal(row.length,text.length);
  resolveByPass({text,check:'unverified-claim-check',home});
  assert.ok(show(row.id,home).lastPass);
  assert.throws(()=>withdraw(row.id,' ',home));
  withdraw(row.id,'依頼取消',home,now+120000);
  const next = make(home,0,{text,to:'',now});
  assert.notEqual(row.id,next.id);
  closeResent(next.id,'msg',home,now+240000);
  assert.equal(stats(listAll(home),7,now+240000).medianMinutes,3);
  assert.equal(cli(home,'send-hold',['withdraw','--id',row.id]).status,1);
});
test('0件は起動も書き込みもなし、dry-runも永続化しない',async t=>{
  const home = temp(t);
  assert.deepEqual(await chase({home}),[]);
  assert.deepEqual(fs.readdirSync(home),[]);
  const row = make(home);
  assert.equal((await chase({home,dryRun:true}))[0].action,'repair');
  assert.deepEqual(show(row.id,home),row);
  assert.equal(fs.existsSync(join(home,'.claude','logs')),false);
});
test('指摘文のみ修正、実際の5検査、合格マーカー、同時起動時も1通、読み戻しで終了',async t=>{
  const home = temp(t), row = make(home);
  let sent = 0, draft, verdicts = 0, collected = 0;
  const opts = {home,choose:async()=>['unknown'],
    checkDeps:{api,fetchHistory:history,runLlm:()=>{verdicts++;return {ok:true};},
      collect:async input=>{collected++;return input;},warn:quiet},
    send:async (chatID,text)=>{sent++;draft=text;assertPreSendPass({chatID,text,home});return {pendingMessageID:'m'};},
    read:async()=>({items:[{id:'m',text:draft,isSender:true}]}),
    cleanup:input=>afterSendCleanup(input,{home,publishFleet:quiet,stdout:quiet})};
  await Promise.all([chase(opts),chase(opts)]);
  assert.equal(verdicts,1);
  assert.equal(collected,1);
  assert.equal(sent,1);
  assert.equal(draft,good+'未確認です。');
  assert.equal(show(row.id,home).evidence.messageId,'m');
  assert.equal(listOpen(home).length,0);
});
test('根拠・確認済み・新しい事実を破棄、2回で停止し20分で一度だけ依頼',async t=>{
  for (const addition of ['根拠: 履歴','確認済み','読み戻し済み','明日発送']) assert.equal(await repairText(bad,()=>[addition]),null);
  assert.equal(await repairText(bad,()=>['delete']),good);
  const home = temp(t), row = make(home);
  let count=0, delegated=0;
  const opts = {home,choose:()=>{count++;return ['確認済み'];},delegate:()=>{delegated++;return true;}};
  await chase(opts);await chase(opts);await chase(opts);
  assert.equal(count,2);
  opts.now = Date.parse(row.createdAt)+1200000;
  await Promise.all([chase(opts),chase(opts)]);
  await chase(opts);
  assert.equal(delegated,1);
});
test('社外には自動修正・送信なし、調整時は起動せず45分後にまとめ、台帳失敗も記録',async t=>{
  const home = temp(t), row = make(home,10,{to:'outside'});
  make(home,10,{to:'outside',text:'別の文'});
  let calls=0, asks=0, ledgers=0;
  const forbidden = ()=>{calls++;throw Error();};
  const opts = {home,choose:forbidden,send:forbidden,delegate:forbidden,
    ask:rows=>{asks++;assert.equal(rows.length,2);return 'ki-test';},ledger:()=>{ledgers++;throw Error();}};
  await chase(opts);
  const hold = join(home,'.claude','claude-pace-hold.json');
  fs.writeFileSync(hold,JSON.stringify({hold:true}));
  opts.now = Date.now()+600000;
  await chase(opts);
  fs.writeFileSync(hold,JSON.stringify({hold:false}));
  for (const last of [{fiveHourPct:85},{sevenDayPct:95}]) {
    fs.writeFileSync(join(home,'.claude','claude-pace-ledger.jsonl'),'{}\n'+JSON.stringify(last)+'\n');
    await chase(opts);
  }
  assert.equal(calls,0);
  opts.now += 1500000;
  await chase(opts);await chase(opts);
  assert.deepEqual([asks,ledgers],[1,1]);
  assert.equal(show(row.id,home).evidence.inboxId,'ki-test');
  assert.ok(fs.readdirSync(join(home,'.claude','logs')).some(f=>fs.readFileSync(join(home,'.claude','logs',f),'utf8').includes('台帳登録失敗')));
});
test('送信後タイムアウトは再送せず次回読み戻しだけで閉じる',async t=>{
  const home=temp(t), row=make(home);
  let sends=0;
  const opts={home,choose:()=>['delete'],check:()=>true,send:()=>{sends++;throw Error();},
    read:()=>({items:[{id:'delivered',isSender:true,text:good,timestamp:new Date().toISOString()}]}),cleanup:()=>({ok:true})};
  await chase(opts);await chase(opts);
  assert.equal(sends,1);
  assert.equal(show(row.id,home).state,'resent');
});
test('送信直前に台帳を再確認し、別の送信があれば送らない',async t=>{
  const home=temp(t), row=make(home);
  let sends=0;
  await chase({home,choose:()=>['delete'],check:()=>{
    fs.writeFileSync(join(home,'.claude','sent-registry.jsonl'),JSON.stringify({channel:'beeper',to,at:new Date().toISOString(),status:'sent',bodyHash:hash(good),messageId:'other'})+'\n');
    return true;
  },send:()=>{sends++;}});
  assert.equal(sends,0);
  assert.equal(show(row.id,home).evidence.messageId,'other');
});
test('社外の修正文は再検査だけで閉じず、送信台帳の一致で閉じる',async t=>{
  const home=temp(t), row=make(home,12,{to:'outside',channel:'line'});
  const input={channel:'line',to:'outside',text:good};
  resolveByPass({...input,home,check:row.checks[0]});
  assert.equal(listOpen(home).length,1);
  await afterSendCleanup({...input,sentMessageId:'id'},{home,publishFleet:quiet,stdout:quiet});
  assert.equal(show(row.id,home).state,'resent');
});
test('担当PCへの指示はファイル入力で秘密鍵を渡さない',t=>{
  const home=temp(t), row=make(home,20,{to:'outside'});
  let prompt;
  const success=delegate(row,home,(cmd,args,opts)=>{
    assert.equal(cmd,'claude');assert.deepEqual(args,['-p']);
    assert.equal(opts.env.ANTHROPIC_API_KEY,undefined);
    prompt=fs.readFileSync(opts.stdio[0],'utf8');
    return {status:0};
  });
  assert.ok(success);
  assert.match(prompt,/金さんの承認/);
  assert.match(prompt,/事実を足さない/);
});
test('中継の最初の検査失敗で手動修正対象を記録',async t=>{
  const home=temp(t);
  await relay({home,chatID:to,routesConfig:loadRoutes(),online:()=>true,print:quiet,
    io:{stalls:async()=>[{pc:'008',reason:'応答なし',sinceMinutes:16,lastSeenAt:Date.now()}],recover:async()=>({exitCode:3})},
    check:async()=>'前提の検査で停止',send:assert.fail,kim:assert.fail});
  assert.equal(listOpen(home)[0].manualOnly,true);
});
test('同じ宛先の複数案件は明示した止め置きだけを終了',async t=>{
  const home=temp(t);
  const a=make(home), b=make(home,11,{text:'別の案件'});
  const input={channel:'beeper',to,text:good};
  resolveByPass({...input,home,check:a.checks[0],holdId:a.id});
  await afterSendCleanup({...input,sentMessageId:'sent'},{home,publishFleet:quiet,stdout:quiet});
  assert.equal(show(a.id,home).state,'resent');
  assert.equal(show(b.id,home).state,'held');
});
test('中継は経過分数が変わっても同じ依頼は一度だけ追う',async t=>{
  const home=temp(t), caseId='desk-stall-relay-test';
  const row=make(home,10,{caseId,manualOnly:true,check:'desk-stall-relay'});
  make(home,5,{caseId,manualOnly:true,check:'desk-stall-relay',text:'経過分数が変化'});
  assert.equal(listOpen(home).length,1);
  resolveByPass({home,channel:'beeper',to,check:'send-consistency-check',text:good,draftId:caseId});
  assert.equal(show(row.id,home).passed.bodyHash,hash(good));
});
test('台帳が読めない場合は送らず、45分の相談を残す',async t=>{
  // 相談（ask）になるのは人あての止め置き。AI あては知らせ（info）だけで、send-marker-hold.test.mjs が見る。
  const home=temp(t), row=make(home,10,{to:'outside'});
  fs.writeFileSync(join(home,'.claude','sent-registry.jsonl'),'incomplete');
  const opts={home,ask:()=> 'ki-local',ledger:quiet};
  assert.equal((await chase(opts))[0].action,'registry-error');
  await chase({...opts,now:Date.now()+36*60000});
  assert.equal(show(row.id,home).state,'escalated');
});
test('実際の受信箱と追いかけ台帳にローカル限定で登録',async t=>{
  const home=temp(t);
  const {ask,ledger}=await import('./lib/send-hold-actions.mjs');
  const {addItem,listItems}=await import('./kim-inbox.mjs');
  const {cmdAdd}=await import('./followup-ledger.mjs');
  const local=join(home,'ledger');
  const old=process.env.FOLLOWUP_LEDGER_HOME;
  process.env.FOLLOWUP_LEDGER_HOME=local;
  t.after(()=>{if(old===undefined) delete process.env.FOLLOWUP_LEDGER_HOME; else process.env.FOLLOWUP_LEDGER_HOME=old;});
  const rows=[make(home,45,{to:'outside'})];
  const insert=(root,item)=>addItem(root,item,{localOnly:true,drain:false});
  const id=await ask(rows,home,insert);
  assert.equal(await ask(rows,home,insert),id);
  const items=listItems(home);
  assert.equal(items.length,1);
  assert.equal(items[0].kind,'ask');
  assert.match(items[0].text,/取り下げてよい＝はい／直して送る＝いいえ/);
  await ledger(rows,id,flags=>cmdAdd({...flags,store:'local'},{storeMode:'local',log:quiet}));
  const records=JSON.parse(fs.readFileSync(join(local,'ledger.json'),'utf8')).items;
  assert.equal(records.length,1);
  assert.equal(records[0].status,'承認待ち');
});
test('タスク登録は計画のみで5分間隔',async()=>{
  const {main}=await import('./register-send-hold-chase.mjs');
  const plan=main(['--dry-run'],{home:'C:/Users/fixture',repo:'C:/rules'});
  assert.equal(plan.interval,'PT5M');
  assert.match(plan.arguments,/send-hold-chase\.mjs/);
});
