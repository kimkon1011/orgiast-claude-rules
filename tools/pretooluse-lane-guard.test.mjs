import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('旧回数設定と履歴が残っても警告、拒否、カウントをしない', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'lane-guard-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = path.join(home, '.claude', 'session-lane');
  fs.mkdirSync(dir, { recursive: true });
  const state = path.join(dir, 'test.json');
  fs.writeFileSync(path.join(dir, '..', 'lane-guard.json'), '{"warnAt":4,"blockAt":8}');
  const hook = fileURLToPath(new URL('./pretooluse-lane-guard.mjs', import.meta.url));
  for (const [calls, tool] of [[3, 'Read'], [7, 'Bash'], [20, 'Edit']]) {
    const before = JSON.stringify({ lane: 'implement', toolCalls: calls });
    fs.writeFileSync(state, before);
    const result = spawnSync(process.execPath, [hook], {
      env: { ...process.env, ORGIAST_HOME: home },
      input: JSON.stringify({ session_id: 'test', tool_name: tool, tool_input: { command: 'npm run build' } }),
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, '');
    assert.equal(fs.readFileSync(state, 'utf8'), before);
  }
});
