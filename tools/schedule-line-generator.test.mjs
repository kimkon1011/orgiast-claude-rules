import test from 'node:test';
import assert from 'node:assert';
import {
  PROMPT_1_GENERATE_SCHEDULE,
  PROMPT_2_ADD_BUFFER_LINES,
  PHASE_3_USAGE_PATTERN,
  getUsageGuide,
  validatePrompts,
} from './schedule-line-generator.mjs';

test('schedule-line-generator: PROMPT_1 が必須要素を含む', () => {
  assert(PROMPT_1_GENERATE_SCHEDULE.length > 0, 'PROMPT_1 は空ではない');
  assert(/テーブル/i.test(PROMPT_1_GENERATE_SCHEDULE), 'テーブル形式を指定');
  assert(/日付|開始|終了/i.test(PROMPT_1_GENERATE_SCHEDULE), '日付要素を含む');
  assert(/所要日数|日数/i.test(PROMPT_1_GENERATE_SCHEDULE), '日数要素を含む');
});

test('schedule-line-generator: PROMPT_2 が確認・修正・休業の3行を明示', () => {
  assert(PROMPT_2_ADD_BUFFER_LINES.length > 0, 'PROMPT_2 は空ではない');
  assert(/先方の社内確認/.test(PROMPT_2_ADD_BUFFER_LINES), '先方の社内確認を含む');
  assert(/修正の往復/.test(PROMPT_2_ADD_BUFFER_LINES), '修正の往復を含む');
  assert(/先方の休業期間/.test(PROMPT_2_ADD_BUFFER_LINES), '先方の休業期間を含む');
  assert(/空欄/.test(PROMPT_2_ADD_BUFFER_LINES), '日数を空欄にすることを明示');
});

test('schedule-line-generator: PHASE_3 が過去案件反映の手順を提示', () => {
  assert(PHASE_3_USAGE_PATTERN.length > 0, 'PHASE_3 は空ではない');
  assert(/過去|案件|実績/.test(PHASE_3_USAGE_PATTERN), '過去案件実績の参照を明示');
  assert(/手元|スプレッドシート/.test(PHASE_3_USAGE_PATTERN), 'ユーザー作業であることを明示');
});

test('schedule-line-generator: validatePrompts() が検証結果を返す', () => {
  const results = validatePrompts();
  assert(Array.isArray(results), '配列を返す');
  assert(results.length === 2, 'PROMPT_1 と PROMPT_2 の2件を検証');
  
  for (const result of results) {
    assert(typeof result.valid === 'boolean', '有効性フラグを含む');
    assert(result.name, '名前を含む');
    assert(typeof result.hasTable === 'boolean', 'テーブル形式判定を含む');
    assert(typeof result.hasDates === 'boolean', '日付要素判定を含む');
    assert(typeof result.hasDuration === 'boolean', '日数要素判定を含む');
  }
});

test('schedule-line-generator: validatePrompts() で PROMPT_1 と PROMPT_2 のテーブル形式を確認', () => {
  const results = validatePrompts();
  for (const result of results) {
    assert(result.hasTable, `${result.name} がテーブル形式を参照: ${result.hasTable}`);
    assert(result.hasDates, `${result.name} が日付要素を含む: ${result.hasDates}`);
    assert(result.hasDuration, `${result.name} が日数要素を含む: ${result.hasDuration}`);
  }
});

test('schedule-line-generator: getUsageGuide() が利用手順を返す', () => {
  const guide = getUsageGuide();
  assert(guide.title, 'タイトルを含む');
  assert(Array.isArray(guide.phases), 'phases は配列');
  assert(guide.phases.length === 3, '3つのフェーズを含む');
  
  for (let i = 0; i < guide.phases.length; i++) {
    const phase = guide.phases[i];
    assert(phase.phase === i + 1, `フェーズ番号が ${i + 1}`);
    assert(phase.title, 'タイトルを含む');
    assert(phase.prompt || phase.guide, 'プロンプトまたはガイドを含む');
  }
});

test('schedule-line-generator: PROMPT_2 が PROMPT_1 後に続く構造', () => {
  // PROMPT_2 は「上記のスケジュール表に」という参照を含み、PROMPT_1 の出力を参照している
  assert(/上記|スケジュール表/i.test(PROMPT_2_ADD_BUFFER_LINES), 'PROMPT_1 の出力への参照を含む');
});

test('schedule-line-generator: 利用パターンが2段階構造をサポート', () => {
  const guide = getUsageGuide();
  const phase1 = guide.phases[0];
  const phase2 = guide.phases[1];
  
  // Phase 1 と Phase 2 は異なるプロンプト
  assert(phase1.prompt !== phase2.prompt, 'Phase 1 と Phase 2 のプロンプトは異なる');
  
  // Phase 2 は Phase 1 の結果を参照
  assert(/上記|スケジュール表/i.test(phase2.prompt), 'Phase 2 が Phase 1 の結果を参照');
});

test('schedule-line-generator: 3つの確認・修正・休業のキーワードが PROMPT_2 に揃っている', () => {
  const keywords = ['先方の社内確認', '修正の往復', '先方の休業期間'];
  for (const kw of keywords) {
    assert(PROMPT_2_ADD_BUFFER_LINES.includes(kw), `PROMPT_2 が "${kw}" を含む`);
  }
});
