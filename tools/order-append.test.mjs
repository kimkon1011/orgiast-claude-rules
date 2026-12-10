#!/usr/bin/env node
// order-append: 既存ID残存で合格 / 既存ID欠落で失敗 / 新ID不在で失敗
import test from 'node:test';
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
