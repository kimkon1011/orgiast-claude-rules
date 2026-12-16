import assert from 'node:assert';
import { describe, it } from 'node:test';
import { generateAll } from './x0087-rule-file-first.mjs';

describe('x0087-rule-file-first', () => {
  it('generateAll returns ruleFile, testFile, summaryFile', () => {
    const result = generateAll('テストタスク');
    assert.ok(result.ruleFile);
    assert.ok(result.testFile);
    assert.ok(result.summaryFile);
    assert.ok(result.meta);
  });

  it('ruleFile contains task name', () => {
    const result = generateAll('展示会ブース見積');
    assert.ok(result.ruleFile.includes('展示会ブース見積'));
    assert.ok(result.ruleFile.includes('## 制約'));
    assert.ok(result.ruleFile.includes('## doneの定義'));
    assert.ok(result.ruleFile.includes('## 命名規則'));
  });

  it('testFile contains test skeleton', () => {
    const result = generateAll('サイト改修');
    assert.ok(result.testFile.includes("describe('サイト改修'"));
    assert.ok(result.testFile.includes("it('TODO: 正常系のテストケースを定義する'"));
    assert.ok(result.testFile.includes("it('TODO: 異常系のテストケースを定義する'"));
  });

  it('summaryFile contains session template', () => {
    const result = generateAll('API改修');
    assert.ok(result.summaryFile.includes('API改修'));
    assert.ok(result.summaryFile.includes('## 完了'));
    assert.ok(result.summaryFile.includes('## 残り'));
    assert.ok(result.summaryFile.includes('## 次のアクション'));
  });

  it('meta contains version and timestamp', () => {
    const result = generateAll('テスト');
    assert.ok(result.meta.version);
    assert.ok(result.meta.generatedAt);
    assert.strictEqual(result.meta.task, 'テスト');
  });

  it('sanitizes special characters in task name (rule file content unaffected)', () => {
    // Content should contain the original name, but this test checks meta
    const result = generateAll('複雑なタスク: 見積/施工 @2026');
    assert.strictEqual(result.meta.task, '複雑なタスク: 見積/施工 @2026');
    assert.ok(result.ruleFile.includes('複雑なタスク: 見積/施工 @2026'));
  });

  it('generates empty task gracefully', () => {
    // Task name in content will be empty string
    const result = generateAll('');
    assert.ok(result.ruleFile);
    assert.ok(result.testFile);
    assert.ok(result.summaryFile);
  });

  it('generates output consistently (same task = same content)', () => {
    const r1 = generateAll('一貫性テスト');
    const r2 = generateAll('一貫性テスト');
    assert.strictEqual(r1.ruleFile, r2.ruleFile);
    assert.strictEqual(r1.testFile, r2.testFile);
    assert.strictEqual(r1.summaryFile, r2.summaryFile);
  });

  it('summaryFile includes current date', () => {
    const result = generateAll('日付テスト');
    const today = new Date().toISOString().slice(0, 10);
    assert.ok(result.summaryFile.includes(today));
  });
});