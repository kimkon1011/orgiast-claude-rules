import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'session-start-rules.mjs');

test('取得に失敗しても SessionStart 用 JSON を出し exit 0', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'session-start-rules-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const isolatedScript = path.join(home, 'tools', path.basename(script));
  fs.mkdirSync(path.dirname(isolatedScript));
  fs.copyFileSync(script, isolatedScript);
  const r = spawnSync(process.execPath, [isolatedScript], {
    encoding: 'utf8',
    timeout: 120000,
    env: { ...process.env, HOME: home, USERPROFILE: home, GIT_CEILING_DIRECTORIES: path.dirname(home) },
  });
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.equal(j.hookSpecificOutput.hookEventName, 'SessionStart');
  assert.match(j.hookSpecificOutput.additionalContext, /RULES-MASTER\.md: 取得失敗/);
  assert.match(j.hookSpecificOutput.additionalContext, /open-work-shared\.md/);
});
