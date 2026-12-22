import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { acquireLock } from './progress-file-lock.mjs';

test('acquireLock: 空で作成直後のロック→null・ファイルは残る', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lock-test-'));
  const file = path.join(dir, 'test.lock');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(file, '');
  const release = acquireLock(file);
  assert.equal(release, null);
  assert.ok(fs.existsSync(file));
});

test('acquireLock: 空で mtime が61秒以上前→取得でき、中身が自分の pid、release でファイルが消える', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lock-test-'));
  const file = path.join(dir, 'test.lock');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(file, '');
  const past = new Date(Date.now() - 61_000);
  fs.utimesSync(file, past, past);
  const release = acquireLock(file);
  assert.notEqual(release, null);
  assert.equal(fs.readFileSync(file, 'utf8'), String(process.pid));
  release();
  assert.ok(!fs.existsSync(file));
});

test('acquireLock: 生きた pid(process.pid) は mtime が1日前でも null', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lock-test-'));
  const file = path.join(dir, 'test.lock');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(file, String(process.pid));
  const past = new Date(Date.now() - 86_400_000);
  fs.utimesSync(file, past, past);
  const release = acquireLock(file);
  assert.equal(release, null);
  assert.ok(fs.existsSync(file));
});

test('acquireLock: 存在しない pid（子プロセス終了後）→取得できる', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lock-test-'));
  const file = path.join(dir, 'test.lock');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const child = spawnSync(process.execPath, ['-e', '']);
  const deadPid = child.pid;
  fs.writeFileSync(file, String(deadPid));
  const release = acquireLock(file);
  assert.notEqual(release, null);
  assert.equal(fs.readFileSync(file, 'utf8'), String(process.pid));
  release();
  assert.ok(!fs.existsSync(file));
});
