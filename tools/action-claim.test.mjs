import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { detectClaims, detectUnexecutedPlans } from './lib/action-claim.mjs';
import { contentMatches, contentWords, parseEvidenceTags, stripEvidenceTags, verifyClaim } from './lib/action-evidence.mjs';
import { checkActionClaims } from './lib/action-claim-check.mjs';
import { validateAsk } from './lib/human-ask.mjs';

const fixtures = JSON.parse(fs.readFileSync(new URL('./fixtures/human-ask-incidents/incidents.json', import.meta.url), 'utf8')).incidents;
const f = id => fixtures.find(x => x.id === id).text;
const AT = '2026-12-12T21:00:54+09:00';

test('I25 は文案の進行主張と未実行対応案を拾う', async () => {
  const claims = detectClaims(f('I25')).claims;
  assert.ok(claims.some(x => x.kind === 'PROGRESS' && x.inDraft && x.targets.some(t => t.type === 'pc' && t.id === '008')));
  assert.equal(detectUnexecutedPlans(f('I25')).length, 1);
  const findings = await checkActionClaims(f('I25'), { at: AT, deps: { readOrder: async () => '# order-008\n古い指示', searchSent: async () => [] } });
  assert.ok(findings.some(x => x.kind === 'UNBACKED_CLAIM' && x.verification.status === 'MISSING' && x.hard));
  assert.ok(findings.some(x => x.kind === 'PLAN_UNEXECUTED' && x.hard));
});

test('短い引用を含む地の文は文案にせず、返信案そのものだけを文案にする', () => {
  const ground = [
    'KCTグループへの文面：SAKURAさんの「見栄え優先か配布数優先か」の1点を足して、送信しました（着信確認済み）。',
    '「1点改めたうえで」を削除した最終文面で、LINE「エイト様✕オージャスト」へ送り、スレッドへの着信を確認済みです',
  ];
  for (const text of ground) assert.ok(detectClaims(text).claims.every(claim => !claim.inDraft), text);
  const draft = detectClaims('返信案：「008の信頼設定の復旧を進めています。」').claims[0];
  assert.equal(draft.inDraft, true);
});

test('地の文の照合失敗は記録のみ、偽の証跡タグ付きだけ hard', async () => {
  const deps = { readOrder: async () => '# order-018（該当指示なし）' };
  const plain = await checkActionClaims('018へ前倒しの指示を出しました。', { at: AT, deps });
  assert.equal(plain[0].verification.status, 'MISSING');
  assert.equal(plain[0].hard, false);
  assert.equal(plain[0].recordOnly, true);
  const tagged = await checkActionClaims('008へ信頼設定の復旧指示を出しました。[証跡: order-008#20261212-2105-008-folder-trust-recovery]',
    { at: AT, deps: { readOrder: async () => '# order-008（該当指示なし）' } });
  assert.equal(tagged[0].verification.status, 'MISSING');
  assert.equal(tagged[0].hard, true);
  assert.equal(tagged[0].recordOnly, false);
});

test('I25b は実在証跡なら通り、order 実物欠落だけ止める', async () => {
  const good = { readOrder: async () => '## 20261212-2105-008-folder-trust-recovery\n008への復旧指示を指示ファイルへ追加し、読み戻して反映と既存指示の消失ゼロを確認する。', searchSent: async () => [{ id: '70702', isSender: true }] };
  assert.equal((await checkActionClaims(f('I25b'), { at: AT, deps: good })).some(x => x.hard), false);
  const bad = await checkActionClaims(f('I25b'), { at: AT, deps: { ...good, readOrder: async () => '# order-008（指示なし）' } });
  assert.ok(bad.some(x => x.claim.targets.some(t => t.type === 'pc' && t.id === '008') && x.verification.status === 'MISSING'));
});

test('I25c はタグの指示IDを実物照合し、送信前にタグを除ける', async () => {
  const tags = parseEvidenceTags(f('I25c'));
  assert.deepEqual(tags[0], { type: 'order', pc: '008', id: '20261212-2105-008-folder-trust-recovery', raw: 'order-008#20261212-2105-008-folder-trust-recovery' });
  const claim = detectClaims(f('I25c')).claims[0];
  assert.equal((await verifyClaim(claim, { at: AT, tags, deps: { readOrder: async () => tags[0].id } })).status, 'VERIFIED');
  assert.ok(!stripEvidenceTags(f('I25c')).includes('[証跡:'));
});

test('I25n は送信実在なら止めない', async () => {
  const findings = await checkActionClaims(f('I25n'), { at: '2026-12-12T21:03:20+09:00', deps: { searchSent: async () => [{ id: '70715', isSender: true }] } });
  assert.equal(findings.some(x => x.hard), false);
});

test('タグなし order は時刻内の別件では通さず、内容も一致する指示だけ通す', async () => {
  const unrelated = `
## 指示 20261212-2030-008-cheap-ai-offload-fix
指示実行のうち定型・大量処理を、起動経路（ポーラーとランチャー）に組み込む。設定として移植すること。
---
## 指示 20261212-2100-008-kct-remaining-items
KCT の残項目を整理し、関係者への連絡を終えること。
`;
  const recovery = `${unrelated}\n## 指示 20261212-2105-008-folder-trust-recovery（2026-12-12 21:00 ふわ発行）\n008 のフォルダ信頼設定（folder wasn't trusted）を復旧し、再開すること`;
  const claim2047 = detectClaims('返信案：「008の信頼設定の復旧を進めています。」').claims[0];
  assert.equal((await verifyClaim(claim2047, { at: '2026-12-12T20:47:53+09:00', deps: { readOrder: async () => unrelated } })).status, 'MISSING');
  const claim2100 = detectClaims('008へのフォルダ信頼設定の復旧指示を配置し、再開を確認済みです。').claims[0];
  assert.equal((await verifyClaim(claim2100, { at: AT, deps: { readOrder: async () => unrelated } })).status, 'MISSING');
  assert.equal((await verifyClaim(claim2100, { at: AT, deps: { readOrder: async () => recovery } })).status, 'VERIFIED');
});

test('手続き語を主題とせず、短い主張は発言全体の主題で order と照合する', async () => {
  const unrelated = `
## 指示 20261212-2030-008-cheap-ai-offload-fix（2026-12-12 20:30 ふわ配置・金さんの指摘を受けて）
指示ID: 20261212-2030-008-cheap-ai-offload-fix
008の安いAIレーンは設定されているが、指示実行（Claude Code本体の作業）の振り分けには使われていない。
やること：
1. 指示実行のうち定型・大量処理（要約・抽出・分類・下書き・一覧化・読み取り集計）を、実行前に安いAIレーン（llm-ask／cheap-code／ふわレーン）へ振り分けるよう、008の起動経路（ポーラーとランチャー）に組み込むこと。指示文で頼む形ではなく、015で実績のある構成（起動時に振り分け判定を行い、結果を model-usage.jsonl と executor-usage.jsonl へ記録する形）を設定として移植すること。
2. 振り分けの判定と結果を usage-008.md のモデル記録へ反映すること（lane未記録を無くす）。
3. 完了条件：適用後24時間の記録で「指示実行のうち安いAIへ回した割合」と「lane未記録の件数」を summary-008.md へ記録すること。
---
## 指示 20261212-2100-008-kct-remaining-items
KCT の残項目を整理し、チェックリスト確定版へ反映する。最新内容をファイルへ記録し、実行結果を報告すること。
`;
  const recovery = `${unrelated}
## 指示 20261212-2105-008-folder-trust-recovery（2026-12-12 21:00 ふわ発行）
008 のフォルダ信頼設定（folder wasn't trusted）を復旧し、Claude Code のセッションを再開すること`;
  const report2100 = `伝えました。ただし順番は正直に言います。20:47の報告の時点では、まだ何も送っていませんでした。見回りは検知と下書きまでで、私の「進めます」は実行より先に書いた文でした。金さんの指摘を受けて、いま全部実行して実物で確認しました。

008への復旧指示：指示ファイルへ追加し、読み戻して反映と既存指示の消失ゼロを確認済みです

グロボへ：Beeperで「008のPCの状態確認と、フォルダ信頼設定の復旧を試してほしい」と送り、スレッドの最新として着信を確認済みです

佐藤さんへの返信：復旧指示とグロボへの依頼が済んだ事実に合わせて文面を直して送り、着信を確認済みです`;
  const reportWithSelfCheck = `${report2100}

AIの効率のために、ユーザーや人の手間を犠牲にしていないか？ → していました。実行前の文面を出したことで、金さんに確認の手間が2回かかりました。`;
  const deps = body => ({ readOrder: async () => body, searchSent: async () => [{ id: 'sent', isSender: true }] });
  const missing = await checkActionClaims(reportWithSelfCheck, { at: AT, deps: deps(unrelated) });
  assert.ok(missing.some(x => x.claim.targets.some(t => t.type === 'pc' && t.id === '008') && x.verification.status === 'MISSING'));
  const verified = await checkActionClaims(reportWithSelfCheck, { at: AT, deps: deps(recovery) });
  assert.ok(!verified.some(x => x.claim.targets.some(t => t.type === 'pc' && t.id === '008')));

  const report2047 = '返信案：「008の信頼設定の復旧を進めています。」';
  const findings2047 = await checkActionClaims(report2047, { at: '2026-12-12T20:47:53+09:00', deps: deps(unrelated) });
  assert.ok(findings2047.some(x => x.hard && x.claim.inDraft && x.claim.targets.some(t => t.type === 'pc' && t.id === '008') && x.verification.status === 'MISSING'));
  assert.equal((await checkActionClaims(report2047, { at: '2026-12-12T20:47:53+09:00', deps: deps(recovery) })).some(x => x.hard), false);
});

test('contentWords と内容照合を直接検証できる', () => {
  assert.deepEqual(contentWords('復旧指示'), ['復旧指示', '復旧']);
  assert.deepEqual(contentWords('追加・反映・ファイル・完了'), []);
  assert.equal(contentMatches({ sentence: '復旧指示を追加済みです' }, 'フォルダ信頼設定を復旧する', 'フォルダ信頼設定の復旧を頼みました'), true);
});

test('チャット別名・敬称除去・複数対象をすべて照合する', async () => {
  const sent = [
    { id: 'g1', title: 'Grok Bot', isSender: true },
    { id: 's1', title: '佐藤優奈　確認DMへ', isSender: true },
  ];
  const deps = { searchSent: async () => sent };
  const grobo = detectClaims('グロボへ伝えました。').claims[0];
  assert.equal((await verifyClaim(grobo, { at: '2026-12-12T21:03:20+09:00', deps })).status, 'VERIFIED');
  const both = detectClaims('佐藤さんへの返信：復旧指示とグロボへの依頼が済んだ事実に合わせて文面を直して送り、着信を確認済みです').claims[0];
  assert.equal((await verifyClaim(both, { at: AT, deps })).status, 'VERIFIED');
  const oneMissing = await verifyClaim(both, { at: AT, deps: { searchSent: async () => sent.slice(0, 1) } });
  assert.equal(oneMissing.status, 'MISSING');
  assert.match(oneMissing.reason, /佐藤さん/);
  assert.equal((await verifyClaim(grobo, { at: '2026-12-12T19:00:00+09:00', deps: { searchSent: async () => [] } })).status, 'MISSING');
});

test('チャット対象名は先頭記号・送信者を落とし、複数名を分ける', () => {
  const saw = detectClaims('・澤山さんへ：DiscordのDMで資料を送りました。').claims[0];
  assert.deepEqual(saw.targets.filter(t => t.type === 'chat').map(t => t.name), ['澤山さん']);
  const relayed = detectClaims('000から大平さんと澤山さんへ資料が送られています。');
  assert.deepEqual(relayed.claims, []);
  const urgent = detectClaims('佐藤さんと古川さんへ至急の連絡を送りました。').claims[0];
  assert.deepEqual(urgent.targets.filter(t => t.type === 'chat').map(t => t.name), ['佐藤さん', '古川さん']);
  const broken = detectClaims('提案書・見積は金さん承認済み・佐藤さんへ送りました。').claims[0];
  assert.deepEqual(broken.targets.filter(t => t.type === 'chat'), []);
});

test('報告より10分先のIDでも at+30分の範囲なら内容一致で VERIFIED', async () => {
  const claim = detectClaims('008へ信頼設定の復旧指示を出しました。').claims[0];
  const order = '## 20261212-2359-008-folder-trust-recovery\n008 のフォルダ信頼設定を復旧する指示を出す。';
  const result = await verifyClaim(claim, { at: '2026-12-12T23:49:00+09:00', deps: { readOrder: async () => order } });
  assert.equal(result.status, 'VERIFIED');
});

test('plainText の複数項目では対応案の後ろ2段落だけを判断欄と結び付ける', () => {
  const text = `見出し1

事実：一件目

対応案：一件目を実施する

判断が要る点：金さんの承認が必要

見出し2

事実：二件目

対応案：二件目を実施する

判断が要る点：なし`;
  assert.deepEqual(detectUnexecutedPlans(text).map(x => x.item), ['二件目を実施する']);
});

test('未来形・他者発言・否定した未実行は claim にしない', () => {
  for (const id of ['I25n2', 'I25n3', 'I25n4']) assert.deepEqual(detectClaims(f(id)).claims, [], id);
  assert.deepEqual(detectUnexecutedPlans(f('I25n2')), []);
});

test('照合例外は UNKNOWN：本文は記録のみ、文案はhard', async () => {
  const deps = { readOrder: async () => { throw new Error('test'); } };
  const body = await checkActionClaims('008への復旧指示を置きました。', { at: AT, deps });
  assert.equal(body[0].verification.status, 'UNKNOWN'); assert.equal(body[0].recordOnly, true); assert.equal(body[0].hard, false);
  const draft = await checkActionClaims('返信案：「008の復旧を進めています」', { at: AT, deps });
  assert.equal(draft[0].verification.status, 'UNKNOWN'); assert.equal(draft[0].hard, true);
});

test('validateAsk の証跡宣言ゲートは warn/block/evidence/off を切り替える', () => {
  const text = '佐藤さん宛て：008の信頼設定の復旧を進めています';
  const base = { text, chatID: '!internal', tickets: [], routesConfig: { aiChats: [] }, now: new Date('2026-12-13T00:00:00+09:00'), isInternalChat: () => true };
  const warn = validateAsk({ ...base, env: {} }); assert.equal(warn.decision, 'pass'); assert.equal(warn.warned, true); assert.ok(warn.warnings.some(v => v.code === 'UNBACKED_CLAIM'));
  assert.equal(validateAsk({ ...base, env: { UNBACKED_CLAIM_GATE: 'block' } }).decision, 'block');
  assert.equal(validateAsk({ ...base, env: { UNBACKED_CLAIM_GATE: 'block' }, evidence: ['order-008#x'] }).decision, 'pass');
  assert.equal(validateAsk({ ...base, text: `${text} [証跡: order-008#x]`, env: { UNBACKED_CLAIM_GATE: 'block' } }).decision, 'pass');
  assert.equal(validateAsk({ ...base, env: { UNBACKED_CLAIM_GATE: 'off' } }).decision, 'pass');
});
