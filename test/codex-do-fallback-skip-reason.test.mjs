import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cheapCodeBackendWithReason, restoreShrunkFiles, snapshotShrinkGuardFiles } from '../tools/codex-do.mjs';

function temporaryHome(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-do-fallback-reason-'));
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return home;
}

test('未知の cheap-code provider は unknown-provider を返す', (t) => {
  const result = cheapCodeBackendWithReason('cheap-code:other', temporaryHome(t));
  assert.equal(result.backend, null);
  assert.equal(result.reason, 'unknown-provider');
});

test('deepseek の OpenRouter cooldown は billing-openrouter を返す', (t) => {
  const home = temporaryHome(t);
  fs.writeFileSync(path.join(home, '.claude', 'provider-cooldown.json'), JSON.stringify({
    openrouter: { until: Date.now() + 60_000, reason: 'http_402' },
  }));
  const result = cheapCodeBackendWithReason('cheap-code:deepseek', home);
  assert.equal(result.backend, null);
  assert.equal(result.reason, 'billing-openrouter');
});

test('deepseek のキーファイルが無い場合は missing-key と対象キーを返す', (t) => {
  const result = cheapCodeBackendWithReason('cheap-code:deepseek', temporaryHome(t));
  assert.equal(result.backend, null);
  assert.equal(result.reason, 'missing-key');
  assert.equal(result.keyFile, 'openrouter.env');
  assert.equal(result.keyEnv, 'OPENROUTER_API_KEY');
});

test('deepseek のキーがあり cooldown が無ければ backend を返し reason は無い', (t) => {
  const home = temporaryHome(t);
  fs.writeFileSync(path.join(home, '.claude', 'openrouter.env'), 'OPENROUTER_API_KEY=test-key\n');
  const result = cheapCodeBackendWithReason('cheap-code:deepseek', home);
  assert.equal(result.reason, undefined);
  assert.equal(result.backend?.name, 'cheap-code:deepseek');
  assert.equal(result.backend?.provider, 'deepseek');
});

test('snapshotShrinkGuardFiles は巨大ファイルをスナップショット対象外にする', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-do-shrink-huge-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  // 巨大ファイル（9MB）を作る — shrink guard の 8MB 閾値を超える
  const hugePath = path.join(dir, 'backup.zip');
  fs.writeFileSync(hugePath, Buffer.alloc(9 * 1024 * 1024, 0x61));

  // 小さいテキストファイル（5行）を作る
  const smallPath = path.join(dir, 'config.json');
  fs.writeFileSync(smallPath, 'line1\nline2\nline3\nline4\nline5\n');

  // 指示文 — 両方のファイル名を本文に含める（cwd スキャンで拾われる）
  const instruction = `Fix the bug in backup.zip and update config.json`;

  // 例外を投げずに返ること
  let result;
  assert.doesNotThrow(() => {
    result = snapshotShrinkGuardFiles(instruction, { cwd: dir });
  });

  // 巨大ファイルはスナップショットに含まれない
  const hugeEntry = result.find((e) => e.file === hugePath);
  assert.equal(hugeEntry, undefined, '巨大ファイルはスナップショットに含まれない');

  // 小さいファイルはスナップショットに含まれ、行数が正しい
  const smallEntry = result.find((e) => e.file === smallPath);
  assert.notEqual(smallEntry, undefined, '小さいファイルはスナップショットに含まれる');
  assert.equal(smallEntry.lines, 6); // 末尾改行で split 後に空要素が1つ増える
  assert.equal(smallEntry.bytes, 30);
});

test('snapshotShrinkGuardFiles は存在しないファイルを無視する', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-do-shrink-missing-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  // 存在しないファイルのパスを引用符で囲んで指示文に含める
  const instruction = `Check \`${path.join(dir, 'nonexistent.log')}\` for errors`;

  let result;
  assert.doesNotThrow(() => {
    result = snapshotShrinkGuardFiles(instruction, { cwd: dir });
  });

  // 存在しないファイルは結果に含まれない（flatMap が空配列を返す）
  assert.equal(result.length, 0);
});

test('restoreShrunkFiles は編集後に8MiBを超えても実際の行数で縮小を判定する', () => {
  const content = Buffer.from('a\r\nb\r\nc\r\n');
  const before = { file: 'config.json', content, bytes: content.length, lines: 4 };
  const after = Buffer.alloc(8 * 1024 * 1024 + 1, 0x61);
  content.copy(after);
  const writes = [];
  const options = {
    readFileImpl: () => after,
    writeFileImpl: (file, data) => writes.push([file, data]),
  };
  assert.deepEqual(restoreShrunkFiles([before], options), []);
  assert.equal(writes.length, 0);

  after.fill(0x61, 0, content.length);
  const restored = restoreShrunkFiles([before], options);
  assert.equal(restored[0].afterLines, 1);
  assert.deepEqual(writes, [[before.file, content]]);
});
