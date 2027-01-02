import test from 'node:test';
import { writeContextMarker } from './lib/send-context.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkSendConsistency, formatConsistencyFindings, topicAnchors, sameTopic, orgDomains, stripSalutation } from './lib/send-consistency.mjs';
import { afterSendCleanup, collectSendConsistency, gmailRow, readSentRegistry, scanScheduled, main, subjectHash, decodeTaskOutput, parseTaskCsv, isGmailUnavailable } from './send-consistency-check.mjs';

const base={channel:'gmail',to:'customer@example.com',subject:'お見積り',text:'ご案内します。',draftId:'d1',now:'2026-11-27T12:00:00+09:00',draftReadAt:'2026-11-27T10:00:00+09:00'};
const directive={id:'no-ai-note',since:'2026-11-27',pattern:'(AI|Claude|自動作成|自動生成|生成AI)(が|で|により|による)?(作成|下書き|生成)|※.*AI',message:'金さんの指示でAI注記を外す'};
const cases=[
 ['C1','008再確認手順の華の湯・梅津・河村 draftId', {scheduledSends:['華の湯','梅津','河村'].map(name=>({draftId:'d1',where:`008/recheck-prompt-kim.md:${name}`}))},['DUP_SCHEDULED']],
 ['C2','同一宛先・正規化件名の送信済み',{sentHistory:[{to:base.to,subject:'Re: Fwd: お 見積り',at:'2026-11-27T11:00:00+09:00'}]},['DUP_ALREADY_SENT']],
 ['C3','sent-registryの同一draftId',{sentHistory:[{draftId:'d1',at:'2025-01-01'}]},['DUP_ALREADY_SENT']],
 ['C4','11/29（金）の曜日',{text:'開催: 11/29（金）'},['DATE_WEEKDAY_MISMATCH']],
 ['C5','ブース営業CC漏れ',{requiredCc:['satou@orgiast.jp']},['CC_MISSING']],
 ['C6','AI注記の外し忘れ',{text:'※本メールはAIが作成しました',directives:[directive]},['DIRECTIVE_NOT_APPLIED']],
 ['C7','別アカウントの同件下書き',{otherDrafts:[{account:'kim@orgiast.jp',to:base.to,subject:base.subject,draftId:'d2'}]},['DUP_OTHER_DRAFT']],
 ['C8','過ぎた候補日時',{text:'候補日: 11/26 14:00'},['DATE_PAST']],
 ['C9','直前の新着で日程変更',{text:'12/3 14:00',threadMessages:[{side:'external',at:'2026-11-27T11:00:00+09:00',text:'12/3 は難しく 12/4 15時でお願いします'}]},['INBOUND_NEWER','INBOUND_CONFLICT']],
 ['C10','過去の金額と矛盾',{text:'金額は15万円です',threadMessages:[{side:'self',text:'金額は12万円です'}]},['CONTRADICTS_PAST']],
 ['C11','送信履歴取得不能',{unverified:['sentHistory']},['UNVERIFIED_sentHistory']],
 ['C12','すべて整合',{text:'山田様\n開催: 11/29（日） 14:00\n金額12万円、数量2台',knownNames:['山田'],cc:['satou@orgiast.jp'],requiredCc:['satou@orgiast.jp'],directives:[directive],threadMessages:[{side:'external',at:'2026-11-27T09:00:00+09:00',text:'11/29 14:00'}]},[]],
 ['C13','過去資料の言及は除外',{text:'11/20にいただいた資料、ありがとうございます。'},[]],
];
for(const [id,title,patch,expected] of cases)test(`${id} ${title}`,t=>{
 const result=checkSendConsistency({...base,...patch});const actual=[...new Set(result.findings.map(f=>f.code))];
 t.diagnostic('CASE_RESULT '+JSON.stringify({id,title,expected,actual,pass:JSON.stringify(actual)===JSON.stringify(expected)}));
 assert.deepEqual(actual,expected);assert.equal(result.ok,expected.length===0);
 if(id==='C4')assert.ok(result.findings[0].where.includes('11/29（金）'));
 if(id==='C9')assert.ok(result.findings.find(f=>f.code==='INBOUND_CONFLICT').where.includes('12/3 14:00'));
});
test('実装済み読み取りの失敗はallowUnverifiedの理由があっても停止',()=>{
 const input={...base,unverified:['calendarEvents']};
 assert.equal(checkSendConsistency(input,{allowUnverified:['calendarEvents']}).ok,false);
 const result=checkSendConsistency(input,{allowUnverified:['calendarEvents'],unverifiedReasons:{calendarEvents:'日程を含まない単純な受領連絡'}});
 assert.equal(result.ok,false);assert.equal(result.findings[0].code,'UNVERIFIED_calendarEvents');assert.notEqual(result.findings[0].severity,'warning');
});
test('14日超・別宛先・自身の下書き・変更説明は誤検出しない',()=>{
 const previous={to:'other@example.com',subject:base.subject,at:'2026-11-26'};
 const mail={...base,text:'改めて金額15万円です',otherDrafts:[{to:base.to,subject:base.subject,draftId:'d1'}],threadMessages:[{side:'self',text:'12万円'}]};
 const old={to:base.to,subject:base.subject,at:'2026-11-01'};
 assert.equal(checkSendConsistency({...mail,threadId:'quote',sentHistory:[old,{...previous,threadId:'quote'}]}).ok,true);
 assert.equal(checkSendConsistency({...mail,sentHistory:[old,{...previous,to:'other@example.net'}]}).ok,true);
 assert.ok(checkSendConsistency({...mail,sentHistory:[old,previous]}).findings.some(f=>f.code==='DUP_SAME_ORG'));
});
test('スレッドの過去CC宛先が今回ToにいればCC_MISSINGにしない',()=>{
 const result=checkSendConsistency({...base,to:'Sugiyama@shinko-mach.co.jp',cc:'ayaka@shinko-mach.co.jp, satou@orgiast.jp',requiredCc:['sugiyama@shinko-mach.co.jp']});
 assert.equal(result.findings.some(f=>f.code==='CC_MISSING'),false);
});
test('スレッドの過去CC宛先が今回ToにもCCにもなければCC_MISSINGにする',()=>{
 const result=checkSendConsistency({...base,to:'other@example.com',cc:'ayaka@shinko-mach.co.jp, satou@orgiast.jp',requiredCc:['sugiyama@shinko-mach.co.jp']});
 assert.equal(result.findings.some(f=>f.code==='CC_MISSING'),true);
});
test('氏名・カレンダー・数量の不一致を検出',()=>{
 const result=checkSendConsistency({...base,text:'河村様\n開催: 12/3 14:00、3台',knownNames:['山田'],calendarEvents:[{sameCase:true,start:'2026-12-04T15:00:00+09:00'}],threadMessages:[{side:'self',text:'2台'}]});
 for(const code of ['NAME_MISMATCH','CAL_MISMATCH','CONTRADICTS_PAST'])assert.ok(result.findings.some(f=>f.code===code));
 assert.match(formatConsistencyFindings(result.findings),/^送信前の整合性チェック: 送信を止めました/);
});
test('正当な仕事が通る: 同件名の追加連絡は前の送信を確認済みなら通り、未確認なら止まる',()=>{
 const at='2026-11-27T11:55:00+09:00';
 const sent={to:base.to,at,subject:base.subject,text:'見積書を添付します。'};
 const input={...base,subjectHash:subjectHash(base.subject),draftReadAt:base.now};
 const check=(row,draftReadAt)=>checkSendConsistency({...input,draftReadAt,sentHistory:[row],recentSent:[row]}).findings.map(f=>f.code).sort();
 const both=['DUP_ALREADY_SENT','DUP_SENT_BY_USER'];
 for(const row of [sent,{to:base.to,at,subjectHash:input.subjectHash}]){
  assert.deepEqual(check(row,base.now),['DUP_SENT_BY_USER']); // 直近10分は従来どおり止める
  for(const read of [base.draftReadAt,at,undefined,'invalid','2027-01-01']) assert.deepEqual(check(row,read),both);
  assert.deepEqual(check({...row,at:undefined},base.now),['DUP_ALREADY_SENT']);
 }
 const undated=gmailRow({payload:{headers:[{name:'To',value:base.to},{name:'Subject',value:base.subject}]}});
 assert.deepEqual(check(undated,base.now),['DUP_ALREADY_SENT']);
 for(const patch of [{text:base.text},{draftId:base.draftId}]) assert.deepEqual(check({...sent,...patch},base.now),both);
});
test('正当な仕事が通る: Gmailの確認記録から前回送信後のcheckedAtを読み取る',async t=>{
 const deps=gateMocks(t);
 const input={...base,threadId:'thread',draftReadAt:undefined};
 writeContextMarker({channel:'gmail',target:input.threadId,text:input.text,home:deps.home,now:new Date(base.draftReadAt)});
 deps.fleetSnapshot.sentHistory.push({to:base.to,subject:base.subject,at:'2026-11-27T09:00:00+09:00'});
 const data=await collectSendConsistency(input,deps);
 assert.equal(data.draftReadAt,new Date(base.draftReadAt).toISOString());
 assert.equal(checkSendConsistency(data).ok,true);
});
test('同一件名でも自社送信後に相手返信があれば返信下書きを再送扱いにしない',()=>{
 const result=checkSendConsistency({...base,now:'2026-12-03T12:00:00+09:00',threadId:'fdl',draftId:'reply-draft',text:'石川様\nご質問へ回答します。',sentHistory:[{to:base.to,threadId:'fdl',subject:'【御請求書送付】270301FDL',text:'請求書を送付します。',at:'2026-11-27T10:00:00+09:00'}],subject:'Re: 【御請求書送付】270301FDL',threadMessages:[{side:'external',threadId:'fdl',sender:base.to,at:'2026-12-01T10:00:00+09:00',text:'請求内容について質問です。'}]});
 assert.equal(result.findings.some(f=>f.code==='DUP_ALREADY_SENT'),false);
});
test('相手返信後でも同じ本文の再送と別下書き残存は従来どおり止める',()=>{
 const input={...base,threadId:'fdl',draftId:'reply-draft',text:'同一本文を再送します。',sentHistory:[{to:base.to,threadId:'fdl',subject:base.subject,text:'同一本文を再送します。',at:'2026-11-27T10:00:00+09:00'}],threadMessages:[{side:'external',threadId:'fdl',sender:base.to,at:'2026-11-27T11:00:00+09:00',text:'質問です。'}]};
 assert.ok(checkSendConsistency(input).findings.some(f=>f.code==='DUP_ALREADY_SENT'));
 assert.ok(checkSendConsistency({...input,otherDrafts:[{to:base.to,subject:base.subject,draftId:'other-draft'}]}).findings.some(f=>f.code==='DUP_OTHER_DRAFT'));
});
test('相手本文の漢字姓名をknownNamesへ補完し姓だけの宛名を許す',async t=>{
 const home=temp(t);
 const data=await collectSendConsistency({...base,text:'石川 様\nご質問へ回答します。'}, {home,taskCsv:'',gmailData:async()=>({sentHistory:[],otherDrafts:[],threadMessages:[{side:'external',sender:'ISHIKAWA (FDL) <customer@example.com>',text:'石川 一希\nよろしくお願いいたします。',at:'2026-11-27T09:00:00+09:00'}],failures:[]}),followupRows:async()=>[],calendarEvents:async()=>[],directives:[],pcMap:{},fleetSnapshot:{labels:[],checkedAt:base.now,sentHistory:[],scheduledSends:[],otherDrafts:[]}});
 assert.ok(data.knownNames.includes('石川 一希'));
 assert.equal(checkSendConsistency(data).findings.some(f=>f.code==='NAME_MISMATCH'),false);
});
test('返信の件名例外は同一スレッドの未回答新着だけに限定する',()=>{
 const sent={to:base.to,subject:base.subject,threadId:'fdl',text:'以前の資料です。',at:'2026-11-27T09:00:00+09:00'};
 const inbound={threadId:'fdl',side:'external',sender:base.to,text:'質問があります。',at:'2026-11-27T09:30:00+09:00'};
 const input={...base,draftReadAt:undefined,threadId:'fdl',sentHistory:[sent],threadMessages:[inbound]};
 const duplicate=value=>checkSendConsistency(value).findings.some(f=>f.code==='DUP_ALREADY_SENT');
 assert.equal(duplicate(input),false);
 for(const change of [
  {threadId:undefined},
  {sentHistory:[{...sent,threadId:'other'}]},
  {sentHistory:[{...sent,threadId:undefined}]},
  {threadMessages:[{...inbound,threadId:'other'}]},
  {threadMessages:[{...inbound,sender:'someone-else@example.com'}]},
  {threadMessages:[{...inbound,side:undefined}]},
  {threadMessages:[{...inbound,at:'2026-11-28T09:30:00+09:00'}]},
  {threadMessages:[inbound,{...sent,side:'self',at:'2026-11-27T09:45:00+09:00'}]},
  {sentHistory:[sent,{...sent,text:'回答済みです。',at:'2026-11-27T09:45:00+09:00'}]},
  {account:'seisaku-team@orgiast.jp',sentHistory:[{...sent,account:'kim@orgiast.jp'}]},
 ]) assert.equal(duplicate({...input,...change}),true,JSON.stringify(change));
});
test('氏名の省略は姓の境界だけ許し任意の前方一致は許さない',()=>{
 for(const [known,salutation,allowed] of [
  ['石川 一希','石川',true],['石川　一希','石川',true],['林 一郎','林',true],
  ['石川 一希','石',false],['石川 一希','石川一',false],['石川 一希','石川二希',false],
  ['ISHIKAWA (FDL)','I',false],['石川一希','石川一希',true],
  ['株式会社イベント21グエン カン リン','グエン カン リン',true],['株式会社イベント21グエン カン リン','リン',false],
  ['株式会社イベント21グエン カン リン','カン リン',true],['イベント21グエン カン リン','グエン カン リン',false],
  ['株式会社イベント21グエン カン リン','山田 太郎',false],
 ]) assert.equal(checkSendConsistency({...base,text:`${salutation} 様`,knownNames:[known]}).findings.some(f=>f.code==='NAME_MISMATCH'),!allowed,`${known}: ${salutation}`);
});
test('本文中の敬称は宛名扱いせず、本物の宛名違いだけ停止する',()=>{
 const text='石川 様\n\nお振込元のお名前が石川様個人になる場合、入金確認のためお知らせください。';
 const knownNames=['ISHIKAWA (FDL)','石川 様','佐藤 優奈'];
 assert.equal(checkSendConsistency({...base,text,knownNames}).findings.some(f=>f.code==='NAME_MISMATCH'),false);
 assert.equal(checkSendConsistency({...base,text:'鈴木 様\n\nご案内します。',knownNames}).findings.some(f=>f.code==='NAME_MISMATCH'),true);
});
test('同じ本文の類似度・ハッシュで重複、空件名は全件重複にしない',()=>{
 assert.equal(checkSendConsistency({...base,sentHistory:[{to:base.to,text:base.text,at:'2026-11-26'}]}).ok,false);
 assert.equal(checkSendConsistency({...base,subject:'',sentHistory:[{to:base.to,subjectHash:subjectHash(''),at:'2026-11-26'}],subjectHash:subjectHash('')}).ok,true);
});
test('年跨ぎの曜日・同日候補の時刻・日付だけの期限',()=>{
 assert.equal(checkSendConsistency({...base,now:'2026-12-31T12:00:00+09:00',text:'開催: 1/1（金）'}).ok,true);
 assert.equal(checkSendConsistency({...base,text:'期限: 11/27'}).ok,true);
 assert.equal(checkSendConsistency({...base,text:'候補: 11/27 11:00'}).ok,false);
});
test('discord: 別件の過去DMは話題が違えばCONTRADICTS_PASTにしない',()=>{
 const result=checkSendConsistency({...base,channel:'discord',text:'センコー様の打合せは16:00です',threadMessages:[{side:'self',text:'FDLの減額案は12万円です'}]});
 assert.equal(result.findings.some(f=>f.code==='CONTRADICTS_PAST'),false);
 assert.equal(result.ok,true);
});
test('discord: 同じ話題なら過去との矛盾をCONTRADICTS_PASTで検出',()=>{
 const result=checkSendConsistency({...base,channel:'discord',text:'センコー様の打合せは16:00です',threadMessages:[{side:'self',text:'センコー様の打合せは15:00です'}]});
 assert.ok(result.findings.some(f=>f.code==='CONTRADICTS_PAST'));
});
test('discord: 冒頭の宛名は話題アンカーにならず別件の過去DMをCONTRADICTS_PASTにしない',()=>{
 const result=checkSendConsistency({...base,channel:'discord',text:'佐藤さん、センコー様の打合せは16:00です',threadMessages:[{side:'self',text:'佐藤さん、FDLの減額案は12万円です'}]});
 assert.equal(result.findings.some(f=>f.code==='CONTRADICTS_PAST'),false);
 assert.equal(result.ok,true);
});
test('discord: 宛名が同じでも同話題なら過去との矛盾をCONTRADICTS_PASTで検出',()=>{
 const result=checkSendConsistency({...base,channel:'discord',text:'佐藤さん、センコー様の打合せは16:00です',threadMessages:[{side:'self',text:'佐藤さん、センコー様の打合せは15:00です'}]});
 assert.ok(result.findings.some(f=>f.code==='CONTRADICTS_PAST'));
});
test('discord: 汎用カタカナ語（スタッフ）だけ重複する別件の過去DMはCONTRADICTS_PASTにしない',()=>{
 const result=checkSendConsistency({...base,channel:'discord',text:'佐藤さん、センコー様の件です。当日スタッフ費は60,000円です',threadMessages:[{side:'self',text:'佐藤さん、新通様の件です。相場は1台＋スタッフで1日約10万円です'}]});
 assert.equal(result.findings.some(f=>f.code==='CONTRADICTS_PAST'),false);
 assert.equal(result.ok,true);
});
test('discord: サービス名（アイミツ）だけ重複する別案件の過去DMはCONTRADICTS_PASTにしない',()=>{
 const result=checkSendConsistency({...base,channel:'discord',text:'佐藤さん、アイミツのセンコー様は12/4です',threadMessages:[{side:'self',text:'佐藤さん、アイミツの東京冷機様は12/3です'}]});
 assert.equal(result.findings.some(f=>f.code==='CONTRADICTS_PAST'),false);
 assert.equal(result.ok,true);
});
test('topicAnchors: 冒頭の宛名を除外し途中の○○様はアンカーにする',()=>{
 const s=topicAnchors('佐藤さん、センコー様の件');
 assert.ok(!s.has('佐藤'));
 assert.ok(s.has('センコー'));
});
test('topicAnchors/sameTopic: 案件ID・人名・カタカナ・英字とストップリスト',()=>{
 const a=topicAnchors('261209TAO と 株式会社テスト の件。センコーさんへ送ります。 https://example.com/PR は除外、AI/URL/PC も除外');
 assert.ok(a.has('261209TAO'));assert.ok(a.has('テスト'));assert.ok(a.has('センコー'));assert.ok(!a.has('PR'));assert.ok(!a.has('AI'));assert.ok(!a.has('URL'));assert.ok(!a.has('PC'));
 assert.equal(topicAnchors('メールとチャットの件').size,0);
 assert.equal(sameTopic('センコー様の打合せは15:00です','センコー様の打合せは16:00です'),true);
 assert.equal(sameTopic('FDLの減額案は12万円です','センコー様の打合せは16:00です'),false);
});
function temp(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'consistency-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;}
test('afterSendCleanup: 送信済み元下書きだけ削除し404、台帳も読み戻す',async t=>{
 const home=temp(t);fs.mkdirSync(path.join(home,'.claude','followup-ledger'),{recursive:true});
 fs.writeFileSync(path.join(home,'.claude','followup-ledger','ledger.json'),JSON.stringify({items:[{id:'r1',draftId:'d1'}]}));
 const calls=[];let deleted=false;const output=[];
 const result=await afterSendCleanup({...base,sentMessageId:'m1',scheduledSends:[{draftId:'d1',where:'recheck.md'}]}, {home,env:{},stdout:s=>output.push(s),getDraft:async id=>{calls.push(`get:${id}`);return{status:deleted?404:200,ok:!deleted};},deleteDraft:async id=>{calls.push(`delete:${id}`);deleted=true;return{ok:true,status:204};}});
 assert.equal(result.ok,true);assert.deepEqual(calls,['get:d1','delete:d1','get:d1']);assert.equal(readSentRegistry(home)[0].draftId,'d1');
 assert.equal(JSON.parse(fs.readFileSync(path.join(home,'.claude','followup-ledger','ledger.json'))).items[0].sendStatus,'送信済み');
 assert.equal(result.scheduledSends[0].status,'送信済み');assert.equal(output.length,1);
});
test('後始末403・削除後残存でも送信済み記録を失わない',async t=>{
 const home=temp(t);let deleted=0;
 const result=await afterSendCleanup({...base,sentMessageId:'m1'}, {home,env:{},stdout:()=>{},getDraft:async()=>({status:403,ok:false}),deleteDraft:async()=>{deleted++;}});
 assert.equal(result.ok,false);assert.equal(deleted,0);assert.equal(readSentRegistry(home).length,1);
 await assert.rejects(afterSendCleanup(base,{home}),/成功ID/);
});
test('タスクの多段プロンプトと引用パス、読めない参照を照合',()=>{
 const files=new Map([[path.resolve('recheck.ps1'),'node test.mjs "prompt.md"'],[path.resolve('prompt.md'),'下書き d1 を再確認']]);
 const result=scanScheduled(base,{home:os.tmpdir(),cwd:process.cwd(),taskCsv:'"task","node test.mjs recheck.ps1"\n',readFile:f=>{if(!files.has(f))throw Error('欠落');return files.get(f);}});
 assert.equal(result.rows[0].draftId,'d1');assert.equal(result.failures.length,0);
 assert.ok(scanScheduled(base,{home:os.tmpdir(),taskCsv:'"task","claude -p missing.md"',readFile:()=>{throw Error('欠落');}}).failures.includes('scheduledSends'));
});
test('schtasks /v の閉じていない引用符（約260字で切れたタスク）が後続の全行をのみ込まない',()=>{
 const row=(name,cmd,desc)=>['"008"','"'+name+'"','"x"','"y"','"z"','"w"','"0"','"N/A"','"'+cmd+'"','"C:\\"','"N/A"','"'+desc+'"'].join(',');
 const csv=[
  '"HostName","TaskName","a","b","c","d","e","f","Task To Run","Start In","Comment","Desc"',
  row('\\Cut','wscript.exe //nologo "C:\\x\\run.vbs" "powershell.exe" "-File" "C:\\Users\\u\\.','d1'),
  row('\\Next','node C:\\x\\poll.mjs','Drive gb-reports order-008.md every 15 minutes'),
  row('\\Third','node C:\\x\\other.mjs','third'),
 ].join('\r\n')+'\r\n';
 const rows=parseTaskCsv(csv);
 assert.equal(rows.length,4);assert.ok(rows.every(r=>r.length===12));
 assert.equal(rows[2][1],'\\Next');assert.equal(rows[2][11],'Drive gb-reports order-008.md every 15 minutes');
 assert.equal(rows[1][8].startsWith('wscript.exe //nologo "C:'),true);
 assert.equal(parseTaskCsv('"a","b""c","d"\n')[0][1],'b"c');
 assert.equal(parseTaskCsv('"","x"\n')[0][0],'');
 const r=scanScheduled(base,{home:os.tmpdir(),cwd:process.cwd(),taskCsv:csv,readFile:f=>{throw Object.assign(Error('missing'),{code:'ENOENT'});}});
 assert.equal(r.failures.length,0);
});
test('読めたタスクスクリプト内の古い資料名は全体を取得不能にしない',()=>{
 const script=path.resolve('task.ps1');
 const result=scanScheduled(base,{home:os.tmpdir(),cwd:process.cwd(),taskCsv:'"task","powershell.exe -File task.ps1"\n',readFile:file=>{
  if(file===script)return "# 過去資料 COMPARE.md は削除済み\nnode worker.mjs";
  if(file.endsWith('worker.mjs'))return '宛先 customer@example.com';
  throw Object.assign(Error('missing'),{code:'ENOENT'});
 }});
 assert.equal(result.failures.length,0);
});
test('収集は全APIを注入し、他PC欠落は警告、Gmail取得失敗は停止',async t=>{
 const home=temp(t), deps={home,taskCsv:'',gmailData:async()=>({sentHistory:[],otherDrafts:[],threadMessages:[],failures:[]}),followupRows:async()=>[],calendarEvents:async()=>[],directives:[directive],pcMap:{'008':{}},fleetSnapshot:{labels:['008'],checkedAt:base.now,sentHistory:[],scheduledSends:[],otherDrafts:[]}};
 let data=await collectSendConsistency(base,deps);assert.deepEqual(data.unverified,[]);
 data=await collectSendConsistency(base,{...deps,fleetSnapshot:{...deps.fleetSnapshot,labels:[]},gmailData:async()=>{throw Error('403');}});
 assert.ok(data.unavailable.some(u=>u.field==='otherPcState' && u.reason.includes('008')));assert.ok(data.unverified.includes('sentHistory'));
});
test('Discord用fetchImplをSheets・Calendarへ渡さず各クライアントの既定fetchを保つ',async t=>{
 const home=temp(t);let sheetsOptions,calendarOptions;
 const data=await collectSendConsistency({...base,channel:'discord'}, {
  home,taskCsv:'',fetchImpl:async()=>{throw Error('Discord REST fetch must not reach GWS clients');},
  fetchHistory:async()=>({target:'dm',messages:[]}),
  createSheetsClient:options=>{sheetsOptions=options;return {get:async()=>[]};},
  listCalendarEvents:async options=>{calendarOptions=options;return [];},
  directives:[],pcMap:{},
 });
 assert.equal(sheetsOptions.fetchImpl,undefined);
 assert.equal(calendarOptions.fetchImpl,undefined);
 assert.ok(!data.unverified.includes('followupLedger'));
 assert.ok(!data.unverified.includes('calendarEvents'));
});
test('Sheets専用fetchImplだけをSheetsクライアントへ渡す',async t=>{
 const home=temp(t),sheetsFetchImpl=async()=>new Response('{}',{status:200});let sheetsOptions;
 const data=await collectSendConsistency({...base,channel:'discord'}, {
  home,taskCsv:'',fetchImpl:async()=>{throw Error('Discord REST fetch must not reach GWS clients');},sheetsFetchImpl,
  fetchHistory:async()=>({target:'dm',messages:[]}),
  createSheetsClient:options=>{sheetsOptions=options;return {get:async()=>[]};},
  listCalendarEvents:async()=>[],directives:[],pcMap:{},
 });
 assert.equal(sheetsOptions.fetchImpl,sheetsFetchImpl);
 assert.ok(!data.unverified.includes('followupLedger'));
});
test('reply-queueの自分自身（row.id === input.draftId）はscheduledSendsに入れない', async t => {
  const home = temp(t);
  fs.mkdirSync(path.join(home, '.claude', 'reply-queue'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'reply-queue', 'queue.json'), JSON.stringify({ items: {
    'd1': { id: 'd1', to: base.to, subject: base.subject, state: 'approved', draft: { text: base.text } },
    'd2': { id: 'd2', to: 'other@example.com', subject: '別件', state: 'approved' },
  } }));
  const data = await collectSendConsistency(base, { home, taskCsv: '', gmailData: async () => ({ sentHistory: [], otherDrafts: [], threadMessages: [], failures: [] }), followupRows: async () => [], calendarEvents: async () => [], directives: [], pcMap: {}, fleetSnapshot: { labels: [], checkedAt: base.now, sentHistory: [], scheduledSends: [], otherDrafts: [] } });
  assert.equal(data.scheduledSends.some(r => r.draftId === 'd1'), false, '自分のdraftIdは除外');
  assert.ok(data.scheduledSends.some(r => r.draftId === 'd2'), '別の項目は含まれる');
});
test('schtasksとreply-queueの一時失敗をそれぞれ1回だけ再試行', async t => {
 const home=temp(t), calls={task:0,queue:0,wait:[]};
 const deps={
  home,
  platform:'win32',execFile:(_file,_args,options)=>{calls.task++;assert.equal(options.timeout,60000);if(calls.task===1)throw Error('busy');return '"task","node worker.mjs"\n';},
  readJsonFile:()=>{calls.queue++;if(calls.queue===1)throw new SyntaxError('writing');return {items:{}};},
  wait:async ms=>calls.wait.push(ms),
  gmailData:async()=>({sentHistory:[],otherDrafts:[],threadMessages:[],failures:[]}),followupRows:async()=>[],calendarEvents:async()=>[],directives:[],pcMap:{},fleetSnapshot:{labels:[],checkedAt:base.now,sentHistory:[],scheduledSends:[],otherDrafts:[]}
 };
 const data=await collectSendConsistency(base,deps);
 assert.equal(calls.task,2);assert.equal(calls.queue,2);assert.deepEqual(calls.wait,[500]);assert.ok(!data.unverified.includes('scheduledSends'));
});
test('Discordだけは未配備のfleet収集器をunsupportedとして明示し、壊れたスナップショットは停止',async t=>{
 const home=temp(t), common={home,env:{},taskCsv:'',fetchHistory:async()=>({target:'dm',messages:[]}),followupRows:async()=>[],calendarEvents:async()=>[],directives:[directive],pcMap:{'008':{}}};
 let data=await collectSendConsistency({...base,channel:'discord'},common);
 assert.ok(data.unsupported.includes('otherPcState'));assert.ok(!data.unverified.includes('otherPcState'));
 fs.mkdirSync(path.join(home,'.claude'),{recursive:true});fs.writeFileSync(path.join(home,'.claude','send-consistency-fleet.json'),'{broken');
 data=await collectSendConsistency({...base,channel:'discord'},common);
 assert.ok(data.unverified.includes('otherPcState'));
});
test('CLI 終了コード0/2/3とJSON',async t=>{
 const home=temp(t),file=path.join(home,'body.txt');fs.writeFileSync(file,base.text);
 for(const [patch,expected] of [[{},0],[{scheduledSends:[{draftId:'d1'}]},2],[{unverified:['sentHistory']},3]]){
  const lines=[];const code=await main(['--channel','gmail','--to',base.to,'--body-file',file,'--json'],{home,readRecentSent:async()=>[],collect:async()=>({...base,...patch}),stdout:s=>lines.push(s)});
  assert.equal(code,expected);assert.equal(JSON.parse(lines[0]).ok,expected===0);
 }
});
test('組織ドメインは表示名・大小文字・重複を正規化し、個人用・社内を除外', () => {
 const excluded = 'gmail.com googlemail.com yahoo.co.jp ymail.ne.jp icloud.com me.com outlook.com outlook.jp hotmail.com hotmail.co.jp live.jp live.com msn.com aol.com nifty.com docomo.ne.jp ezweb.ne.jp au.com softbank.ne.jp i.softbank.jp proton.me protonmail.com orgiast.jp';
 assert.deepEqual([...orgDomains(['営業 <a@Office.jp>, b@office.jp', 'person', ...excluded.split(' ').map(d => `a@${d}`)])], ['office.jp']);
});
test('宛名だけを除き、挨拶・本文を残す', () => {
 for (const line of ['いつもお世話になっております。', 'お世話になっております。', 'お世話になります。']) {
   assert.equal(stripSalutation(`営業部\r\n山本様\r\n\r\n${line}\r\n本文`), `${line}\n本文`);
 }
 assert.equal(stripSalutation('テスト株式会社\n営業部御中\n木下さん\n\n本文'), '本文');
 assert.equal(stripSalutation('株式会社テストからのご案内です。\n担当者様'), '株式会社テストからのご案内です。\n担当者様');
});
test('組織重複はToとCCの集合を比較し、同一宛先・別件・個人・期限外を除外', () => {
 const input = { ...base, to: 'a@alpha.jp', cc: ['b@corp.jp'], text: '山田様\n会場の空き状況を確認願います。' };
 const row = { id: 'm1', at: base.now, to: 'c@delta.jp', cc: 'd@corp.jp', subject: '別表記', text: '株式会社乙\nご担当者様\n会場の空き状況を確認願います。' };
 const run = (patch, field = 'sentHistory', mail = input) => checkSendConsistency({ ...mail, [field]: [{ ...row, ...patch }] });
 for (const [field, ms] of [['sentHistory', 14 * 86400000], ['recentSent', 600000]]) {
   const at = delta => new Date(Date.parse(base.now) - delta).toISOString();
   const result = run({ at: at(ms) }, field);
   assert.equal(result.ok, false);
   const finding = result.findings.find(f => f.code === 'DUP_SAME_ORG');
   assert.equal(finding.item, 1);
   assert.match(finding.message, /@corp\.jp/);
   for (const value of [at(ms), row.to, row.subject]) assert.ok(finding.where.includes(value));
   for (const delta of [ms + 1, -1]) assert.equal(run({ at: at(delta) }, field).ok, true);
 }
 assert.equal(run({ subject: 'Re: お見積り', text: '全く違う文面' }).ok, false);
 assert.equal(run({ subject: base.subject, cc: [], text: input.text }).ok, true);
 assert.equal(run({ text: '別会場の見積書を添付します。' }).ok, true);
 assert.equal(run({ to: 'b@corp.jp', cc: 'A@alpha.jp' }).ok, true);
 assert.equal(run({ to: input.to, cc: input.cc, subject: base.subject }).findings.some(f => f.code === 'DUP_SAME_ORG'), false);
 for (const domain of ['gmail.com', 'orgiast.jp']) {
   assert.equal(run({ to: `a@${domain}`, cc: [], subject: base.subject }, 'sentHistory', { ...input, to: `b@${domain}` }).ok, true);
 }
 assert.equal(checkSendConsistency({ ...input, sentHistory: [row], recentSent: [row] }).findings.filter(f => f.code === 'DUP_SAME_ORG').length, 1);
});
test('Gmail実収集器: DWDの3アカウント・ページ継続・スレッド・CCをモックAPIで照合',async t=>{
 const home=temp(t),accounts=[],queries=[];
 const msg=(id,from,to,subject)=>({id,threadId:'thread1',internalDate:String(Date.parse('2026-11-26T12:00:00+09:00')),payload:{headers:[{name:'From',value:from},{name:'To',value:to},{name:'Subject',value:subject},{name:'Cc',value:'past@example.com'}],body:{data:Buffer.from('本文').toString('base64url')}}});
 const fetchImpl=async(url,options)=>{
  const u=new URL(url);queries.push(u.searchParams.get('q') || '');assert.equal(options.method,undefined);
  let data;
  // アカウントごとに別の2通を、アドレス検索とドメイン検索の双方で返す。
  if(u.pathname.endsWith('/messages'))data={messages:[{id:`${accounts.length}-${u.searchParams.has('pageToken')?'m2':'m1'}`}],...(!u.searchParams.has('pageToken')?{nextPageToken:'page2'}:{})};
  else if(u.pathname.endsWith('/drafts'))data={drafts:[{id:'d2'}]};
  else if(u.pathname.includes('/messages/'))data=msg(u.pathname.split('/').at(-1),'self@example.com',base.to,base.subject);
  else if(u.pathname.includes('/drafts/'))data={message:msg('draftmsg','self@example.com',base.to,base.subject)};
  else if(u.pathname.includes('/threads/'))data={messages:[msg('inbound','山田 <customer@example.com>','seisaku-team@orgiast.jp','Re: お見積り')]};
  else assert.fail(url);
  return new Response(JSON.stringify(data),{status:200});
 };
 const data=await collectSendConsistency({...base,threadId:'thread1',subject:'ブース'}, {home,fetchImpl,getToken:async({user})=>{accounts.push(user);return 'mock-token';},isGmailUnavailable:()=>null,taskCsv:'',followupRows:async()=>[],calendarEvents:async()=>[],pcMap:{'008':{}},fleetSnapshot:{labels:['008'],checkedAt:base.now,sentHistory:[],scheduledSends:[],otherDrafts:[]}});
 assert.deepEqual(accounts,['seisaku-team@orgiast.jp','kim@orgiast.jp','cr@orgiast.jp']);assert.equal(data.sentHistory.length,6);assert.equal(data.otherDrafts.length,3);assert.equal(data.threadMessages.length,1);
 assert.ok(data.requiredCc.includes('satou@orgiast.jp'));assert.ok(data.requiredCc.includes('past@example.com'));assert.deepEqual(data.knownNames,['山田']);assert.deepEqual(data.unverified,[]);
 assert.ok(queries.some(q=>q.includes('in:sent')&&q.includes('newer_than:14d')&&q.includes(base.to)));
});
test('タスクCSVはUTF-8・UTF-16とWindowsの日本語出力を読む',()=>{
 const text='"再確認","node test.mjs"';
 assert.equal(decodeTaskOutput(Buffer.from(text)),text);
 assert.equal(decodeTaskOutput(Buffer.concat([Buffer.from([255,254]),Buffer.from(text,'utf16le')])),text);
 assert.equal(decodeTaskOutput(Buffer.from([0x93,0xfa,0x96,0x7b])),'日本');
});
test('台帳・カレンダーの取得中に届いた新着も最終読み戻しで止める',async t=>{
 const home=temp(t);
 const data=await collectSendConsistency({...base,text:'12/3 14:00'}, {home,taskCsv:'',gmailData:async()=>({sentHistory:[],otherDrafts:[],threadMessages:[],failures:[],refreshThread:async()=>[{side:'external',at:'2026-11-27T11:59:00+09:00',text:'12/4 15時でお願いします'}]}),followupRows:async()=>[],calendarEvents:async()=>[],pcMap:{},fleetSnapshot:{labels:[],checkedAt:base.now,sentHistory:[],scheduledSends:[],otherDrafts:[]}});
 const result=checkSendConsistency(data);assert.ok(result.findings.some(f=>f.code==='INBOUND_NEWER'));assert.ok(result.findings.some(f=>f.code==='INBOUND_CONFLICT'));
});
test('PowerShell 5の再確認ラッパーからclaudeの手順書まで読む',()=>{
 const result=scanScheduled(base,{home:os.tmpdir(),cwd:process.cwd(),taskCsv:'"タスク名","実行するタスク"\n"再確認","powershell.exe -File recheck.ps1"',readFile:file=>file.endsWith('recheck.ps1')?'claude -p "手順書.md"':'下書き d1 を送る'});
 assert.ok(result.rows.some(row=>row.where.endsWith('手順書.md')&&row.draftId==='d1'));assert.equal(result.failures.length,0);
});
test('discord: 自動の業務報告メッセージ（おはようございます。毎日の業務状況報告です。）はCONTRADICTS_PASTを出さない',()=>{
	 const result=checkSendConsistency({...base,channel:'discord',text:'ビッグパレットの見積りは15万円です',threadMessages:[{side:'self',text:'おはようございます。毎日の業務状況報告です。本日はビッグパレット打合せ、ネット確認、グレー案件フォロー'}]});
	 assert.equal(result.findings.some(f=>f.code==='CONTRADICTS_PAST'),false);
	 assert.equal(result.ok,true);
	});
test('chat: 同じ案件IDを含む過去メッセージで金額が食い違う場合は従来どおりCONTRADICTS_PASTを検出',()=>{
	 const result=checkSendConsistency({...base,channel:'discord',text:'270224BIGの予算は15万円です',threadMessages:[{side:'self',text:'270224BIGの予算は10万円です'}]});
	 assert.ok(result.findings.some(f=>f.code==='CONTRADICTS_PAST'));
	});
test('topicAnchors: 新カタカナストップワード（ビッグ・ホール・ネット・グレー）を除去',()=>{
	 const a=topicAnchors('ビッグパレット コンベンションホール グレー ネットの件');
	 assert.ok(!a.has('ビッグ'));assert.ok(!a.has('ホール'));assert.ok(!a.has('グレー'));assert.ok(!a.has('ネット'));
	 assert.ok(a.has('ビッグパレット'));assert.ok(a.has('コンベンションホール'));
	});
// ---------------------------------------------------------------------------
// dedupeKey 経路の回帰ガード 3本
// ---------------------------------------------------------------------------
test('dedupeKey無し: 本文が似ている送信済みで従来どおりDUP_ALREADY_SENT', () => {
  const text = '【求人情報のご案内】\n' +
    '求人：株式会社サンプル\n' +
    '公開URL：https://example.com/job/111\n' +
    'engageログインURL：https://engage.example.com\n' +
    'ログインID：sample@example.com\n' +
    '変更箇所：仕事内容の冒頭（1行目）に追記\n' +
    '完了の目安：本日中に対応をお願いします。\n' +
    'Botではなく金に直接ご連絡ください。';
  const sent = {
    to: 'customer@example.com',
    text: '【求人情報のご案内】\n' +
      '求人：株式会社サンプル\n' +
      '公開URL：https://example.com/job/111\n' +
      'engageログインURL：https://engage.example.com\n' +
      'ログインID：sample@example.com\n' +
      '変更箇所：仕事内容の冒頭（1行目）に追記\n' +
      '完了の目安：本日中に対応をお願いします。\n' +
      'Botではなく金に直接ご連絡ください。',
    at: '2026-11-26',
  };
  const result = checkSendConsistency({
    channel: 'discord',
    to: 'customer@example.com',
    subject: '',
    text,
    now: '2026-12-04T00:00:00+09:00',
    sentHistory: [sent],
  });
  assert.equal(result.findings.some(f => f.code === 'DUP_ALREADY_SENT'), true,
    'dedupeKey無しで似た本文ならDUP_ALREADY_SENTが出るべき');
});
test('dedupeKey別: 本文が0.8超類似でも誤判定しない', () => {
  // 2つの本文: 求人名と公開URLだけ違い、残りは完全に共通テンプレート
  const textA = '【求人情報のご案内】\n' +
    '求人：株式会社A\n' +
    '公開URL：https://example.com/job/1111111\n' +
    'engageログインURL：https://engage.example.com\n' +
    'ログインID：sample@example.com\n' +
    '変更箇所：仕事内容の冒頭（1行目）に追記\n' +
    '完了の目安：本日中に対応をお願いします。\n' +
    'Botではなく金に直接ご連絡ください。';
  const textB = '【求人情報のご案内】\n' +
    '求人：株式会社B\n' +
    '公開URL：https://example.com/job/2222222\n' +
    'engageログインURL：https://engage.example.com\n' +
    'ログインID：sample@example.com\n' +
    '変更箇所：仕事内容の冒頭（1行目）に追記\n' +
    '完了の目安：本日中に対応をお願いします。\n' +
    'Botではなく金に直接ご連絡ください。';
  // まず similariry が 0.8 以上かを確認（dedupeKey無し経路なら止まる証拠）
  const sentWithoutKey = {
    to: 'customer@example.com',
    text: textA,
    at: '2026-11-26',
  };
  const dupeResult = checkSendConsistency({
    channel: 'discord',
    to: 'customer@example.com',
    subject: '',
    text: textB,
    now: '2026-12-04T00:00:00+09:00',
    sentHistory: [sentWithoutKey],
  });
  assert.equal(dupeResult.findings.some(f => f.code === 'DUP_ALREADY_SENT'), true,
    'dedupeKey無しで似た本文ならDUP_ALREADY_SENTが出るべき（similarity担保の代用）');
  // 本題: dedupeKey が異なれば DUP_ALREADY_SENT が出ない
  const result = checkSendConsistency({
    channel: 'discord',
    to: 'customer@example.com',
    subject: '',
    dedupeKey: 'job-refresh:work_2222222:2026-11-30',
    text: textB,
    now: '2026-12-04T00:00:00+09:00',
    sentHistory: [{
      to: 'customer@example.com',
      dedupeKey: 'job-refresh:work_1111111:2026-11-29',
      text: textA,
      at: '2026-11-26',
    }],
  });
  assert.equal(result.findings.some(f => f.code === 'DUP_ALREADY_SENT'), false,
    'dedupeKeyが異なれば本文が似ていてもDUP_ALREADY_SENTは出ない');
  assert.equal(result.ok, true);
});
test('dedupeKey同一: 同キーならDUP_ALREADY_SENTが出る', () => {
  const result = checkSendConsistency({
    channel: 'discord',
    to: 'customer@example.com',
    subject: '',
    dedupeKey: 'job-refresh:work_1111111:2026-11-29',
    text: '重複確認用の本文',
    now: '2026-12-04T00:00:00+09:00',
    sentHistory: [{
      to: 'customer@example.com',
      dedupeKey: 'job-refresh:work_1111111:2026-11-29',
      text: '重複確認用の本文',
      at: '2026-11-26',
    }],
  });
  assert.equal(result.findings.some(f => f.code === 'DUP_ALREADY_SENT'), true,
    'dedupeKeyが同じならDUP_ALREADY_SENTが出るべき');
  assert.equal(result.ok, false);
});

test('宣言済みの意図的変更なら過去の自社送信との矛盾で止めない。宣言が無ければ従来どおり止める（2026-12-03 金さん判断）',()=>{
 const input={...base,channel:'beeper',text:'ネクステージ様の件、12/11は11:15ごろから参加します',threadMessages:[{side:'self',text:'ネクステージ様の12/11は10:00〜12:00です'}]};
 assert.ok(checkSendConsistency(input).findings.some(f=>f.code==='CONTRADICTS_PAST'));
 assert.equal(checkSendConsistency({...input,intendedChanges:['金さんの参加時刻が11:15ごろに確定']}).findings.some(f=>f.code==='CONTRADICTS_PAST'),false);
});
test('予約送信タスク一覧が時間切れなら警告に落とし、他の重複照合（同趣旨の送信済み）は止めたまま',()=>{
 const warn=checkSendConsistency({...base,degraded:['scheduledSends']});
 assert.equal(warn.ok,true);
 assert.ok(warn.findings.some(f=>f.code==='DEGRADED_scheduledSends'&&f.severity==='warning'));
 const dup=checkSendConsistency({...base,degraded:['scheduledSends'],sentHistory:[{draftId:'d1',at:'2026-11-27T11:55:00+09:00'}]});
 assert.equal(dup.ok,false);
});
test('委任されていないアカウントはunavailable（警告）になりok:trueを維持する',async t=>{
 const home=temp(t),common={home,taskCsv:'',gmailData:async()=>({sentHistory:[],otherDrafts:[],threadMessages:[],failures:[],unavailable:[{account:'kim@orgiast.jp',reason:'GWS proxy: kim is calendar-only'},{account:'cr@orgiast.jp',reason:'GWS proxy: unsupported subject'}]}),followupRows:async()=>[],calendarEvents:async()=>[],directives:[],pcMap:{},fleetSnapshot:{labels:[],checkedAt:base.now,sentHistory:[],scheduledSends:[],otherDrafts:[]}};
 const data=await collectSendConsistency(base,common);
 assert.ok(data.unavailable.some(u=>u.account==='kim@orgiast.jp'));
 assert.ok(data.unavailable.some(u=>u.account==='cr@orgiast.jp'));
 assert.equal(data.unverified.length,0);
 const result=checkSendConsistency(data);
 assert.equal(result.ok,true);
 assert.ok(result.findings.some(f=>f.code==='UNAVAILABLE_Gmail'));
 assert.ok(result.findings.some(f=>f.code.startsWith('UNAVAILABLE_')&&f.severity==='warning'));
});
test('読めるはずのアカウントが失敗したら従来どおりUNVERIFIED',async t=>{
 const home=temp(t),common={home,taskCsv:'',gmailData:async()=>{throw Error('Gmail HTTP 500');},followupRows:async()=>[],calendarEvents:async()=>[],directives:[],pcMap:{},fleetSnapshot:{labels:[],checkedAt:base.now,sentHistory:[],scheduledSends:[],otherDrafts:[]}};
 const data=await collectSendConsistency(base,common);
 assert.ok(data.unverified.includes('sentHistory'));
 const result=checkSendConsistency(data);
 assert.equal(result.ok,false);
 assert.ok(result.findings.some(f=>f.code==='UNVERIFIED_sentHistory'));
});
test('gmailでfleetファイルが無い場合はunavailableになりotherPcStateをblockしない',async t=>{
 const home=temp(t),common={home,env:{},taskCsv:'',gmailData:async()=>({sentHistory:[],otherDrafts:[],threadMessages:[],failures:[]}),followupRows:async()=>[],calendarEvents:async()=>[],directives:[],pcMap:{}};
 const data=await collectSendConsistency(base,common);
 assert.ok(data.unavailable.some(u=>u.field==='otherPcState'));
 assert.ok(!data.unverified.includes('otherPcState'));
 const result=checkSendConsistency(data);
 assert.equal(result.ok,true);
 assert.ok(result.findings.some(f=>f.code==='UNAVAILABLE_otherPcState'&&f.severity==='warning'));
});
test('fleetファイルが存在する場合は従来どおり鮮度・ラベルを照合する',async t=>{
 const home=temp(t);
 const data=await collectSendConsistency(base,{home,taskCsv:'',gmailData:async()=>({sentHistory:[],otherDrafts:[],threadMessages:[],failures:[]}),followupRows:async()=>[],calendarEvents:async()=>[],directives:[],pcMap:{'008':{}},fleetSnapshot:{labels:['008'],checkedAt:base.now,sentHistory:[],scheduledSends:[],otherDrafts:[]}});
 assert.ok(!data.unavailable.some(u=>u.field==='otherPcState'));
 assert.ok(!data.unverified.includes('otherPcState'));
});
test('同じdraftIdの既送信は従来どおりblockされる（二重送信防止を弱めない）',()=>{
 const result=checkSendConsistency({...base,sentHistory:[{draftId:'d1',at:'2026-11-27T11:55:00+09:00'}]});
 assert.equal(result.ok,false);
 assert.ok(result.findings.some(f=>f.code==='DUP_ALREADY_SENT'));
});
test('isGmailUnavailable はこのPCの委任状況を反映する',()=>{
 const kim=isGmailUnavailable('kim@orgiast.jp');
 const cr=isGmailUnavailable('cr@orgiast.jp');
 const st=isGmailUnavailable('seisaku-team@orgiast.jp');
 // このPC（018）はDELLではないのでkim@とcr@はGmailを読めないはず
 assert.ok(kim===null || kim.reason.includes('calendar-only'));
 assert.ok(cr===null || cr.reason.includes('unsupported'));
 assert.equal(st,null);
});

test('指示書の宛先だけでは予約としない。送信コマンドは同一ファイルに必要',()=>{
 const scan = (order, summary, command='node order-poll.mjs order-014.md') => {
   const scheduledSends = scanScheduled(base,{taskCsv:command,home:os.tmpdir(),readFile:f=>f.endsWith('order-014.md')?order:summary}).rows;
   return checkSendConsistency({...base,scheduledSends}).findings.some(f=>f.code==='DUP_SCHEDULED');
 };
 assert.equal(scan(base.to+' summary-014.md',base.to),false);
 assert.equal(scan('gmail-draft.mjs --send other summary-014.md',base.to),false);
 assert.equal(scan('summary-014.md','gmail-draft.mjs --send d1'),true);
 assert.equal(scan('summary-014.md','gmail-draft.mjs --send other\n'+base.to),true);
 assert.equal(scan('','','node job.mjs '+base.to),true);
});
function gateMocks(t) {
 return { home:temp(t), env:{}, taskCsv:'', gmailData:async()=>({sentHistory:[],otherDrafts:[],threadMessages:[],failures:[]}),
   followupRows:async()=>[],calendarEvents:async()=>[],directives:[], pcMap:{'014':{}},
   fleetSnapshot:{labels:['014'],checkedAt:base.now,sentHistory:[],scheduledSends:[],otherDrafts:[]} };
}
test('schtasks ENOENT は再試行せず警告、予約台帳の失敗は停止',async t=>{
 let calls=0;
 const deps={...gateMocks(t),taskCsv:undefined,platform:'win32',execFile:()=>{calls++;throw Object.assign(Error(),{code:'ENOENT'});}};
 const result=checkSendConsistency(await collectSendConsistency(base,deps));
 assert.equal(calls,1);
 assert.equal(result.ok,true);
 assert.ok(result.findings.some(f=>f.code==='UNSUPPORTED_scheduledSends' && f.severity==='warning'));
 const failed=await collectSendConsistency(base,{...deps,platform:'linux',readJsonFile:()=>{throw Error('bad queue');}});
 assert.equal(calls,1);
 assert.ok(checkSendConsistency(failed).findings.some(f=>f.code==='UNVERIFIED_scheduledSends'));
});
test('欠落・古いPCは警告、30分以内の収集済みPCは重複を止める',async t=>{
 const deps=gateMocks(t);
 Object.assign(deps.fleetSnapshot,{missing:['008'],stale:['009'],checkedAt:new Date(Date.parse(base.now)-1800000).toISOString()});
 const result=checkSendConsistency(await collectSendConsistency(base,deps));
 assert.equal(result.ok,true);
 assert.ok(result.findings.some(f=>f.code==='UNAVAILABLE_otherPcState' && f.severity==='warning' && /008.*009/.test(f.actual)));
 deps.fleetSnapshot.scheduledSends.push({draftId:'d1'});
 assert.ok(checkSendConsistency(await collectSendConsistency(base,deps)).findings.some(f=>f.code==='DUP_SCHEDULED'));
 deps.fleetSnapshot.checkedAt=new Date(Date.parse(base.now)-1800001).toISOString();
 const old=checkSendConsistency(await collectSendConsistency(base,deps));
 assert.equal(old.ok,true);
 assert.ok(old.findings.some(f=>f.actual.includes('30分')));
});
test('自動collectは1回、失敗時も送信済みの照合を継続',async t=>{
 const deps=gateMocks(t);
 const file=path.join(deps.home,'.claude','send-consistency-fleet.json');
 fs.mkdirSync(path.dirname(file),{recursive:true});
 fs.writeFileSync(file,JSON.stringify({...deps.fleetSnapshot,sentHistory:[{draftId:'d1',at:base.now}]}));
 let count=0;
 const data=await collectSendConsistency(base,{...deps,fleetSnapshot:undefined,collectFleet:()=>{count++;throw Error('offline');}});
 assert.equal(count,1);
 const codes=checkSendConsistency(data).findings.map(f=>f.code);
 assert.ok(codes.includes('UNAVAILABLE_otherPcState') && codes.includes('DUP_ALREADY_SENT'));
});
test('送信記録の読み戻し後にpublishし、失敗はstdoutに1行のみ警告',async t=>{
 const home=temp(t),out=[];
 let stored;
 const result=await afterSendCleanup({...base,channel:'discord',sentMessageId:'m2'},{home,stdout:s=>out.push(s),publishFleet:()=>{
   stored=readSentRegistry(home);throw Error('offline\nshare');
 }});
 assert.equal(stored[0].messageId,'m2');
 assert.equal(result.ok,true);
 assert.equal(out.length,2);
 assert.match(out[0],/^警告: .*offline share$/);
});
test('自動収集は自席の古い予約を復活させず、他席の同じ予約を検出する',async t=>{
 const {publish,writeJson}=await import('./send-consistency-fleet.mjs');
 const deps={...gateMocks(t),env:{ORGIAST_PC:'014'},fleetSnapshot:undefined,pcMap:{'014':{},'008':{}}};
 const queue={items:{d1:{id:'d1',to:base.to,subject:base.subject,state:'queued'}}};
 writeJson(path.join(deps.home,'.claude','reply-queue','queue.json'),queue);
 publish({...deps,now:base.now});
 const local=checkSendConsistency(await collectSendConsistency(base,deps));
 assert.equal(local.ok,true);
 assert.ok(local.findings.some(f=>f.code==='UNAVAILABLE_otherPcState' && f.actual.includes('008')));
 publish({...deps,env:{ORGIAST_PC:'008'},now:base.now});
 const remote=checkSendConsistency(await collectSendConsistency(base,deps));
 assert.deepEqual(remote.findings.map(f=>f.code),['DUP_SCHEDULED']);
});

test('DATE_PAST は文ごとに期日と出来事の日付を区別する', () => {
  const past = text => checkSendConsistency({ ...base, now: '2026-12-24T10:00:00+09:00', text })
    .findings.filter(f => f.code === 'DATE_PAST').map(f => f.actual);
  assert.deepEqual(past('10/16入社の3名分の届出は、本来の期限を過ぎています。Aさんの分は1/10（日）が期限の目安なので、早めに進めていただけますか？'), []);
  assert.deepEqual(past('通知書（10/20付）はこちらにあるので、必要でしたらお渡しします。支払いが必要になる場合は、払う前に金額と期限を知らせていただけますか？'), []);
  assert.deepEqual(past('12/20までにご返信ください。'), ['12/20']);
  assert.deepEqual(past('候補日は12/10（木）と12/26（土）です。'), ['12/10（木）']);
  assert.deepEqual(past('締切は12/1です。'), ['12/1']);
  for (const suffix of ['入社','付','発行','取得','受領','時点','現在','以降','から','に送りました']) {
    assert.deepEqual(past(`12/1${suffix}、締切は12/1です。`), ['12/1']);
  }
  assert.deepEqual(past('12/1が期限を過ぎた件です！12/2ですか？締切は12/3です。'), ['12/3']);
});

test('完了時刻は項目7で停止し、AI宛てと発送の証跡だけなら警告', () => {
  const input = { text: '振込が完了しました。', now: base.now, threadMessages: [{ at: base.draftReadAt, text: '振込はまだですか？' }] };
  const result = checkSendConsistency(input);
  assert.equal(result.ok, false);
  assert.equal(result.findings[0].item, 7);
  assert.equal(result.findings[0].code, 'COMPLETION_TIME_MISSING');
  for (const r of [checkSendConsistency(input, { aiBodyHash: 'fixture' }), checkSendConsistency({ text: '発送しました。控えを添付します。' })]) {
    assert.equal(r.ok, true);
    assert.equal(r.findings[0].severity, 'warning');
  }
  assert.equal(checkSendConsistency({ ...input, text: '9時に振込が完了しました。' }).ok, true);
});
