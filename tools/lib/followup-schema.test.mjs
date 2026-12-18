#!/usr/bin/env node
import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeDate, normalizeRow } from './followup-schema.mjs';

test('normalizeDate: Sheets のシリアル日付(数値文字列)を ISO+09:00 に復元する', () => {
  // 台帳行352の実例 46215.75（Sheets/Excel シリアル起点 1899-12-30 から換算）
  assert.equal(normalizeDate('46215.75'), '2026-07-12T18:00:00+09:00');
});

test('normalizeDate: 既存の ISO 風文字列はそのまま変換される（回帰確認）', () => {
  assert.equal(normalizeDate('2026-12-06 12:00:00'), '2026-12-06T12:00:00+09:00');
  assert.equal(normalizeDate('2026-12-06T12:00'), '2026-12-06T12:00:00+09:00');
});

test('normalizeDate: 空文字は空のまま（期限なしと誤認しない）', () => {
  assert.equal(normalizeDate(''), '');
  assert.equal(normalizeDate(undefined), '');
});

test('normalizeDate: 素の西暦4桁("2026"等)はシリアル日付と誤認しない', () => {
  assert.equal(normalizeDate('2026'), '2026');
});

test('normalizeDate: 範囲外の数値(シリアル日付らしくない)はそのまま通す', () => {
  assert.equal(normalizeDate('3'), '3');
  assert.equal(normalizeDate('999999'), '999999');
});

test('normalizeRow: dueAt がシリアル数値のときも Date.parse できる値に正規化される', () => {
  const row = normalizeRow({
    id: 'LAHAINA-IG-AUTOPOST-1203', to: 'test', channel: 'manual', task: 't',
    requestedAt: '2026-12-01T10:00:00+09:00', doneWhen: 'done', ownerAi: 'グロボ',
    requestKind: 'human', requestedBy: 'kim', dueAt: '46215.75',
  }, { validateRequired: false });
  assert.ok(Number.isFinite(Date.parse(row.dueAt)), `dueAt should parse as a date, got ${row.dueAt}`);
});
