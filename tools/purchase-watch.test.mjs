import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { candidateMessage, createReducer, recordNotification, extractItems, plainText, resolveDeadline, reduceCases, evaluateCase, planNotifications, renderAlert } from './lib/purchase-watch.mjs';
import { writeAtomic } from './lib/watch-files.mjs';
import { run } from './purchase-watch.mjs';

const config = JSON.parse(fs.readFileSync(new URL('../config/purchase-watch.json', import.meta.url)));
config.projects = ["架空の星庭"];
config.otherProjects = ["架空の雲庭"];
const time = min => new Date(Date.parse('2026-12-24T23:00Z') + min * 60000).toISOString();
const msg = (min, text, role = 'ai', chatName = '架空部署') => ({
  chatID: 'test-room', chatName, id: 'test-' + min, ts: time(min), text, fromKim: role === 'request',
  sender: role === 'ai' ? config.aiNames[0] : '試験係'
});
const start = msg(0, 'プリンタの購入をお願いします。', 'request');
const card = msg(0, 'プリンターの購入作業を開始。カードの入力をお願いします。');
const login = min => msg(min, '購入サイトにログインできませんでした。');
const fold = (...messages) => reduceCases(messages, config);
const alerts = (c,min = 0) => evaluateCase(c, time(min), config);
const types = (c,min) => alerts(c,min).map(a => a.type);
const plans = (cases, min, sent = {}) => planNotifications(cases, { sent }, time(min), config);

test('カード入力の依頼は即時に検出、4時間後には切替', () => {
  const [c] = fold(card);
  assert.deepEqual(types(c), ['NOT_READY']);
  assert.deepEqual(types(c,240), ['NOT_READY','SWITCH']);
  assert.equal(alerts(c,1440)[1].dueAt, time(240));
  assert.equal(alerts(c,1440)[1].reasons.length, 2);
});
test('保存済みウォレットでの注文番号を同じチャットから確認', () => {
  const done = msg(15, '承認済みウォレットで注文しました。注文番号: ABC-12345');
  const [c] = fold(done,start);
  assert.equal(c.status,'ordered');
  assert.equal(c.evidence.at(-1).id,done.id);
  assert.deepEqual(types(c,1500),[]);
  assert.equal(fold(start,{ ...done, ts: time(31) })[0].status,'open');
  assert.equal(fold(start,{ ...done, chatID: '別の試験室' })[0].status,'open');
  assert.equal(fold(start,done,{ ...start, ts: time(40), id: 'again' }).length,2);
});
test('ログイン連投を重複計上せず30分後を数える', () => {
  assert.deepEqual(types(fold(start,login(1),login(29))[0],29),[]);
  const [a] = alerts(fold(start,login(1),login(29),login(31))[0],31);
  assert.equal(a.type,'SWITCH');
  assert.equal(a.dueAt,time(31));
});
test('注文時刻や日付だけでは期限にせず、同じ文の期限を示す語との距離で判定', () => {
  for (const text of ['カートの26点（14:43注文）','14:44に注文','セールは12月25日23時59分',
    'セールは2026年12月25日23時59分','セールは12/25 23:59','注文期限。販売は14:44',
    '注文14:44'+'あ'.repeat(10)+'まで','注文期限'+'あ'.repeat(14)+'14:44',
    '注文14:44'+'あ'.repeat(14)+'終了']) assert.equal(resolveDeadline(text,time(0)),null,text);
  for (const text of ['本日23:59まで','12月25日23時59分に終わりました','23:59'+'あ'.repeat(9)+'まで',
    '期限'+'あ'.repeat(13)+'23:59','23:59'+'あ'.repeat(13)+'終了','締切は23:59','23:59締め切り',
    '23:59を過ぎました','14:44に注文、販売は本日23:59まで']) {
    assert.equal(resolveDeadline('販売期間は'+text,time(0))?.at,'2026-12-25T14:59:00.000Z',text);
  }
});

test('JST期限の各表記と終了、別文の時刻を除外', () => {
  for (const text of ['本日 23:59 まで','23:59までです','12月25日23時59分','2026年12月25日23時59分','12/25 23:59']) {
    assert.equal(resolveDeadline((text.includes('まで') ? 'セールは' : 'セールの期限は')+text,time(0)).at,'2026-12-25T14:59:00.000Z');
  }
  assert.equal(resolveDeadline('販売期間は23:59で終了',time(0)).ended,true);
  assert.equal(resolveDeadline('セールです。集合は23:59',time(0)),null);
  const [c] = fold(start,msg(1,'販売期間は本日23:59まで'));
  assert.equal(alerts(c,10)[0].level,'near');
  assert.equal(alerts(c,960)[0].level,'passed');
  assert.equal(alerts(c,900)[0].switchBy,'2026-12-25T11:59:00.000Z');
});
test('問い合わせだけでは開かず、未着、疑問、仮定、伝聞では閉じない', () => {
  assert.deepEqual(fold(msg(1,'マウスはいつ届く？','request')),[]);
  for (const s of ['まだ届いていない','届いていますか','届いたら教えて','届いたそうです','届いた？']) {
    const [c] = fold(start,msg(1,'プリンターは'+s,'human'));
    assert.deepEqual(types(c,1),['ASKED']);
    assert.match(alerts(c,1)[0].key,/test-1$/);
  }
  assert.equal(fold(start,msg(1,'プリンターが届いた','human'))[0].status,'delivered');
});
test('個人用アカウント・ロックの肯定と否定', () => {
  for (const [s,expected] of [['個人用アカウントで試行',['ACCOUNT']],['個人用のアカウントは使っていません',[]],
    ['アカウントのロックの心配はありません',[]],['アカウントが凍結',['SWITCH']],['売り切れ',['SWITCH']]]) {
    assert.deepEqual(types(fold(start,msg(1,"購入時に"+s))[0],1),expected);
  }
});
test('番号なし完了はCLAIM、予定や否定は完了扱いしない', () => {
  assert.deepEqual(types(fold(start,msg(1,'購入が完了しました'))[0],1),['CLAIM']);
  for (const s of ['注文が確定したら注文番号を報告します','注文が確定していません。注文番号 TEST-12345','注文を確定する予定。注文番号 TEST-12345',
    '注文が確定した場合。注文番号 TEST-12345','注文が確定していれば。注文番号 TEST-12345']) {
    const [c] = fold(start,msg(2,s));
    assert.equal(c.status,'open');
    assert.deepEqual(types(c,2),[]);
  }
});
test('現場購入は依頼者の指示でのみ閉じる', () => {
  const text = 'プリンタは現場で買ってもらう';
  assert.equal(fold(start,msg(1,text,'human'))[0].status,'open');
  assert.equal(fold(start,msg(1,text,'request'))[0].status,'cancelled');
});
test('案件・型番別名・価格推移、社内番号とHTMLの扱い', () => {
  const a = msg(0,'プリンタ AB-1234 を購入して。12,000円','request',config.projects[0]);
  const b = msg(1,'架空の雲庭のプリンターが未購入。');
  const cases = fold(a,b,msg(2,'AB-1234 の価格は11,000円から10,000円'));
  assert.equal(cases.length,2);
  assert.deepEqual(cases[0].aliases,['AB-1234']);
  assert.deepEqual(cases[0].prices.map(p => p.value),[12000,10000]);
  assert.equal(cases[1].project,'架空の雲庭');
  assert.deepEqual(extractItems('R-064 GB479 PR1234',config),[]);
  assert.equal(plainText('<p>A&amp;B<br>テグス</p>'),'A&B\nテグス');
});
test('AIは前後2文まで、依頼者の未購入からの再依頼は有効', () => {
  assert.equal(fold(msg(0,'マウスです。確認中。未購入です')).length,1);
  assert.equal(fold(msg(0,'マウスです。確認中。確認中。未購入です')).length,0);
  assert.equal(fold(msg(0,'マウスがまだ購入されていないから進めて','request')).length,1);
});
test('再掲は3回目まで24時間、その後48時間。古い件はSTALEだけ一度', () => {
  const cases = fold(start);
  const key = plans(cases,1440)[0].alerts[0].key;
  for (const [count,interval] of [[1,1440],[2,1440],[3,2880]]) {
    const sent = { [key]: { count, at: time(1440) } };
    assert.equal(plans(cases,1440+interval-1,sent).length,0);
    assert.equal(plans(cases,1440+interval,sent).length,1);
  }
  const stale = plans(cases,22*1440)[0].alerts;
  assert.deepEqual(stale.map(a => a.type),['STALE']);
  assert.deepEqual(plans(cases,23*1440,{ [stale[0].key]: {} }),[]);
});
test('初回の完了件は通知せず、未完了の警報を一通にまとめる', () => {
  assert.deepEqual(plans(fold(card,msg(15,'注文しました。注文番号 TEST-1234')),1500),[]);
  const cases = fold(card,msg(5,'プリンタの進捗は？','human'));
  const bundle = plans(cases,300);
  assert.equal(bundle.length,1);
  assert.equal(bundle[0].alerts.length,3);
  const text = renderAlert(bundle[0].alerts,cases[0],time(300),config);
  let pos = -1;
  for (const part of ['【購入が止まっています】','起きている事実','買い方を替える（待たない）','推奨: 3','へ聞くなら1回だけ','完了の条件','未注文のあいだ','まだ注文できていません','根拠','社外送信・購入・支払い']) {
    assert.ok(text.indexOf(part)>pos,part);
    pos = text.indexOf(part);
  }
  assert.equal(text.match(/推奨/g).length,1);
});

function fixture(t, chats = [{ chatID: start.chatID, name: start.chatName }]) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(),'purchase-test-'));
  t.after(() => fs.rmSync(home,{ recursive:true, force:true }));
  fs.mkdirSync(path.join(home,'.claude'));
  if (chats) fs.writeFileSync(path.join(home,'.claude','purchase-watch-chats.json'),JSON.stringify(chats));
  const reports = path.join(home,'reports');
  const read = name => fs.readFileSync(path.join(reports,name),'utf8');
  const execute = (min,items,deps = {},options = {}) => run({home,reports,...options},
    { now: time(min), log() {}, listChats: async () => ({items:[]}), publish: async () => true, listMessages: async () => ({items}), ...deps });
  return { home,reports,execute,read,state: () => JSON.parse(read('purchase-watch/state.json')),
    status: () => read('latest-purchase-watch-000.md'), beat: () => JSON.parse(read('watch-heartbeat/000__purchase-watch.json')) };
}
for (const persistent of [false,true]) {
  test(persistent ? 'EPERMが続いても元のファイルと他の一時ファイルを保持' : 'EPERMが2回続いても再試行で保存', t => {
    const {home} = fixture(t);
    const file = path.join(home,'status');
    fs.writeFileSync(file,'old');
    fs.writeFileSync(file+'.other.tmp','other');
    const before = fs.readdirSync(home);
    const rename = fs.renameSync;
    let calls = 0;
    t.mock.method(fs,'renameSync',(from,to) => {
      if (to === file && (++calls <= 2 || persistent)) throw Object.assign(Error('busy'),{code:'EPERM'});
      return rename(from,to);
    });
    if (persistent) assert.throws(() => writeAtomic(file,'new'),{code:'EPERM'});
    else writeAtomic(file,'new');
    assert.equal(calls,persistent ? 8 : 3);
    assert.equal(fs.readFileSync(file,'utf8'),persistent ? 'old' : 'new');
    assert.deepEqual(fs.readdirSync(home),before);
  });
}

for (const [code,missing,expected] of [['EPERM',false,0],['ENOSPC',false,1],['EPERM',true,1]]) {
  test(`状況ファイルが${code}でチャット${missing ? '未取得' : '取得済み'}でも心拍を記録し終了コード${expected}`,async t => {
    const f = fixture(t), logs = [];
    const file = path.join(f.reports,'latest-purchase-watch-000.md');
    const rename = fs.renameSync;
    t.mock.method(fs,'renameSync',(from,to) => {
      if (to === file) throw Object.assign(Error(code),{code});
      return rename(from,to);
    });
    const deps = {log:s => logs.push(s)};
    if (missing) deps.listMessages = async () => { throw Error('offline'); };
    assert.equal(await f.execute(1,[],deps),expected);
    assert.match(logs.join(''),code === 'EPERM' ? /状況ファイルは使用中のため次回更新/ : /状況ファイルの書き込み失敗（ENOSPC）/);
    if (missing) assert.match(logs.join(''),/取得できたチャット 0\/1/);
    assert.equal(f.beat().lastRecordAt,time(1));
    assert.deepEqual(fs.readdirSync(f.reports).filter(name => name.endsWith('.tmp')),[]);
    assert.equal(fs.existsSync(path.join(f.reports,'purchase-watch','run.lock')),false);
  });
}

test('心拍の記録失敗でも状況を出力しロックを解放',async t => {
  const f = fixture(t), logs = [];
  fs.mkdirSync(f.reports);
  fs.writeFileSync(path.join(f.reports,'watch-heartbeat'),'blocked');
  assert.equal(await f.execute(1,[],{log:s => logs.push(s)}),1);
  assert.match(logs.join(''),/心拍の記録失敗/);
  assert.match(f.status(),/確認時刻/);
  assert.equal(fs.existsSync(path.join(f.reports,'purchase-watch','run.lock')),false);
});

test('公開後に手元の写しだけ保存できなくても次回は再公開しない',async t => {
  const f = fixture(t), sent = [];
  fs.mkdirSync(f.reports);
  fs.writeFileSync(path.join(f.reports,'push-outbox'),'blocked');
  const deps = {publish:async p => sent.push(p)};
  assert.equal(await f.execute(1,[card],deps),1);
  assert.match(f.status(),/手元の写しの書き込み失敗/);
  assert.equal(Object.values(f.state().sent)[0].count,1);
  assert.equal(await f.execute(2,[card],deps),0);
  assert.equal(sent.length,1);
});

test('再掲のinbox登録失敗は次回再送する',async t => {
  const f = fixture(t), inbox = [];
  assert.equal(await f.execute(1440,[start]),0);
  assert.equal(await f.execute(2880,[],{addItem:async () => ({forwardError:true})}),1);
  assert.match(f.status(),/inbox 登録失敗/);
  assert.equal(Object.values(f.state().sent)[0].count,1);
  assert.equal(await f.execute(2895,[],{addItem:async (_,p) => inbox.push(p)}),0);
  assert.equal(inbox.length,1);
});

test('初回の72時間超は昼夜とも状態だけに残し、時間経過では再掲せず更新で通知する',async t => {
  for (const first of [3*1440+1,3*1440+900]) {
    const f = fixture(t), published = [], inbox = [];
    const deps = { publish:async p => published.push(p.text), addItem:async (_,p) => inbox.push(p) };
    assert.equal(await f.execute(first,[card],deps),0);
    assert.match(f.status(),/初回に見つけた古い件（通知なし）[\s\S]*プリンター/);
    assert.deepEqual(Object.keys(f.state().sent).map(k => k.split(':')[1]).sort(),['NOT_READY','SWITCH']);
    for (const d of [4,6]) assert.equal(await f.execute(d*1440,[],deps),0);
    assert.deepEqual(published,[]);
    assert.equal(await f.execute(6*1440+1,[msg(6*1440+1,'プリンターの購入は入力待ちです')],deps),0);
    assert.equal(published.length,1);
    assert.match(published[0],/プリンター/);
    assert.doesNotMatch(f.status(),/初回に見つけた古い件/);
    assert.deepEqual(inbox,[]);
  }
});
test('初回に古い未完了と新しい未完了が混在しても新しい品目だけを通知',async t => {
  const f = fixture(t), published = [];
  const mouse = msg(3*1440,'マウスを購入してください','request');
  assert.equal(await f.execute(4*1440,[card,mouse],{publish:async p => published.push(p.text)}),0);
  assert.equal(published.length,1);
  assert.match(published[0],/マウス/);
  assert.doesNotMatch(published[0],/プリンター/);
  assert.match(f.status(),/初回に見つけた古い件（通知なし）[\s\S]*プリンター/);
});
test('初回でも最後の動きがちょうど72時間前なら通知する',async t => {
  const f = fixture(t), published = [];
  assert.equal(await f.execute(4*1440,[start,msg(1440,'プリンターの購入は入力待ちです')],
    {publish:async p => published.push(p.text)}),0);
  assert.equal(published.length,1);
  assert.match(published[0],/プリンター/);
  assert.doesNotMatch(f.status(),/初回に見つけた古い件/);
});

test('公開失敗は再送し、成功するまでsentを残さない。再掲だけinboxへ', async t => {
  const f = fixture(t);
  const inbox = [];
  const deps = { addItem: async (...args) => inbox.push(args) };
  assert.equal(await f.execute(1440,[start],{ ...deps,publish: async () => { throw Error(); } }),1);
  assert.deepEqual(f.state().sent,{});
  assert.match(f.status(),/公開失敗/);
  assert.equal(await f.execute(1455,[],deps),0);
  assert.equal(Object.values(f.state().sent)[0].count,1);
  assert.equal(inbox.length,0);
  await f.execute(2895,[],deps);
  assert.equal(inbox.length,1);
  assert.equal(inbox[0][1].kind,'ask');
  assert.equal(f.beat().lastStatus,'ran');
});
test('Driveを作成後に読み戻し、不一致では未送信', async t => {
  const f = fixture(t);
  let calls = 0;
  const drive = { getDriveToken: async () => 'fixture', driveApi: async () => {
    calls++;
    return { json: async () => ({id:'fixture'}), text: async () => '不一致' };
  }};
  await f.execute(1,[card],{config:{driveOutboxFolderId:'fixture'},publish:undefined,drive});
  assert.equal(calls,2);
  assert.deepEqual(f.state().sent,{});
});
test('途中ページ失敗はカーソルを保持し未取得を明示。復旧時に最古のsortKeyで遡る', async t => {
  const f = fixture(t);
  await f.execute(-1,[]);
  assert.match(f.status(),/未完了の購入は0件（確認したチャット1件・発言0件）/);
  const cursors = f.state().cursors;
  const listMessages = async (_,q) => q.cursor ? Promise.reject(Error()) :
    { items:[{...start,sortKey:'older'}],hasMore:true };
  assert.equal(await f.execute(2,[],{listMessages}),1);
  assert.deepEqual(f.state().cursors,cursors);
  assert.match(f.status(),/未取得.*架空部署/);
  assert.doesNotMatch(f.status(),/0件/);
  assert.equal(f.beat().lastStatus,'skipped');
  assert.equal(await f.execute(3,[],{listMessages: async (_,q) => {
    if (!q.cursor) return listMessages(_,q);
    assert.equal(q.cursor,'older');
    assert.equal(q.direction,'before');
    return { items:[] };
  }}),0);
  assert.match(f.status(),/プリンター/);
});
test('候補だけ保存し21日後に本文を落としても長期停滞を検出',async t => {
  const f = fixture(t);
  await f.execute(1,[start,msg(1,'無関係な架空の雑談')]);
  assert.equal(f.state().messages.length,1);
  await f.execute(22*1440,[]);
  assert.equal(f.state().messages.length,0);
  assert.match(Object.keys(f.state().sent)[0],/:STALE$/);
  await f.execute(23*1440,[]);
  assert.equal(Object.values(f.state().sent)[0].count,1);
});
test('設定なしは2、dry-runとreplayは書き込みなし', async t => {
  const f = fixture(t,null);
  assert.equal(await f.execute(0,[]),2);
  assert.match(f.status(),/purchase-watch-chats/);
  const g = fixture(t);
  assert.equal(await g.execute(0,[card],{}, {dryRun:true}),0);
  const file = path.join(g.home,'sample.json');
  fs.writeFileSync(file,JSON.stringify([card,msg(15,'注文しました。注文番号 TEST-1234')]));
  const replay = (...args) => JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL('./purchase-watch.mjs',import.meta.url)),
    'replay','--file',file,'--json',...args],{cwd:g.home}));
  assert.match(replay('--timeline')[0].key,/:NOT_READY$/);
  assert.equal(replay('--at',time(0)+','+time(15))[1].cases[0].status,'ordered');
  assert.equal(fs.existsSync(g.reports),false);
});

test('お届け予定を含む注文実績は有効、購入済みかの問い合わせは新規依頼にしない', () => {
  assert.deepEqual(fold(msg(0,'プリンターは購入してくれた？','request')),[]);
  const [c] = fold(start,msg(3,'プリンターを注文しました（お届け予定は明日）。注文番号 TEST-123456'));
  assert.equal(c.status,'ordered');
});
test('長文末尾の注文証拠も認識し、保存は200文字以内',async t => {
  const f = fixture(t);
  await f.execute(20,[card,msg(15,'プリンターの'+ '架空の説明'.repeat(80)+'です。注文しました。注文番号 TEST-123456')]);
  assert.ok(f.state().messages.every(m => Array.from(m.text).length <= 200));
  assert.match(f.status(),/未完了の購入は0件/);
  assert.deepEqual(f.state().sent,{});
});
test('一部の取得失敗は成功分だけ進める。重複起動を防ぎ古いロックなら再開',async t => {
  const f = fixture(t,[{chatID:'one',name:'試験室甲'},{chatID:'two',name:'試験室乙'}]);
  const lock = path.join(f.reports,'purchase-watch','run.lock');
  fs.mkdirSync(path.dirname(lock),{recursive:true});
  fs.writeFileSync(lock,'test');
  let calls = 0;
  const deps = {listMessages: async id => {
    calls++;
    if (id === 'two') throw Error();
    return { items:[] };
  }};
  await f.execute(1,[],deps);
  assert.equal(calls,0);
  fs.utimesSync(lock,new Date(0),new Date(0));
  assert.equal(await f.execute(2,[],deps),0);
  assert.equal(calls,2);
  assert.deepEqual(f.state().cursors,{one:time(2)});
  assert.match(f.status(),/未取得.*試験室乙/);
  assert.doesNotMatch(f.status(),/0件/);
  assert.equal(f.beat().lastStatus,'ran');
});
test('タスク登録は15分間隔・非表示実行でWhatIf時に登録しない構成', () => {
  const script = fs.readFileSync(new URL('./register-purchase-watch.ps1',import.meta.url),'utf8');
  assert.match(script,/OrgiastPurchaseWatch/);
  assert.match(script,/if \(-not \$GbReports\) \{\s*\$GbReports = Join-Path \$env:USERPROFILE 'gb-reports'\s*\}/);
  assert.equal(script.match(/\$GbReports\s*=/gi).length,1);
  assert.match(script,/\$reportsPath = \[IO.Path\]::GetFullPath\(\$GbReports\)/);
  assert.match(script,/'--reports', \$reportsPath/);
  assert.match(script,/IntervalMinutes = 15,/);
  assert.match(script,/run-hidden\.vbs/);
  assert.match(script,/if \(\$WhatIf\) \{ return \}[\s\S]+Register-ScheduledTask/);
  assert.match(script,/New-TimeSpan -Minutes \$IntervalMinutes/);
});

test('一つの注文番号で別の品目や他案件を閉じない', () => {
  const cases = fold(start,msg(1,'用紙も手配してください','request'),
    msg(2,'プリンターは未注文です。用紙は注文しました。注文番号 TEST-12345'));
  // 同じ段落に未注文がある場合は全品目を保留する。段落が別なら用紙だけ閉じる。
  assert.deepEqual(cases.map(c => c.status),['open','open']);
  const separate = fold(start,msg(1,'用紙も手配してください','request'),
    msg(2,'プリンターは未注文です。\n\n用紙は注文しました。注文番号 TEST-12345'));
  assert.deepEqual(separate.map(c => c.status),['open','ordered']);
  const [original] = fold({ ...start, chatName:config.projects[0] },
    msg(1,'プリンターは未購入。架空の雲庭のプリンターは注文しました。注文番号 TEST-12345'));
  assert.equal(original.status,'open');
});

test('品目なしの追記は購入語・同室・品目から60分以内・活動中の1件に限定', () => {
  const wall = min => msg(min,'購入サイトでログイン待ち');
  assert.equal(fold(start,msg(1,'予約サイトでログイン待ち'))[0].walls.length,0);
  assert.equal(fold(start,wall(60),wall(61))[0].walls.length,1);
  assert.equal(fold(start,{...wall(1),chatID:'別室'})[0].walls.length,0);
  const second = msg(5,'マウスを購入して','request');
  assert.deepEqual(fold(start,second,wall(6)).map(c => c.walls.length),[0,0]);
  assert.deepEqual(fold(start,second,wall(61)).map(c => c.walls.length),[0,1]);
});

test('段落外の壁・入力・期限・価格・完了・番号は混ぜない', () => {
  for (const boundary of ['\n\n','\n- ','\n・','\n1. ','\n①','</li><li>','</p><p>','<br><br>']) {
    const [c] = fold(start,msg(1,['プリンター 8,000円','カード入力をお願いします。ログイン待ち',
      '販売は23:00まで。9,000円','注文しました。注文番号 DEMO-1234'].join(boundary)));
    assert.equal(c.status,'open');
    assert.deepEqual([c.walls,c.humanInput,c.deadlines,c.claimsWithoutNumber],[[],[],[],[]]);
    assert.deepEqual(c.prices.map(p => p.value),[8000]);
  }
  const cases = fold(start,msg(1,'用紙を注文して','request'),msg(2,'- プリンター。ログイン待ち\n- 用紙。カード入力をお願いします'));
  assert.deepEqual(cases.map(c => c.walls.map(w => w.type)),[['login'],['card']]);
});

test('型番の直前20文字と区切りを確認し、型番同士は別名にしない', () => {
  for (const gap of ['、','と','あ'.repeat(21)]) {
    assert.deepEqual(fold(start,msg(1,'プリンター'+gap+'AB-100'))[0].aliases,[]);
  }
  assert.deepEqual(fold(start,msg(1,'プリンター'+'あ'.repeat(20)+'AB-100'))[0].aliases,['AB-100']);
  const cases = fold(msg(0,'AB-100 と CD-E754T が未購入'));
  assert.deepEqual(cases.map(c => c.aliases),[[],[]]);
  assert.equal(fold(msg(0,'CD-E754T が未購入'),msg(1,'CD-E754TB 売り切れ'))[0].walls.length,1);
  assert.equal(fold(msg(0,'AB-100 未購入'),msg(1,'AB-100XYZ 未購入')).length,2);
  assert.equal(fold(msg(0,'AB-100 未購入'),msg(1,'AB-1000 未購入')).length,2);
  assert.deepEqual(fold(msg(0,'プリンターとブロワー AB-100 が未購入')).map(c => c.aliases),[[],['AB-100']]);
});

test('型番と品目の履歴を古いIDへ統合し、旧IDで送った警報は再送しない', () => {
  const code = msg(-10,'AB-100 未購入。ログイン待ち');
  const before = fold(code,card);
  const sent = {[before[1].id+':NOT_READY']:{at:time(0),count:1}};
  const cases = fold(code,card,msg(5,'プリンター AB-100N'),msg(6,'AB-100 販売中'));
  assert.equal(cases.length,1);
  const [c] = cases;
  assert.equal(c.id,before[0].id);
  assert.equal(c.openedAt,code.ts);
  assert.equal(c.item,'プリンター');
  assert.deepEqual(c.mergedIds,[before[1].id]);
  assert.deepEqual(c.evidence.map(e => e.at),[-10,0,5,6].map(time));
  assert.deepEqual(c.walls.map(w => w.type),['login','card']);
  assert.deepEqual(plans(cases,10,sent),[]);
  assert.equal(fold(start,msg(1,'プリンター AB-100'),msg(2,'ブロワー AB-100 は未購入')).length,2);
  assert.equal(fold({...start,chatName:config.projects[0]},msg(1,'架空の雲庭のAB-100 未購入'),
    msg(2,'プリンター AB-100','ai',config.projects[0])).length,2);
});

test('調査だけの依頼や別段落の未購入から開かず、実行依頼は通す', () => {
  for (const verb of ['リストアップ','調べて','確認して','見積','比較']) {
    assert.deepEqual(fold(msg(0,'マウスの購入候補を'+verb+'お願いします','request')),[]);
  }
  assert.equal(fold(msg(0,'マウスを比較して購入してください','request')).length,1);
  assert.deepEqual(fold(msg(0,'マウスです。\n\n未購入です')),[]);
  assert.equal(fold(msg(0,'未購入。確認中。マウスです')).length,1);
});

test('品物の受け取りだけで閉じる', () => {
  for (const noun of ['写真','メッセージ','返信','書類']) {
    assert.equal(fold(start,msg(1,'プリンターの'+noun+'が届きました'))[0].status,'open');
  }
  for (const text of ['購入済み一覧\n・プリンター','プリンター\n\n届きました','写真が届きました']) {
    assert.equal(fold(start,msg(1,text))[0].status,'open');
  }
  // AIの受領報告と、品目が別文の報告はどちらも受領の証拠にならない。
  for (const role of ['ai','human']) assert.equal(fold(start,msg(1,'プリンターです。届きました',role))[0].status,'open');
});

test('ローカル設定を適用し、共有先なしは通知の有無にかかわらず失敗し未送信',async t => {
  const chats = [{chatID:start.chatID,name:config.projects[0]}];
  const f = fixture(t,{chats,projects:config.projects,otherProjects:config.otherProjects,driveOutboxFolderId:''});
  for (const [min,items] of [[-1,[]],[0,[card]]]) {
    assert.equal(await f.execute(min,items,{publish:undefined}),1);
    assert.match(f.status(),/共有フォルダへの通知: 未設定/);
    assert.deepEqual(f.state().sent,{});
  }
  assert.match(f.status(),/架空の星庭/);
  assert.equal(await f.execute(1,[],{publish:undefined},{dryRun:true}),0);
  assert.equal(await f.execute(1,[]),0);
  assert.equal(Object.keys(f.state().sent).length,1);
  const g = fixture(t,{chats,driveOutboxFolderId:'架空の共有先'});
  let folder;
  assert.equal(await g.execute(1,[card],{publish:async p => {folder=p.folderId;}}),0);
  assert.equal(folder,'架空の共有先');
});

test('夜間は6時間以内の期限だけ、朝にほかの警報をまとめる',async t => {
  const f = fixture(t);
  const sent = [];
  const deps = {publish:async p => sent.push(p.text)};
  await f.execute(900,[msg(900,'プリンターが未注文。カード入力をお願いします。販売は12月26日05:00まで')],deps);
  assert.equal(sent.length,1);
  assert.match(sent[0],/販売期限/);
  assert.doesNotMatch(sent[0],/入力が無い/);
  assert.deepEqual(plans(fold(msg(900,'プリンターが未購入。販売は12月26日05:01まで')),900),[]);
  await f.execute(1379,[],deps);
  assert.equal(sent.length,2);
  assert.match(sent[1],/超過/);
  await f.execute(1380,[],deps);
  assert.equal(sent.length,3);
  assert.match(sent[2],/入力が無い/);
  assert.match(sent[2],/入力待ち4時間/);
});

test('同日2通まで、期限到来を許可し、同種の再掲と4時間以内の問い合わせを抑制', () => {
  const cases = fold(msg(0,'プリンター未購入。販売は09:00まで'));
  const state = {};
  const send = min => {
    const [plan] = planNotifications(cases,state,time(min),config);
    recordNotification(plan,state,time(min));
    return plan.alerts[0].level;
  };
  assert.equal(send(0),'near');
  assert.equal(send(60),'passed');
  cases[0].pings.push({id:'架空',at:time(90)});
  assert.deepEqual(plans(cases,90,state.sent),[]);
  const asked = min => msg(min,'プリンターの進捗は？','human');
  const sent = {[fold(start)[0].id+':ASKED:旧']:{at:time(899),count:1}};
  assert.deepEqual(plans(fold(start,asked(1139)),1380,sent),[]);
  assert.equal(plans(fold(start,asked(1140)),1380,sent)[0].alerts[0].type,'ASKED');
  assert.deepEqual(plans(fold(start,asked(300)),300,{[fold(start)[0].id+':ASKED:旧']:{at:time(0),count:1}}),[]);
});

test('逐次処理と一括処理が一致し、15分刻みの再生で時刻・案件・理由・推奨・通数を集計',t => {
  const messages = [msg(901,'プリンター未購入。売り切れ'),msg(910,'プリンターの進捗は？','human')];
  const reducer = createReducer(config);
  for (const m of messages) reducer.push(m);
  assert.deepEqual(reducer.cases(),fold(...messages));
  const f = fixture(t,{chats:[{chatID:start.chatID,name:config.projects[0]}],projects:config.projects});
  const file = path.join(f.home,'fixture.json');
  fs.writeFileSync(file,JSON.stringify(messages));
  const result = JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL('./purchase-watch.mjs',import.meta.url)),
    'replay','--file',file,'--simulate','--local',path.join(f.home,'.claude','purchase-watch-chats.json'),
    '--from',time(900),'--to',time(1500),'--json']));
  assert.equal(result.total,1);
  assert.equal(result.dailyAverage,1);
  assert.equal(result.counts[0].count,1);
  assert.deepEqual(result.notifications,[{id:reducer.cases()[0].id,at:time(1380),item:'プリンター',
    project:config.projects[0],types:['SWITCH','ASKED'],reasons:['販売終了・在庫切れ'],recommendation:1}]);
  assert.equal(fs.existsSync(f.reports),false);
});

test('引用はチャット名と先頭40文字、推奨と質問には買い方を明記', () => {
  const m = msg(0,card.text+'🌱'.repeat(50));
  const [c] = fold(m);
  const excerpt = Array.from(m.text).slice(0,40).join('');
  assert.equal(c.evidence[0].excerpt,excerpt);
  const text = renderAlert(alerts(c),c,time(0),config);
  assert.ok(text.includes(m.chatName+' 発言ID '+m.id+' 「'+excerpt+'」'));
  assert.match(text,/推奨: 3\. 使う本人が現地か通販で買い、立替精算にする/);
  assert.match(text,/聞くなら1回だけ.*使う本人が現地か通販で買い、立替精算にする/);
});

test('長文の保存後も段落を区別し、同じ段落の品目前の信号は拾う',async t => {
  const f = fixture(t);
  const report = msg(1,['余談'.repeat(120),'販売は19:00まで。プリンターの状況です。',
    'カード入力をお願いします。','注文しました。注文番号 DEMO-12345'].join('\r\n\r\n'));
  await f.execute(1,[start,report]);
  const [c] = fold(...f.state().messages);
  assert.equal(c.status,'open');
  assert.deepEqual(types(c,1),['DEADLINE']);
  assert.deepEqual(c.evidence,fold(start,report)[0].evidence);
  assert.ok(Array.from(f.state().messages[1].text).length <= 200);
});

test('公開設定に個別案件と共有先を残さず、旧配列設定でも未設定を明示',async t => {
  const defaults = JSON.parse(fs.readFileSync(new URL('../config/purchase-watch.json',import.meta.url)));
  assert.deepEqual(defaults.projects,[]);
  assert.deepEqual(defaults.otherProjects,[]);
  assert.equal(defaults.driveOutboxFolderId,'');
  const f = fixture(t);
  assert.equal(await f.execute(1,[card],{publish:undefined}),1);
  assert.match(f.status(),/共有フォルダへの通知: 未設定/);
  assert.equal(fs.existsSync(path.join(f.reports,'push-outbox')),false);
  assert.equal(await f.execute(2,[]),0);
  assert.equal(Object.keys(f.state().sent).length,1);
});

test('購入してよいかの確認と実行を区別し、写真の話に続く品物の到着は認識', () => {
  assert.deepEqual(fold(msg(0,'マウスを購入してよいか確認して','request')),[]);
  assert.equal(fold(msg(0,'マウスを確認してから注文して','request')).length,1);
  // 同じ文でもAIでは閉じず、人による品物の到着報告は有効。
  const text = '写真を確認し、プリンターが届きました';
  assert.equal(fold(start,msg(1,text))[0].status,'open');
  assert.equal(fold(start,msg(1,text,'human'))[0].status,'delivered');
});

test('受領は人の同一文の報告に限定し、依頼者だけが同一文で取りやめられる', () => {
  const coded = msg(0,'プリンター ZX-876 を購入してください','request');
  for (const role of ['human','request']) {
    for (const text of ['プリンターが届いた','ZX-876を受け取りました','プリンタが届きました。']) {
      assert.equal(fold(coded,msg(1,text,role))[0].status,'delivered',text);
      assert.equal(fold(coded,msg(1,text))[0].status,'open',text);
    }
    for (const text of ['プリンターの書類が届いた','プリンタの写真が、届いた','プリンタの写真を受け取りました','プリンタが届いたわけではない',
      'プリンタが届いたとのこと','プリンタが届きましたか','プリンタが届いたら連絡して','ZX-876です。届いた']) {
      assert.equal(fold(coded,msg(1,text,role))[0].status,'open',text);
    }
  }
  assert.equal(fold(coded,msg(1,'ZX-876は取りやめてください','request'))[0].status,'cancelled');
  assert.equal(fold(coded,msg(1,'プリンタです。中止してください','request'))[0].status,'open');
  assert.equal(fold(coded,msg(1,'プリンタは中止してください','human'))[0].status,'open');
});

test('未完了語は同じ段落の全ての終了判定を止め、独立した段落の証拠は通す', () => {
  for (const pending of ['未購入','注文が確定していません','入力待ち','止まっています']) {
    for (const [text,role,status] of [['プリンタが届いた','human','delivered'],['プリンタは中止','request','cancelled'],
      ['プリンタを注文しました。注文番号 TEST-00001','ai','ordered']]) {
      assert.equal(fold(start,msg(1,text+'。'+pending,role))[0].status,'open',pending);
      assert.equal(fold(start,msg(1,text+'。\n\n'+pending,role))[0].status,status,pending);
    }
  }
  assert.equal(fold(start,msg(1,'プリンタを注文しました。\n\n注文番号 TEST-00001。入力待ち'))[0].status,'open');
});

test('HTMLの単一の購入報告は明細・注意書きが続いても番号を結び付ける', () => {
  const number = '123456-20260102-0123456789';
  const html = '<p>プリンタの購入が完了しました。</p><ul><li><strong>注文番号</strong>：'+number+
    '</li><li>型番 ZX-876</li><li>合計 8,000円</li><li>お届け予定は翌日</li>'+
    '<li>注文は締切前に完了</li><li>個人用のアカウントは使っていません</li></ul>';
  const [c] = fold(start,msg(5,html));
  assert.equal(c.status,'ordered');
  assert.equal(c.orderNumber,number);
  assert.deepEqual(c.claimsWithoutNumber,[]);
  assert.equal(fold(start,msg(5,html.replace(number,'')))[0].status,'open');
  assert.equal(fold(start,msg(5,'プリンタを購入しました。\n\n補足\n\n明細\n\n注文番号 '+number))[0].status,'ordered');
});

test('複数の完了品目または番号があれば隣接まで。各番号を直前の見出しに対応させる', () => {
  const both = text => fold(start,msg(1,'用紙を購入して','request'),msg(2,text));
  const a = 'プリンタを購入しました。', b = '用紙を注文しました。';
  const x = '注文番号 TEST-00001', y = '注文番号 TEST-00002';
  const join = (...lines) => lines.join('\n\n');
  assert.deepEqual(both(join(a,x,b,y)).map(c => c.orderNumber),['TEST-00001','TEST-00002']);
  assert.deepEqual(both(join(a,'補足',b,x)).map(c => c.status),['open','ordered']);
  assert.equal(both(join(a,'補足',x,y))[0].status,'open');
  assert.equal(both(join(a,'補足',x+'。'+y))[0].status,'open');
  assert.equal(both(join(a,x,'補足',y))[0].orderNumber,'TEST-00001');
});

test('他案件名が見出しや末尾だけにあっても元の件には足さず、明記した案件は維持', () => {
  const original = {...start,chatName:config.projects[0]};
  for (const text of ['架空の雲庭\n\nプリンター未購入。ログイン待ち','プリンター未購入。ログイン待ち\n\n架空の雲庭']) {
    const cases = fold(original,msg(1,text,'ai',config.projects[0]));
    assert.deepEqual(cases.map(c => [c.project,c.walls.length,c.evidence.length]),[['架空の星庭',0,1],['架空の雲庭',1,1]]);
  }
  assert.equal(fold(original,msg(1,'架空の雲庭\n\nプリンターが届いた','human'))[0].status,'open');
  assert.equal(fold(original,msg(1,'架空の雲庭\n\n架空の星庭のプリンターが届いた','human'))[0].status,'delivered');
  const separate = fold(start,msg(1,'架空の雲庭\n\nプリンター未注文'),msg(2,'プリンターが届いた','human'));
  assert.deepEqual(separate.map(c => c.status),['delivered','open']);
});

test('過去の未完了と容量条件からは開かず、現在の未完了・単独の部品依頼は開く', () => {
  for (const text of ['未購入だった','未注文でした','未注文だった','購入が完了していませんでした']) {
    assert.deepEqual(fold(msg(0,'マウスは'+text)),[]);
    assert.equal(fold(msg(0,'マウスは'+text+'。今も未購入です')).length,1);
  }
  assert.deepEqual(fold(msg(0,'パソコン メモリ16 GB SSD 1TBを購入して','request')).map(c => c.item),['パソコン']);
  assert.deepEqual(extractItems('パソコン メモリ16GB SSD512GB',config),['パソコン']);
  assert.deepEqual(extractItems('メモリ16GB、SSD 1TB',config),[]);
  assert.deepEqual(extractItems('メモリ16GB',config),['メモリ']);
  assert.deepEqual(extractItems('SSD 1TB',config),['SSD']);
  assert.deepEqual(extractItems('パソコンとSSD',config),['パソコン','SSD']);
});

test('壁・入力待ち・期限に判定文の先頭60文字を保持し事実欄に引用', () => {
  const wait = 'カード入力をお願いします。';
  const wall = '🌱'.repeat(61)+'アカウントが凍結。';
  const deadline = '販売は19:00まで。';
  const [c] = fold(start,msg(1,'プリンターです。'+wait+wall+deadline));
  assert.deepEqual(c.walls.map(w => w.quote),[wait,'🌱'.repeat(60)]);
  assert.equal(c.humanInput[0].quote,wait);
  assert.equal(c.deadlines[0].quote,deadline);
  const facts = plans([c],1)[0].text.split('買い方を替える')[0];
  for (const q of [wait,'🌱'.repeat(60),deadline]) assert.ok(facts.includes('「'+q+'」'));
});

test('4回目を最終再掲としてinboxへ送り、経過時間だけでは5回目を出さない',async t => {
  const f = fixture(t), inbox = [], sent = [];
  const deps = {addItem:async (_,p) => inbox.push(p.text),publish:async p => sent.push(p.text)};
  for (const d of [1,2,3,4,5,7,10]) assert.equal(await f.execute(d*1440,d===1?[start]:[],deps),0);
  assert.equal(sent.length,4);
  assert.ok(sent.slice(0,3).every(s => !s.includes('これが最後の再掲')));
  assert.match(sent[3],/これが最後の再掲/);
  assert.equal(inbox.at(-1),sent[3]);
  assert.equal(Object.values(f.state().sent)[0].count,4);
});

test('上限後は新しい種類の壁・催促・期限ごとに一度のみSWITCHを再開', () => {
  const prior = msg(1,'プリンターはログイン待ち。販売は12月31日19:00まで');
  const at = 5*1440;
  const key = fold(start)[0].id+':SWITCH';
  for (const [text,role,expected] of [['ログイン待ち','ai',false],['販売は12月31日19:00まで','ai',false],
    ['確認中','ai',false],['アクセスが集中','ai',true],['進捗は？','human',true],['販売は12月31日20:00まで','ai',true]]) {
    const state = {sent:{[key]:{at:time(at),count:4}}};
    const cases = fold(start,prior,msg(at+1,'プリンターの'+text,role));
    const current = plans(cases,at+1440,state.sent);
    assert.equal(current.some(p => p.alerts.some(a => a.type==='SWITCH')),expected,text);
    if (text === 'アクセスが集中') assert.match(current[0].text.split('買い方を替える')[0],/「プリンターのアクセスが集中」/);
    for (const plan of current) recordNotification(plan,state,time(at+1440));
    assert.ok(plans(cases,at+3*1440,state.sent).every(p => p.alerts.every(a => a.type!=='SWITCH')));
  }
});

test('15日5700発言の再生は15秒以内で、発言のない時刻にも切替と再掲を行う',t => {
  const f = fixture(t);
  const file = path.join(f.home,'simulation.json');
  const messages = Array.from({length:5700},(_,i) => msg(Math.floor(i*15*1440/5700),
    i===0 ? 'プリンター未購入。ログイン待ち' : i%5 ? '架空の雑談' : 'プリンターの確認中'));
  fs.writeFileSync(file,JSON.stringify(messages));
  const startAt = performance.now();
  const result = JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL('./purchase-watch.mjs',import.meta.url)),
    'replay','--file',file,'--simulate','--to',time(15*1440),'--json'],{timeout:15000}));
  assert.ok(performance.now()-startAt<15000);
  assert.deepEqual(result.notifications.map(n => n.at),[1,2,3,5].map(d => time(d*1440)));
  assert.equal(result.total,4);
  assert.equal(result.days,15);
});

const approve = msg(0,'このまま発注する','request');
const running = msg(5,'承認が完了し、注文を実行中です。注文番号が取れたら報告します');
const failedOrder = msg(1440,'注文は成立していない可能性が高い');
const numberedDone = min => msg(min,'注文しました。注文番号 TEST-98765');

test('短い承認から実行中、繰り返しの約束、翌朝の不成立を一件で追う', () => {
  const cases = fold(approve,running,msg(55,'注文番号が確認できたらお知らせします'),failedOrder);
  assert.equal(cases.length,1);
  const [c] = cases;
  assert.equal(c.item,'品目未特定');
  assert.equal(c.label,approve.text);
  assert.equal(c.promised.at,time(5));
  assert.equal(c.failed.at,time(1440));
  assert.deepEqual(types(c,184),[]);
  assert.deepEqual(types(c,185),['PROMISED','SWITCH']);
  assert.deepEqual(alerts(c,185)[1].reasons,['番号の約束から3時間']);
  assert.match(plans(cases,185)[0].text,/08:05 『注文番号が取れたら報告』と書いてから3時間、番号なし/);
  assert.ok(alerts(c,1440)[1].reasons.includes('注文が成立していないと判明'));
  assert.equal(evaluateCase(c,time(65),{...config,promiseHours:1})[0].type,'PROMISED');
});

test('約束は同段落の品目を優先し、番号ありと人の発言を除外する', () => {
  const cases = fold(start,msg(1,'プリンタは確認中。\n\nマウスです。注文番号が届いたら連絡します'));
  assert.equal(cases[0].promised,undefined);
  assert.equal(cases[1].promised.at,time(1));
  for (const text of ['注文番号が出たら書きます','発注を再開','購入を開始しました','注文を進めています']) {
    assert.ok(fold(msg(1,text))[0].promised);
    assert.deepEqual(fold({...msg(1,text),ai:false}),[]);
    assert.deepEqual(fold(msg(1,text+'。注文番号 TEST-98765')),[]);
  }
  assert.equal(fold(start,running)[0].promised.at,time(5));
  const many = fold(start,msg(1,'マウスを購入して','request'),running);
  assert.equal(many.length,3);
  assert.equal(many[2].label,Array.from(running.text).slice(0,40).join(''));
  assert.ok(many[2].promised);
});

test('未特定の完了は同室で別件を挟まない場合だけ時間を越えて反映', () => {
  assert.equal(fold(running,numberedDone(720))[0].status,'ordered');
  assert.equal(fold(running,{...numberedDone(720),chatID:'架空別室'})[0].status,'open');
  const other = msg(8,'マウスを注文して','request');
  assert.equal(fold(running,other,numberedDone(720))[0].status,'open');
  assert.equal(fold(running,msg(720,'マウスを購入しました。注文番号 TEST-98765'))[0].status,'ordered');
});

test('未知の品名は括弧、追加と再注文に対応し、手配・一般語・数値・動詞は除外', () => {
  for (const text of ['では、星形留め具（大）を追加購入してください','星形留め具の再注文をお願いします','星形留め具を発注する']) {
    assert.equal(fold(msg(0,text,'request'))[0].item,'星形留め具');
  }
  assert.equal(fold(msg(0,'星形留め具を購入。注文番号が取れたら報告します'))[0].item,'星形留め具');
  for (const word of [...config.genericStop,'３２１','123','検討した','取り寄せる','あ','あ'.repeat(21)]) {
    assert.deepEqual(fold(msg(0,word+'を購入してください','request')),[],word);
  }
  assert.deepEqual(fold(msg(0,'星形留め具を手配してください','request')),[]);
});

test('短い承認を直後60分のAIの品目に割り当て、期限外や質問は除く', () => {
  for (const text of ['このまま発注する','注文する','購入する','発注して']) {
    const cases = fold(msg(0,text,'request'),msg(60,'マウスを確認中です'));
    assert.deepEqual(cases.map(c => c.item),['マウス']);
    assert.equal(cases[0].openedAt,time(0));
  }
  assert.equal(fold(approve,msg(61,'マウスを確認中です'))[0].item,'品目未特定');
  assert.deepEqual(fold(msg(0,'本当に発注する？','request')),[]);
  assert.deepEqual(fold(msg(0,'調査してから発注する','request')),[]);
});

test('不成立はAIの各表現で即時切替、人の推測は除く', () => {
  for (const text of ['注文は成立していない','注文は完了していない','注文は確定していない','注文が通っていない','注文が入っていない',
    ...['存在しない','届いていない','ない','見当たらない'].map(v => '注文確認メールが'+v)]) {
    const [c] = fold(start,msg(300,text));
    assert.equal(c.failed.at,time(300));
    assert.deepEqual(alerts(c,300)[0].reasons,['注文が成立していないと判明']);
    assert.equal(fold(start,msg(1,text,'human'))[0].failed,undefined);
  }
});

test('別の語の一部を品目にせず単独の品目を残す', () => {
  assert.deepEqual(extractItems('カメラマン モニタリング カバーする カバーできる 蓋然性 インクルード リンク インクリ',config),[]);
  assert.deepEqual(extractItems('カメラ モニタ モニター カバー 蓋 インク',config),['カメラ','モニター','カバー','蓋','インク']);
});

const discoveredRoom = (n, min) => ({
  id:'架空室'+n, title:'試験室'+n, network:config.discover.network, lastActivity:time(min),
  participants:[{id:config.discover.participantIdPrefix+'架空係',fullName:'架空の自動係'}]
});

test('固定なしでも毎回発見し、14日分とAI判定を保存して翌朝の不成立を拾う',async t => {
  const f = fixture(t,[]);
  let calls = 0;
  const deps = {addItem:async () => ({}),listChats:async () => { calls++; return {items:[discoveredRoom(1,0)]}; }};
  const items = [msg(-14*1440-1,'用紙を購入して','request'),msg(-14*1440,'マウスを購入して','request'),
    approve,running].map(m => ({...m,sender:'架空の自動係'}));
  assert.equal(await f.execute(0,items,deps),0);
  assert.equal(await f.execute(1440,[{...running,sender:''},{...failedOrder,sender:'別の自動係'}],deps),0);
  assert.equal(calls,2);
  assert.match(f.status(),/自動発見1本/);
  const saved = f.state().messages;
  assert.deepEqual(saved.map(m => m.ai),[false,false,true,true]);
  assert.ok(reduceCases(saved,config).some(c => c.promised && c.failed));
});

test('発見失敗時は固定分を確認して終了1、復旧時は重複取得しない',async t => {
  const f = fixture(t);
  assert.equal(await f.execute(1,[start],{listChats:async () => {throw Error();}}),1);
  assert.match(f.status(),/チャットの自動発見: 失敗（固定1本だけ確認）/);
  assert.equal(f.state().cursors[start.chatID],time(1));
  const room = discoveredRoom(2,1);
  assert.equal(await f.execute(2,[],{listChats:async () => ({items:[room,room,{...room,id:start.chatID}]})}),0);
  assert.match(f.status(),/取得できたチャット 2\/2/);
});

test('同時取得は6本まで、時間切れと未着手のカーソルを保持して次回復旧',async t => {
  const chats = Array.from({length:10},(_,i) => ({chatID:'架空室'+i,name:'試験室'+i}));
  const f = fixture(t,chats);
  assert.equal(await f.execute(0,[]),0);
  const controller = new AbortController();
  let active = 0, peak = 0, started = 0;
  const listMessages = async id => {
    peak = Math.max(peak,++active);
    if (++started === 7) controller.abort();
    if (id !== chats[0].chatID) return new Promise(() => {});
    await Promise.resolve();
    active--;
    return {items:[]};
  };
  assert.equal(await f.execute(1,[],{listMessages,fetchSignal:controller.signal}),1);
  assert.equal(peak,6);
  assert.equal(started,7);
  assert.match(f.status(),/チャット取得時間超過/);
  assert.match(f.status(),/未取得: 試験室1.*試験室9/);
  assert.equal(f.state().cursors[chats[0].chatID],time(1));
  for (const c of chats.slice(1)) assert.equal(f.state().cursors[c.chatID],time(0));
  assert.equal(await f.execute(2,[]),0);
  assert.deepEqual([...new Set(Object.values(f.state().cursors))],[time(2)]);
});

test('番号だけ届けば約束の警報を止め、語彙外の品名付き完了は該当する件だけ閉じる', () => {
  const [waiting] = fold(running,msg(150,'注文番号 TEST-98765'));
  assert.equal(waiting.status,'open');
  assert.deepEqual(types(waiting,185),[]);
  const cases = fold(msg(0,'星形留め具を購入して','request'),msg(1,'月形留め具を購入して','request'),
    msg(300,'月形留め具を注文しました。注文番号 TEST-98765'));
  assert.deepEqual(cases.map(c => c.status),['open','ordered']);
});

test('発見が無応答でも固定チャットの確認時間を残す',async t => {
  const f = fixture(t);
  await f.execute(0,[]);
  const controller = new AbortController();
  const listChats = () => { controller.abort(); return new Promise(() => {}); };
  assert.equal(await f.execute(1,[start],{listChats,discoverySignal:controller.signal}),1);
  assert.match(f.status(),/チャットの自動発見: 失敗（固定1本だけ確認）/);
  assert.equal(f.state().cursors[start.chatID],time(1));
  assert.match(f.status(),/プリンター/);
});

test('店名・期間・記号・配送や状態の句は品名にせず、依頼と約束を残す', () => {
  const settings = {...config,genericStopSites:[...config.genericStopSites,'架空星店','架空月市場']};
  for (const word of ['架空星店','架空星店で明日着','架空月市場などで新品','架空月市場など','中古の星形留め具',
    '2026-01-02〜01-05','１２月３日','【星形留め具】','「星形留め具」','本日着','新品','中古']) {
    for (const m of [msg(0,word+'を注文してください','request'),msg(0,word+'を購入。注文番号が出たら報告します')]) {
      assert.deepEqual(reduceCases([m],settings).map(c => c.item),['品目未特定'],word);
    }
  }
  for (const text of ['架空星店で明日着を注文','架空月市場などで新品を購入']) {
    assert.deepEqual(fold(msg(0,text,'request')).map(c => c.item),['品目未特定']);
  }
  assert.equal(fold(msg(0,'架空星店でマウスを注文してください','request'))[0].item,'マウス');
  assert.equal(fold(msg(0,'星形留め具を注文してください','request'))[0].item,'星形留め具');
});

test('仕事の発注は宛先と同じ文の語で除外し、別文の購入は通す', () => {
  for (const word of ['９９９へ','998への','PCへ','AIに','担当へ','担当者への','PRの','指示の','ルールの','タスクの','調査の','作業の']) {
    const text = 'マウスの'+word+'発注依頼をお願いします';
    assert.deepEqual(fold(msg(0,text,'request')),[],word);
    assert.deepEqual(fold(msg(0,'マウスの'+word+'発注を再開')),[],word);
    assert.deepEqual(fold(msg(0,text+'。トナーを発注して','request')).map(c => c.item),['トナー']);
  }
});

test('状況照会は既存の件だけに記録し、買い忘れの指摘なら新規でも拾う', () => {
  for (const text of ['プリンターの発注状況を報告して','プリンターはもう発注した？','どうなった？',
    ...['済み','したか','したの','予定','履歴','確認','番号','確認メール'].map(t => 'プリンターの注文'+t+'を報告して')]) {
    const question = msg(90,text,'request');
    assert.deepEqual(fold(question),[],text);
    assert.deepEqual(types(fold(start,question)[0],90),['ASKED'],text);
  }
  const generic = msg(1,'星形留め具を購入して','request');
  for (const text of ['星形留め具はもう発注した？','星形留め具はどうなった？','星形留め具を買ってないんじゃない？']) {
    assert.deepEqual(fold(start,generic,msg(90,text,'request')).map(c => c.pings.length),[0,1]);
  }
  for (const prefix of ['','プリンターを']) {
    const question = msg(90,prefix+'買ってないんじゃない？','request');
    assert.equal(fold(question).length,1);
    assert.deepEqual(fold(start,question).map(c => c.pings.length),[1]);
  }
  assert.equal(fold(msg(0,'プリンターを発注してください','request')).length,1);
  assert.deepEqual(fold(start,msg(1,'マウスを購入して','request'),msg(2,'どうなった？','request')).map(c => c.pings.length),[0,0]);
});

test('冒頭200字の代筆表示は保存時と再生時にAIとして扱う',async t => {
  const settings = {...config,aiNames:['架空自動係']};
  for (const mark of ['（2026-01-03 10:00・架空自動係から）','AIが代理で送信','架空自動係経由']) {
    const delegated = text => ({...msg(2,mark+'\n'+text,'request'),ai:false});
    assert.deepEqual(reduceCases([delegated('マウスを注文して')],settings),[]);
    const [c] = reduceCases([start,delegated('プリンターは中止。プリンターはどうなった？')],settings);
    assert.equal(c.status,'open');
    assert.equal(c.pings.length,0);
    assert.ok(reduceCases([delegated('マウスの注文を進めています')],settings)[0].promised);
  }
  const f = fixture(t);
  await f.execute(3,[msg(1,'AIが代理で送信\n'+'あ'.repeat(201)+'。マウスを購入して','request')]);
  assert.equal(f.state().messages[0].ai,true);
  assert.equal(f.state().messages[0].fromKim,false);
  assert.deepEqual(fold(...f.state().messages),[]);
  assert.equal(fold(msg(0,'あ'.repeat(200)+'AIが代理で送信。マウスを購入して','request')).length,1);
});

test('未特定は最終活動から24時間、品名つき約束は60分まで同室で統合', () => {
  const again = min => msg(min,'購入する','request');
  const named = min => msg(min,'星形留め具を注文。注文番号が取れたら報告します');
  const [c] = fold(running,again(1445),again(2885));
  assert.equal(c.evidence.length,3);
  assert.equal(fold(running,again(1446)).length,2);
  assert.equal(fold(running,{...again(10),chatID:'架空の遠い部屋'}).length,2);
  assert.equal(fold(running,named(66)).length,2);
  assert.equal(fold(running,{...named(65),chatID:'架空の遠い部屋'}).length,2);
  const merged = fold(running,again(1445),named(1505));
  assert.deepEqual(merged.map(c => c.item),['星形留め具']);
  assert.equal(merged[0].promised.at,time(5));
  assert.ok(types(merged[0],1505).includes('PROMISED'));
  const existing = fold(start,again(5),msg(65,'プリンターの注文を進めています'));
  assert.equal(existing.length,1);
  assert.equal(existing[0].evidence.length,3);
  assert.ok(existing[0].promised);
});

test('語彙外と未特定はSWITCHを2回までにし、催促・入力待ち・期限超過は残す', () => {
  for (const m of [approve,msg(0,'星形留め具を購入して','request'),start]) {
    const cases = fold(m);
    const state = {};
    const switches = [];
    for (const day of [1,2,3,5]) {
      for (const plan of plans(cases,day*1440,state.sent)) {
        switches.push(...plan.alerts.filter(a => a.type === 'SWITCH'));
        recordNotification(plan,state,time(day*1440));
      }
    }
    assert.equal(switches.length,m === start ? 4 : 2);
    assert.ok(switches.at(-1).finalRepeat);
    if (m === start) continue;
    const updated = fold(m,msg(6*1440,'どうなった？','request'),
      msg(6*1440+1,'注文を進めています。購入にはカードの入力をお願いします。販売は本日07:00まで'));
    assert.deepEqual(plans(updated,6*1440+2,state.sent).flatMap(p => p.alerts.map(a => a.type)),['NOT_READY','DEADLINE','ASKED']);
  }
});

test('複数件を一括公開して成功時だけ全件を記録し、再掲と再生も1通にする',async t => {
  const f = fixture(t);
  const messages = [start,msg(0,'マウスを購入して','request')];
  messages[1].id = '架空の別発言';
  const sent = [], inbox = [];
  const deps = {publish:async p => sent.push(p),addItem:async (_,p) => inbox.push(p)};
  assert.equal(await f.execute(1440,messages,{publish:async () => false}),1);
  assert.deepEqual(f.state().sent,{});
  assert.equal(fs.existsSync(path.join(f.reports,'push-outbox')),false);
  assert.equal(await f.execute(1455,[],deps),0);
  assert.equal(sent.length,1);
  assert.equal(sent[0].name,'purchase-watch-20261226-0815.md');
  const local = f.read('push-outbox/'+sent[0].name);
  let shared = local;
  for (const m of messages) {
    assert.ok(local.includes('発言ID '+m.id+' 「'+m.text+'」'));
    shared = shared.replace(' 「'+m.text+'」','');
  }
  assert.equal(sent[0].text,shared+'\n発言の本文は、このチャットの発言IDで確かめる\n');
  assert.match(sent[0].text,/^# .*2件/);
  for (const word of ['プリンター','マウス']) assert.match(sent[0].text,new RegExp('## .*'+word));
  for (const word of ['完了の条件','未注文のあいだ','この道具は']) assert.equal(sent[0].text.split(word).length,2);
  assert.equal(Object.keys(f.state().sent).length,2);
  assert.equal(await f.execute(2895,[],deps),0);
  assert.equal(inbox.length,1);
  assert.equal(inbox[0].text,sent[1].text);
  const file = path.join(f.home,'fixture.json');
  fs.writeFileSync(file,JSON.stringify(messages));
  const args = [fileURLToPath(new URL('./purchase-watch.mjs',import.meta.url)),'replay','--file',file,'--simulate','--to',time(1440)];
  const result = JSON.parse(execFileSync(process.execPath,[...args,'--json']));
  assert.deepEqual([result.total,result.totalCases,result.dailyAverage],[1,2,1]);
  assert.equal(result.files[0].count,2);
  assert.equal(result.notifications.length,2);
  assert.match(execFileSync(process.execPath,args,{encoding:'utf8'}),/合計 1通 2件 1日平均 1.00通/);
});

test('架空の取引IDなどは英小文字を保ち、完了の断言と揃ったときだけ閉じる', () => {
  for (const label of ['注文番号','注文ID','取引ID','取引番号','受注番号','オーダー番号']) {
    const proof = label + ' z123456789';
    const [c] = fold(start,msg(1,'プリンターを注文しました。' + proof));
    assert.deepEqual([c.status,c.orderNumber],['ordered','z123456789']);
    for (const s of [proof,'注文しましたか？'+proof,'注文しました。'+label+' abc123','未購入。注文しました。'+proof])
      assert.equal(fold(start,msg(1,s))[0].status,'open',s);
    assert.deepEqual(extractItems('プリンター '+label+' AB1234Z',config),['プリンター']);
  }
});

test('架空の別の台を最初の言及から追跡し、後続の注文で閉じる', () => {
  for (const counter of ['台','個','件','つ']) {
    const cases = fold(start,msg(1,'プリンターの２台目は青色です。'),
      msg(5,'プリンターの2台目を準備します。'),
      msg(8,'プリンターの１'+counter+'目を注文しました。取引ID z123456789'));
    assert.deepEqual(cases.map(c => [c.item,c.status,c.openedAt]),[
      ['プリンター','ordered',time(0)],['プリンター 2台目','open',time(1)]]);
    assert.equal(cases[1].orderNumber,undefined);
    const after = reduceCases([msg(9,'プリンターの2台目を注文しました。受注番号 xy-123456')],config,cases);
    assert.deepEqual(after.map(c => c.orderNumber),['z123456789','xy-123456']);
  }
});

test('架空の同一発言の次の台と、14日以内の同じチャット・品目だけを分ける', () => {
  const done = 'プリンター1台目を注文しました。取引ID z123456789。';
  for (const word of ['準備','承認','これから','続けて','次に']) {
    const cases = fold(start,msg(2,done+word+'、３台目に進みます。'));
    assert.deepEqual(cases.map(c => [c.item,c.status]),[['プリンター','ordered'],['プリンター 3台目','open']]);
  }
  const prep = msg(1,'プリンターの2台目を準備します。');
  const limit = 14*1440+1;
  assert.equal(fold(start,prep,msg(limit,done)).length,2);
  for (const other of [{...prep,chatID:'架空の別室'},msg(1,'マウス2台目の準備。'),
    msg(1,'プリンターの２台目は青色。'),msg(1,'プリンターの１台目を準備。'),msg(0,prep.text)]) {
    assert.deepEqual(fold(start,other,msg(limit,done)).map(c => c.status),['ordered'],other.text);
  }
  assert.equal(fold(start,prep,msg(2,'プリンターを注文しました。注文ID abc12345')).length,1);
  assert.equal(fold(start,prep,msg(2,'プリンター1台目を注文しました。'))[0].status,'open');
});

test('架空の注文カードの承認待ちは同じ段落の品目だけ未注文・人の入力待ちにする', () => {
  for (const wait of ['注文カードを開いてご承認ください','承認いただけますでしょうか','承認をお願いします']) {
    const [c] = fold(msg(1,'プリンターの件です。\n'+wait+'。'));
    assert.equal(c.status,'open');
    assert.equal(c.humanInput.length,1);
    assert.deepEqual(types(c,1),['NOT_READY']);
    const done = 'プリンターを注文しました。取引番号 abc12345。';
    assert.equal(fold(start,msg(1,done+wait))[0].status,'open');
    const [separate] = fold(start,msg(1,done+'\n\n'+wait));
    assert.deepEqual([separate.status,separate.humanInput.length],['ordered',0]);
  }
});

test('架空の1台目の注文と2台目の承認待ちが同じ段落でも分離する', () => {
  const cases = fold(start,msg(1,'プリンターの1台目を注文しました。取引ID z123456789。続けて2台目の注文カードをご承認ください。'));
  assert.deepEqual(cases.map(c => [c.item,c.status]),[['プリンター','ordered'],['プリンター 2台目','open']]);
  assert.deepEqual(types(cases[1],1),['NOT_READY']);
});

test('架空の別の台の準備があっても、注文した台の未注文・入力待ちは取り消さない', () => {
  for (const hold of ['1台目は未注文です。','入力待ちです。','1台目の承認をお願いします。']) {
    const cases = fold(start,msg(1,'プリンター1台目を注文しました。注文ID abc12345。'+hold+'2台目の注文カードをご承認ください。'));
    assert.deepEqual(cases.map(c => c.status),['open'],hold);
  }
});

test('架空の長文を保存して再開しても別の台の承認待ちが残る', () => {
  const prep = msg(1,'架空の連絡。'.repeat(50)+'プリンター2台目の注文カードを用意しました。ご承認ください。');
  const initial = fold(start,candidateMessage(prep,config));
  const cases = reduceCases([msg(60,'プリンター1台目を購入しました。オーダー番号 aBc-12345')],config,initial);
  assert.deepEqual(cases.map(c => [c.status,c.humanInput.length]),[['ordered',0],['open',1]]);
  assert.equal(cases[1].humanInput[0].at,time(1));
});

test('架空の機器は未購入一覧や作業では開かず、本人依頼・番号の約束・承認待ちで開く', () => {
  for (const item of ['メモリ','SSD','サーバー']) {
    assert.deepEqual(fold(msg(0,item+'の購入作業を開始しました。')),[]);
    assert.deepEqual(fold(msg(0,item+'を購入してください','other')),[]);
    for (const text of ['未購入：マウス、'+item, item+'の点検中。マウスは未購入です。',
      item+'の設定中。マウスの注文カードをご承認ください。',
      item+'の設定中。マウスの注文番号が取れたら報告します。']) {
      assert.deepEqual(fold(msg(0,text)).map(c => c.item),['マウス'],text);
    }
    const request = msg(0,item+'を購入してください','request');
    assert.deepEqual(fold(request).map(c => c.item),[item]);
    assert.equal(fold(request,msg(1,item+'を注文しました。注文番号 TEST-12345'))[0].status,'ordered');
    const [promise] = fold(msg(0,item+'の注文番号が取れたら報告します。'));
    assert.equal(promise.item,item);
    assert.ok(types(promise,180).includes('PROMISED'));
    const [wait] = fold(msg(0,item+'の件です。注文カードを開いてご承認ください。'));
    assert.equal(wait.item,item);
    assert.deepEqual(types(wait),['NOT_READY']);
  }
});

test('架空の発言と入力待ちの引用は手元とdry-runにだけ残し、Driveと再掲のinboxには出さない', async t => {
  const f = fixture(t), sent = [], inbox = [], logs = [];
  const m = msg(0,'プリンターは未購入。架空の月町でカードの入力をお願いします。');
  const deps = {publish:async p => sent.push(p),addItem:async (_,p) => inbox.push(p)};
  assert.equal(await f.execute(240,[m],{...deps,log:s => logs.push(s)},{dryRun:true}),0);
  assert.equal(sent.length,0);
  assert.equal(await f.execute(240,[m],deps),0);
  const local = f.read('push-outbox/'+sent[0].name);
  assert.ok(logs.includes(local));
  assert.ok(local.includes(m.text));
  assert.ok(local.match(/架空の月町/g).length >= 3);
  assert.equal(await f.execute(1680,[],deps),0);
  assert.equal(inbox.length,1);
  assert.equal(inbox[0].text,sent[1].text);
  for (const {text} of sent) {
    assert.doesNotMatch(text,/架空の月町|プリンターは未購入/);
    assert.match(text,/2026-12-25 08:00 架空部署 発言ID test-0\n/);
    assert.match(text,/発言の本文は、このチャットの発言IDで確かめる\n$/);
  }
});

test('架空の品目未特定のラベルを共有せず、語彙外の品名は共有する', async t => {
  for (const [m,item] of [[approve,'品目未特定'],[msg(0,'星砂時計を購入して','request'),'星砂時計']]) {
    const f = fixture(t), sent = [];
    assert.equal(await f.execute(1440,[m],{publish:async p => sent.push(p)}),0);
    assert.ok(sent[0].text.includes(item));
    assert.ok(!sent[0].text.includes(m.text));
    const local = f.read('push-outbox/'+sent[0].name);
    assert.ok(local.includes(m.text));
    if (m === approve) assert.ok(local.includes(item+'「'+m.text+'」'));
  }
});

test('架空のDriveで送信した引用なしの本文を読み戻せたときに送信済みにする', async t => {
  const f = fixture(t);
  let uploaded, reads = 0;
  const drive = { getDriveToken: async () => 'fixture', driveApi: async (_,url,{body}) => {
    if (body) {
      uploaded = body.split('Content-Type: text/markdown; charset=UTF-8\r\n\r\n')[1].split('\r\n--')[0];
      return {json:async () => ({id:'fixture'})};
    }
    reads++;
    return {text:async () => uploaded};
  }};
  assert.equal(await f.execute(1,[card],{config:{driveOutboxFolderId:'fixture'},publish:undefined,drive}),0);
  assert.equal(reads,1);
  assert.doesNotMatch(uploaded,/購入作業を開始|カードの入力をお願いします/);
  assert.match(uploaded,/発言ID test-0/);
  assert.equal(Object.keys(f.state().sent).length,1);
});
