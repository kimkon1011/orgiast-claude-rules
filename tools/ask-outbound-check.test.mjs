#!/usr/bin/env node
import assert from 'node:assert/strict';
import test from 'node:test';
import { extractAddresses, findRecentOutbound, buildBlockMessage, toIsoJst } from './lib/ask-outbound-check.mjs';

test('extractAddresses: 通常のメールアドレスを抽出する', () => {
  const result = extractAddresses('連絡先: user@example.com に送ってください');
  assert.deepEqual(result, ['user@example.com']);
});

test('extractAddresses: 全角＠も抽出する', () => {
  const result = extractAddresses('連絡先: user＠example.com');
  assert.deepEqual(result, ['user@example.com']);
});

test('extractAddresses: 山括弧で囲まれたアドレスも抽出する', () => {
  const result = extractAddresses('<user@example.com>');
  assert.deepEqual(result, ['user@example.com']);
});

test('extractAddresses: 同一アドレスの重複を排除する', () => {
  const result = extractAddresses('user@example.com と user@example.com');
  assert.deepEqual(result, ['user@example.com']);
});

test('extractAddresses: アドレスがない場合は空配列', () => {
  const result = extractAddresses('ただの文章');
  assert.deepEqual(result, []);
});

test('extractAddresses: null/undefined の場合は空配列', () => {
  assert.deepEqual(extractAddresses(null), []);
  assert.deepEqual(extractAddresses(undefined), []);
});

test('extractAddresses: 複数アドレスをすべて抽出する', () => {
  const result = extractAddresses('a@example.com と b@test.co.jp と c＠domain.org');
  assert.deepEqual(result, ['a@example.com', 'b@test.co.jp', 'c@domain.org']);
});

test('findRecentOutbound: 72時間以内の一致あり → matched=true', () => {
  const now = new Date('2026-12-03T12:00:00Z');
  const result = findRecentOutbound({
    addresses: ['user@example.com'],
    sentMessages: [
      { id: 'msg1', to: 'user@example.com', subject: '確認', sentAt: '2026-12-02T10:00:00Z' },
    ],
    now,
    windowHours: 72,
  });
  assert.equal(result.matched, true);
  assert.equal(result.hits.length, 1);
  assert.equal(result.hits[0].id, 'msg1');
});

test('findRecentOutbound: 73時間前のみ → matched=false', () => {
  const now = new Date('2026-12-03T12:00:00Z');
  const result = findRecentOutbound({
    addresses: ['user@example.com'],
    sentMessages: [
      { id: 'msg1', to: 'user@example.com', subject: '確認', sentAt: '2026-11-30T10:00:00Z' },
    ],
    now,
    windowHours: 72,
  });
  assert.equal(result.matched, false);
  assert.equal(result.hits.length, 0);
});

test('findRecentOutbound: アドレスの大文字小文字違いでも一致する', () => {
  const now = new Date('2026-12-03T12:00:00Z');
  const result = findRecentOutbound({
    addresses: ['User@Example.COM'],
    sentMessages: [
      { id: 'msg1', to: 'user@example.com', subject: '確認', sentAt: '2026-12-02T10:00:00Z' },
    ],
    now,
    windowHours: 72,
  });
  assert.equal(result.matched, true);
  assert.equal(result.hits.length, 1);
});

test('findRecentOutbound: sentAt に不正値が混ざっても例外にならず、他の要素の判定は正しい', () => {
  const now = new Date('2026-12-03T12:00:00Z');
  const result = findRecentOutbound({
    addresses: ['user@example.com'],
    sentMessages: [
      { id: 'msg1', to: 'other@example.com', subject: '無関係', sentAt: '' },
      { id: 'msg2', to: 'user@example.com', subject: '不正日付', sentAt: 'invalid-date' },
      { id: 'msg3', to: 'user@example.com', subject: '本命', sentAt: '2026-12-02T10:00:00Z' },
    ],
    now,
    windowHours: 72,
  });
  assert.equal(result.matched, true);
  assert.equal(result.hits.length, 1);
  assert.equal(result.hits[0].id, 'msg3');
});

test('findRecentOutbound: addresses が空 → matched=false', () => {
  const result = findRecentOutbound({ addresses: [], sentMessages: [{ id: 'm1', to: 'x@y.com', subject: '', sentAt: '2026-12-02T10:00:00Z' }] });
  assert.equal(result.matched, false);
});

test('findRecentOutbound: sentMessages が空 → matched=false', () => {
  const result = findRecentOutbound({ addresses: ['user@example.com'], sentMessages: [] });
  assert.equal(result.matched, false);
});

test('findRecentOutbound: アドレスが to に含まれていれば部分一致でヒットする', () => {
  const now = new Date('2026-12-03T12:00:00Z');
  const result = findRecentOutbound({
    addresses: ['user@example.com'],
    sentMessages: [
      { id: 'm1', to: '"User" <user@example.com>', subject: 'RE: 確認', sentAt: '2026-12-02T10:00:00Z' },
    ],
    now,
    windowHours: 72,
  });
  assert.equal(result.matched, true);
  assert.equal(result.hits[0].id, 'm1');
});

test('buildBlockMessage: 文面に id・宛先・時刻・ack-outbound-checked が含まれる', () => {
  const hits = [
    { id: 'msg1', to: 'user@example.com', subject: 'ご連絡', sentAt: '2026-12-02T10:00:00Z' },
  ];
  const msg = buildBlockMessage(hits);
  assert.match(msg, /msg1/);
  assert.match(msg, /user@example\.com/);
  assert.match(msg, /2026-12-02T10:00:00Z/);
  assert.match(msg, /ack-outbound-checked/);
});

test('buildBlockMessage: 件名なしの場合は (件名なし) と表示される', () => {
  const hits = [
    { id: 'msg2', to: 'other@example.com', subject: '', sentAt: '2026-12-01T05:00:00Z' },
  ];
  const msg = buildBlockMessage(hits);
  assert.match(msg, /件名なし/);
});

test('buildBlockMessage: 複数ヒットがある', () => {
  const hits = [
    { id: 'm1', to: 'a@example.com', subject: '件名1', sentAt: '2026-12-02T10:00:00Z' },
    { id: 'm2', to: 'b@example.com', subject: '件名2', sentAt: '2026-12-02T11:00:00Z' },
  ];
  const msg = buildBlockMessage(hits);
  assert.match(msg, /m1/);
  assert.match(msg, /m2/);
  assert.match(msg, /a@example\.com/);
  assert.match(msg, /b@example\.com/);
});

test('toIsoJst: JST 形式の文字列を返す', () => {
  const result = toIsoJst(new Date('2026-12-03T00:00:00Z'));
  assert.match(result, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+09:00$/);
  assert.equal(result, '2026-12-03T09:00:00+09:00');
});