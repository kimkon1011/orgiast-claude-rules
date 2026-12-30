import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  listSteps,
  stepPrompt,
  generateFullPrompt,
  generateFullPromptJSON,
  generateSample,
} from './x0131-7step-workflow.mjs';

describe('x0131-7step-workflow', () => {
  const goal = '展示会ブースのウェブサイトを改善する';

  describe('listSteps', () => {
    it('should return 7 steps as text', () => {
      const output = listSteps('text');
      const lines = output.split('\n');
      assert.equal(lines.length, 7);
      assert.match(lines[0], /Step 1:/);
      assert.match(lines[6], /Step 7:/);
    });

    it('should return 7 steps as JSON', () => {
      const output = listSteps('json');
      assert.equal(output.length, 7);
      assert.equal(output[0].id, 1);
      assert.equal(output[6].id, 7);
      assert.equal(output[0].name, 'Goal Clarification');
    });

    it('should default to text format', () => {
      const output = listSteps();
      const lines = output.split('\n');
      assert.equal(lines.length, 7);
    });
  });

  describe('stepPrompt', () => {
    it('should generate prompt for step 1', () => {
      const prompt = stepPrompt(goal, 1);
      assert.match(prompt, /目標の明確化/);
      assert.match(prompt, /展示会ブースのウェブサイトを改善する/);
      assert.match(prompt, /スコープ外/);
    });

    it('should generate prompt for step 7', () => {
      const prompt = stepPrompt(goal, 7);
      assert.match(prompt, /実行計画/);
      assert.match(prompt, /Phase 0/);
    });

    it('should throw for invalid step', () => {
      assert.throws(() => stepPrompt(goal, 0), /Unknown step/);
      assert.throws(() => stepPrompt(goal, 8), /Unknown step/);
    });
  });

  describe('generateFullPrompt', () => {
    it('should generate all 7 steps', () => {
      const prompt = generateFullPrompt(goal);
      assert.match(prompt, /Step 1: 目標の明確化/);
      assert.match(prompt, /Step 7: 実行計画の生成/);
      assert.match(prompt, /展示会ブースのウェブサイトを改善する/);
      // Should contain all step labels
      for (let i = 1; i <= 7; i++) {
        assert.match(prompt, new RegExp(`Step ${i}:`));
      }
    });
  });

  describe('generateFullPromptJSON', () => {
    it('should return structured JSON', () => {
      const json = generateFullPromptJSON(goal);
      assert.equal(json.title, 'X-0131: 1目標から7ステップワークフロー実行プロンプト');
      assert.equal(json.goal, goal);
      assert.equal(json.steps.length, 7);
      assert.equal(json.steps[0].id, 1);
      assert.equal(json.steps[0].name, 'Goal Clarification');
      assert.match(json.steps[0].prompt, /目標の明確化/);
      assert.equal(json.steps[6].id, 7);
      assert.equal(json.steps[6].name, 'Execution Plan');
    });
  });

  describe('generateSample', () => {
    it('should generate sample with exhibition booth goal', () => {
      const sample = generateSample();
      assert.match(sample, /展示会ブースのウェブサイト/);
      assert.match(sample, /問い合わせ数を増やす/);
      assert.match(sample, /Step 1:/);
      assert.match(sample, /Step 7:/);
    });
  });

  describe('CLI --list-steps', () => {
    it('should output 7 numbered steps', () => {
      const steps = listSteps('text');
      const lines = steps.split('\n');
      assert.equal(lines.length, 7);
      for (const line of lines) {
        assert.match(line, /^Step \d: .+ — .+$/);
      }
    });
  });
});