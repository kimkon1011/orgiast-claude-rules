import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { extractDrafts, detectPromises, promiseFixHint } from './lib/empty-promise.mjs';
import { regexJudge, classifyMessage } from './lib/ask-classifier.mjs';
import { validateAsk } from './lib/human-ask.mjs';
import { main, scanExport } from './empty-promise.mjs';

const read = name => fs.readFileSync(new URL(`./fixtures/empty-promise/${name}`, import.meta.url), 'utf8');
const routesConfig = { aiChats: ['ai-chat'] };

test('P1: 実文の文案内にある空約束をhardで止める', async () => {
  const text = read('p1.txt');
  const drafts = extractDrafts(text);
  assert.equal(drafts.length, 1);
  assert.match(drafts[0].text, /AIが代理で送信/);
  const result = detectPromises(text);
  assert.ok(result.empty.some(item => item.inDraft && /住所は確認してすぐ/.test(item.sentence)));
  assert.equal(result.hard, true);
  const regex = regexJudge(text);
  assert.ok(regex.items.some(item => item.kind === 'EMPTY_PROMISE' && item.hard));
  const classified = await classifyMessage(text, { llm: null, llm2: null });
  assert.equal(classified.flagged, true);
  assert.equal(classified.judges.decidedBy, 'hard');
});

test('P2: 期限でない週明け以降・分かり次第を止める', () => {
  const result = detectPromises(read('p2.txt'));
  assert.ok(result.empty.some(item => item.inDraft && /具体的な回答時期が分かり次第/.test(item.sentence)));
});

test('P3: outboundのenforce・warn・off', () => {
  const text = 'ありがとうございます。届け先の住所は確認してすぐこちらから返します。（AIが代理で送信しています）';
  const base = { text, chatID: 'line-kct', routesConfig };
  assert.equal(validateAsk({ ...base, env: {} }).decision, 'block');
  const warned = validateAsk({ ...base, env: { EMPTY_PROMISE_GATE: 'warn' } });
  assert.equal(warned.decision, 'pass'); assert.equal(warned.warnings[0].code, 'EMPTY_PROMISE');
  assert.equal(validateAsk({ ...base, env: { EMPTY_PROMISE_GATE: 'off' } }).violations.length, 0);
  assert.equal(validateAsk({ ...base, chatID: 'ai-chat', env: {} }).decision, 'pass');
});

test('P4: 文案外の確認しますはnon-hard EMPTY', () => {
  const result = detectPromises('FOODEXの件は確認します。');
  assert.equal(result.empty.length, 1); assert.equal(result.empty[0].inDraft, false); assert.equal(result.hard, false);
  assert.match(promiseFixHint(result.empty[0]), /今確認して結果/);
});

test('N1-N10: 着手・期限と阻害・完了・依頼・引用・結果文は止めない', () => {
  const negatives = [
    'まだでした。今、篤男のLINEへ「22時頃まで使える」と送りました。着信の確認が取れたら確定で報告します',
    '20:33に送信指示の起動を確認しました。本日中送信の期限内で、送信完了の記録は次回確認します。',
    '不足1件：12/13 マニフェストの配信リンクが未確認のため、未完作業台帳に登録しました（担当はふわ、期限は12/13 09:00、次はMessengerグループで確認します）。',
    'メール経由の新しい請求書は、Gmailコネクタの1日上限のため本日分は未確認です（Driveで確認できた範囲の結論です）。制限が解ける本日12:35以降の回で遡って確認します。',
    '「石川様\nお世話になっております。株式会社オージャストの佐藤です。\n技術担当の確認に少々お時間をいただいております。12月14日（月）に改めてご連絡いたします。\n株式会社オージャスト 佐藤優奈」',
    '今、実物で確認しました。KCT様の住所は2つあります。本社：〒322-0021 栃木県鹿沼市上野町281-4（公式の会社概要・法人番号公表サイトで確認）',
    '確認してください。ご確認いただけますか。',
    '小川様から「確認して返します」と来ています',
    '届け先は本社（栃木県鹿沼市上野町281-4）でお願いします。12月12日15時までに作業届の控えをお送りします。',
    read('p1.txt').replace('③届け先の住所は確認してすぐこちらから返します。（AIが代理で送信しています）', '③届け先はKCT様本社（〒322-0021 栃木県鹿沼市上野町281-4）でお願いします。（AIが代理で送信しています）'),
  ];
  negatives.forEach((text, i) => assert.equal(detectPromises(text, { outbound: i === 8 }).empty.length, 0, `N${i + 1}`));
});

test('約束表現を話題にした引用は約束に数えない', () => {
  const mentions = [
    '返信案の「確認して返します」は、誰も確認していない空の約束になっていました。',
    '確認していないのに「確認して返します」という文面を出したこと自体が、確認の手間を先送りにしていました。',
    '内容は、11:07の早川さんの共有、11:16に私が「確認してすぐ返します」を含む返信案を提示した時点で誰も確認しておらず確認作業も始まっていなかったこと、',
    '佐藤さんの元の案（「12月14日に改めてご連絡いたします」）のままだと、月曜に具体的な回答ができない約束になります。',
  ];
  mentions.forEach((text, index) => assert.equal(detectPromises(text).empty.length, 0, `mention ${index + 1}`));
});

test('相手の返事が先の約束はCONDITIONALにする', () => {
  const text = '返信案（このまま送れます）：「そのPCで使っていたフォルダで Claude Code を起動し、claude --resume で一覧から前回のセッションを選べます。直近の続きなら claude --continue です。開けない場合は、どのPC・どのフォルダで使っていたか教えてください。こちらで確認します。（AIが代理で送信しています）」';
  const result = detectPromises(text);
  assert.equal(result.empty.length, 0);
  assert.ok(result.promises.some(item => item.inDraft && item.verdict === 'CONDITIONAL'));
  const sameSentence = detectPromises('返信案：「開けない場合は、使っていたフォルダを教えていただければ、こちらで確認します。（AIが代理で送信しています）」');
  assert.ok(sameSentence.promises.some(item => item.verdict === 'CONDITIONAL'));
  assert.equal(sameSentence.empty.length, 0);
  const askKim = detectPromises('この1点を確認いただければ返信します。');
  assert.equal(askKim.empty.length, 0);
});

test('CLI checkの終了値とscan集計', async t => {
  assert.equal(await main(['check', '--text', 'FOODEXの件は確認します。', '--json']), 1);
  assert.equal(await main(['check', '--text', '確認しました。']), 0);
  const exported = `--- 2026/12/12 11:18:00 ふわ\nFOODEXの件は確認します。\n--- 2026/12/12 11:19:00 金さん\n確認して。\n--- 2026/12/12 11:20:00 ふわ\n確認しました。`;
  const result = scanExport(exported);
  assert.deepEqual([result.messageCount, result.promiseCount, result.emptyCount, result.draftEmptyCount], [2, 1, 1, 0]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'empty-promise-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'chat.txt'); fs.writeFileSync(file, exported);
  assert.equal(await main(['scan', '--file', file]), 0);
});

test('scanは1桁時刻と送信者後ろの付加情報を発言区切りにする', () => {
  const exported = `--- 2026/12/12 8:17:39 ふわ   (SELF) [img 123]\n確認しました。\n--- 2026/12/12 9:01:02 金さん [img abc]\nFOODEXの件は確認します。\n--- 2026/12/12 10:02:03 ふわ\nFOODEXの件は確認します。`;
  const result = scanExport(exported);
  assert.equal(result.messageCount, 2);
  assert.equal(result.emptyCount, 1);
  assert.equal(result.empty[0].at, '2026/12/12 10:02:03');
});
