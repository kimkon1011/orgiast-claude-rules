#!/usr/bin/env node
// order-append: 既存ID残存で合格 / 既存ID欠落で失敗 / 新ID不在で失敗
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { appendOrder, verifyAppend, buildAppended } from './order-append.mjs';

const BEFORE = '指示ID: A-1\n内容: 一件目\n---\n指示ID: B-2\n内容: 二件目\n';

test('既存IDが全数残り新IDもあれば合格', () => {
  const after = buildAppended(BEFORE, '指示ID: C-3\n内容: 三件目');
  assert.deepEqual(verifyAppend(BEFORE, after, 'C-3'), []);
});

test('既存IDが欠落していたら失敗', () => {
  const after = '指示ID: A-1\n内容: 一件目\n---\n指示ID: C-3\n内容: 三件目\n';
  const p = verifyAppend(BEFORE, after, 'C-3');
  assert.equal(p.length, 1);
  assert.match(p[0], /B-2/);
});

test('新IDが読み戻しに無ければ失敗', () => {
  const p = verifyAppend(BEFORE, BEFORE, 'C-3');
  assert.equal(p.length, 1);
  assert.match(p[0], /C-3/);
});

test('appendOrder は実ファイルへ末尾追記し既存を保つ', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'order-append-')), 'order-018.md');
  fs.writeFileSync(f, BEFORE);
  const r = appendOrder(f, '指示ID: C-3\n内容: 三件目');
  assert.deepEqual(r.problems, []);
  const text = fs.readFileSync(f, 'utf8');
  assert.ok(text.startsWith(BEFORE));
  assert.match(text, /指示ID: C-3/);
});

test('既存と同じIDの追記は拒否する', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'order-append-')), 'order-018.md');
  fs.writeFileSync(f, BEFORE);
  assert.throws(() => appendOrder(f, '指示ID: A-1\n内容: 重複'), /既に存在/);
});

test('最大出力の語があるブロックは effort 検査で拒否する', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'order-append-')), 'order-011.md');
  fs.writeFileSync(f, BEFORE);
  assert.throws(() => appendOrder(f, '指示ID: C-3\n最大出力で実行'), /effort 未指定/);
});

test('最大出力の語があっても effort: max があれば通る', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'order-append-')), 'order-011.md');
  fs.writeFileSync(f, BEFORE);
  const r = appendOrder(f, '指示ID: C-3\n最大出力で実行\neffort: max');
  assert.deepEqual(r.problems, []);
});

test('effort-check-off で上書きできる（理由10文字以上）', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'order-append-')), 'order-011.md');
  fs.writeFileSync(f, BEFORE);
  const r = appendOrder(f, '指示ID: C-3\n最大出力で実行', { effortCheckOff: 'この指示だけは上書きが必要な理由' });
  assert.deepEqual(r.problems, []);
});

test('effort-check-off の理由が10文字未満は拒否', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'order-append-')), 'order-011.md');
  fs.writeFileSync(f, BEFORE);
  assert.throws(() => appendOrder(f, '指示ID: C-3\n最大出力で実行', { effortCheckOff: '短い' }), /10文字以上/);
});

test('見出しにしか指示IDがない新指示はCLIがexit 1で拒否する', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'order-append-'));
  const file = path.join(dir, 'order.md');
  const body = path.join(dir, 'body.md');
  fs.writeFileSync(file, BEFORE);
  fs.writeFileSync(body, '## 相談 指示ID: 20261212-1655-014-fuwa-routing-design（ふわ）\n内容');
  const result = spawnSync(process.execPath, [fileURLToPath(new URL('./order-append.mjs', import.meta.url)),
    '--file', file, '--body-file', body], { windowsHide: true, encoding: 'utf8' });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /指示ID: 行が必要/);
  assert.equal(fs.readFileSync(file, 'utf8'), BEFORE);
});

test('標準化後に1件であることと既存の見出しだけのIDも照合する', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'order-local-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'order.md');
  const heading = '## 指示 20261218-0900-999-alpha';
  fs.writeFileSync(file, heading);
  assert.throws(() => appendOrder(file, heading), /既に存在/);
  assert.throws(() => appendOrder(file, '指示ID: A\n## 指示 20261218-0910-999-beta'), /ちょうど1つ/);
  assert.equal(fs.readFileSync(file, 'utf8'), heading);
  assert.deepEqual(appendOrder(file, '## 指示 20261218-0910-999-beta').problems, []);
});

test('読み戻しでID行が失われ見出しだけ残っても検出する', () => {
  const id = '20261218-0900-999-alpha';
  const heading = '## 指示 ' + id;
  assert.equal(verifyAppend('', heading, id).length, 1);
  assert.deepEqual(verifyAppend('', heading + '\n指示ID: ' + id, id), []);
});
