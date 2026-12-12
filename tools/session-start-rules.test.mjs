import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'session-start-rules.mjs');

test('取得に失敗しても SessionStart 用 JSON を出し exit 0', () => {
  const r = spawnSync(process.execPath, [script], { encoding: 'utf8', timeout: 120000, env: { ...process.env, HOME: 'Z:\\none', USERPROFILE: 'Z:\\none' } });
  assert.equal(r.status, 0);
  const j = JSON.parse(r.stdout);
  assert.equal(j.hookSpecificOutput.hookEventName, 'SessionStart');
  assert.match(j.hookSpecificOutput.additionalContext, /RULES-MASTER\.md/);
  assert.match(j.hookSpecificOutput.additionalContext, /open-work-shared\.md/);
});
