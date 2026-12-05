import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { classifyEstimate, businessElapsed, handledEstimate, withEstimateSites } from './lib/estimate-sites.mjs';
import { checkProgressHandoff, evaluateProgressHandoff } from './progress-handoff-check.mjs';
import { planPaceResume } from './lib/pace-resume.mjs';
import { patrolEstimates } from './estimate-site-patrol.mjs';
import { extractAimitsu } from './satou-secretary-daily.mjs';
import { analyzeThread } from './external-waiting.mjs';
import { preprocessMails } from './mail-task-digest.mjs';

const mail = { id: '1a11f385c1679f55', threadId: '1a11dcf5d1dc41fe', internalDate: '1791525147000',
  from: 'PRONIアイミツ事務局 <info@imitsu.jp>', to: 'eigyou@orgiast.jp', labels: ['CATEGORY_UPDATES', 'UNREAD'],
  subject: '【PRONIアイミツ】下関市　東京事務所様からのメッセージをご確認ください',
  body: '送信者：下関市　東京事務所 様（お問い合わせNo. 42861524 ）\nhttps://imitsu.jp/mypage/supplier/competitions/15215867#2016180\n■メッセージ内容\n樽酒オリジナルラベル追加。登壇者謝礼1人25万円、全体200万円。新しく見積もりをいただければ予算化の協議に入れます。\n現在、未開封のメッセージは1件です。' };
test('01: 10/9 アイミツ・グループ宛・更新・未読・全文を拾う', () => {
  assert.equal(classifyEstimate(mail).caseNo, '42861524');
  assert.equal(extractAimitsu([mail])[0].unanswered, true);
  assert.equal(preprocessMails([mail]).length, 1);
  const payload = { headers: Object.entries({ From: mail.from, To: mail.to, Subject: mail.subject, 'List-Unsubscribe': '<mailto:googlegroups-manage@googlegroups.com>' }).map(([name,value])=>({name,value})), mimeType:'text/plain', body:{data:Buffer.from(mail.body).toString('base64url')} };
  assert.ok(analyzeThread({id:mail.threadId,messages:[{id:mail.id,internalDate:mail.internalDate,labelIds:mail.labels,payload}]},{mailbox:'seisaku-team@orgiast.jp'}));
});
test('02: ミツモアのメッセージ通知も拾う', () => assert.equal(classifyEstimate({...mail,from:'noreply@meetsmore.com',subject:'メッセージが届きました',labels:['CATEGORY_PROMOTIONS']}).site,'ミツモア'));
test('03: 見積サイトの宣伝を依頼扱いしない', () => assert.equal(classifyEstimate({...mail,subject:'キャンペーン・見積もり依頼を増やすセミナー',body:'集客ノウハウのご紹介。配信停止はこちら。'}),null));
test('04: ご紹介案件の進捗報告のお願いを拾う', () => assert.equal(classifyEstimate({...mail,subject:'ご紹介案件の進捗報告のお願い',body:'進捗を報告してください'}).kind,'progress'));
test('05: 403・15時再開だけの報告を差し戻す', () => assert.equal(checkProgressHandoff({reportText:'データ修正の起動が403で失敗。15時に再開',finalText:'15時に再開します'}).decision,'block'));
const notice = 'データ修正の起動が403で失敗。権限が原因。15時に再開。それまで保存済みログと別PCの認証状態を調査する。';
test('06: inboxの実記録と最終メッセージの両方がある報告は通る', () => assert.equal(checkProgressHandoff({reportText:notice,finalText:notice+' kim-inbox: ki-test-123',inboxRecords:[{id:'ki-test-123',text:notice}]}).decision,'pass'));
test('07: 佐藤・白川への継続連絡を未送信で終えない', () => assert.equal(checkProgressHandoff({finalText:'佐藤さん・白川さんへ別PCで続けてと送る予定。未送信。',internalActions:[{internal:true,channelAvailable:true,status:'draft'}]}).decision,'block'));
test('08: 社内連絡の送信・読み戻し証拠がある報告は通る', () => assert.equal(checkProgressHandoff({reportText:'佐藤さんへの社内連絡は下書き。',finalText:'社内連絡は送信して読み戻した。',internalActions:[{internal:true,channelAvailable:true,status:'sent',readback:{messageId:'m123',chatId:'c123'}}]}).decision,'pass'));
test('09: PC委譲可能なのに次の見回りまで待つ計画は差し戻す', () => assert.equal(checkProgressHandoff({finalText:'PC委譲可能な作業を次の見回りまで待つ。'}).decision,'block'));
test('10: リセットが次の見回りより早ければ前倒しする', () => {
  const p=planPaceResume({now:Date.parse('2026-12-02T05:00Z'),resetAt:'2026-12-02T06:00Z',nextPatrolAt:'2026-12-02T07:00Z'});
  assert.equal(p.resumeAt,'2026-12-02T06:00:00.000Z');
  assert.equal(checkProgressHandoff({pacePlan:{...p,resetAt:'2026-12-02T06:00Z'}}).decision,'pass');
});
test('mutation: 通過した報告から実inbox記録を抜いた写しは弾く', () => assert.equal(checkProgressHandoff({reportText:notice,finalText:notice+' ki-test-123',inboxRecords:[]}).decision,'block'));
test('明示の社内送信禁止は常設許可に優先する', () => assert.equal(checkProgressHandoff({finalText:'佐藤さん・白川さんへの社内連絡は未送信。本文案をREPORTに記載。',userText:'社内への送信もしない'}).decision,'pass'));
test('違うアカウントの利用可能な担当PCは即時委譲、同じ枠は解除しない', () => {
  const x={now:Date.parse('2026-12-02T05:00Z'),account:'a',targetAccount:'b',targetEligible:true,delegationAvailable:true,resetAt:'2026-12-02T06:00Z'};
  assert.equal(planPaceResume(x).action,'delegate-now');
  assert.equal(planPaceResume({...x,targetAccount:'a'}).action,'recheck');
});
test('週末を含め4営業時間を計算し、古い対応記録は新着を隠さない', () => {
  assert.equal(businessElapsed(Date.parse('2026-11-27T08:00Z'),Date.parse('2026-11-30T03:00Z')),4*3600_000);
  const item=classifyEstimate(mail);
  assert.equal(handledEstimate(item,[{id:item.id,status:'handled',at:'2026-10-08',evidence:'portal-readback'}]),false);
});
test('共通クエリはカテゴリ制限の外に送信元の検索を持つ', () => assert.match(withEstimateSites('-category:updates'),/\{\(-category:updates\) \(newer_than:180d \{from:imitsu.jp/));
test('patrol: ページ継続・4時間・重複防止・dry-run無送信', async () => {
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'estimate-test-')),calls=[];
  const search=async ({pageToken})=>({messages:[mail],nextPageToken:pageToken?null:'next'});
  const inbox=async (...args)=>{calls.push(args);return{id:'ki-test'};};
  const opts={home,now:Date.parse('2026-10-12T08:00Z'),mailboxes:['seisaku-team@orgiast.jp'],search,inbox};
  assert.equal((await patrolEstimates({...opts,dryRun:true})).overdue.length,1);assert.equal(calls.length,0);
  await patrolEstimates(opts);await patrolEstimates(opts);assert.equal(calls.length,1);
  assert.deepEqual(calls[0][2],{drain:false,localOnly:true});
  const bad=await patrolEstimates({...opts,search:async()=>{throw Error('403');}});
  assert.equal(bad.sources['seisaku-team@orgiast.jp'].ok,false);assert.equal(bad.overdue.length,1);
});
test('patrol: inboxロック失敗後は残りの通知を延期して状態を保存する', async () => {
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'estimate-inbox-busy-')),dir=path.join(home,'.claude','estimate-site-patrol');fs.mkdirSync(dir,{recursive:true});
  const base={site:'PRONIアイミツ',kind:'progress',status:'対応記録未確認',receivedAt:Date.parse('2026-10-09T08:00Z'),mailbox:'seisaku-team@orgiast.jp'};
  fs.writeFileSync(path.join(dir,'state.json'),JSON.stringify({items:{a:{...base,id:'a',messageId:'m1',threadId:'t1'},b:{...base,id:'b',messageId:'m2',threadId:'t2'}},cursors:{}}));
  let calls=0;
  const result=await patrolEstimates({home,now:Date.parse('2026-10-12T08:00Z'),mailboxes:[],inbox:async()=>{calls++;throw new Error('kim-inbox: 台帳が使用中です');}});
  assert.equal(result.inboxError,'kim-inbox: 台帳が使用中です');assert.equal(result.inboxDeferred,2);assert.equal(result.overdue.length,2);assert.equal(calls,1);
  const saved=JSON.parse(fs.readFileSync(path.join(dir,'state.json'),'utf8'));
  assert.equal(saved.items.a.notifiedMessageId,undefined);assert.equal(saved.items.b.notifiedMessageId,undefined);
});
test('Stop実入口: STATUS書込みにしかない停止も検査対象', () => {
  const transcriptRaw=JSON.stringify({type:'assistant',message:{content:[{type:'tool_use',name:'Write',input:{file_path:'STATUS.md',content:'403で停止した。15時に再開'}}]}});
  assert.equal(evaluateProgressHandoff({transcriptRaw,assistantText:'調査を続けます。'},{home:os.tmpdir()}).decision,'block');
});
test('自然文のリセット14:42→15時再開をStopでも差し戻す', () => {
  assert.equal(evaluateProgressHandoff({ assistantText:'使用量が戻る14:42のあと、次の15時の見回りで再開します。' }).decision,'block');
});
test('通知済みと書くだけ・原因と代替経路のない通知は通らない', () => {
  assert.equal(checkProgressHandoff({finalText:'403で停止した。15時再開 ki-test',inboxRecords:[{id:'ki-test',text:'403で停止した。15時再開'}]}).decision,'block');
});
test('送信障害は実エラーと再開条件を必要とする', () => {
  assert.equal(checkProgressHandoff({finalText:'佐藤さんへの社内連絡は未送信。',internalActions:[{internal:true,channelAvailable:true,status:'blocked',error:'HTTP 503',retryAt:'2026-12-02T06:00Z',attemptEvidence:'log:attempt-1'}]}).decision,'pass');
});

test('宣伝本文の見積依頼という語と運営告知は依頼にしない', () => {
  assert.equal(classifyEstimate({...mail,from:'newsletter@ienakama.com',subject:'見積書で見る項目',body:'無料の見積もり依頼はこちら'}),null);
  assert.equal(classifyEstimate({...mail,from:'no-reply@meetsmore.com',subject:'運営からのお知らせ: 利用規約改定'}),null);
});

test('Stopは実際の読み戻しtool_resultがある送信完了を認める', () => {
  const transcriptRaw=[{type:'assistant',message:{content:[{type:'tool_use',id:'w1',name:'Write',input:{file_path:'STATUS.md',content:'佐藤さんへの社内連絡は下書き。'}},{type:'tool_use',id:'r1',name:'listMessages',input:{chatId:'c123'}}]}},{type:'user',message:{content:[{type:'tool_result',tool_use_id:'r1',content:JSON.stringify({items:[{id:'m123',isSender:true}]})}]}}].map(JSON.stringify).join('\n');
  assert.equal(evaluateProgressHandoff({transcriptRaw,assistantText:'佐藤さんへ送信済み。読み戻し m123'}).decision,'pass');
});

test('2人への未送信を1件の読み戻しだけで完了にしない', () => {
  assert.equal(checkProgressHandoff({reportText:'佐藤さん・白川さんへの社内連絡は下書き。',finalText:'佐藤さんへ送信した。',internalActions:[{status:'sent',readback:{messageId:'m1',chatId:'c1'}}]}).decision,'block');
});

test('共通ゲートのPreToolUse入口では読み取りを止めない', () => {
  const r=spawnSync(process.execPath,[new URL('./progress-handoff-check.mjs',import.meta.url).pathname.replace(/^\/(\w:)/,'$1')],{input:JSON.stringify({hook_event_name:'PreToolUse',tool_name:'Bash',tool_input:{command:'git status'}}),encoding:'utf8',timeout:10000});
  assert.equal(r.status,0,r.stderr);assert.doesNotMatch(r.stdout,/block|deny/);
});

test('過去通知のページ継続中でも新着ページを先に読む', async () => {
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'estimate-backfill-')),dir=path.join(home,'.claude','estimate-site-patrol');fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,'state.json'),JSON.stringify({items:{},cursors:{box:'older-page'}}));
  const tokens=[];const r=await patrolEstimates({home,dryRun:true,mailboxes:['box'],search:async ({pageToken})=>{tokens.push(pageToken);return{messages:pageToken?[]:[mail],nextPageToken:null};}});
  assert.deepEqual(tokens,[undefined,'older-page']);assert.equal(Object.keys(r.items).length,1);
  fs.writeFileSync(path.join(dir,'state.json'),'{broken');
  await assert.rejects(patrolEstimates({home,dryRun:true,mailboxes:[]}),SyntaxError);
});
