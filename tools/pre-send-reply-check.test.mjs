import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { checkPreSendReply, collectBeeperContext, splitInstructions } from './lib/pre-send-reply-check.mjs';
import { writePreSendPass, assertPreSendPass } from './lib/pre-send-marker.mjs';
import { sendMessage } from './beeper-api.mjs';
import { readLedger } from './recurring-delivery-coverage.mjs';
import { runGate } from './recurring-delivery-gate.mjs';
import { main as cli } from './pre-send-reply-check.mjs';
import { main as contextMain } from './send-context-check.mjs';
import { sendDiscordDm } from './discord-dm.mjs';
import { createBeeperAdapter } from './lib/followup-adapters.mjs';
import { withTema } from './test-fixtures/tema-record.mjs';

const now = Date.parse('2026-11-28T03:00:00Z');
const msg = (text, extra = {}) => ({ chatID: 'target', chatTitle: 'なっちゃん', id: 'm1', at: new Date(now - 1000).toISOString(), senderID: 'n', senderName: 'なっちゃん', isSender: false, text, attachments: [], ...extra });
const copy = msg('控えここ入れてます', { chatID: 'cafe', chatTitle: 'カフェ（東邦ハイツ211）', attachments: [{ type: 'img', srcURL: 'mxc://fixture/1', description: '控えの束をカフェの書類ラック「納品書」の上段に差し込み。付箋「裁判関係 11/28 投函済」' }] });
const copyDraft = '控えの束は持ち帰ってカフェに置いておいてくれればOKです。';
const check = (draft, messages) => checkPreSendReply({ draft, messages, now });
function blocked(result, code) { assert.equal(result.ok, false); assert.ok(result.findings.some(f => f.code === code), JSON.stringify(result)); }
function temp(t) { const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pre-send-')); t.after(() => fs.rmSync(home, { recursive: true, force: true })); return home; }

test('case 1: 関連チャットの控え保管と逆指示', () => {
  const result = check(copyDraft, [copy]); blocked(result, 'PLACEMENT_CONFLICT');
  assert.ok(result.findings.some(f => f.conflictWith.text.includes('控えここ入れてます')));
});
test('case 2: 本文空・説明なし画像は無関係な下書きでも停止', () => blocked(check('レターパックに入れて窓口で出してね', [msg('', { attachments: [{ type: 'img' }] })]), 'UNREAD_IMAGE'));
test('case 3: 画像に記入済みの乙第12号証を再指示しない', () => blocked(check('古川さんの陳述書2枚の右上に「乙第12号証」と書く', [msg('', { attachments: [{ type: 'img', description: '陳述書2枚の右上に手書きで「乙第12号証」記入済み' }] })]), 'DONE_REINSTRUCTED'));
test('case 4: 投函引受後に窓口への変更を指示しない', () => {
  const result = check('今日中に窓口で出してください', [msg('投函しておきます')]); blocked(result, 'METHOD_CHANGE_AFTER_COMMIT');
  assert.match(result.findings[0].fix, /相手が引き受け済み.*投函しておきます/);
});
test('case 5: 最新指定の日時と不一致', () => blocked(check('では今日14時でお願いします', [msg('明日15時に変えてください')]), 'DATETIME_CONFLICT'));
test('case 6: 控え1部を2部に変えない', () => blocked(check('控えを2部コピーしておいてください', [msg('控えは1部で大丈夫です')]), 'QUANTITY_CONFLICT'));
test('case 7: 訂正済み住所と郵便番号の不一致', () => blocked(check('〒537-0025 大阪府大阪市東成区中道1-2-3に送ってください', [msg('住所訂正です。正しくは〒537-0001 大阪府大阪市東成区深江北2-15-24です')]), 'ADDRESS_CONFLICT'));
test('case 8: 登記簿提出済みを再指示しない', () => blocked(check('登記簿を法務局に持って行ってください', [msg('登記簿は昨日法務局に提出済みです')]), 'DONE_REINSTRUCTED'));
test('case 9: 追跡番号写真の依頼は矛盾なし', () => assert.equal(check('ありがとう。追跡番号の写真をこのトークに送ってね', [msg('了解です、今から郵便局に行きます')]).ok, true));
test('case 10: 無関係な説明済み画像は通過', () => assert.equal(check('レターパックの表の写真を送ってね', [msg('', { attachments: [{ type: 'img', description: 'カフェの新メニューのケーキの写真' }] })]).ok, true));
test('case 11: 通過文への数量指示混入と画像説明削除のミューテーション', () => {
  blocked(check('ありがとう。追跡番号の写真をこのトークに送ってね。控えは2部コピーして', [msg('了解です、今から郵便局に行きます'), msg('控えは1部で大丈夫です')]), 'QUANTITY_CONFLICT');
  const mutated = structuredClone(copy); delete mutated.attachments[0].description;
  blocked(check(copyDraft, [mutated]), 'UNREAD_IMAGE');
});
test('case 12: マーカー無し・本文違い・期限切れ・未来・宛先違いを拒否', t => {
  const home = temp(t), input = { home, chatID: 'fixture', text: '本文\r\n2行目', now };
  const reject = overrides => assert.throws(() => assertPreSendPass({ ...input, ...overrides }), { code: 'PRE_SEND_REQUIRED' });
  reject(); const written = writePreSendPass(input);
  assertPreSendPass({ ...input, text: ' 本文\n2行目 ' });
  reject({ text: '別本文' }); reject({ chatID: '別宛先' }); reject({ now: now + 300001 }); reject({ now: now - 1 });
  fs.writeFileSync(written.file, JSON.stringify({ ...written, chatID: '改変' })); reject();
});
test('case 12 API: 直接importする使い捨てスクリプトも通信前に停止、合格時だけmock fetch', async t => {
  const home = temp(t); let calls = 0;
  const options = { env: { ORGIAST_HOME: home, BEEPER_ACCESS_TOKEN: 'fixture', SEND_APPROVAL_GATE: 'off' }, fetchImpl: async () => { calls++; return Response.json({ pendingMessageID: 'mock' }); } };
  await assert.rejects(() => sendMessage('fixture', '本文', {}, options), { code: 'PRE_SEND_REQUIRED' }); assert.equal(calls, 0);
  writePreSendPass({ home, chatID: 'fixture', text: '本文' });
  await sendMessage('fixture', '本文', {}, options); assert.equal(calls, 1);
  const uncheckedForm = 'https://forms.gle/unverified';
  writePreSendPass({ home, chatID: 'fixture', text: uncheckedForm });
  await assert.rejects(() => sendMessage('fixture', uncheckedForm, {}, options), /SHARE-BEFORE-SEND/);
  assert.equal(calls, 1);

});
function contextApi() {
  const peer = { id: 'n', fullName: 'なっちゃん' }, self = { id: 'me', isSelf: true };
  const chats = [
    { id: 'target', title: '送信先', participants: { items: [peer, self] }, lastActivity: new Date(now - 2000).toISOString() },
    { id: 'cafe', title: 'カフェ', participants: { items: [peer] }, lastActivity: new Date(now - 2000).toISOString() },
    { id: 'other', participants: { items: [{ id: 'other', fullName: '別人' }, self] }, lastActivity: new Date(now - 2000).toISOString() },
    { id: 'old', participants: { items: [peer] }, lastActivity: new Date(now - 25 * 3600000).toISOString() },
  ];
  const reads = [];
  return { reads, getChat: async id => chats.find(c => c.id === id), listChats: async () => ({ items: chats }),
    listMessages: async id => { reads.push(id); return { items: [msg('', { id: id + '-m', timestamp: new Date(now - 1000).toISOString(), chatID: id, attachments: [{ type: 'img', srcURL: 'mxc://fixture' }] })] }; }, downloadAttachment: async () => Buffer.from('fixture') };
}
test('case 13: 同じ相手の24時間内関連チャット・空本文添付・説明・保存', async t => {
  const api = contextApi(), saveDir = temp(t);
  const rows = await collectBeeperContext({ chatID: 'target', now, api, saveDir, imageNotes: { 'cafe-m': '控えを上段に入れました' } });
  assert.deepEqual(api.reads.sort(), ['cafe','target']); assert.equal(rows.length, 2);
  assert.equal(rows[0].text, ''); assert.equal(rows[0].attachments.length, 1);
  assert.equal(rows[1].attachments[0].description, '控えを上段に入れました'); assert.ok(fs.existsSync(rows[0].attachments[0].savedPath));
});
test('自社LINE botだけが共通のグループはID一致・名前一致とも履歴を読まない', async () => {
  const api = contextApi();
  const botID = '@line_uce1fca686da448b1040ab19d0a3f5c48:beeper.local';
  const bots = [{ id: botID, fullName: '変更後の公式名' }, { id: 'alias', fullName: 'オージャスト金（読取専用）' }];
  (await api.getChat('target')).participants.items.push(...bots);
  (await api.getChat('other')).participants.items.push({ id: botID });
  (await api.getChat('cafe')).participants.items = [{ id: 'another', fullName: 'オージャスト金(読取専用)' }];
  await collectBeeperContext({ chatID: 'target', now, api });
  assert.deepEqual(api.reads, ['target']);
});
test('自社botと実際の相手が共通なら別グループの未読画像で停止する', async () => {
  const api = contextApi();
  for (const id of ['target', 'cafe']) {
    (await api.getChat(id)).participants.items.push({ id: 'bot', fullName: 'オージャスト金(読取専用)' });
  }
  const rows = await collectBeeperContext({ chatID: 'target', now, api, imageNotes: { 'target-m': '確認済み' } });
  assert.deepEqual(api.reads, ['target', 'cafe']);
  blocked(check('ありがとうございます', rows), 'UNREAD_IMAGE');
});
test('splitInstructions: 箇条書きとAI注記', () => assert.deepEqual(splitInstructions('1. 控えを確認。\n・住所を確認\n（AIが代理で返信しています）'), ['控えを確認','住所を確認']));
test('自分の発言・同じ日時住所数量・別の対象は停止しない', () => {
  assert.equal(check('控えを2部コピーしてください', [msg('控えは1部', { isSender: true }), msg('住民票は1部')]).ok, true);
  assert.equal(check('11月29日15時でお願いします', [msg('明日15時に変えてください')]).ok, true);
  assert.equal(check('〒５３７－０００１ 大阪府大阪市東成区深江北２－１５－２４に送ってください', [msg('住所は〒537-0001 大阪府大阪市東成区深江北2-15-24です')]).ok, true);
});

test('別案件の日時住所や同じ投稿内の別対象数量は混同しない', () => {
  assert.equal(check('配送は今日14時でお願いします', [msg('会議は明日15時に変えてください')]).ok, true);
  assert.equal(check('倉庫の住所は〒537-0025 大阪府大阪市東成区中道1-2-3に送ってください', [msg('カフェの住所訂正です。正しくは〒537-0001 大阪府大阪市東成区深江北2-15-24です')]).ok, true);
  assert.equal(check('控えは1部コピーしてください', [msg('控えは1部、申請書は2部です')]).ok, true);
  blocked(check('申請書は1部コピーしてください', [msg('控えは1部、申請書は2部です')]), 'QUANTITY_CONFLICT');
});
test('最新指定を優先し、昨日の明日と今日を同日として照合する', () => {
  assert.equal(check('今日15時でお願いします', [msg('明日15時に変えてください', { at: new Date(now - 86400000).toISOString() })]).ok, true);
  assert.equal(check('明日15時でお願いします', [msg('今日14時に変えてください', { at: new Date(now - 2000).toISOString() }), msg('明日15時に変えてください')]).ok, true);
});
test('非Beeperのimage-notesでも添付説明を照合へ渡す', async t => {
  const home = temp(t), file = path.join(home, 'body.txt'), notes = path.join(home, 'notes.json');
  fs.writeFileSync(file, 'ありがとう'); fs.writeFileSync(notes, JSON.stringify({ m1: '写真は新メニューのケーキ' }));
  const argv = ['--channel','line','--chat','fixture','--text-file',file,'--image-notes',notes];
  assert.equal(await cli(argv, { home, now, stdout: () => {}, fetchHistory: async (_, __, options) => { assert.equal(options.readOnly, true); return { target: 'fixture', messages: [msg('', { attachments: [{ type: 'img' }] })] }; } }), 0);
});
test('複数添付の片方の読取結果で、他の未読画像を既読にしない', async () => {
  const api = contextApi(); api.listChats = async () => ({ items: [] });
  api.listMessages = async () => ({ items: [msg('', { attachments: [{ type: 'img' }, { type: 'file' }] })] });
  const messages = await collectBeeperContext({ chatID: 'target', now, api, imageNotes: { 'm1:1': 'テキストファイルを読みました' } });
  blocked(check('ありがとう', messages), 'UNREAD_IMAGE');
});
test('CLI: block=2・pass=0、合格時指定した場合だけマーカー', async t => {
  const home = temp(t), file = path.join(home, 'body.txt'); fs.writeFileSync(file, '本文');
  const args = ['--channel','beeper','--chat','target','--text-file',file,'--json']; let output;
  const deps = { home, now, stdout: s => { output = JSON.parse(s); }, collectBeeperContext: async () => [msg('', { attachments: [{ type: 'file' }] })] };
  assert.equal(await cli([...args,'--write-pass'], deps), 2); assert.equal(output.ok, false);
  assert.throws(() => assertPreSendPass({ home, chatID: 'target', text: '本文', now }));
  deps.collectBeeperContext = async () => [];
  assert.equal(await cli(args, deps), 0); assert.throws(() => assertPreSendPass({ home, chatID: 'target', text: '本文', now }));
  assert.equal(await cli([...args,'--write-pass'], deps), 0); assertPreSendPass({ home, chatID: 'target', text: '本文', now });
});
test('send-context: kim承認指定でも決定的な矛盾はLLM前に停止', async t => {
  const home = temp(t), file = path.join(home, 'body.txt'); fs.writeFileSync(file, '控えを2部コピーして');
  const code = await contextMain(['--channel','line','--target','cafe','--text-file',file,'--kim-approved','fixture'], { home, now,
    fetchHistory: async () => ({ target: 'cafe', messages: [msg('控えは1部で大丈夫です')] }), runLlm: () => assert.fail('LLMを呼ばない') });
  assert.equal(code, 2); assert.equal(fs.existsSync(path.join(home, '.claude', 'send-context-checks')), false);
});
test('Discord入口: 取得済みの完了発言でPOSTを停止', async t => {
  const home = temp(t); let posts = 0;
  await assert.rejects(() => sendDiscordDm('相手', withTema('登記簿を法務局に持って行ってください'), { home, now, noCopyKim: true, token: 'fixture', resolve: async () => ({ id: 'peer' }), assertContextApproved: async () => {},
    fetchImpl: async (url, init) => {
      if (url.endsWith('/users/@me/channels')) return Response.json({ id: 'chat' });
      if (init.method === 'POST') { posts++; return Response.json({ id: 'sent' }); }
      return Response.json([{ id: 'm', timestamp: new Date(now).toISOString(), author: { id: 'peer' }, content: '登記簿は昨日法務局に提出済みです' }]);
    } }), { code: 'PRE_SEND_REPLY_BLOCKED' });
  assert.equal(posts, 0);
});

test('CLI --now は送信予定時刻を優先し、未来・24時間超の発言を除外', async t => {
  const home=temp(t),file=path.join(home,'body.txt'); fs.writeFileSync(file,'控えを2部コピーしてください');
  const at='2026-11-28T01:25:00Z', end=Date.parse(at);
  const args=['--channel','beeper','--chat','target','--text-file',file,'--now',at,'--write-pass'];
  const rows=[msg('控えは1部で大丈夫です',{at:new Date(end+1).toISOString()}),msg('控えは1部で大丈夫です',{at:new Date(end-86400001).toISOString()})];
  const deps={home,now:end+86400000,stdout:()=>{},collectBeeperContext:async options=>{assert.equal(options.now,at);return rows;}};
  assert.equal(await cli(args,deps),0); assertPreSendPass({home,chatID:'target',text:fs.readFileSync(file,'utf8'),now:end});
  rows.push(msg('控えは1部で大丈夫です',{at})); assert.equal(await cli(args,deps),2);
  await assert.rejects(()=>cli([...args,'--unused'],{...deps,collectBeeperContext:async()=>{throw Error('fixture');}}),/fixture/);
  assert.equal(await cli(['--channel','line','--chat','target','--text-file',file,'--now',at],{home,stdout:()=>{},fetchHistory:async()=>({target:'target',messages:rows.slice(0,2)})}),0);
});

test('過去再現: 最終活動が送信予定より後の関連チャットも当時の発言を読む', async () => {
  const api=contextApi(), original=api.listChats;
  api.listChats=async()=>({items:(await original()).items.map(c=>c.id==='cafe'?{...c,lastActivity:new Date(now+86400000).toISOString()}:c)});
  const rows=await collectBeeperContext({chatID:'target',now,api}); assert.ok(rows.some(m=>m.chatID==='cafe'));
});

test('followup Beeper: blockは送信・マーカー・整合性確認なし、passは照合→整合性→マーカー→送信→後処理', async t => {
  const home=temp(t),order=[];
  const deps={home,resolveBeeperTarget:()=>({token:'fixture',via:'test'}),preSendCheck:async()=>{order.push('reply');return{ok:false,findings:[{code:'UNREAD_IMAGE'}]};},
    consistencyCheck:async()=>{order.push('consistency');return{ok:true};},
    writePreSendPass:args=>{order.push('marker');writePreSendPass(args);},
    sendMessage:async(chatID,text,_,options)=>{order.push('send');assert.equal(options.env.ORGIAST_HOME,home);assertPreSendPass({chatID,text,home});return{id:'sent'};},
    cleanup:async()=>order.push('cleanup')};
  const blocked=await createBeeperAdapter(deps).send({chatId:'target'},'本文');assert.equal(blocked.ok,false);assert.match(blocked.error,/送信前照合/);assert.deepEqual(order,['reply']);
  order.length=0;deps.preSendCheck=async()=>{order.push('reply');return{ok:true,findings:[]};};
  assert.equal((await createBeeperAdapter(deps).send({chatId:'target'},'本文')).ok,true);
  assert.deepEqual(order,['reply','consistency','marker','send','cleanup']);
});

test('未読画像は送り先チャット自身のものだけで止め、別チャットの未読画像では止めない（2026-12-03 金さん判断）', () => {
  const img = (chatID, id) => ({ id, chatID, chatTitle: chatID, at: '2026-12-03T00:30:00.000Z', senderName: '佐藤', isSender: false, text: '', attachments: [{ type: 'img' }] });
  const base = { draft: '12/11のネクステージ様の件、よろしくお願いします。', now: Date.parse('2026-12-03T01:00:00.000Z') };
  assert.equal(checkPreSendReply({ ...base, targetChatID: 'target', messages: [img('other', 'a')] }).ok, true);
  const own = checkPreSendReply({ ...base, targetChatID: 'target', messages: [img('target', 'b')] });
  assert.equal(own.ok, false);
  assert.equal(own.findings[0].code, 'UNREAD_IMAGE');
});

test('同じAIチャットの別件にある一般語だけでは新規の定期作業移管を止めない', () => {
  const at = new Date(now - 1000).toISOString();
  const messages = [
    msg('見回りの対象を変更しました。次回18:46の見回りから適用されます。', { at }),
    msg('再設定の完了を確認しました。新しいパスワードを安全な入力カードに保存してください。', { at }),
    msg('有効化ページを開いています。カード番号を入力したら「完了」とください。', { at }),
  ];
  const draft = [
    '# 金さん指示：グロボの定期作業をふわへ移します',
    '| 3 | 各PCの見回り結果の確認と3億円計画の進捗 | 毎日 9・15・21時 |',
    'ゲスト1人に1時間3通までの上限を守ってください。',
    '設定ができたら、「07は台帳の期限管理に入れた」「12/6 と 12/8 の通知を設定した」と返事してください。',
  ].join('\n');
  assert.deepEqual(check(draft, messages), { ok: true, findings: [] });
});

// 2026-12-04 GB-422: 照合は同じ宛先・同じ案件に絞る。別案件の発言と人名・一般語だけで一致しても止めない。
const other = (text, extra = {}) => msg(text, { chatID: 'other', chatTitle: '佐藤優奈 & 澤山', senderName: '佐藤優奈　確認DMへ', ...extra });
const scoped = (draft, messages) => checkPreSendReply({ draft, messages, now, targetChatID: 'target' });
test('GB-422 a: 別チャット別案件の日時は人名だけの一致では照合しない', () => {
  const r = scoped('澤山さんが12/10 11:30に出られないときは、12/11 12:00〜17:00を代わりに出してください', [other('<a href="https://matrix.to/#/@x:beeper.local">澤山　貴俊</a><br>\n12/7の澤山さんMTG、別日にずらして良いですか？<br>\n12/8の12:00あたりいかがでしょう？')]);
  assert.equal(r.ok, true, JSON.stringify(r));
});
test('GB-422 b: 別チャットでも同じ案件の日時食い違いは止める', () => {
  const r = scoped('New Innovations 遠藤様の打合せは12/10 11:30でお願いします', [other('New Innovations 遠藤様の打合せは12/11 13:00に変えてください')]);
  blocked(r, 'DATETIME_CONFLICT');
});
test('GB-422 c: 別チャット別案件の「実施済み」は人名・助動詞の語だけでは再指示扱いにしない', () => {
  const r = scoped('本文のURL欄には、佐藤さんが澤山さんへ転送したMeetのURLを入れてください', [other('<a href="https://matrix.to/#/@y:beeper.local">佐藤優奈　確認DMへ</a><br>\nTAO様木製ハイカウンター集荷完了いたしました。<br>\nすみません、伝票ぼやけたものになってしまいました。', { chatID: 'warehouse', chatTitle: '倉庫リーダー×倉庫社員', senderName: '河原木智恵' })]);
  assert.equal(r.ok, true, JSON.stringify(r));
});
test('GB-422 d: 別チャットでも同じ案件の実施済みを再指示したら止める', () => {
  blocked(scoped('登記簿を法務局に持って行ってください', [other('東邦ハイツの登記簿は昨日法務局に提出済みです')]), 'DONE_REINSTRUCTED');
  blocked(scoped('東邦ハイツの登記簿を法務局に持って行ってください', [other('東邦ハイツの登記簿は昨日法務局に提出済みです')]), 'DONE_REINSTRUCTED');
});
test('GB-422 e: 本文の差し込み欄（〜を入れる）は完了報告の再指示にしない', () => {
  const draft = '宛名\n（一字一句このまま。URL欄と署名だけ佐藤さんが入れる）\n（佐藤さんが転送したURLを入れる）\n宜しくお願いします';
  assert.equal(check(draft, [msg('URLは入れました')]).ok, true);
  assert.equal(scoped(draft, [msg('URLは入れました')]).ok, true);
});
test('GB-422 f: 差し込み欄以外の同じ宛先・同じ件の実施済み再指示は今も止める', () => {
  blocked(check('URLを入れてください', [msg('URLは入れました')]), 'DONE_REINSTRUCTED');
  blocked(scoped('URLを入れてください', [msg('URLは入れました')]), 'DONE_REINSTRUCTED');
});
test('GB-422 g: 別チャットでも同じ日付・同じ人の予定の食い違いは止める', () => {
  blocked(scoped('12/7の澤山さんMTGは12/9 10:00でお願いします', [other('12/7の澤山さんMTG、別日にずらして良いですか？12/8の12:00あたりいかがでしょう？')]), 'DATETIME_CONFLICT');
});
// 2026-12-06 t1896u: 一般語・分かち書きの断片だけの一致で止めない／--intended-change を規則段にも効かせる
test('「ID」や「ション」の断片だけが共通する別件の完了報告では止めない', () => {
  const seg = new Intl.Segmenter('ja', { granularity: 'word' });
  const now = Date.parse('2026-12-06T09:00:00Z');
  const messages = [
    { id: 'a', chatID: 'fuwa', at: '2026-12-06T08:00:00Z', senderName: 'ふわ', text: '承認IDは台帳に書きました。シミュレーションの返事も送りました。' },
  ];
  const draft = 'メッセージIDと時刻を書いてください。プレゼンテーションの件も送ってください。';
  const r = checkPreSendReply({ draft, messages, now, targetChatID: 'fuwa' });
  assert.equal(r.ok, true, JSON.stringify(r.findings));
  void seg;
});
test('案件語が本当に共通する完了報告は従来どおり止める', () => {
  const now = Date.parse('2026-12-06T09:00:00Z');
  const messages = [{ id: 'b', chatID: 'c1', at: '2026-12-06T08:00:00Z', senderName: '佐藤', text: '請求書は郵便局で投函しました。' }];
  const r = checkPreSendReply({ draft: '請求書を投函してください。', messages, now, targetChatID: 'c1' });
  assert.equal(r.ok, false);
  assert.equal(r.findings[0].code, 'DONE_REINSTRUCTED');
});
test('--intended-change で明示した文は規則段で止めず waived に回す', () => {
  const now = Date.parse('2026-12-06T09:00:00Z');
  const messages = [{ id: 'b', chatID: 'c1', at: '2026-12-06T08:00:00Z', senderName: '佐藤', text: '請求書は郵便局で投函しました。' }];
  const r = checkPreSendReply({ draft: '請求書を投函してください。', messages, now, targetChatID: 'c1', intendedChanges: ['請求書は再発行分の新規依頼'] });
  assert.equal(r.ok, true);
  assert.equal(r.waived.length, 1);
  const r2 = checkPreSendReply({ draft: '請求書を投函してください。', messages, now, targetChatID: 'c1', intendedChanges: ['日程の変更'] });
  assert.equal(r2.ok, false, '無関係な変更メモでは止める');
});

// 2026-12-09 指示ID 20261209-2205-000-beeper-gate-fix: 決定・記録の日時と、無関係な別件の時刻を食い違いにしない
test('GB-fix a: 同じ予定で時刻が違う → 今も止める', () => {
  blocked(check('打合せは15時にしてください', [msg('打合せは16時にしてください')]), 'DATETIME_CONFLICT');
  blocked(check('では今日14時でお願いします', [msg('明日15時に変えてください')]), 'DATETIME_CONFLICT');
  blocked(scoped('12/7の澤山さんMTGは12/9 10:00でお願いします', [other('12/7の澤山さんMTG、別日にずらして良いですか？12/8の12:00あたりいかがでしょう？')]), 'DATETIME_CONFLICT');
});
test('GB-fix b: 決定・記録の日時（括弧内）と、無関係な別件の時刻 → 通す', () => {
  const draft = '急ぎなど金さんから特に指示がある場合だけ、グロボが見に行ってよい（2026-12-09 21:00 金さん、使用量削減のため）';
  const fuwa = '実物で確認しました。グロボの言っている「21:31にふわから3億円プランの連絡が来た」は、裏が取れません。グロボ自身の21:56の続報では…AIの効率のために、ユーザーや人の手間を犠牲にしていないか？';
  const r = check(draft, [msg(fuwa)]);
  assert.equal(r.ok, true, JSON.stringify(r));
});

// 2026-12-11: classifyMessage（tools/send-context-check.mjs）が付ける party:'internal'（自社の別アドレス）は
// 相手の発言ではない。side は 'external' のままなので、party も自社発の判定に使う。
// 既存の msg() は isSender:false を明示するため、?? が短絡しないよう isSender キー自体を持たせない。
test('internal: 自社別アドレス（party:internal・side:external）の発言は照合対象にしない', () => {
  const internal = { chatID: 'target', chatTitle: 'スレッド', id: 'i1', at: new Date(now - 1000).toISOString(),
    senderName: 'kim@orgiast.jp', side: 'external', party: 'internal', text: '登記簿は昨日法務局に提出済みです', attachments: [] };
  const r = check('登記簿を法務局に持って行ってください', [internal]);
  assert.equal(r.ok, true, JSON.stringify(r));
});
test('external: 相手（party:external）の実施済み発言は従来どおり止める', () => {
  const external = { chatID: 'target', chatTitle: 'スレッド', id: 'e1', at: new Date(now - 1000).toISOString(),
    senderName: 'torihikisaki@example.com', side: 'external', party: 'external', text: '登記簿は昨日法務局に提出済みです', attachments: [] };
  blocked(check('登記簿を法務局に持って行ってください', [external]), 'DONE_REINSTRUCTED');
});

const aiRoom = '!fixture:beeper.local';
const aiRoutes = { aiChats: [aiRoom] };
const conflictDraft = '請求書を投函してください。では今日14時でお願いします。';
const conflictCodes = ['DATETIME_CONFLICT', 'DONE_REINSTRUCTED', 'UNREAD_IMAGE'];
const codesOf = rows => rows.map(f => f.code).sort();
function recipientApi({ getChat = async () => ({ id: aiRoom }), name = '担当者' } = {}) {
  return {
    getChat, listChats: async () => [],
    listMessages: async () => ['請求書を投函しました。', '明日15時に変えてください', ''].map((text, i) =>
      msg(text, { id: String(i), chatID: aiRoom, senderName: name, chatTitle: name, attachments: text ? [] : [{ type: 'img' }] })),
  };
}
async function recipientCli(t, { chatID = aiRoom, routesConfig = aiRoutes, draft = conflictDraft,
  api = recipientApi(), json = true, write = false } = {}) {
  const home = temp(t), file = path.join(home, 'draft.txt');
  fs.writeFileSync(file, draft);
  const args = ['--channel', 'beeper', '--chat', chatID, '--text-file', file];
  if (json) args.push('--json');
  if (write) args.push('--write-pass');
  let output;
  const exit = await cli(args, { home, now, api, routesConfig, stdout: value => { output = value; } });
  return { home, exit, result: json ? JSON.parse(output) : output };
}
function assertConflicts(result, ai) {
  assert.equal(result.recipient, ai ? 'ai' : 'human');
  assert.equal(result.ok, ai);
  assert.deepEqual(codesOf(result.findings), ai ? [] : conflictCodes);
  assert.deepEqual(codesOf(result.warnings ?? []), ai ? conflictCodes : []);
}
test('AI宛ては完了・日時・画像を注意にする', async t => {
  const { exit, result } = await recipientCli(t);
  assert.equal(exit, 0);
  assertConflicts(result, true);
});
test('同じ履歴・本文でも未登録なら3種類とも停止する', async t => {
  const { exit, result } = await recipientCli(t, { routesConfig: { aiChats: [] } });
  assert.equal(exit, 2);
  assertConflicts(result, false);
});
test('AI宛てでも根拠のない断定は停止する', async t => {
  const { exit, result } = await recipientCli(t, { draft: conflictDraft + '送信済みです。' });
  assert.equal(exit, 2);
  assert.equal(result.ok, false);
  assert.deepEqual(codesOf(result.findings), ['UNVERIFIED_CLAIM']);
  assert.deepEqual(codesOf(result.warnings), conflictCodes);
});
test('未登録ならチャット名と送信者名にBotが入っても人宛て', async t => {
  const { exit, result } = await recipientCli(t, { api: recipientApi({ name: 'Example Bot' }), routesConfig: { aiChats: [] } });
  assert.equal(exit, 2);
  assertConflicts(result, false);
});
test('ローカルIDはgetChatで得たルームIDとも照合する', async t => {
  const calls = [];
  const api = recipientApi({ getChat: async id => { calls.push(id); return { id: aiRoom }; } });
  const { exit, result } = await recipientCli(t, { chatID: '781', api });
  assert.deepEqual(calls, ['781']);
  assert.equal(exit, 0);
  assertConflicts(result, true);
});
test('getChat失敗時は従来どおり失敗で止まり、AI宛て扱いにしない', async t => {
  const api = recipientApi({ getChat: async () => { throw Error('fixture'); } });
  await assert.rejects(recipientCli(t, { chatID: '781', api }), /fixture/);
  await assert.rejects(recipientCli(t, { api }), /fixture/);
});
test('ルームIDを引けない履歴取得でも、指定IDが未登録なら人宛てで停止する', async t => {
  const rows = await recipientApi().listMessages();
  const { checkBeeperReply } = await import('./lib/pre-send-reply-check.mjs');
  const collectBeeperContext = async () => rows.map(m => ({ ...m, chatID: '781' }));
  const api = { getChat: async () => { throw Error('fixture'); } };
  const result = await checkBeeperReply({ chatID: '781', draft: conflictDraft, now, api, collectBeeperContext, routesConfig: aiRoutes, direct: false });
  assert.equal(result.recipient, 'human');
  assert.equal(result.ok, false);
});
test('設定を読めない場合やaiChatsの形式が不正な場合は人宛て', async t => {
  for (const routesConfig of [{ get aiChats() { throw Error('fixture'); } }, null, {}, { aiChats: aiRoom }, { aiChats: [aiRoom, null] }]) {
    const { exit, result } = await recipientCli(t, { routesConfig });
    assert.equal(exit, 2);
    assertConflicts(result, false);
  }
});
test('注意のみのAI宛てでも指定したローカルIDで合格印を書く', async t => {
  const { home, exit } = await recipientCli(t, { chatID: '781', write: true });
  assert.equal(exit, 0);
  assertPreSendPass({ home, chatID: '781', text: conflictDraft, now });
});
test('AI宛ての通常出力は注意件数と各指摘・直し方を表示する', async t => {
  const { result } = await recipientCli(t, { json: false });
  const { result: { warnings } } = await recipientCli(t);
  assert.equal(result, ['送信前照合: 合格（AI宛て・注意 3 件）', ...warnings.flatMap(f => [`${f.code}: ${f.sentence}`, f.fix])].join('\n'));
});
test('配布設定のaiChatsはすべてBeeperルームID', () => {
  const { aiChats } = JSON.parse(fs.readFileSync(new URL('../config/human-ask-routes.json', import.meta.url), 'utf8'));
  assert.ok(Array.isArray(aiChats) && aiChats.length > 0);
  for (const id of aiChats) assert.match(id, /^!\S+:beeper\.local$/);
});
test('checkBeeperReplyでも登録の有無で同じ3種類を振り分ける', async () => {
  const { checkBeeperReply } = await import('./lib/pre-send-reply-check.mjs');
  const input = { chatID: aiRoom, draft: conflictDraft, api: recipientApi(), now };
  assertConflicts(await checkBeeperReply({ ...input, routesConfig: aiRoutes }), true);
  assertConflicts(await checkBeeperReply({ ...input, routesConfig: { aiChats: [] } }), false);
  assertConflicts(await checkBeeperReply({ ...input, chatID: '781', routesConfig: aiRoutes }), true);
  // 自動送信の経路（直接呼び出し）には、人宛て・AI宛てとも新しい検査を足さない。
  for (const routesConfig of [aiRoutes, { aiChats: [] }]) {
    const claim = await checkBeeperReply({ ...input, routesConfig, draft: '送信済みです。' });
    assert.ok(!codesOf(claim.findings).includes('UNVERIFIED_CLAIM'));
  }
});
test('最初の一文の両検査はAI宛てのみ注意になる', async t => {
  for (const [draft, code] of [['確認して返します。', 'EMPTY_ACK_REPLY'], ['今調べています。', 'INTERIM_NO_PROMISE']]) {
    const { exit, result } = await recipientCli(t, { draft });
    assert.equal(exit, 0);
    assert.ok(codesOf(result.warnings).includes(code));
    const human = await recipientCli(t, { draft, routesConfig: { aiChats: [] } });
    assert.ok(codesOf(human.result.findings).includes(code));
  }
});

test('完了表現だけでは対象が一致せず、同じ対象への記入の再指示は止める', () => {
  const result = check('提出済みかどうかの確認から、お願いできますか？',
    [msg('', { attachments: [{ type: 'img', description: '通知書を提出済みで' }] })]);
  assert.ok(!result.findings.some(f => f.code === 'DONE_REINSTRUCTED'));
  blocked(check('通知書に記入してください', [msg('通知書に記入しました')]), 'DONE_REINSTRUCTED');
});

import { checkRecipientReply } from './lib/pre-send-reply-check.mjs';
test('完了時刻の検査は直接呼び出しを除き、AI宛ては警告にする', () => {
  const input = { now, channel: 'beeper', chatID: 'target', routesConfig: { aiChats: [] },
    draft: '振り込みました。', messages: [msg('お振込みはまだですか？')] };
  blocked(checkRecipientReply(input), 'COMPLETION_TIME_MISSING');
  assert.equal(checkRecipientReply({ ...input, direct: true }).ok, true);
  const ai = checkRecipientReply({ ...input, routesConfig: { aiChats: ['target'] } });
  assert.equal(ai.ok, true);
  assert.equal(ai.warnings[0].code, 'COMPLETION_TIME_MISSING');
  const ship = checkRecipientReply({ ...input, draft: '発送しました。控えを添付します。' });
  assert.equal(ship.ok, true);
  assert.deepEqual(ship.findings, []);
  assert.equal(ship.warnings[0].code, 'EVIDENCE_TIME_MISSING');
});

test('定期配送は全チャネルで未登録を保留し、--delivery で網羅を確認できれば通す', async t => {
  const home = temp(t), file = path.join(home, 'body.txt');
  const draft = '10月分から対象です。今後は毎月前月分を入れます。';
  fs.writeFileSync(file, draft);
  const entry = readLedger().entries.find(e => e.id === 'yahoo-kantan-monthly-statement');
  entry.acceptance.status = 'confirmed';
  entry.acceptance.confirmedBy = entry.recipient;
  entry.acceptance.form = { unit: 'per-period', view: '月ごとの明細PDF' };
  entry.requiredItems = undefined;
  const ledger = { entries: [entry, { ...entry, id: 'second' }] };
  let output;
  const seen = [];
  const deps = { home, now: Date.parse('2027-01-10'), stdout: s => { output = JSON.parse(s); },
    collectBeeperContext: async () => [], fetchHistory: async () => ({ target: 'target', messages: [] }),
    recurringGate: (text, options) => runGate(text, { ...options, ledger, listNames: async row => {
      seen.push(row.id);
      return ['2026-10', '2026-11', '2026-12'];
    } }) };
  assert.equal(await cli(['--channel', 'line', '--chat', 'target', '--text-file', file, '--json'],
    { ...deps, recurringGate: undefined }), 2);
  blocked(output, 'RECURRING_DELIVERY_SCOPE');
  assert.match(output.findings[0].sentence, /届け先/);
  for (const channel of ['beeper', 'line', 'discord', 'gmail']) {
    const args = ['--channel', channel, '--chat', 'target', '--text-file', file, '--json'];
    assert.equal(await cli([...args, '--delivery', 'unknown'], deps), 2);
    blocked(output, 'RECURRING_DELIVERY_SCOPE');
    assert.match(output.findings[0].sentence, /未登録/);
    assert.match(output.findings[0].fix, /--delivery/);
    assert.equal(await cli([...args, '--delivery', entry.id, '--delivery', 'second'], deps), 0);
    assert.deepEqual(seen.splice(0), [entry.id, 'second']);
  }
});

test('定期配送の宣言なしでは実測せず、台帳読込の例外はAI宛てでも保留する', async t => {
  const home = temp(t), file = path.join(home, 'body.txt');
  const args = ['--channel', 'beeper', '--chat', aiRoom, '--text-file', file, '--json', '--write-pass'];
  let output, calls = 0;
  const deps = { home, now, routesConfig: aiRoutes, collectBeeperContext: async () => [],
    stdout: s => { output = JSON.parse(s); }, recurringGate: async () => { calls++; throw Error('台帳読込失敗'); } };
  fs.writeFileSync(file, '毎月5日が支払日です。');
  assert.equal(await cli(args, deps), 0);
  assert.equal(calls, 0);
  const draft = 'これからは毎週月曜にレポートをお届けします。';
  fs.writeFileSync(file, draft);
  assert.equal(await cli(args, deps), 2);
  assert.equal(calls, 1);
  blocked(output, 'RECURRING_DELIVERY_SCOPE');
  assert.match(output.findings[0].sentence, /台帳読込失敗/);
  assert.throws(() => assertPreSendPass({ home, chatID: aiRoom, text: draft, now }));
});

test('通常のフォルダ共有でも宛先を照合し、辻さん宛てだけ直接リンクを求める', async t => {
  const home = temp(t), file = path.join(home, 'body.txt');
  const folder = readLedger().entries.find(e => e.id === 'yahoo-kantan-monthly-statement').destination.folderId;
  fs.writeFileSync(file, '共有先です。https://drive.google.com/drive/folders/' + folder);
  let output;
  const inspect = target => cli(['--channel', 'gmail', '--target', target, '--text-file', file, '--json'],
    { home, now, stdout: s => { output = JSON.parse(s); }, fetchHistory: async () => ({ target, messages: [] }) });
  assert.equal(await inspect('keiri2@orgiast.jp'), 2);
  blocked(output, 'RECURRING_DELIVERY_SCOPE');
  assert.match(output.findings[0].sentence, /直接リンク/);
  assert.equal(await inspect('other@example.org'), 0);
});
