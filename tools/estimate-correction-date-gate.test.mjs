import test from 'node:test';
import assert from 'node:assert/strict';
import { detectDayOnlyDate, validateEstimateDate, validateTableRows } from './estimate-correction-date-gate.mjs';

test('detectDayOnlyDate: 月なしの「14日までに再送」を検出', () => {
  const result = detectDayOnlyDate('14日までに再送');
  assert.equal(result.found, true);
  assert.equal(result.mentionedDay, 14);
});

test('detectDayOnlyDate: 月なしの「14日」のみを検出', () => {
  const result = detectDayOnlyDate('14日');
  assert.equal(result.found, true);
  assert.equal(result.mentionedDay, 14);
});

test('detectDayOnlyDate: 月ありの「12月14日までに再送」は検出しない', () => {
  const result = detectDayOnlyDate('12月14日までに再送');
  assert.equal(result.found, false);
});

test('detectDayOnlyDate: 年月ありの「2026年12月14日」は検出しない', () => {
  const result = detectDayOnlyDate('2026年12月14日までに再送');
  assert.equal(result.found, false);
});

test('detectDayOnlyDate: スラッシュ区切り日付「12/14までに」は検出しない', () => {
  const result = detectDayOnlyDate('12/14までに再送');
  assert.equal(result.found, false);
});

test('detectDayOnlyDate: 空文字列は検出しない', () => {
  const result = detectDayOnlyDate('');
  assert.equal(result.found, false);
});

test('detectDayOnlyDate: 日付のないテキストは検出しない', () => {
  const result = detectDayOnlyDate('見積もりを再送してください');
  assert.equal(result.found, false);
});

test('detectDayOnlyDate: 「25日必着」を検出', () => {
  const result = detectDayOnlyDate('25日必着でお願いします');
  assert.equal(result.found, true);
  assert.equal(result.mentionedDay, 25);
});

test('detectDayOnlyDate: 「3日以内」を検出', () => {
  const result = detectDayOnlyDate('3日以内に再送してください');
  assert.equal(result.found, true);
  assert.equal(result.mentionedDay, 3);
});

test('validateEstimateDate: 月なし日付＋日付設定 → invalid', () => {
  const result = validateEstimateDate('14日までに再送', '2026-12-14');
  assert.equal(result.valid, false);
  assert.match(result.reason, /月の指定がありません/);
});

test('validateEstimateDate: 月なし日付＋日付空欄 → valid', () => {
  const result = validateEstimateDate('14日までに再送', '');
  assert.equal(result.valid, true);
});

test('validateEstimateDate: 月なし日付＋日付null → valid', () => {
  const result = validateEstimateDate('14日までに再送', null);
  assert.equal(result.valid, true);
});

test('validateEstimateDate: 月あり日付＋日付設定 → valid', () => {
  const result = validateEstimateDate('12月14日までに再送', '2026-12-14');
  assert.equal(result.valid, true);
});

test('validateEstimateDate: 年月あり日付＋日付設定 → valid', () => {
  const result = validateEstimateDate('2026年12月14日までに再送', '2026-12-14');
  assert.equal(result.valid, true);
});

test('validateEstimateDate: 日付の言及なし＋日付設定 → valid', () => {
  const result = validateEstimateDate('見積もりを再送してください', '2026-12-14');
  assert.equal(result.valid, true);
});

test('validateEstimateDate: 空原文＋日付設定 → valid', () => {
  const result = validateEstimateDate('', '2026-12-14');
  assert.equal(result.valid, true);
});

test('validateEstimateDate: 「月末までに」は日付指定とみなさない', () => {
  const result = validateEstimateDate('月末までに再送', '2026-12-31');
  assert.equal(result.valid, true);
});

test('validateEstimateDate: 全角「１４日」も検出', () => {
  // normalize() で半角化
  const result = detectDayOnlyDate('１４日までに再送');
  assert.equal(result.found, true);
  assert.equal(result.mentionedDay, 14);
});

test('validateTableRows: 複数行をまとめて検証', () => {
  const rows = [
    { originalText: '14日までに再送', dateCell: '2026-12-14' },
    { originalText: '12月20日までに再送', dateCell: '2026-12-20' },
    { originalText: '見積再送お願いします', dateCell: '' },
  ];
  const results = validateTableRows(rows);
  assert.equal(results.length, 3);
  assert.equal(results[0].valid, false);
  assert.equal(results[1].valid, true);
  assert.equal(results[2].valid, true);
});

test('validateTableRows: すべて妥当な行', () => {
  const rows = [
    { originalText: '12月14日までに再送', dateCell: '2026-12-14' },
    { originalText: 'なるべく早く', dateCell: '' },
  ];
  const results = validateTableRows(rows);
  assert.equal(results.every(r => r.valid), true);
});