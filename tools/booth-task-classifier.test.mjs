#!/usr/bin/env node
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { classifyBoothTask, routeForCategory } from './booth-task-classifier.mjs';

describe('classifyBoothTask', () => {
  it('classifies routine tasks (typo fix)', () => {
    const result = classifyBoothTask('表記ゆれを直して');
    assert.equal(result.category, 'routine');
    assert.ok(result.scores.routine > 0);
  });

  it('classifies routine tasks (summarize)', () => {
    const result = classifyBoothTask('この資料を要約して');
    assert.equal(result.category, 'routine');
    assert.ok(result.scores.routine > 0);
  });

  it('classifies routine tasks (data entry)', () => {
    const result = classifyBoothTask('部材リストを転記して');
    assert.equal(result.category, 'routine');
    assert.ok(result.scores.routine > 0);
  });

  it('classifies routine tasks (checklist)', () => {
    const result = classifyBoothTask('チェックリストを実行して');
    assert.equal(result.category, 'routine');
    assert.ok(result.scores.routine > 0);
  });

  it('classifies design tasks (layout)', () => {
    const result = classifyBoothTask('ブースのレイアウトを考えて');
    assert.equal(result.category, 'design');
    assert.ok(result.scores.design > 0);
  });

  it('classifies design tasks (concept)', () => {
    const result = classifyBoothTask('ブースのコンセプトを策定してください');
    assert.equal(result.category, 'design');
    assert.ok(result.scores.design > 0);
  });

  it('classifies design tasks (material selection)', () => {
    const result = classifyBoothTask('素材選定を行ってください');
    assert.equal(result.category, 'design');
    assert.ok(result.scores.design > 0);
  });

  it('classifies design tasks (regulation)', () => {
    const result = classifyBoothTask('法規適合を判断してください');
    assert.equal(result.category, 'design');
    assert.ok(result.scores.design > 0);
  });

  it('handles short text as routine', () => {
    const result = classifyBoothTask('はい');
    assert.equal(result.category, 'routine');
  });

  it('handles empty text as routine', () => {
    const result = classifyBoothTask('');
    assert.equal(result.category, 'routine');
  });

  it('detects mixed tasks', () => {
    const result = classifyBoothTask('レイアウトを決めてから表記ゆれを直して');
    assert.equal(result.category, 'mixed');
    assert.ok(result.scores.design > 0);
    assert.ok(result.scores.routine > 0);
  });

  it('prefers design when design keywords dominate', () => {
    const result = classifyBoothTask('レイアウト決定 コンセプト策定 素材選定 構造検討 法規適合');
    assert.equal(result.category, 'design');
  });

  it('prefers routine when routine keywords dominate', () => {
    const result = classifyBoothTask('転記 コピー 表記ゆれ修正 要約 チェックリスト フォーマット変換');
    assert.equal(result.category, 'routine');
  });
});

describe('routeForCategory', () => {
  it('returns cheap route for routine', () => {
    const route = routeForCategory('routine');
    assert.equal(route.lane, 'llm-ask');
    assert.equal(route.provider, 'deepseek');
  });

  it('returns current model route for design', () => {
    const route = routeForCategory('design');
    assert.equal(route.lane, 'claude');
    assert.equal(route.provider, 'anthropic');
    assert.equal(route.model, 'claude-opus-5-5');
  });

  it('returns current model route for mixed', () => {
    const route = routeForCategory('mixed');
    assert.equal(route.lane, 'claude');
    assert.equal(route.provider, 'anthropic');
  });
});
