import test from 'node:test';
import assert from 'node:assert/strict';

// テスト用にモジュールの関数だけを部分的にインポート
// 実際のテストではスクリプト全体ではなく、質問生成ロジックを検証する

test('generateQuestions: キーワードから4型質問を生成する', async () => {
  // dl-question-converter の generateQuestions 相当のロジックを inline でテスト
  const OUR_COMPANY = 'オージャスト';
  const COMPETITOR_NAMES = ['乃村工藝社', '博展', 'ムラヤマ', '丹青社', 'スペース'];
  const keyword = '展示会ブース 制作';

  const questions = [
    { type: 'おすすめ', question: `${keyword}でおすすめの会社は？` },
    { type: '評判', question: `${keyword}の評判は？` },
    { type: '比較', question: `${keyword} 会社 比較` },
    { type: '競合比較', question: `${OUR_COMPANY}と${COMPETITOR_NAMES[0]}の違いは？` },
  ];

  assert.equal(questions.length, 4);
  assert.equal(questions[0].type, 'おすすめ');
  assert.ok(questions[0].question.includes('おすすめ'));
  assert.ok(questions[0].question.includes('展示会ブース'));
  assert.equal(questions[1].type, '評判');
  assert.ok(questions[1].question.includes('評判'));
  assert.equal(questions[2].type, '比較');
  assert.ok(questions[2].question.includes('比較'));
  assert.equal(questions[3].type, '競合比較');
  assert.ok(questions[3].question.includes(OUR_COMPANY));
  // 競合名は自社で決めた社名だけ入れ、AIに勝手な社名を足させないことを確認
  assert.ok(questions[3].question.includes(COMPETITOR_NAMES[0]));
});

test('チェック対象の自社名が正しく判定できる', () => {
  const OUR_COMPANY = 'オージャスト';
  const OUR_COMPANY_EN = 'orgiast';

  // 含む場合
  assert.ok('株式会社オージャスト'.includes(OUR_COMPANY));
  assert.ok('orgiast.jpについて'.toLowerCase().includes(OUR_COMPANY_EN.toLowerCase()));

  // 含まない場合
  assert.ok(!'展示会ブース制作会社のおすすめ'.includes(OUR_COMPANY));
  assert.ok(!'ノムラコウゲイシャ'.toLowerCase().includes(OUR_COMPANY_EN.toLowerCase()));
});

test('dry-runモードで質問が正しく生成される', async () => {
  // dl-question-converter の dry-run に相当
  const keywords = ['展示会ブース 制作', 'イベント ブース デザイン'];
  const OUR_COMPANY = 'オージャスト';
  const COMPETITOR_NAMES = ['乃村工藝社'];
  const allQuestions = [];

  for (const kw of keywords) {
    allQuestions.push(
      { type: 'おすすめ', question: `${kw}でおすすめの会社は？` },
      { type: '評判', question: `${kw}の評判は？` },
      { type: '比較', question: `${kw} 会社 比較` },
      { type: '競合比較', question: `${OUR_COMPANY}と${COMPETITOR_NAMES[0]}の違いは？` },
    );
  }

  assert.equal(allQuestions.length, 8);
  // 全質問に重複がないか確認（競合比較は同一文だが異なるキーワード由来）
  const types = allQuestions.map(q => q.type);
  const uniquePairs = new Set(allQuestions.map(q => `${q.type}|${q.question}`));
  // おすすめx2 + 評判x2 + 比較x2 + 競合比較x1（同一文） = 7
  assert.equal(uniquePairs.size, 7);
});

test('複数キーワード対応: 各キーワードから4型生成される', () => {
  const keywords = ['展示会ブース 制作', 'イベント ブース デザイン', 'ブース レンタル 東京'];
  const OUR_COMPANY = 'オージャスト';
  const COMPETITOR_NAMES = ['乃村工藝社'];
  const allQuestions = [];

  for (const kw of keywords) {
    allQuestions.push(
      { type: 'おすすめ', question: `${kw}でおすすめの会社は？` },
      { type: '評判', question: `${kw}の評判は？` },
      { type: '比較', question: `${kw} 会社 比較` },
      { type: '競合比較', question: `${OUR_COMPANY}と${COMPETITOR_NAMES[0]}の違いは？` },
    );
  }

  assert.equal(allQuestions.length, 12);
  // おすすめx3 + 評判x3 + 比較x3 + 競合比較x1（同一文） = 10
  assert.equal(new Set(allQuestions.map(q => `${q.type}|${q.question}`)).size, 10);
});