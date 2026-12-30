import { assertWarnAndFallback, missingKeepDeny } from './test-helpers/gate-rollout.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { checkStop } from './claim-gate-stop.mjs';
import { repositoryHooks, collapseHooks } from './hook-dispatch-registry.mjs';
import { runHook } from './gate-hook-runner.mjs';

const repo = fileURLToPath(new URL('../', import.meta.url));
const script = path.join(repo, 'tools/claim-gate-stop.mjs');
test('最終本文を判定しstop_hook_activeは再停止しない', () => {
  assert.equal(checkStop({ last_assistant_message: '取得できません' }).decision, 'BLOCK');
  assert.equal(checkStop({ last_assistant_message: '取得できません', stop_hook_active: true }), null);
  assert.equal(checkStop({ last_assistant_message: '整理しました' }).decision, 'PASS');
  assert.equal(checkStop({}).decision, 'PASS');
});

test('transcriptは最後の応答だけを読み、過去の失敗・thinking・sidechainを含めない', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claim-stop-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'transcript.jsonl');
  const assistant = text => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } });
  fs.writeFileSync(file, [assistant('取得できません'), { type: 'user', message: { content: '再確認してください' } },
    assistant('再確認が完了しました'), { ...assistant('人にしかできない'), isSidechain: true }].map(JSON.stringify).join('\n'));
  assert.equal(checkStop({ transcript_path: file }).decision, 'PASS');
  assert.equal(checkStop({ transcript_path: file, last_assistant_message: '取得できません' }).decision, 'BLOCK');
});

test('CLI Stopはstderrとexit 2、空入力・壊れた入力・再入は終了可能', () => {
  for (const [input, status] of [[{ last_assistant_message: 'できません' }, 2], [{ last_assistant_message: 'できません', stop_hook_active: true }, 0], [{}, 0]]) {
    const result = spawnSync(process.execPath, [script], { input: JSON.stringify(input), encoding: 'utf8', timeout: 15000, windowsHide: true });
    assert.equal(result.status, status, result.stderr);
    if (status === 2) assert.match(result.stderr, /主張ゲート/);
  }
  assert.equal(spawnSync(process.execPath, [script], { input: '{', encoding: 'utf8', timeout: 15000, windowsHide: true }).status, 0);
});

test('登録manifestから共通runner経由でBLOCKが有効（本番設定は変更しない）', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'claim-register-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const registered = collapseHooks(repositoryHooks(repo, home), repo, home).manifest.events.Stop.filter(h => h.name === 'claim-gate-stop.mjs');
  assert.equal(registered.length, 1);
  assert.match(registered[0].command, /gate-hook-runner/);
  assertWarnAndFallback('claim-gate-stop', { home, hostname: 'new-pc' }, 'deny');
  const result = await runHook(script, JSON.stringify({ hook_event_name: 'Stop', last_assistant_message: '取得できません' }),
    { env: { ...process.env, ORGIAST_HOME: home }, policyOptions: { keepDenyFile: missingKeepDeny, home, notify: async () => ({ delivered: 'mock' }) } });
  assert.equal(JSON.parse(result.stdout).decision, 'block', result.stdout);
});
