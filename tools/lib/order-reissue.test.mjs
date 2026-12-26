import test from 'node:test';
import assert from 'node:assert/strict';
import { reissuedFrom, settledSibling } from './order-reissue.mjs';

test('reissuedFrom: マッチする見出しから元IDを返す', () => {
  const body = `## 再発行指示 X-r1（order-pickup-watch・元ID X）\n何かの処理`;
  assert.equal(reissuedFrom(body), 'X');
});

test('reissuedFrom: 別PCへの振り替えも抽出できる', () => {
  const body = `## 再発行指示 X-to018-r1（order-pickup-watch・元ID X）`;
  assert.equal(reissuedFrom(body), 'X');
});

test('reissuedFrom: 元IDにハイフンやドットを含む', () => {
  const body = `## 再発行指示 abc-def.123-r1（order-pickup-watch・元ID abc-def.123）`;
  assert.equal(reissuedFrom(body), 'abc-def.123');
});

test('reissuedFrom: 人が書いた再依頼は null', () => {
  assert.equal(reissuedFrom('## 再依頼：やっておいて'), null);
  assert.equal(reissuedFrom('普通の依頼'), null);
  assert.equal(reissuedFrom(''), null);
});

test('reissuedFrom: h1~h3のみ対象、h4以上は無視', () => {
  assert.equal(reissuedFrom('#### 再発行指示 X-r1（order-pickup-watch・元ID X）'), null);
  assert.equal(reissuedFrom('## 再発行指示 X-r1（order-pickup-watch・元ID X）'), 'X');
  assert.equal(reissuedFrom('# 再発行指示 X-r1（order-pickup-watch・元ID X）'), 'X');
});

test('settledSibling: 元の指示が settled に入っていればそのIDを返す', () => {
  const order = { id: 'X-r1', body: '## 再発行指示 X-r1（order-pickup-watch・元ID X）' };
  const orders = [{ id: 'X', body: '元指示' }];
  const settled = new Set(['X']);
  assert.equal(settledSibling(order, orders, settled), 'X');
});

test('settledSibling: 同じ元から作られた別の再発行が settled に入っていればそのIDを返す', () => {
  const order = { id: 'X-r2', body: '## 再発行指示 X-r2（order-pickup-watch・元ID X）' };
  const orders = [
    { id: 'X-r1', body: '## 再発行指示 X-r1（order-pickup-watch・元ID X）' },
    { id: 'X', body: '元指示' },
  ];
  const settled = new Set(['X-r1']);
  assert.equal(settledSibling(order, orders, settled), 'X-r1');
});

test('settledSibling: 再発行でない指示には null', () => {
  const order = { id: 'Y', body: '普通の指示' };
  const orders = [{ id: 'X', body: '元指示' }];
  const settled = new Set(['X']);
  assert.equal(settledSibling(order, orders, settled), null);
});

test('settledSibling: settled に何もなければ null', () => {
  const order = { id: 'X-r1', body: '## 再発行指示 X-r1（order-pickup-watch・元ID X）' };
  const orders = [{ id: 'X', body: '元指示' }];
  const settled = new Set();
  assert.equal(settledSibling(order, orders, settled), null);
});
