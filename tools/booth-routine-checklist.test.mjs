#!/usr/bin/env node
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { runChecklist, CHECKLIST_ITEMS } from './booth-routine-checklist.mjs';

describe('runChecklist', () => {
  it('returns passed with valid input', () => {
    const result = runChecklist({ taskType: 'typo_fix', input: 'これはテスト入力です。', output: 'これはテスト出力です。' });
    assert.ok(result.passed);
    assert.ok(result.summary.total > 0);
    assert.equal(result.summary.errors, 0);
  });

  it('returns failed with empty input', () => {
    const result = runChecklist({ taskType: 'typo_fix', input: '', output: '' });
    assert.ok(!result.passed);
    assert.ok(result.summary.errors > 0);
  });

  it('skips specified checks', () => {
    const result = runChecklist(
      { taskType: 'summarize', input: 'test', output: 'test' },
      { skipChecks: ['sample_selected', 'sample_verified'] }
    );
    const skipped = result.results.filter(r => r.note === 'スキップ');
    assert.equal(skipped.length, 2);
  });

  it('returns summary with correct counts', () => {
    const result = runChecklist({ taskType: 'data_entry', input: 'data', output: 'result' });
    assert.ok(result.summary.total > 0);
    assert.ok(result.summary.total === result.summary.passed + result.summary.failed);
    assert.ok(typeof result.summary.passedRate === 'string');
  });

  it('has all checklist items defined', () => {
    const groups = Object.keys(CHECKLIST_ITEMS);
    assert.ok(groups.includes('input_check'));
    assert.ok(groups.includes('process_rule'));
    assert.ok(groups.includes('output_check'));
    assert.ok(groups.includes('sampling_verify'));
  });

  it('handles general task type', () => {
    const result = runChecklist({ taskType: 'general', input: 'test', output: 'test' });
    assert.ok(result.passed);
  });
});
