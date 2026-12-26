import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  classifyTask,
  generatePrompt,
  recommendModel,
} from './x0125-model-selector.mjs';

const cli = fileURLToPath(new URL('./x0125-model-selector.mjs', import.meta.url));

function runCli(args) {
  return spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
}

test('classifies each documented task category', () => {
  const cases = [
    ['展示会の出展者一覧UI', 'ui-implementation'],
    ['新機能のプロトタイプ', 'prototype'],
    ['CSVからデータを集計', 'data-processing'],
    ['CLIツールを作る', 'script'],
    ['コードの品質レビュー', 'review'],
    ['APIラッパーを実装', 'api-wrapper'],
    ['画像変換のバッチ処理', 'batch-processing'],
    ['要件を整理する', 'default'],
  ];

  for (const [task, expected] of cases) {
    assert.equal(classifyTask(task).classification, expected);
  }
});

test('classify-only returns classification and characteristics without recommendation', () => {
  const result = runCli(['--task', 'CSVからデータをAPI登録', '--classify-only']);
  assert.equal(result.status, 0);
  assert.deepEqual(JSON.parse(result.stdout), {
    classification: 'data-processing',
    characteristics: ['simple', 'batch', 'no-ui'],
  });
});

test('recommendation always uses a documented model id', () => {
  const allowed = new Set(['astra', 'claude-opus', 'gemini-neon']);
  for (const task of ['画面を作る', '試作する', 'CSV変換', '不明な仕事']) {
    assert.ok(allowed.has(recommendModel(task).recommendation));
  }
});

test('prompt generator uses the unified format and selected model description', () => {
  const prompt = generatePrompt('Reactでカウンター', 'claude-opus');
  assert.match(prompt, /# 役割\nあなたはUXと保守性を考慮してコードを設計するシニアエンジニアです。/);
  assert.match(prompt, /# タスク\nReactでカウンター/);
  assert.match(prompt, /TODO\/仮実装\/省略は禁止/);
});

test('CLI recommendation emits JSON', () => {
  const result = runCli(['--task', '展示会ブース特設ページの出展者一覧UI']);
  assert.equal(result.status, 0);
  const output = JSON.parse(result.stdout);
  assert.equal(output.classification, 'ui-implementation');
  assert.equal(output.recommendation, 'claude-opus');
  assert.ok(output.reason.length > 0);
  assert.ok(Array.isArray(output.alternatives));
});

test('CLI rejects missing task and promptgen model', () => {
  const missingTask = runCli([]);
  assert.equal(missingTask.status, 1);
  assert.match(missingTask.stderr, /--task/);

  const missingModel = runCli(['--promptgen', '--task', 'Reactでカウンター']);
  assert.equal(missingModel.status, 1);
  assert.match(missingModel.stderr, /--model/);
});

test('sample mode succeeds and prints a table', () => {
  const result = runCli(['--sample']);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /分類/);
  assert.match(result.stdout, /ui-implementation/);
});
