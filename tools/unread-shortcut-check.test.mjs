import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { evaluateExecTreeEditGuard } from './exec-tree-edit-guard.mjs';
import { run, applyStopRunnerPolicy } from './stop-gate-runner.mjs';

const script = fileURLToPath(new URL('./unread-shortcut-check.mjs', import.meta.url));
const cli = (input, ...args) => spawnSync(process.execPath, [script, ...args], { input, encoding: 'utf8' });
for (const text of ['1件ずつは読んでいません', '中身は読んでいない', '本文は確認していません',
  'プログラムで分類しました', 'プログラムで分類しました(だけ)', 'キーワードだけで判定',
  'キーワードだけで判定。全件のうち10件の本文を読んだ。', '「全10件の本文を読んだ」とありますが、中身は読んでいない']) {
  test('差し戻し ' + text, () => {
    const r = cli(text);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /\[SKIPPED-VERIFICATION\].*llm-ask.mjs --batch-file/);
  });
}
for (const text of ['「1件ずつは読んでいません」と答えた。', '事故例：本文は確認していません。',
  'キーワードだけで判定したのが問題です。', '訂正：中身は読んでいないという報告は誤りです。',
  'プログラムで分類しました。全2,945件の本文を読みました。', 'キーワードだけで判定後、全件（30件）の本文を読んだ。',
  '本文は確認しました。', 'キーワードだけで判定していません。', 'プログラムで分類しました。全件の本文を読んだ（2,945件）。']) {
  test('通過 ' + text, () => assert.equal(cli(text).status, 0));
}

test('--file と Stop の共通ポリシー適用後も差し戻す', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'unread-')), 'report');
  const text = '本文は確認していません';
  fs.writeFileSync(file, text);
  assert.equal(cli('', '--file', file).status, 2);
  const result = await applyStopRunnerPolicy(await run({ last_assistant_message: text }, {}));
  assert.equal(result.decision, 'block');
  assert.match(result.reason, /SKIPPED-VERIFICATION/);
});

test('Write は result.json の文字列を復元して判定', () => {
  const write = (file_path, message) => evaluateExecTreeEditGuard({ tool_name: 'Write',
    tool_input: { file_path, content: JSON.stringify({ result: { message } }) } });
  assert.equal(write('C:\\desk\\result.json', '本文は確認していません').hookSpecificOutput.permissionDecision, 'deny');
  assert.equal(write('/desk/result.json', '「本文は確認していません」'), null);
  assert.equal(write('/desk/other.json', '本文は確認していません'), null);
});
