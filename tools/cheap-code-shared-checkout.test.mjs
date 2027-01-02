// tools/cheap-code-shared-checkout.test.mjs
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { sharedCheckoutDenyArgs } from './cheap-code.mjs';

const home = path.join(os.tmpdir(), 'test-home-' + Date.now());
const checkoutDir = path.join(home, '.claude', 'nightly-repo');
const otherDir = path.join(home, 'other', 'project');

describe('sharedCheckoutDenyArgs', () => {
  it('事故の再現（別の場所＋名指しなし→拒否）', () => {
    const result = sharedCheckoutDenyArgs({
      cwd: otherDir,
      instruction: 'このプロジェクトの設定を変更してください',
      home,
    });
    assert.deepEqual(result, ['--disallowedTools', 'Edit(~/.claude/nightly-repo/**)']);
  });

  it('写し自身の cwd → []', () => {
    const result = sharedCheckoutDenyArgs({
      cwd: checkoutDir,
      instruction: '何か作業をしてください',
      home,
    });
    assert.deepEqual(result, []);
  });

  it('写しの配下のフォルダ → []', () => {
    const subDir = path.join(checkoutDir, 'sub', 'folder');
    const result = sharedCheckoutDenyArgs({
      cwd: subDir,
      instruction: '何か作業をしてください',
      home,
    });
    assert.deepEqual(result, []);
  });

  it('名指し（/区切り）→ []', () => {
    const result = sharedCheckoutDenyArgs({
      cwd: otherDir,
      instruction: '.claude/nightly-repo の設定を変更してください',
      home,
    });
    assert.deepEqual(result, []);
  });

  it('名指し（\\区切り）→ []', () => {
    const result = sharedCheckoutDenyArgs({
      cwd: otherDir,
      instruction: '.claude\\nightly-repo の設定を変更してください',
      home,
    });
    assert.deepEqual(result, []);
  });

  it('似た名前 nightly-repo-2 の cwd → 拒否', () => {
    const similarDir = path.join(home, '.claude', 'nightly-repo-2');
    const result = sharedCheckoutDenyArgs({
      cwd: similarDir,
      instruction: '何か作業をしてください',
      home,
    });
    assert.deepEqual(result, ['--disallowedTools', 'Edit(~/.claude/nightly-repo/**)']);
  });
});
