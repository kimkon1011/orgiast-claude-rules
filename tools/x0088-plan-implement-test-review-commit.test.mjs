// @ts-check
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generatePrompt, generateRubric } from './x0088-plan-implement-test-review-commit.mjs';

const SAMPLE_TASK = 'X-0089 案内文からClaude Designで告知チラシ';

describe('x0088-plan-implement-test-review-commit', () => {
  it('should generate a prompt with default phases', () => {
    const result = generatePrompt(SAMPLE_TASK);
    assert.ok(result.includes('PITRC'));
    assert.ok(result.includes('Plan（計画）'));
    assert.ok(result.includes('Implement（実装）'));
    assert.ok(result.includes('Test（テスト）'));
    assert.ok(result.includes('Review（レビュー）'));
    assert.ok(result.includes('Commit（コミット）'));
    assert.ok(result.includes(SAMPLE_TASK));
  });

  it('should include goals when provided', () => {
    const result = generatePrompt(SAMPLE_TASK, {
      goals: ['テストが通ること', 'PRが作成されること'],
    });
    assert.ok(result.includes('テストが通ること'));
    assert.ok(result.includes('PRが作成されること'));
    assert.ok(result.includes('Acceptance Criteria'));
  });

  it('should include constraints when provided', () => {
    const result = generatePrompt(SAMPLE_TASK, {
      constraints: ['mainブランチを直接変更しない', 'テストを必ず追加する'],
    });
    assert.ok(result.includes('mainブランチを直接変更しない'));
    assert.ok(result.includes('テストを必ず追加する'));
  });

  it('should support phase filtering', () => {
    const result = generatePrompt(SAMPLE_TASK, {
      phases: ['plan', 'review'],
    });
    assert.ok(result.includes('Plan（計画）'));
    assert.ok(result.includes('Review（レビュー）'));
    assert.ok(!result.includes('Implement（実装）'));
    assert.ok(!result.includes('Test（テスト）'));
    assert.ok(!result.includes('Commit（コミット）'));
  });

  it('should include rubric when asked', () => {
    const result = generatePrompt(SAMPLE_TASK, { includeRubric: true });
    assert.ok(result.includes('スコアカード'));
    assert.ok(result.includes('PITRC ルーブリック'));
  });

  it('should not include rubric by default', () => {
    const result = generatePrompt(SAMPLE_TASK);
    // The word "ルーブリック" appears in the brief mention, but not the full table
    const rubricSection = result.match(/## ルーブリック[\s\S]*?(?=\n---|$)/);
    if (rubricSection) {
      // The brief rubric section should NOT contain the full table headers
      assert.ok(!rubricSection[0].includes('スコアカード'));
    }
  });

  it('generateRubric should produce markdown table', () => {
    const rubric = generateRubric('md');
    assert.ok(rubric.includes('PITRC ルーブリック'));
    assert.ok(rubric.includes('フェーズ | 評価項目 | 1（不良）'));
    assert.ok(rubric.includes('フェーズゲート条件'));
    assert.ok(rubric.includes('本番前エビデンスチェック'));
    assert.ok(rubric.includes('Plan'));
    assert.ok(rubric.includes('Implement'));
    assert.ok(rubric.includes('Test'));
    assert.ok(rubric.includes('Review'));
    assert.ok(rubric.includes('Commit'));
  });

  it('generateRubric should produce JSON', () => {
    const rubric = generateRubric('json');
    assert.ok(Array.isArray(rubric));
    assert.ok(rubric.length > 0);
    assert.ok(rubric[0].phase);
    assert.ok(rubric[0].criterion);
    assert.ok(rubric[0].poor);
    assert.ok(rubric[0].good);
    assert.ok(rubric[0].excellent);
  });

  it('should generate JSON output structure', () => {
    const prompt = generatePrompt(SAMPLE_TASK);
    assert.ok(prompt.length > 100);
  });

  it('should include timestamps in output', () => {
    const result = generatePrompt(SAMPLE_TASK);
    assert.ok(result.includes('生成日時'));
    assert.ok(result.includes('使用フェーズ'));
  });
});
