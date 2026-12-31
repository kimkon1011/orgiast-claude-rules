import { readCanonicalFile } from './rules-canon.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { repoDir } from './gate-contracts.mjs';

const required = [
  '金さんに設定・ボタン操作・確認を依頼する前に、その状態がすでに済んでいないかを必ず確認する',
  '金さんに通知が出ない方法を優先する',
  '未確認',
  'すでにオンなら何もしなくてよい',
  '金さんの画面に確認・通知が出る操作は、事前に予告して了承を得てから実行し、最初に失敗したら止める',
];

function read(rel) {
  return readCanonicalFile(path.join(repoDir, rel), 'utf8');
}

test('ONBOARDING.md has the pre-ask state check rule', () => {
  const text = read('ONBOARDING.md');
  for (const phrase of required) assert.ok(text.includes(phrase), phrase);
});

test('CLAUDE.md.template contains only the canonical notice', () => {
  const text = fs.readFileSync(path.join(repoDir, 'CLAUDE.md.template'), 'utf8');
  assert.equal(text.trim().split('\n').length, 2);
  assert.match(text, /RULES-MASTER/);
});

test('automation-first-checklist has the pre-ask checklist', () => {
  const text = read('rules-extracted/automation-first-checklist.md');
  assert.ok(text.includes('依頼する前に、すでに済んでいないかを確認する'));
  assert.ok(text.includes('金さんへの依頼文を出す前のチェックリスト'));
  assert.ok(text.includes('developers.cliSharedLockState.enabled'));
  assert.ok(text.includes('画面に確認が出る操作は、予告と了承のあと、最初の失敗で止める'));
  assert.ok(text.includes('最初の1回が失敗・タイムアウトしたら'));
});

test('1Password doc has a no-prompt settings check', () => {
  const text = read('docs/1password-ai-integration.md');
  assert.ok(text.includes('1Password\\settings\\settings.json') || text.includes('1Password/settings/settings.json') || text.includes('%LOCALAPPDATA%\\1Password\\settings\\settings.json'));
  assert.ok(text.includes('developers.cliSharedLockState.enabled'));
  assert.ok(text.includes('security.authenticatedUnlock.enabled'));
  assert.ok(text.includes('op account list'));
  assert.ok(text.includes('未確認'));
  assert.ok(text.includes('すでにオンなら何もしなくてよい'));
});
