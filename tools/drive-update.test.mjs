import test from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs, contentTypeFor } from './drive-update.mjs';

test('parseArgs: 必須引数が揃った正常ケース', () => {
  assert.deepEqual(parseArgs(['--id', 'abc123', '--file', 'test.md']), { id: 'abc123', file: 'test.md' });
});

test('parseArgs: --id と --file の順序が逆でも動く', () => {
  assert.deepEqual(parseArgs(['--file', 'test.md', '--id', 'abc123']), { id: 'abc123', file: 'test.md' });
});

test('parseArgs: --id の値にハイフンとアンダースコアを含む', () => {
  assert.deepEqual(parseArgs(['--id', '1a2b-3c4_d5e6', '--file', 'test.md']), { id: '1a2b-3c4_d5e6', file: 'test.md' });
});

test('parseArgs: --id が無いとエラー', () => {
  assert.throws(() => parseArgs(['--file', 'test.md']), /--id is required/);
});

test('parseArgs: --file が無いとエラー', () => {
  assert.throws(() => parseArgs(['--id', 'abc123']), /--file is required/);
});

test('parseArgs: --id の値が無いとエラー', () => {
  assert.throws(() => parseArgs(['--id', '--file', 'test.md']), /missing value/);
});

test('parseArgs: --file の値が無いとエラー', () => {
  assert.throws(() => parseArgs(['--id', 'abc123', '--file', '--extra']), /missing value/);
});

test('parseArgs: --id の形式が不正（スペース含む）だとエラー', () => {
  assert.throws(() => parseArgs(['--id', 'abc def', '--file', 'test.md']), /invalid --id format/);
});

test('parseArgs: --id の値が空文字だと missing value エラー', () => {
  assert.throws(() => parseArgs(['--id', '', '--file', 'test.md']), /missing value/);
});

test('parseArgs: 未知の引数があるとエラー', () => {
  assert.throws(() => parseArgs(['--id', 'abc123', '--file', 'test.md', '--extra', 'x']), /unknown argument/);
});

test('parseArgs: 両方とも無いとエラー', () => {
  assert.throws(() => parseArgs([]), /--id is required/);
});

test('contentTypeFor: .md は text/markdown（大文字小文字不問）', () => {
  assert.equal(contentTypeFor('readme.md'), 'text/markdown');
  assert.equal(contentTypeFor('README.MD'), 'text/markdown');
  assert.equal(contentTypeFor('path/to/file.Md'), 'text/markdown');
});

test('contentTypeFor: .md 以外は application/octet-stream', () => {
  assert.equal(contentTypeFor('test.txt'), 'application/octet-stream');
  assert.equal(contentTypeFor('test.json'), 'application/octet-stream');
  assert.equal(contentTypeFor('test'), 'application/octet-stream');
  assert.equal(contentTypeFor('test.md.txt'), 'application/octet-stream');
  assert.equal(contentTypeFor(''), 'application/octet-stream');
});
