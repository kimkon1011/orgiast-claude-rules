import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { lint } from './watch-precondition-lint.mjs';

test('監視の中断と心拍の記載漏れ', () => {
  const text = '最初に作戦ボードを全行読む。読めない場合は監視を実行せず終了する。';
  assert.deepEqual(lint('job', text).map(f => f.type), ['precondition_gates_core', 'missing_core_heartbeat']);
  assert.equal(lint('job', '毎時実行')[0].type, 'missing_core_heartbeat');
});

test('不可逆な操作だけを止める文と別段落は除外', () => {
  for (const text of [
    'ボードが読めないときは board-cache の写しで進め、本体は必ず実行する。社外送信だけは止める',
    '取得できない場合は支払いを中止',
    '上限\r\n  \r\n終了する',
    '監視後 watch-core-heartbeat record',
  ]) assert.deepEqual(lint('job', text), []);
});

test('再帰走査と複数ファイル指定で行番号と終了コードが一致', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-'));
  fs.mkdirSync(path.join(dir, 'sub'));
  const a = path.join(dir, 'job.md'), b = path.join(dir, 'sub', 'job.txt');
  fs.writeFileSync(a, '監視 watch-core-heartbeat');
  fs.writeFileSync(b, '見出し\n\nRate Limit\nスキップ');
  fs.writeFileSync(b + '.json', '監視');
  const cli = fileURLToPath(new URL('./watch-precondition-lint.mjs', import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [cli, '--json', ...args], { encoding: 'utf8' });
  assert.equal(run('--file', a).status, 0);
  for (const result of [run('--dir', dir), run('--file', a, '--file', b)]) {
    assert.equal(result.status, 2);
    assert.deepEqual(JSON.parse(result.stdout), [{ file: b, line: 3, type: 'precondition_gates_core', text: 'Rate Limit スキップ' }]);
  }
});
