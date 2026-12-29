import test from 'node:test';
import assert from 'node:assert/strict';
import { hasMaxEffortWords, checkEffortMax, MAX_EFFORT_WORDS, readEffort } from './effort-utils.mjs';

// 試験用の実物（2026-12-24 06:40 に 011 へ配布された指示。effort: 行が無い）
const MORNING_ORDER = `## 指示ID: 20261224-0640-000-burn-011-nyusatsu
期限: 2026-12-25 09:30 JST（このアカウントの週間枠が 12/25 10:00 にリセット。018 と同じ枠なので合わせて使い切りすぎない。残り約23%）

model: fable
依頼者: 金功勇さん（2026-12-24 04:33 の依頼。原文「すべてのパソコンのClaude codeで12/25の16時までに、リセットがある。それらをすべて使い切って、長期的利益の最大化や経常利益10億円を毎年獲得するために、かつユーザーがスマホだけで最小限のコストと手間ですべて自動化できるようにして」「Fable5.2の最大出力で分担して作って」「今回の12/25のリミットまでで、それ以降にFable5.2を同じように使い続けないように」）

共通の条件:
- Fable はこの指示のセッションの監督（調査・設計・判断・レビュー）だけに使う。実装・量産・要約は Codex と安いAIへ回す。
`;

test('定数 MAX_EFFORT_WORDS に3つの語がある', () => {
  assert.deepEqual(MAX_EFFORT_WORDS, ['最大出力', '最大限の出力', 'フルパワー']);
});

test('hasMaxEffortWords: 今朝の実物で「最大出力」を検出する', () => {
  const r = hasMaxEffortWords(MORNING_ORDER);
  assert.equal(r.found, true);
  assert.ok(r.words.includes('最大出力'));
});

test('hasMaxEffortWords: MAX を単語として検出する', () => {
  const r = hasMaxEffortWords('MAX で実行');
  assert.equal(r.found, true);
  assert.ok(r.words.includes('MAX'));
});

test('hasMaxEffortWords: MAXIV や Max Planck には反応しない', () => {
  assert.equal(hasMaxEffortWords('MAXIV ALIVE').found, false);
  assert.equal(hasMaxEffortWords('Max Planck').found, false);
  assert.equal(hasMaxEffortWords('maximum').found, false);
});

test('hasMaxEffortWords: effort: max 行の MAX のみは検出しない', () => {
  // effort: max 行にだけ MAX があり、他に MAX が無い → 検出しない
  const r = hasMaxEffortWords('effort: max');
  assert.equal(r.found, false);
});

test('hasMaxEffortWords: effort: max 行があっても別の場所の MAX は検出する', () => {
  const r = hasMaxEffortWords('effort: max\nMAXで実行');
  assert.equal(r.found, true);
  assert.ok(r.words.includes('MAX'));
});

test('hasMaxEffortWords: effort：max（全角コロン）行の MAX のみは検出しない', () => {
  const r = hasMaxEffortWords('effort：max');
  assert.equal(r.found, false);
});

test('hasMaxEffortWords: 該当なしは found=false', () => {
  assert.equal(hasMaxEffortWords('普通の指示です').found, false);
});

test('checkEffortMax: 今朝の実物は不合格（effort: max が無い）', () => {
  const r = checkEffortMax(MORNING_ORDER);
  assert.equal(r.ok, false);
  assert.ok(r.words.includes('最大出力'));
  assert.match(r.reason, /effort: max/);
});

test('checkEffortMax: 今朝の実物に effort: max を足すと合格', () => {
  const fixed = MORNING_ORDER.replace('model: fable', 'model: fable\neffort: max');
  const r = checkEffortMax(fixed);
  assert.equal(r.ok, true);
  assert.deepEqual(r.words, ['最大出力']);
});

test('checkEffortMax: effort: max 行があり別の場所に MAX があれば合格（words は報告）', () => {
  const r = checkEffortMax('effort: max\nMAXで実行');
  assert.equal(r.ok, true);
  assert.ok(r.words.includes('MAX'));
});

test('checkEffortMax: effort：MAX（全角コロン・大文字）も合格', () => {
  const fixed = MORNING_ORDER.replace('model: fable', 'model: fable\neffort：MAX');
  const r = checkEffortMax(fixed);
  assert.equal(r.ok, true);
});

test('checkEffortMax: effort: high だけでは不合格（max 以外は足りない）', () => {
  const r = checkEffortMax('最大出力で実行\neffort: high');
  assert.equal(r.ok, false);
});

test('checkEffortMax: 該当語が無ければ合格', () => {
  assert.deepEqual(checkEffortMax('普通の指示'), { ok: true, words: [], reason: '' });
});

test('readEffort: effort: max を読む', () => {
  assert.equal(readEffort('effort: max'), 'max');
});

test('readEffort: effort：max（全角コロン）を読む', () => {
  assert.equal(readEffort('effort：max'), 'max');
});

test('readEffort: effort: high を読む', () => {
  assert.equal(readEffort('effort: high'), 'high');
});

test('readEffort: 不正値は undefined', () => {
  assert.equal(readEffort('effort: invalid'), undefined);
});

test('readEffort: 該当無しは undefined', () => {
  assert.equal(readEffort('model: fable'), undefined);
});