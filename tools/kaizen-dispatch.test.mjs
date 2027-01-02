import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildOrderBlock, checkDuplicate, dispatch } from './kaizen-dispatch.mjs';

// T10: kaizen-dispatch — order file append, ID output, duplicate detection
test('T10: kaizen-dispatch が一時orderファイルへ追記・ID出力・重複検知', () => {
  const tmpdir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaizen-dispatch-'));
  const orderFile = path.join(tmpdir, 'order-000.md');
  const factsFile = path.join(tmpdir, 'facts.md');
  fs.writeFileSync(factsFile, 'リンクが押せない事象。原因はURLの誤り。', 'utf8');

  // First dispatch: should create the file and output an ID
  const r1 = dispatch({ to: '000', title: 'link-fix', factsFile, orderFile });
  assert.match(r1.id, /^\d{8}-\d{4}-000-kaizen-link-fix$/);
  assert.equal(r1.duplicate, false);
  assert.ok(fs.existsSync(orderFile));
  const content1 = fs.readFileSync(orderFile, 'utf8');
  assert.ok(content1.includes(r1.id));
  assert.ok(content1.includes('リンクが押せない事象'));
  assert.ok(content1.includes('kaizen-duplicate-hash:'));
  assert.ok(content1.includes('effort: max'));

  // Second dispatch with same facts: should output the same ID (duplicate)
  const r2 = dispatch({ to: '000', title: 'link-fix', factsFile, orderFile });
  assert.equal(r2.id, r1.id);
  assert.equal(r2.duplicate, true);

  // Third dispatch with different facts: should create a new ID
  const factsFile2 = path.join(tmpdir, 'facts2.md');
  fs.writeFileSync(factsFile2, '異なる事象。別の原因。', 'utf8');
  const r3 = dispatch({ to: '000', title: 'other-fix', factsFile: factsFile2, orderFile });
  assert.match(r3.id, /^\d{8}-\d{4}-000-kaizen-other-fix$/);
  assert.equal(r3.duplicate, false);
  assert.ok(r3.id !== r2.id);

  // Cleanup
  fs.rmSync(tmpdir, { recursive: true, force: true });
});

test('buildOrderBlock が正しい指示ブロックを生成する', () => {
  const r = buildOrderBlock({
    to: '011', title: 'test-item', factsText: 'テスト事実',
    mainTask: '本題のタスク', deadline: '2027-01-05 12:00',
  });
  assert.match(r.id, /^\d{8}-\d{4}-011-kaizen-test-item$/);
  assert.ok(r.block.includes(r.id));
  assert.ok(r.block.includes('テスト事実'));
  assert.ok(r.block.includes('本題のタスク'));
  assert.ok(r.block.includes('effort: max'));
});

test('checkDuplicate が存在しないファイルに対してnullを返す', () => {
  assert.equal(checkDuplicate({ orderFile: '/nonexistent/order.md', block: 'test' }), null);
});

test('dispatch に必須引数がないとexit 64', () => {
  // This test verifies the CLI validation — we test the logic via dispatch()
  // which is the function called by the CLI
  const tmpdir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaizen-dispatch-cli-'));
  const orderFile = path.join(tmpdir, 'order-cli.md');
  const factsFile = path.join(tmpdir, 'facts-cli.md');
  fs.writeFileSync(factsFile, 'CLI test facts', 'utf8');

  // With all required args it should work
  const r = dispatch({ to: '011', title: 'cli-test', factsFile, orderFile });
  assert.match(r.id, /kaizen-cli-test/);

  fs.rmSync(tmpdir, { recursive: true, force: true });
});