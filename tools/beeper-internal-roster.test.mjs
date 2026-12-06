import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveInternalChat } from './lib/beeper-internal-roster.mjs';

const roster = { beeperInternalChats: [{ chatId: '!internal', name: '社内担当', email: 'staff@orgiast.jp' }] };

test('社内名簿の roomID または chatID に一致すれば entry を返す', () => {
  assert.deepEqual(resolveInternalChat({ chatID: '!other', roomID: '!internal', title: '業務連絡', roster }), {
    ok: true,
    entry: roster.beeperInternalChats[0],
  });
});

test('社外タイトルは名簿一致より優先して拒否する', () => {
  const result = resolveInternalChat({ chatID: '!internal', title: 'ABC クライアント連絡', roster });
  assert.equal(result.ok, false);
  assert.match(result.reason, /社外・要承認/);
});

test('名簿に無いチャットを拒否する', () => {
  const result = resolveInternalChat({ chatID: '!unknown', roomID: '!room', title: '業務連絡', roster: {} });
  assert.equal(result.ok, false);
  assert.match(result.reason, /社内名簿/);
});
