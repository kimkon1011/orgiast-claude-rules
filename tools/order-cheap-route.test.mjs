import test from 'node:test';
import assert from 'node:assert/strict';
import { decideCheapRoute, formatCheapField, formatCheapSkip } from './lib/order-cheap-route.mjs';

/** Minimal routing config with orderRouting section. */
const routingWithRules = {
  routineLane: 'cheap-code',
  routineProvider: 'deepseek',
  routineModel: 'deepseek/deepseek-v4-flash',
  supervisorModel: 'opus',
  categories: {
    summarize: { lane: 'fuwa', provider: 'fuwa', model: 'claude-max (fuwa)' },
    extraction: { lane: 'fuwa', provider: 'fuwa', model: 'claude-max (fuwa)' },
    classification: { lane: 'llm-ask', provider: 'deepseek', model: 'deepseek/deepseek-v4-flash' },
    jp_reply_draft: { lane: 'fuwa', provider: 'fuwa', model: 'claude-max (fuwa)' },
  },
  orderRouting: {
    defaultCheap: { lane: 'llm-ask', provider: 'deepseek', model: 'deepseek/deepseek-v4-flash' },
    defaultClaudeReason: 'Claude監督が必要: 設計・分解・指示・レビュー・検証（実装はCodexへ委譲）',
    rules: [
      { category: 'classification', route: 'cheap', match: ['分類', '仕分け', 'ラベル', '振り分けて', 'classif'] },
      { category: 'summarize', route: 'cheap', match: ['要約', 'サマリ', 'まとめて報告', 'summar'] },
      { category: 'digest', route: 'cheap', match: ['ダイジェスト', '日報', 'digest'] },
      { category: 'extraction', route: 'cheap', match: ['抽出', '転記', '一覧化', 'extract'] },
      { category: 'jp_reply_draft', route: 'cheap', match: ['返信文案', '返信案を作', '下書き文案'] },
      {
        category: 'external_send_approval', route: 'claude',
        reason: '社外送信・承認が絡むため Claude が担当（claudeOnly）',
        match: ['社外', '送信', '承認', '請求', '契約', '支払'],
      },
      {
        category: 'implement', route: 'claude',
        reason: '実装・調査案件のためClaudeが設計しCodexへ委譲（安いAI単独では不可）',
        match: ['実装', '修正', '直して', '組み込', 'デプロイ', 'テスト', '調査', '原因', '監査'],
      },
    ],
  },
};

const routingNoOrderRouting = {
  routineLane: 'cheap-code',
  supervisorModel: 'opus',
};

test('decideCheapRoute: routine は routed で code_routine カテゴリになる', () => {
  const order = { id: '20261225-test-001', body: '定型処理を実行', kind: 'routine' };
  const d = decideCheapRoute(order, routingWithRules);
  assert.equal(d.routed, true);
  assert.equal(d.category, 'code_routine');
  assert.match(d.reason, /code_routine/);
  assert.ok(d.reason.length >= 10, `reason が10文字以上: "${d.reason}"`);
});

test('decideCheapRoute: 「要約して」を含む指示が summarize で routed になる', () => {
  const order = { id: '20261225-test-002', body: 'この内容を要約して報告してください', kind: 'supervise' };
  const d = decideCheapRoute(order, routingWithRules);
  assert.equal(d.routed, true);
  assert.equal(d.category, 'summarize');
  assert.match(d.reason, /summarize/);
  assert.ok(d.reason.length >= 10);
});

test('decideCheapRoute: 「実装して」を含む指示が not routed かつ reason 非空（10文字以上）', () => {
  const order = { id: '20261225-test-003', body: 'この機能を実装して', kind: 'supervise' };
  const d = decideCheapRoute(order, routingWithRules);
  assert.equal(d.routed, false);
  assert.equal(d.category, 'implement');
  assert.ok(d.reason.length >= 10, `reason が10文字以上: "${d.reason}"`);
});

test('decideCheapRoute: どの rule にも当たらない指示でも reason が非空になる', () => {
  const order = { id: '20261225-test-004', body: 'xyzxyzxyz something unrelated', kind: 'supervise' };
  const d = decideCheapRoute(order, routingWithRules);
  assert.equal(d.routed, false);
  assert.equal(d.category, 'unknown');
  assert.ok(d.reason.length >= 10, `reason が10文字以上: "${d.reason}"`);
});

test('decideCheapRoute: orderRouting が無い設定でも reason 非空で not routed', () => {
  const order = { id: '20261225-test-005', body: '何か作業', kind: 'supervise' };
  const d = decideCheapRoute(order, routingNoOrderRouting);
  assert.equal(d.routed, false);
  assert.equal(d.category, 'unknown');
  assert.ok(d.reason.length >= 10, `reason が10文字以上: "${d.reason}"`);
});

test('formatCheapField と formatCheapSkip は routed/not routed で必ず片方が非null', () => {
  const tests = [
    { routed: true, category: 'summarize', provider: 'fuwa', model: 'claude-max (fuwa)', reason: 'test' },
    { routed: false, category: 'implement', provider: null, model: null, reason: '実装のためClaudeが担当' },
  ];
  for (const decision of tests) {
    const field = formatCheapField(decision);
    const skip = formatCheapSkip(decision);
    if (decision.routed) {
      assert.notEqual(field, null, `routed 時 formatCheapField は非null: ${JSON.stringify(decision)}`);
      assert.equal(skip, null, `routed 時 formatCheapSkip は null: ${JSON.stringify(decision)}`);
      assert.ok(typeof field === 'string' && field.length > 0, `formatCheapField が空文字: ${field}`);
    } else {
      assert.equal(field, null, `not routed 時 formatCheapField は null: ${JSON.stringify(decision)}`);
      assert.notEqual(skip, null, `not routed 時 formatCheapSkip は非null: ${JSON.stringify(decision)}`);
      assert.ok(typeof skip === 'string' && skip.length > 0, `formatCheapSkip が空文字: ${skip}`);
    }
  }
});

test('decideCheapRoute: 「社外送信」で claude ルートになる', () => {
  const order = { id: '20261225-test-006', body: '社外送信が必要な作業', kind: 'supervise' };
  const d = decideCheapRoute(order, routingWithRules);
  assert.equal(d.routed, false);
  assert.equal(d.category, 'external_send_approval');
  assert.match(d.reason, /社外送信/);
});

test('decideCheapRoute: 日本語10文字未満の reason が構造的に出ない', () => {
  // All rules return reason >= 10 chars. defaultClaudeReason is also >= 10.
  const cases = [
    { id: 't1', body: '分類して', kind: 'supervise' },
    { id: 't2', body: '日報を作成', kind: 'supervise' },
    { id: 't3', body: 'xyz', kind: 'supervise' },
    { id: 't4', body: '定型処理', kind: 'routine' },
  ];
  for (const c of cases) {
    const d = decideCheapRoute(c, routingWithRules);
    assert.ok(d.reason.length >= 10, `ID=${c.id} の reason が10文字未満: "${d.reason}"`);
    const field = formatCheapField(d);
    const skip = formatCheapSkip(d);
    assert.ok((field !== null) !== (skip !== null), `ID=${c.id}: formatCheapField と formatCheapSkip のどちらか一方だけが非null`);
  }
});