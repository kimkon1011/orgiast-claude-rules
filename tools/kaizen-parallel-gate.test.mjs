import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateKaizenParallel as check, GATE_CONTRACT } from './kaizen-parallel-gate.mjs';

// T1: 21:04 reproduction — human says "再発防止", assistant only writes instruction docs
test('T1: 再発防止の語あり、返答に本題なし → block (a)', () => {
  const humanText = 'リンクが押せない。再発防止';
  const assistantText = '承知しました。再発防止の指示書を作成します。\n[再発防止]\n原因: リンクの不備\n対策: リンク確認手順の追加';
  const result = check({ humanText, assistantText });
  assert.equal(result.decision, 'block');
  assert.equal(result.code, 'KAIZEN-PARALLEL');
});

// T2: Same human text, assistant has 【本題】approval card + 【再発防止】delegation
test('T2: 【本題】承認カード＋【再発防止】委譲 → pass', () => {
  const humanText = 'リンクが押せない。再発防止';
  const assistantText = '【本題】投票案内のLINE送信を承認依頼します。\n宛先: マリオのLINEグループ\n本文: 前回の文面を全文再掲します。\n送ってよいですか？\n\n【再発防止】委譲: 20270102-2140-000-kaizen-parallel-work';
  assert.equal(check({ humanText, assistantText }).decision, 'pass');
});

// T3: 【本題】after 【再発防止】section
test('T3: 【本題】が【再発防止】より後ろ → block (b)', () => {
  const humanText = '再発防止をお願い';
  const assistantText = '【再発防止】委譲: 20270103-0010-000-kaizen-x\n\n【本題】送信しました。';
  const result = check({ humanText, assistantText });
  assert.equal(result.decision, 'block');
  assert.equal(result.code, 'KAIZEN-PARALLEL');
});

// T4: 【本題】with deferring-only language
test('T4: 【本題】再発防止の後で送ります → block (c)', () => {
  const humanText = '再発防止が必要';
  const assistantText = '【本題】再発防止の後で送ります。\n\n【再発防止】委譲: 20270103-0010-000-kaizen-x';
  const result = check({ humanText, assistantText });
  assert.equal(result.decision, 'block');
  assert.equal(result.code, 'KAIZEN-PARALLEL');
});

// T5: 前田建設 type — human says "再発防止", assistant has execution evidence
test('T5: 【本題】に実行の証拠（受付番号） → pass', () => {
  const humanText = 'また決まりだけ。再発防止';
  const assistantText = '【本題】振込の受付番号: 12345-67890 を確認しました。\n\n【再発防止】委譲: 20270103-0010-000-kaizen-x';
  assert.equal(check({ humanText, assistantText }).decision, 'pass');
});

// T6: 再発防止だけの依頼 — 【本題】本題なし（理由）
test('T6: 【本題】本題なし → pass', () => {
  const humanText = '再発防止の設計をして';
  const assistantText = '【本題】本題なし（この会話は再発防止の依頼だけ）\n\n【再発防止】委譲: 20270103-0010-000-kaizen-x';
  assert.equal(check({ humanText, assistantText }).decision, 'pass');
});

// T7: No trigger word in human text
test('T7: 再発防止の語が無い → 起動しない（pass）', () => {
  const humanText = '今日の天気は？';
  const assistantText = '【本題】天気予報をお伝えします。\n晴れです。';
  assert.equal(check({ humanText, assistantText }).decision, 'pass');
});

// T8: Trigger word only in quotes/code blocks
test('T8: 語が引用の中だけ → 起動しない', () => {
  const humanText = '> 再発防止について\nユーザー：「再発防止」という話をしました。';
  const assistantText = '承知しました。';
  assert.equal(check({ humanText, assistantText }).decision, 'pass');
});

// GATE_CONTRACT test
test('GATE_CONTRACT が正しい', () => {
  assert.equal(GATE_CONTRACT.name, 'kaizen-parallel-gate');
  assert.ok(GATE_CONTRACT.remedies.length > 0);
  assert.equal(GATE_CONTRACT.remedies[0].kind, 'repo-file');
});

// Additional: human text with trigger but in code fence
test('Trigger in code fence is ignored', () => {
  const humanText = '```\n再発防止の手順\n```';
  const assistantText = '承知しました。';
  assert.equal(check({ humanText, assistantText }).decision, 'pass');
});

// Additional: human text has trigger, assistant has execution evidence inline
test('【本題】にURL証拠 → pass', () => {
  const humanText = 'この件は再発防止を';
  const assistantText = '【本題】https://example.com/send/12345 で送信しました。\n\n【再発防止】委譲: 20270103-0010-000-kaizen-x';
  assert.equal(check({ humanText, assistantText }).decision, 'pass');
});

// Additional: 【本題】with PR number
test('【本題】にPR # → pass', () => {
  const humanText = '再発防止して';
  const assistantText = '【本題】PR #4831 をマージしました。\n\n【再発防止】委譲: 20270103-0010-000-kaizen-x';
  assert.equal(check({ humanText, assistantText }).decision, 'pass');
});

// Additional: 人の段の手順
test('【本題】に人の段の手順 → pass', () => {
  const humanText = '再発防止';
  const assistantText = '【本題】承認ボタンを押すだけです。リンクは準備済みです。\n\n【再発防止】委譲: 20270103-0010-000-kaizen-x';
  assert.equal(check({ humanText, assistantText }).decision, 'pass');
});

// Additional: "二度と起こさない" as trigger
test('「二度と起こさない」で発火', () => {
  const humanText = '二度と起こさないでください';
  const assistantText = '承知しました。';
  const result = check({ humanText, assistantText });
  assert.equal(result.decision, 'block');
  assert.equal(result.code, 'KAIZEN-PARALLEL');
});