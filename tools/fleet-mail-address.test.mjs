import test from 'node:test';
import assert from 'node:assert/strict';
import { sameFleetAddress } from './fleet-mail.mjs';

test('numeric fleet labels tolerate Sheets number coercion without matching a different seat', () => {
  assert.equal(sameFleetAddress(18, '018'), true);
  assert.equal(sameFleetAddress('18', '018'), true);
  assert.equal(sameFleetAddress('18', '019'), false);
});

test('数字ラベルの比較は先頭ゼロだけを無視し、文字ラベルの完全一致を維持する', () => {
  for (const [short, padded] of [['19', '019'], ['8', '008'], ['14', '014'], ['0', '000']]) {
    assert.equal(sameFleetAddress(short, padded), true);
  }
  assert.equal(sameFleetAddress('018', '019'), false);
  assert.equal(sameFleetAddress('18', '018-PC'), false);
  assert.equal(sameFleetAddress('kim-PC', 'kim-PC'), true);
  assert.equal(sameFleetAddress('kim-PC', 'KIM-PC'), false);
  assert.equal(sameFleetAddress('9007199254740992', '9007199254740993'), false);
});
