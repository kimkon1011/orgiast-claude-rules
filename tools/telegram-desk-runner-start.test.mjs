import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { resolve } from 'node:path';
import { prepareCopy } from './telegram-desk-runner-start.mjs';

test('配布版の全ハッシュを起動時の入口で検証し、復旧と停止一覧を含む', () => {
  const files = prepareCopy(fs,resolve(import.meta.dirname,'../telegram-desk-runner'));
  assert.match(files.get('runner/cmds.mjs').data.toString(), /claude-code-recover\.mjs/);
  assert.match(files.get('runner/cmd.mjs').data.toString(), /showStalls/);
});
