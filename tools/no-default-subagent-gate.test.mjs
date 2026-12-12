import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { violations } from './no-default-subagent-gate.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('見積調査をサブエージェントへ必須委譲する指示を拒否する', () => {
  assert.equal(violations('見積の調査は必ずサブエージェントへ委譲すること。').length, 1);
});

test('図面・進行表でも既定委譲を拒否する', () => {
  assert.equal(violations('図面確認は別エージェントへの委譲を既定とする。').length, 1);
  assert.equal(violations('進行表のリサーチは毎回 Explore に委譲する。').length, 1);
});

test('必要な場合だけ明示委譲する方針は許可する', () => {
  const text = '見積の調査は同一セッションを既定とし、独立並行できる場合だけ範囲を明示して委譲する。';
  assert.deepEqual(violations(text), []);
});

test('現行の正本と共通テンプレートに必須委譲がない', () => {
  for (const relative of ['RULES-MASTER.md', 'tools/claude-md-legacy.json']) {
    const file = path.join(repo, relative);
    assert.deepEqual(violations(fs.readFileSync(file, 'utf8'), relative), []);
  }
});

test('正本はX-0133の3方針とClaude API禁止を保持する', () => {
  const text = fs.readFileSync(path.join(repo, 'RULES-MASTER.md'), 'utf8');
  assert.match(text, /見積・図面・進行表の調査は同一セッションを既定/);
  assert.match(text, /同一セッションでは開始時のモデルを固定/);
  assert.match(text, /成功率だけを理由にツール呼び出し、エージェント数、委譲段数を増やさない/);
  assert.match(text, /Claude API の新規利用や Claude への自動フォールバックを作らない/);
});
