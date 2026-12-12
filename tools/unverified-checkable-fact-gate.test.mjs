import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, judge } from './unverified-checkable-fact-gate.mjs';
import { evaluateGates } from './stop-gate-runner.mjs';

const row = (name, input) => JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', name, input }] } });

test('事故1: 未確認は探索なしで block', () => {
  const r = judge({ text: '小規模企業共済の加入開始時期は未確認です。', transcriptRaw: '' });
  assert.equal(r.triggered, true); assert.ok(r.missing.includes('探した場所'));
});
test('事故2: 第三者への確認文も block', () => assert.equal(judge({ text: '臼井さんへの確認文に、大同生命の契約が今も続いているかを入れましょう。' }).triggered, true));
test('表のセルも block', () => assert.equal(judge({ text: '| 大同生命 保険契約の存続 | 未確認 |' }).triggered, true));
test('過去の経緯報告は pass', () => {
  for (const text of [
    '共済の加入時期と保険契約の存続を未確認とした。',
    'ふわは大同生命の契約を未確認と提示し、臼井さんへの確認文に入れる提案をした。',
    '税理士への確認文に入れようとした（事故26）。',
  ]) assert.equal(evaluate({ text }).decision, 'pass', text);
});
test('現在の未確認と確認提案は block', () => {
  assert.equal(evaluate({ text: '保険契約の存続は未確認のため、臼井さんに確認しましょう。' }).decision, 'block');
});
test('これから先の不確かさは pass', () => {
  for (const text of [
    '期限 12/13 12:00 に全部間に合うかは、まだ分かりません。',
    '日曜に注文した場合の発送日は未確認。12/13 の試験に間に合わない可能性がある',
    '日曜に追加注文した場合、いつ発送されるかは分かりません。',
  ]) assert.equal(evaluate({ text }).decision, 'pass', text);
});
test('現在の契約存続の不確かさは block', () => {
  assert.equal(evaluate({ text: '大同生命の契約が今も存続しているかは分かりません。' }).decision, 'block');
});
test('実在する Drive 検索記録で pass', () => {
  const text = '小規模企業共済の加入開始時期は未確認です。\n探した場所: Drive「掛金納付状況」3件';
  assert.equal(evaluate({ text, transcriptRaw: row('Google_Drive__search_files', { query: "fullText contains '掛金納付状況'" }) }).decision, 'pass');
});
test('作り話の検索記録は block', () => {
  const r = judge({ text: '小規模企業共済の加入開始時期は未確認です。\n探した場所: Drive「掛金納付状況」3件', transcriptRaw: row('Google_Drive__search_files', { query: '別の語' }) });
  assert.equal(r.triggered, true); assert.ok(r.missing.includes('探した記録の実在'));
});
test('Bash 経由の検索でも pass', () => {
  const text = '保険契約の存続は未確認です。\n探した場所: Drive「貸借対照表」2件';
  assert.equal(evaluate({ text, transcriptRaw: row('Bash', { command: 'node tools/drive-search.mjs "貸借対照表"' }) }).decision, 'pass');
});
test('理由つき逃がし弁だけ pass', () => {
  const text = '保険契約の存続は未確認です。';
  assert.equal(evaluate({ text: `${text}\n[UNVERIFIED-OK: 金さん本人の記憶にしかない情報のため]` }).decision, 'pass');
  assert.equal(evaluate({ text: `${text}\n[UNVERIFIED-OK]` }).decision, 'block');
});
test('非対象・meta・コード・引用は誤爆しない', () => {
  for (const text of ['処理が完了しました。', '未確認: Airbnb ホスト画面のラベルは見ていません', 'このゲートは未確認の契約を検出します', '```\n契約は未確認\n```', '> 保険は未確認']) assert.equal(evaluate({ text }).decision, 'pass', text);
});
test('今のターンの Gmail 下書き本文を検査', () => {
  const transcriptRaw = row('Gmail__create_draft', { body: '大同生命の保険契約が現在も継続しているかご確認ください' });
  assert.equal(evaluate({ text: '下書きを作りました。', transcriptRaw }).decision, 'block');
});
test('壊れた JSON 行があっても fail-open/継続', () => assert.doesNotThrow(() => evaluate({ text: '処理が完了しました。', transcriptRaw: '{broken\n' })));
test('runner 経由で gate が block', async () => {
  const ctx = { assistantText: '小規模企業共済の加入開始時期は未確認です。', turnText: '', humanText: '', lastUserPrompt: '', transcriptRaw: '', input: {} };
  const all = await evaluateGates(ctx, { skipAudit: true });
  assert.ok(all.results.some(r => r.name === 'unverified-checkable-fact-gate' && r.decision === 'block'));
});
