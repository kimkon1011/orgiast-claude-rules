// sort-json-keys.test.mjs — sortObjectKeys のテスト
// node:test + node:assert/strict を使用、外部依存なし
// 実行: node --test tools/sort-json-keys.test.mjs

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { sortObjectKeys } from './sort-json-keys.mjs';

describe('sortObjectKeys', async () => {
  it('空オブジェクトは空オブジェクトのまま', () => {
    assert.deepEqual(sortObjectKeys({}), {});
  });

  it('単純オブジェクトのキーがソートされる', () => {
    const result = sortObjectKeys({ b: 1, a: 2 });
    assert.deepEqual(result, { a: 2, b: 1 });
    assert.equal(Object.keys(result)[0], 'a');
    assert.equal(Object.keys(result)[1], 'b');
  });

  it('ネストされたオブジェクトのキーが再帰的にソートされる', () => {
    const result = sortObjectKeys({ z: { b: 1, a: 2 }, y: 3 });
    // キー順: y(値3), z(値{a: 2, b: 1}) — 値はキー順とは無関係
    assert.deepEqual(result, { y: 3, z: { a: 2, b: 1 } });
    assert.equal(Object.keys(result)[0], 'y');
    assert.equal(Object.keys(result)[1], 'z');
    assert.equal(Object.keys(result.z)[0], 'a');
    assert.equal(Object.keys(result.z)[1], 'b');
  });

  it('配列を含むオブジェクトのキーが再帰的にソートされる', () => {
    const result = sortObjectKeys({
      items: [
        { b: 1, a: 2 },
        { d: 4, c: 3 }
      ]
    });
    assert.deepEqual(result, {
      items: [
        { a: 2, b: 1 },
        { c: 3, d: 4 }
      ]
    });
  });

  it('数値はそのまま返す', () => {
    assert.equal(sortObjectKeys(42), 42);
  });

  it('文字列はそのまま返す', () => {
    assert.equal(sortObjectKeys('hello'), 'hello');
  });

  it('null はそのまま返す', () => {
    assert.equal(sortObjectKeys(null), null);
  });

  it('undefined はそのまま返す', () => {
    assert.equal(sortObjectKeys(undefined), undefined);
  });

  it('真偽値はそのまま返す', () => {
    assert.equal(sortObjectKeys(true), true);
    assert.equal(sortObjectKeys(false), false);
  });

  it('2回実行してJSON.stringify結果が一致する', () => {
    const input = { z: 1, a: { c: 3, b: 2 }, y: [{ f: 6, e: 5 }] };
    const first = sortObjectKeys(input);
    const second = sortObjectKeys(input);
    assert.equal(JSON.stringify(first), JSON.stringify(second));
  });

  it('配列の要素順は保持される', () => {
    const input = { items: [{ b: 2, a: 1 }, { d: 4, c: 3 }] };
    const result = sortObjectKeys(input);
    assert.equal(result.items[0].a, 1);
    assert.equal(result.items[0].b, 2);
    assert.equal(result.items[1].c, 3);
    assert.equal(result.items[1].d, 4);
  });

  it('元のオブジェクトを変更しない（純粋関数）', () => {
    const input = { b: 1, a: 2 };
    const inputCopy = { b: 1, a: 2 };
    const result = sortObjectKeys(input);
    assert.deepEqual(input, inputCopy, '元のオブジェクトが変更されていない');
    // JSON文字列でキー順の違いを検出（deepEqual はキー順を無視する）
    assert.notEqual(JSON.stringify(result), JSON.stringify(input), 'ソート結果のキー順が異なる');
  });
});
