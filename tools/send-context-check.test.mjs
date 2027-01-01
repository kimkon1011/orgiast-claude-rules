import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validApprovalMarker } from './lib/send-approval.mjs';
import { assertContextApproved, textHash, writeContextMarker } from './lib/send-context.mjs';
import { classifyMessage, fetchHistory, labelHistory, loadInternalSenders, main as realMain, matchBeeperInternalChat, parseKimApprovedNote, resolveKimApprovedRecipient, runLlm } from './send-context-check.mjs';
const main = (argv, deps = {}) => realMain(argv, { preSendCheck: async () => ({ ok: true, findings: [] }), ...deps });
process.env.ORGIAST_INTERNAL_PEOPLE_FILE = path.join(os.tmpdir(), 'no-context-snapshot-' + process.pid, 'missing.json');

const tmp = t => { const p=fs.mkdtempSync(path.join(os.tmpdir(),'send-context-')); t.after(()=>fs.rmSync(p,{recursive:true,force:true})); return p; };
test('写しのメールはGmailだけで許可し、別人・混在宛先・チャットには適用しない', async t => {
  const dir = tmp(t);
  const original = process.env.ORGIAST_INTERNAL_PEOPLE_FILE;
  t.after(() => { process.env.ORGIAST_INTERNAL_PEOPLE_FILE = original; });
  const file = path.join(dir, 'snapshot.json');
  process.env.ORGIAST_INTERNAL_PEOPLE_FILE = file;
  const email = 'assistant1@example.net';
  fs.writeFileSync(file, JSON.stringify({ version: 1, listUpdatedAt: new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10), emails: [email] }));
  const config = path.join(dir, 'config.json');
  fs.writeFileSync(config, JSON.stringify({ emailAddresses: ['fixed@example.net'],
    beeperInternalChats: [{ chatId: 'fixture-chat', email: 'fixed@example.net' }, { chatId: 'other-chat', email }] }));
  const opts = { internalSenders: loadInternalSenders(config), getBeeperChat: async () => null };
  const allowed = async (channel, target) => (await resolveKimApprovedRecipient(channel, target, opts)).allowed;
  assert.equal(await allowed('gmail', 'Fixture <ASSISTANT1@example.net>'), true);
  assert.equal(await allowed('gmail', 'Fixture <assistant2@example.net>'), false);
  assert.equal(await allowed('gmail', email + ', customer@example.net'), false);
  for (const channel of ['line', 'beeper']) {
    assert.equal(await allowed(channel, 'fixture-chat'), true);
    assert.equal(await allowed(channel, 'other-chat'), false);
    assert.equal(await allowed(channel, email), false);
    assert.equal(await allowed(channel, 'fixed@example.net'), true);
  }
});

test('LINE履歴は実テーブルの列名を使って整形する', async t => {
  const home=tmp(t); fs.mkdirSync(path.join(home,'.claude')); fs.writeFileSync(path.join(home,'.claude','line-send.env'),'LINE_CHANNEL_ACCESS_TOKEN=test\nSUPABASE_URL=https://example.supabase.co\nSUPABASE_SERVICE_ROLE_KEY=test\n');
  let requested='';
  const result=await fetchHistory('line','C10930732da844f79c6032a40705a4d73',{home,fetchImpl:async url=>{ requested=String(url); return new Response(JSON.stringify([{id:1,external_message_id:'line-1',created_at:new Date().toISOString(),sender_display_name:'山之内さん',body:'確認しました',direction:'inbound'}]),{status:200}); }});
  assert.match(requested,/select=\*/);
  assert.deepEqual(result.messages.map(({id,side,party,sender,text})=>({id,side,party,sender,text})),[{id:'line-1',side:'inbound',party:'external',sender:'山之内さん',text:'確認しました'}]);
});
test('LINEのinboundでも明示設定した社員表示名は自社として分類する', () => {
  const config=loadInternalSenders();
  const messages=[
    classifyMessage({side:'inbound',sender:'きむこん☺',text:'LED仕込みを1.5万円で可能でしょうか？'},'line',config),
    classifyMessage({side:'inbound',sender:'うっちー@モデル',text:'別件には回答します'},'line',config),
  ];
  assert.deepEqual(messages.map(x=>x.party),['internal','external']);
  assert.match(labelHistory(messages)[0],/\[自社\].*LED仕込み/);
  assert.match(labelHistory(messages)[1],/\[相手\].*別件/);
});
test('自社の質問と相手未回答の実データ形をLLMへ正しいラベルで渡す', () => {
  let prompt='';
  const verdict=runLlm([
    {party:'internal',sender:'きむこん☺',text:'LED仕込みを1.5万円で可能でしょうか？'},
    {party:'external',sender:'うっちー@モデル',text:'（この質問への回答はまだない）'},
  ],'ご確認をお願いいたします。',{spawn:(_exe,args)=>{prompt=fs.readFileSync(args[args.indexOf('--prompt-file')+1],'utf8');return {status:0,stdout:'{"verdict":"OK","reason":"自社質問を相手要望としていない","warnings":[]}',stderr:''};}});
  assert.match(prompt,/\[自社\] きむこん☺: LED仕込み/);
  assert.match(prompt,/\[相手\] うっちー@モデル/);
  assert.match(prompt,/\[自社\]の質問を相手の要望と解釈しない/);
  assert.equal(verdict.ok,true);
  assert.match(verdict.reason,/自社質問を相手要望としていない/);
});
test('通常・定期報告のLLMプロンプトは固定指示を先頭・送信予定日時を末尾に置く（prefix cache）', () => {
  for (const periodicReport of [false, { recipient: '佐藤優奈' }]) {
    let prompt='';
    runLlm([], '送信本文', {
      now: new Date('2026-11-19T05:20:00.000Z'),
      periodicReport,
      spawn: (_exe,args) => { prompt=fs.readFileSync(args[args.indexOf('--prompt-file')+1],'utf8'); return {status:0,stdout:'{"verdict":"OK","reason":"整合","warnings":[]}',stderr:''}; },
    });
    assert.match(prompt, /^次の宛先履歴と送信予定本文を検査し/);
    assert.doesNotMatch(prompt, /^送信予定日時/);
    assert.match(prompt, /\n送信予定日時（日本時間）: 2026-11-19（木）14:20$/);
    assert.ok(prompt.indexOf('次の宛先履歴') < prompt.indexOf('送信予定日時（日本時間）'));
    assert.match(prompt, /履歴の最終日時と送信予定日時の間に起きた出来事.*履歴に記録がないことだけを理由に NG にしない/);
  }
});
test('定期報告モードは同じ未対応項目の再掲をNGにせず、質問と食い違いだけNGにする（2026-11-13の再現）', () => {
  let prompt='';
  const repeated='PRONIアイミツ事務局への返信が24時間以上未対応';
  runLlm([
    {party:'internal',sender:'佐藤優奈',at:'2026-11-10T21:31:30.420Z',text:`【業務報告】■問題点\n・${repeated}`},
    {party:'internal',sender:'佐藤優奈',at:'2026-11-11T21:31:49.700Z',text:`【業務報告】■問題点\n・${repeated}`},
  ],`【業務報告】■問題点\n・${repeated}`,{spawn:(_exe,args)=>{prompt ||= fs.readFileSync(args[args.indexOf('--prompt-file')+1],'utf8');return {status:0,stdout:'{"verdict":"OK","reason":"定期報告では未対応項目の再掲は許容","warnings":[]}',stderr:''};},periodicReport:{recipient:'佐藤優奈',kind:'毎日の状況報告',sourceEvidence:'[2026-11-11] PRONI: 未返信'}});
  assert.match(prompt,/佐藤優奈さん（宛先本人）あての毎日の状況報告/);
  assert.match(prompt,/「同じ未対応の項目を、前日以前の報告でも書いている」ことはNGにしない/);
  assert.match(prompt,/①報告の中で宛先本人に質問している/);
  assert.match(prompt,/②日付・金額・人名が下記のメール原本証拠と実際に食い違っている/);
  assert.match(prompt,/メール原本証拠:\n\[2026-11-11\] PRONI: 未返信/);
  assert.match(prompt,/Discord履歴に根拠となるメールが載っていないこと.*NGにしてはならない/);
  assert.match(prompt,/メール原本証拠はDiscord履歴より優先/);
  assert.match(prompt,/warningsだけに記載してOKにしてはならない/);
  assert.doesNotMatch(prompt,/③\[自社\]が既に聞いた質問を重ねて聞いていないか/);
});
test('定期報告モードなし（社外・他人宛て）は従来の5項目NG判定のまま', () => {
  let prompt='';
  runLlm([{party:'external',text:'確認しました'}],'返信本文',{spawn:(_exe,args)=>{prompt=fs.readFileSync(args[args.indexOf('--prompt-file')+1],'utf8');return {status:0,stdout:'{"verdict":"OK","reason":"整合","warnings":[]}',stderr:''};}});
  assert.match(prompt,/①回答済み質問の聞き直し/);
  assert.match(prompt,/③\[自社\]が既に聞いた質問を重ねて聞いていないか/);
  assert.match(prompt,/⑤自社既送信との重複・矛盾/);
  assert.doesNotMatch(prompt,/定期報告では次で判定する/);
});

test('定期報告の再掲許容とは独立に原本の事実を照合し、不一致を止める',()=>{
  for(const kind of ['日付','金額','人名']){
    const prompts=[];
    const verdict=runLlm([],'報告本文',{periodicReport:{recipient:'佐藤優奈',sourceEvidence:'メール原本'},spawn:(_exe,args)=>{
      prompts.push(fs.readFileSync(args[args.indexOf('--prompt-file')+1],'utf8'));
      return{status:0,stdout:JSON.stringify({verdict:prompts.length===1?'OK':'NG',reason:`${kind}の不一致`,warnings:[]})};
    }});
    assert.equal(verdict.ok,false);assert.equal(prompts.length,2);
    assert.match(prompts[1],/発信者・担当者・連絡者の人名が別人に置き換わっていたら必ずNG/);
    assert.doesNotMatch(prompts[1],/前日以前の報告/);
  }
});
test('LINE履歴取得エラーはレスポンス本文を含む', async t => {
  const home=tmp(t); fs.mkdirSync(path.join(home,'.claude')); fs.writeFileSync(path.join(home,'.claude','line-send.env'),'LINE_CHANNEL_ACCESS_TOKEN=test\nSUPABASE_URL=https://example.supabase.co\nSUPABASE_SERVICE_ROLE_KEY=test\n');
  await assert.rejects(()=>fetchHistory('line','C10930732da844f79c6032a40705a4d73',{home,fetchImpl:async()=>new Response('{"message":"missing column"}',{status:400})}),/HTTP 400: .*missing column/);
});
test('DiscordユーザーIDは404時にDMチャンネルを作って履歴を読む', async t => {
  const home=tmp(t); fs.mkdirSync(path.join(home,'.claude')); fs.writeFileSync(path.join(home,'.claude','orgiast-discord-bot-token.txt'),'token');
  const timestamp = new Date(Date.now() - 86400000).toISOString();
  const calls=[];
  const result=await fetchHistory('discord','1423319951980232744',{home,fetchImpl:async (url,init={})=>{
    calls.push({url:String(url),init});
    if(calls.length===1) return new Response('not found',{status:404});
    if(calls.length===2) return Response.json({id:'dm-1'});
    return Response.json([{id:'m1',timestamp,author:{bot:false,username:'satou'},content:'了解です'}]);
  }});
  assert.equal(result.target,'dm-1');
  assert.equal(JSON.parse(calls[1].init.body).recipient_id,'1423319951980232744');
  assert.equal(result.messages[0].text,'了解です');
});
test('LLM判定はWindowsの引数長制限を避けてprompt-fileを使う', () => {
  let prompt='';
  const result=runLlm([{text:'長文'.repeat(20000)}],'テスト本文',{spawn:(_exe,args)=>{ const i=args.indexOf('--prompt-file'); assert.ok(i>=0); prompt=fs.readFileSync(args[i+1],'utf8'); return {status:0,stdout:'{"verdict":"OK","reason":"整合","warnings":[]}',stderr:''}; }});
  assert.match(prompt,/長文長文/); assert.equal(result.ok,true);
});
test('Discord名前解決はDMを開いて履歴だけを読み、メッセージはPOSTしない', async t => {
  const home=tmp(t); fs.mkdirSync(path.join(home,'.claude')); fs.writeFileSync(path.join(home,'.claude','orgiast-discord-bot-token.txt'),'token');
  const calls=[];
  const result=await fetchHistory('discord','佐藤優奈',{home,fetchImpl:async(url,init={})=>{
    url=String(url);
    calls.push({url,init});
    if(url.includes('/members/search')) return Response.json([{user:{id:'1423319951980232744',global_name:'佐藤優奈',username:'satou1319'}}]);
    if(init.method==='POST') { assert.ok(url.endsWith('/users/@me/channels')); assert.equal(JSON.parse(init.body).recipient_id,'1423319951980232744'); return Response.json({id:'dm-satou'}); }
    assert.ok(url.endsWith('/channels/dm-satou/messages?limit=100'));
    return Response.json([]);
  }});
  assert.equal(result.target,'dm-satou');
  assert.equal(calls.filter(x=>x.init.method==='POST').length,1);
});
test('既存DiscordチャンネルIDはDMを作らず読み、403は読み取り失敗として止める', async t => {
  const home=tmp(t); fs.mkdirSync(path.join(home,'.claude')); fs.writeFileSync(path.join(home,'.claude','orgiast-discord-bot-token.txt'),'token');
  await fetchHistory('discord','1561703420455292979',{home,fetchImpl:async(_url,init)=>{assert.notEqual(init.method,'POST');return Response.json([]);}});
  await assert.rejects(()=>fetchHistory('discord','1561703420455292979',{home,fetchImpl:async(_url,init)=>{assert.notEqual(init.method,'POST');return new Response('forbidden',{status:403});}}),/HTTP 403/);
});
test('安価LLMが空出力ならGroqへ切り替えてJSON判定を完了する', () => {
  const providers=[];
  const result=runLlm([{party:'external',text:'確認しました'}],'返信',{spawn:(_exe,args)=>{
    providers.push(args[args.indexOf('--provider')+1]);
    return providers.length===1 ? {status:0,stdout:'(出力なし)',stderr:'gemini out=0'} : {status:0,stdout:'{"verdict":"OK","reason":"整合","warnings":[]}',stderr:''};
  }});
  assert.deepEqual(providers,['gemini','groq']);
  assert.equal(result.ok,true);
});
test('回答済み質問を再送する判定はNGでマーカーを書かない', async t => {
  const home=tmp(t), file=path.join(home,'body.txt'); fs.writeFileSync(file,'予備日はいつですか？');
  const code=await main(['--channel','line','--target','C1','--text-file',file],{home,fetchHistory:async()=>({target:'C1',messages:[{id:'m1',at:new Date().toISOString(),side:'external',text:'予備日は11月20日です'}]}),runLlm:()=>({ok:false,reason:'回答済みの予備日を聞き直している',warnings:[]})});
  assert.equal(code,2); assert.equal(fs.existsSync(path.join(home,'.claude','send-context-checks')),false);
});
test('マーカー無し送信は拒否', async t => {
  await assert.rejects(()=>assertContextApproved({channel:'line',target:'C1',text:'本文',home:tmp(t),getLatest:async()=>null}),/承認マーカーがありません/);
});
test('社内自動許可は整合性検査へ渡すcheckedAtを返す', async t => {
 const now=Date.parse('2026-11-28T10:00:00+09:00');
 const result=await assertContextApproved({channel:'discord',target:'dm',text:'社内連絡',home:tmp(t),internalOptIn:true,now,getLatest:async()=>assert.fail('マーカー無し時はここでは読まない')});
 assert.equal(result.checkedAt,new Date(now).toISOString());
});
test('マーカー後の新着は拒否', async t => {
  const home=tmp(t); writeContextMarker({channel:'line',target:'C1',text:'本文',latest:{id:'m1',at:'2026-11-10T00:00:00.000Z'},reason:'OK',home});
  await assert.rejects(()=>assertContextApproved({channel:'line',target:'C1',text:'本文',home,getLatest:async()=>({id:'m2',at:'2026-11-10T00:01:00.000Z'})}),/新着/);
});
test('OKマーカーかつ最新一致なら許可', async t => {
  const home=tmp(t), latest={id:'m1',at:'2026-11-10T00:00:00.000Z'}; writeContextMarker({channel:'line',target:'C1',text:'本文',latest,reason:'OK',home});
  assert.equal((await assertContextApproved({channel:'line',target:'C1',text:'本文',home,getLatest:async()=>latest})).reason,'OK');
});
test('beeper --dry-run はマーカー無しでも許可', async t => {
  const home=tmp(t), file=path.join(home,'body.txt'); fs.writeFileSync(file,'本文');
  const cli=fileURLToPath(new URL('./beeper-send.mjs',import.meta.url));
  assert.equal(spawnSync(process.execPath,[cli,'--chat','c1','--body-file',file,'--dry-run'],{env:{...process.env,ORGIAST_HOME:home}}).status,0);
});
test('--intended-change ありで条件変更を正しく送る場合（変更明示・値整合）はOK', () => {
  let prompt='';
  const verdict=runLlm(
    [{party:'internal',sender:'オージャスト',text:'設営 9:00〜13:00・5,200円で確定です',at:'2026-11-09T10:00:00Z'}],
    '11/9に確定でお伝えした設営条件に変更が出そうで申し訳ありません。設営 9:00〜18:00（休憩1時間）、日報酬 10,400円への変更をご検討いただけますでしょうか。',
    {intendedChanges:['設営時間 9:00-13:00 → 9:00-18:00（休憩1時間）','設営日報酬 5,200円 → 10,400円'],
     spawn:(_exe,args)=>{prompt=fs.readFileSync(args[args.indexOf('--prompt-file')+1],'utf8');return {status:0,stdout:'{"verdict":"OK","reason":"意図した変更を明示、値も履歴と整合","warnings":[]}',stderr:''};}}
  );
  assert.match(prompt,/意図した変更/);
  assert.match(prompt,/設営時間/);
  assert.match(prompt,/設営日報酬/);
  assert.match(prompt,/その変更自体を矛盾・重複としてNGにしない/);
  assert.equal(verdict.ok,true);
});
test('--intended-change ありでも変更前値が履歴と食い違う場合はNG', () => {
  let prompt='';
  const verdict=runLlm(
    [{party:'internal',sender:'オージャスト',text:'設営 9:00〜13:00・5,200円で確定です',at:'2026-11-09T10:00:00Z'}],
    '変更があります。設営 9:00〜18:00、日報酬 10,400円でお願いします。',
    {intendedChanges:['設営時間 9:00-13:00 → 9:00-18:00','設営日報酬 5,200円 → 10,400円'],
     spawn:(_exe,args)=>{prompt=fs.readFileSync(args[args.indexOf('--prompt-file')+1],'utf8');return {status:0,stdout:'{"verdict":"NG","reason":"変更であることを明示していない。変更前の値5,200円の根拠が本文から確認できない","warnings":[]}',stderr:''};}}
  );
  assert.match(prompt,/意図した変更/);
  assert.match(prompt,/変更であることを明示していない場合はNG/);
  assert.equal(verdict.ok,false);
});
test('--intended-change なしでも変更を明示していれば従来通りOK可', () => {
  let prompt='';
  const verdict=runLlm(
    [{party:'internal',sender:'オージャスト',text:'予備日は11月20日で',at:'2026-11-08T10:00:00Z'}],
    'お世話になっております。先日確定した予備日11月20日ですが、別の日程でご調整いただくことは可能でしょうか。',
    {spawn:(_exe,args)=>{prompt=fs.readFileSync(args[args.indexOf('--prompt-file')+1],'utf8');return {status:0,stdout:'{"verdict":"OK","reason":"新たなお伺いであり矛盾ではない","warnings":[]}',stderr:''};}}
  );
  assert.doesNotMatch(prompt,/意図した変更/);
  assert.equal(verdict.ok,true);
});
test('main --intended-change をparseしてマーカーに記録する', async t => {
  const home=tmp(t), file=path.join(home,'body.txt'); fs.writeFileSync(file,'変更のご連絡');
  const code=await main(['--channel','discord','--target','1423319951980232744','--text-file',file,'--intended-change','時間変更','--intended-change','金額変更'],{
    home,
    fetchHistory:async()=>({target:'dm-1',messages:[{id:'m1',at:'2026-11-10T00:00:00.000Z',side:'self',party:'internal',sender:'オージャスト',text:'確定'}]}),
    runLlm:()=>({ok:true,reason:'条件変更確認',warnings:[]})
  });
  assert.equal(code,0);
  const markers=fs.readdirSync(path.join(home,'.claude','send-context-checks'));
  assert.equal(markers.length,1);
  const marker=JSON.parse(fs.readFileSync(path.join(home,'.claude','send-context-checks',markers[0]),'utf8'));
  assert.deepEqual(marker.intendedChanges,['時間変更','金額変更']);
});
test('--intended-change 無しのマーカーはintendedChangesをundefinedのまま', async t => {
  const home=tmp(t), file=path.join(home,'body.txt'); fs.writeFileSync(file,'通常連絡');
  const code=await main(['--channel','discord','--target','1423319951980232744','--text-file',file],{
    home,
    fetchHistory:async()=>({target:'dm-1',messages:[{id:'m1',at:'2026-11-10T00:00:00.000Z',side:'self',party:'internal',sender:'オージャスト',text:'確認'}]}),
    runLlm:()=>({ok:true,reason:'問題なし',warnings:[]})
  });
  assert.equal(code,0);
  const markers=fs.readdirSync(path.join(home,'.claude','send-context-checks'));
  assert.equal(markers.length,1);
  const marker=JSON.parse(fs.readFileSync(path.join(home,'.claude','send-context-checks',markers[0]),'utf8'));
  assert.equal(marker.intendedChanges,undefined);
});
test('Gmail履歴取得はDRAFTメッセージを除外し検索時に-in:draftsを指定する', async t => {
  const home = tmp(t);
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const calls = [];
  const result = await fetchHistory('gmail', 'client@example.com', {
    home,
    getGmailToken: async () => 'fake-token',
    fetchImpl: async (url, init = {}) => {
      const urlStr = String(url);
      calls.push({ url: urlStr, init });
      if (urlStr.includes('/oauth2/token')) {
        return Response.json({ access_token: 'fake-token' });
      }
      if (urlStr.includes('/messages?q=')) {
        assert.match(urlStr, /-in%3Adrafts/i);
        return Response.json({ messages: [{ id: 'm-sent', threadId: 'thread-123' }] });
      }
      if (urlStr.includes('/threads/thread-123')) {
        return Response.json({
          id: 'thread-123',
          messages: [
            {
              id: 'm-sent',
              labelIds: ['SENT'],
              internalDate: String(now - 3 * dayMs),
              payload: {
                headers: [
                  { name: 'From', value: 'seisaku-team@orgiast.jp' },
                  { name: 'To', value: 'client@example.com' }
                ],
                body: { data: Buffer.from('送信済みの案内本文', 'utf8').toString('base64url') }
              }
            },
            {
              id: 'm-recv',
              labelIds: ['INBOX'],
              internalDate: String(now - 2 * dayMs),
              payload: {
                headers: [
                  { name: 'From', value: 'client@example.com' },
                  { name: 'To', value: 'seisaku-team@orgiast.jp' }
                ],
                body: { data: Buffer.from('相手からの返信本文', 'utf8').toString('base64url') }
              }
            },
            {
              id: 'm-draft',
              labelIds: ['DRAFT'],
              internalDate: String(now - 1 * dayMs),
              payload: {
                headers: [
                  { name: 'From', value: 'seisaku-team@orgiast.jp' },
                  { name: 'To', value: 'client@example.com' }
                ],
                body: { data: Buffer.from('作成中の下書き本文', 'utf8').toString('base64url') }
              }
            }
          ]
        });
      }
      return new Response('not found', { status: 404 });
    }
  });

  assert.equal(result.target, 'thread-123');
  assert.equal(result.messages.length, 2);
  assert.deepEqual(result.messages.map(m => m.id), ['m-sent', 'm-recv']);
  assert.ok(!result.messages.some(m => m.text.includes('作成中の下書き本文')));
  assert.equal(result.messages[0].text, '送信済みの案内本文');
  assert.equal(result.messages[1].text, '相手からの返信本文');
});


test('--kim-approved はLLMがNGでも社内宛ならマーカーと監査ログを残す', async t => {
  const home=tmp(t), file=path.join(home,'body.txt'); fs.writeFileSync(file,'社内連絡本文');
  const note='2026-11-16 23:04 金さんがグロボのチャットで承認';
  const code=await main(['--channel','discord','--target','1423319951980232744','--text-file',file,'--kim-approved',note],{
    home,
    fetchHistory:async()=>({target:'dm-satou',messages:[{id:'m1',at:'2026-11-16T00:00:00.000Z',side:'self',party:'internal',sender:'オージャスト',text:'前の連絡'}]}),
    runLlm:()=>({ok:false,reason:'未回答あり',warnings:['未回答']}),
    resolveKimApprovedRecipient:async()=>({allowed:true,resolvedId:'1423319951980232744',source:'internal-senders'}),
  });
  assert.equal(code,0);
  const markers=fs.readdirSync(path.join(home,'.claude','send-context-checks'));
  assert.equal(markers.length,1);
  const marker=JSON.parse(fs.readFileSync(path.join(home,'.claude','send-context-checks',markers[0]),'utf8'));
  assert.equal(marker.kimApproved,note);
  assert.equal(marker.llmOk,false);
  assert.equal(marker.target,'dm-satou');
  const row=JSON.parse(fs.readFileSync(path.join(home,'.claude','logs','send-context-kim-approved.jsonl'),'utf8').trim());
  assert.equal(row.llmOk,false);
  assert.equal(row.llmReason,'未回答あり');
  assert.deepEqual(row.warnings,['未回答']);
  assert.equal(row.kimApproved,note);
  assert.equal(row.target,'dm-satou');
  assert.equal(row.resolvedUserId,'1423319951980232744');
  assert.equal(row.bodyHash, marker.bodyHash);
  assert.equal(row.allowed,true);
  assert.ok(row.at);
});

test('--kim-approved は社外宛ではマーカーを作らず監査ログだけ残す', async t => {
  const home=tmp(t), file=path.join(home,'body.txt'); fs.writeFileSync(file,'社外宛');
  const code=await main(['--channel','discord','--target','999','--text-file',file,'--kim-approved','金さんが承認'],{
    home,
    fetchHistory:async()=>({target:'dm-ext',messages:[{id:'m1',at:'2026-11-16T00:00:00.000Z',side:'external',party:'external',sender:'顧客',text:'hello'}]}),
    runLlm:()=>({ok:false,reason:'NG',warnings:[]}),
    resolveKimApprovedRecipient:async()=>({allowed:false,resolvedId:'999',source:null}),
  });
  assert.equal(code,1);
  const dir=path.join(home,'.claude','send-context-checks');
  assert.equal(fs.existsSync(dir)?fs.readdirSync(dir).length:0,0);
  const row=JSON.parse(fs.readFileSync(path.join(home,'.claude','logs','send-context-kim-approved.jsonl'),'utf8').trim());
  assert.equal(row.allowed,false);
  assert.equal(row.llmOk,false);
  assert.equal(row.kimApproved,'金さんが承認');
});

test('--kim-approved 無しのNGは従来どおりマーカーも監査ログも作らない', async t => {
  const home=tmp(t), file=path.join(home,'body.txt'); fs.writeFileSync(file,'通常');
  const code=await main(['--channel','discord','--target','1423319951980232744','--text-file',file],{
    home,
    fetchHistory:async()=>({target:'dm-1',messages:[{id:'m1',at:'2026-11-16T00:00:00.000Z',side:'self',party:'internal',sender:'オージャスト',text:'x'}]}),
    runLlm:()=>({ok:false,reason:'NG',warnings:[]}),
  });
  assert.equal(code,2);
  const dir=path.join(home,'.claude','send-context-checks');
  assert.equal(fs.existsSync(dir)?fs.readdirSync(dir).length:0,0);
  assert.equal(fs.existsSync(path.join(home,'.claude','logs','send-context-kim-approved.jsonl')),false);
});

test('--kim-approved の空メモはエラー', () => {
  assert.throws(() => parseKimApprovedNote(['--kim-approved']), /根拠メモ/);
  assert.throws(() => parseKimApprovedNote(['--kim-approved','--channel']), /根拠メモ/);
  assert.equal(parseKimApprovedNote([]), '');
  assert.equal(parseKimApprovedNote(['--kim-approved',' 金さんが承認 ']), '金さんが承認');
});

test('resolveKimApprovedRecipient はメンバーディレクトリの社内メンバーを許可する', async () => {
  const senders=loadInternalSenders();
  const sawayama={id:'958259895327686656',username:'.kutuku',global_name:'澤山　貴俊'};
  const result=await resolveKimApprovedRecipient('discord','958259895327686656',{
    internalSenders: senders,
    getDiscordMembersImpl: async () => [sawayama],
  });
  assert.equal(result.allowed,true);
  assert.equal(result.resolvedId,'958259895327686656');
  assert.equal(result.source,'discord-member-directory');
});

test('resolveKimApprovedRecipient はディレクトリにないDiscord IDも社内扱いで許可する（全てのDiscordは社内: 2026-12-05 変更）', async () => {
  const result=await resolveKimApprovedRecipient('discord','111111111111111111',{
    internalSenders: loadInternalSenders(),
    getDiscordMembersImpl: async () => [],
    getGuildMember: async () => null,
  });
  assert.equal(result.allowed,true);
  assert.equal(result.source,'discord-all-internal');
});

test('resolveKimApprovedRecipient はDiscordチャンネルID・名前解決の失敗でも社内扱いにする', async () => {
  const result=await resolveKimApprovedRecipient('discord','222222222222222222',{
    internalSenders: loadInternalSenders(),
    getDiscordMembersImpl: async () => { throw new Error('API down'); },
  });
  assert.equal(result.allowed,true);
  assert.equal(result.source,'discord-all-internal');
  const byName=await resolveKimApprovedRecipient('discord','リスト外のチャンネル',{
    internalSenders: loadInternalSenders(),
    getDiscordMembersImpl: async () => [],
  });
  assert.equal(byName.allowed,true);
});

test('resolveKimApprovedRecipient はBeeper経由のDiscord DM・チャンネルを社内扱いにする', async () => {
  for (const network of ['Discord','discordgo']) {
    const result=await resolveKimApprovedRecipient('beeper','!abc:beeper.local',{
      internalSenders: loadInternalSenders(),
      getBeeperChat: async () => ({ network }),
    });
    assert.equal(result.allowed,true);
    assert.equal(result.source,'discord-all-internal');
  }
});

test('resolveKimApprovedRecipient はBeeperのLINE等・メールの社外宛を従来どおり拒否する', async () => {
  const senders=loadInternalSenders();
  const line=await resolveKimApprovedRecipient('beeper','!zzz:beeper.local',{ internalSenders: senders, getBeeperChat: async () => ({ network:'LINE' }) });
  assert.equal(line.allowed,false);
  const unknown=await resolveKimApprovedRecipient('beeper','!zzz:beeper.local',{ internalSenders: senders, getBeeperChat: async () => null });
  assert.equal(unknown.allowed,false);
  const mail=await resolveKimApprovedRecipient('gmail','someone@example.com',{ internalSenders: senders });
  assert.equal(mail.allowed,false);
});


test('--kim-approved は安価LLMが全部失敗しても社内宛ならマーカーを作る', async t => {
  const home=tmp(t), file=path.join(home,'body.txt'); fs.writeFileSync(file,'社内連絡');
  const code=await main(['--channel','discord','--target','1423319951980232744','--text-file',file,'--kim-approved','金さんが承認'],{
    home,
    fetchHistory:async()=>({target:'dm-satou',messages:[{id:'m1',at:'2026-11-16T00:00:00.000Z',side:'self',party:'internal',sender:'オージャスト',text:'前の連絡'}]}),
    runLlm:()=>{ throw new Error('安価LLM判定失敗: gemini HTTP402'); },
    resolveKimApprovedRecipient:async()=>({allowed:true,resolvedId:'1423319951980232744',source:'internal-senders'}),
  });
  assert.equal(code,0);
  const markers=fs.readdirSync(path.join(home,'.claude','send-context-checks'));
  assert.equal(markers.length,1);
  const marker=JSON.parse(fs.readFileSync(path.join(home,'.claude','send-context-checks',markers[0]),'utf8'));
  assert.equal(marker.llmOk,false);
  assert.match(marker.reason,/LLM判定失敗/);
  const row=JSON.parse(fs.readFileSync(path.join(home,'.claude','logs','send-context-kim-approved.jsonl'),'utf8').trim());
  assert.equal(row.llmOk,false);
  assert.match(row.llmReason,/LLM判定失敗/);
});


test('resolveKimApprovedRecipient はメンバーキャッシュのIDを許可する', async t => {
  const home=tmp(t);
  fs.mkdirSync(path.join(home,'.claude'));
  fs.writeFileSync(path.join(home,'.claude','orgiast-discord-members.json'), JSON.stringify({
    queries: { '澤山': { fetched_at: '2026-11-16T00:00:00.000Z', members: [{ id:'958259895327686656', username:'.kutuku', global_name:'澤山　貴俊' }] } }
  }));
  const result=await resolveKimApprovedRecipient('discord','958259895327686656',{
    home,
    internalSenders: loadInternalSenders(),
    getDiscordMembersImpl: async () => [],
  });
  assert.equal(result.allowed,true);
  assert.equal(result.resolvedId,'958259895327686656');
  assert.equal(result.source,'discord-member-directory');
});

test('resolveKimApprovedRecipient はギルドメンバーID照会でも許可する', async () => {
  const result=await resolveKimApprovedRecipient('discord','958259895327686656',{
    internalSenders: loadInternalSenders(),
    getDiscordMembersImpl: async () => [],
    getGuildMember: async () => ({ id:'958259895327686656', username:'.kutuku', global_name:'澤山　貴俊' }),
  });
  assert.equal(result.allowed,true);
  assert.equal(result.resolvedId,'958259895327686656');
  assert.equal(result.source,'discord-member-directory');
});

const NISHIDA_CHAT = '!BOwKKifdLGec7wJCYH5d:beeper.local';

test('社内Beeperチャットは lineDisplayNames に載せない', () => {
  const senders = loadInternalSenders();
  assert.equal(senders.lineDisplayNames.has('西田直哉'), false);
  const match = matchBeeperInternalChat(NISHIDA_CHAT, senders);
  assert.equal(match?.chatId, NISHIDA_CHAT);
  assert.equal(match?.email, 'nishi@orgiast.jp');
  assert.equal(classifyMessage({side:'inbound',sender:'西田直哉',text:'報告です'},'line',senders).party,'external');
  assert.equal(classifyMessage({side:'external',sender:'西田直哉',text:'報告です'},'beeper',senders).party,'external');
});

test('resolveKimApprovedRecipient はBeeperの社内チャットIDを許可する', async () => {
  const result = await resolveKimApprovedRecipient('beeper', NISHIDA_CHAT, { internalSenders: loadInternalSenders() });
  assert.equal(result.allowed, true);
  assert.equal(result.resolvedId, NISHIDA_CHAT);
  assert.equal(result.source, 'beeper-internal-chats');
});

test('resolveKimApprovedRecipient はBeeperの社内メンバー名をチャットIDへ解決する', async () => {
  const result = await resolveKimApprovedRecipient('beeper', '西田直哉', { internalSenders: loadInternalSenders() });
  assert.equal(result.allowed, true);
  assert.equal(result.resolvedId, NISHIDA_CHAT);
  assert.equal(result.source, 'beeper-internal-chats');
});

test('resolveKimApprovedRecipient は未登録のBeeperチャットIDを拒否する', async () => {
  const result = await resolveKimApprovedRecipient('beeper', '!unknown:beeper.local', { internalSenders: loadInternalSenders() });
  assert.equal(result.allowed, false);
  assert.equal(result.source, null);
});

test('resolveKimApprovedRecipient は社内メールでないBeeper対応を拒否する', async () => {
  const senders = loadInternalSenders();
  senders.beeperInternalChats = [{ chatId: '!ext:beeper.local', name: '顧客', email: 'customer@example.com' }];
  const result = await resolveKimApprovedRecipient('beeper', '!ext:beeper.local', { internalSenders: senders });
  assert.equal(result.allowed, false);
});

const FUWA_CHAT = '!YwWznACGzuXQ7e5dcBjZ:beeper.local';

test('email無しのBeeper社内登録(ふわ)を matchBeeperInternalChat が許可する', () => {
  const senders = loadInternalSenders();
  senders.beeperInternalChats = [{ chatId: FUWA_CHAT, name: 'ふわ(meta muse)', email: '' }];
  assert.equal(matchBeeperInternalChat(FUWA_CHAT, senders)?.chatId, FUWA_CHAT);
  assert.equal(matchBeeperInternalChat('ふわ（Meta Muse）', senders)?.chatId, FUWA_CHAT);
  assert.equal(matchBeeperInternalChat('!unknown:beeper.local', senders), null);
});

test('resolveKimApprovedRecipient はemail無しのBeeper社内登録を許可する', async () => {
  const senders = loadInternalSenders();
  senders.beeperInternalChats = [{ chatId: FUWA_CHAT, name: 'ふわ(meta muse)', email: '' }];
  const result = await resolveKimApprovedRecipient('beeper', FUWA_CHAT, { internalSenders: senders });
  assert.equal(result.allowed, true);
  assert.equal(result.resolvedId, FUWA_CHAT);
  assert.equal(result.source, 'beeper-internal-chats');
  const denied = await resolveKimApprovedRecipient('beeper', '!unknown:beeper.local', { internalSenders: senders });
  assert.equal(denied.allowed, false);
});

test('--kim-approved はBeeperの社内チャットIDならLLMがNGでもマーカーを作る', async t => {
  const home = tmp(t), file = path.join(home, 'body.txt');
  fs.writeFileSync(file, '004 FAX復旧報告');
  const note = '2026-11-18 13:05 金さんがグロボのチャットで承認';
  const code = await main(['--channel', 'beeper', '--target', NISHIDA_CHAT, '--text-file', file, '--kim-approved', note], {
    home,
    fetchHistory: async () => ({ target: NISHIDA_CHAT, messages: [{ id: 'm1', at: '2026-11-17T08:12:48.752Z', side: 'external', party: 'external', sender: '西田直哉', text: '写真でもあれば見てみたい' }] }),
    runLlm: () => ({ ok: false, reason: '2026-10-25 の未回答質問が残っています', warnings: ['未回答'] }),
  });
  assert.equal(code, 0);
  const markers = fs.readdirSync(path.join(home, '.claude', 'send-context-checks'));
  assert.equal(markers.length, 1);
  const marker = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'send-context-checks', markers[0]), 'utf8'));
  assert.equal(marker.kimApproved, note);
  assert.equal(marker.llmOk, false);
  assert.equal(marker.target, NISHIDA_CHAT);
  const row = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'logs', 'send-context-kim-approved.jsonl'), 'utf8').trim());
  assert.equal(row.allowed, true);
  assert.equal(row.source, 'beeper-internal-chats');
  assert.equal(row.resolvedUserId, NISHIDA_CHAT);
  assert.equal(row.llmOk, false);
  assert.equal(row.kimApproved, note);
});

import { parseKimApprovedAt } from './send-context-check.mjs';
test('parseKimApprovedAt は承認日時を検証する', () => {
  const now = Date.parse('2026-12-03T10:00:00+09:00');
  assert.equal(parseKimApprovedAt(['--kim-approved', 'x', '--kim-approved-at', '2026-12-03T09:36:00+09:00'], now), '2026-12-03T00:36:00.000Z');
  assert.equal(parseKimApprovedAt([], now), '');
  assert.throws(() => parseKimApprovedAt(['--kim-approved', 'x', '--kim-approved-at', '2026-12-04T09:36:00+09:00'], now));
  assert.throws(() => parseKimApprovedAt(['--kim-approved', 'x', '--kim-approved-at', '2026-11-20T09:36:00+09:00'], now));
  assert.throws(() => parseKimApprovedAt(['--kim-approved-at', '2026-12-03T09:36:00+09:00'], now));
});

const body = 'ご確認をお願いします。';
const note = '代表さんの指示でAIが作成しています。';
const annotated = body + '\n' + note;
for (const [channel, input, expected, approved] of [
  ['beeper', annotated, body, false],
  ['line', annotated, annotated, false],
  ['beeper', body, body, false],
  ['beeper', annotated, body, true],
]) {
  test(`${channel} 注記${input === annotated ? 'あり' : 'なし'}の検査と承認マーカー${approved ? '（承認日時あり）' : ''}`, async t => {
    const home = tmp(t);
    const file = path.join(home, 'draft.txt');
    fs.writeFileSync(file, `  ${input}\n`);
    const target = 'test-target';
    const args = ['--channel', channel, '--target', target, '--text-file', file];
    if (approved) args.push('--kim-approved', '試験用の承認', '--kim-approved-at', new Date().toISOString());
    const errors = [];
    const checked = [];
    const code = await main(args, {
      home, stderr: line => errors.push(line),
      fetchHistory: async () => ({ target, messages: [] }),
      preSendCheck: async ({ draft }) => { checked.push(draft); return { ok: true, findings: [] }; },
      runLlm: (_, text) => { checked.push(text); return { ok: true, reason: '整合', warnings: [] }; },
      resolveKimApprovedRecipient: async () => ({ allowed: true, source: 'test' }),
    });
    assert.equal(code, 0);
    assert.deepEqual(errors, input === expected ? [] : [JSON.stringify({ autoFix: 'ai-note-removed', removed: [note] })]);
    assert.deepEqual(checked, [expected, expected]);
    const marker = await assertContextApproved({ channel, target, text: expected, home, getLatest: async () => null });
    assert.equal(marker.bodyHash, textHash(expected));
    if (approved) assert.equal(validApprovalMarker(expected, { home }).ok, true);
  });
}

test('伏せ字を履歴取得前に止め、通常の注記では照合後にマーカーを作る', async t => {
  const home = tmp(t), file = path.join(home, 'body.txt');
  const args = ['--channel', 'discord', '--target', 'dm', '--text-file', file];
  let reads = 0;
  const deps = { home, fetchHistory: async () => { reads++; return { target: 'dm', messages: [] }; },
    runLlm: () => ({ ok: true, reason: 'OK', warnings: [] }) };
  fs.writeFileSync(file, 'URLは {WEBHOOK_URL}');
  assert.equal(await main(args, deps), 2);
  assert.equal(reads, 0);
  assert.equal(fs.existsSync(path.join(home, '.claude', 'send-context-checks')), false);
  const text = '送料は500円(別途請求)です。';
  fs.writeFileSync(file, text);
  assert.equal(await main(args, deps), 0);
  assert.equal(reads, 1);
  assert.equal((await assertContextApproved({ channel: 'discord', target: 'dm', text, home, getLatest: async () => null })).reason, 'OK');
});
