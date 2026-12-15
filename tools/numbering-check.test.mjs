import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkLiteralApplication, checkNumbering, renumberSuggestion } from './lib/numbering-check.mjs';

const fixture = name => fs.readFileSync(path.join('tools', 'test-fixtures', 'numbering', name), 'utf8');
const codes = result => result.findings.map(row => row.code);

test('ケース1: 単独枝4件を差し戻し、1〜4へ直す', () => {
  const bad = checkNumbering(fixture('case1-bad.md'));
  assert.equal(codes(bad).filter(code => code === 'NUM_SINGLE_BRANCH').length, 4);
  assert.ok(codes(bad).includes('NUM_NOT_FROM_ONE'));
  assert.equal(checkNumbering(fixture('case1-good.md')).ok, true);
  assert.match(renumberSuggestion(fixture('case1-bad.md')), /^1 .*\n2 .*\n3 .*\n4 /m);
});

test('ケース2: 複数枝は合格、単独3-1は差し戻す', () => {
  const good = fixture('case2-good.md');
  assert.equal(checkNumbering(good).ok, true);
  const bad = good.replace(/^3 /m, '3-1 ');
  assert.ok(codes(checkNumbering(bad)).includes('NUM_SINGLE_BRANCH'));
});

test('ケース3: 除外後の先頭と中抜けを検出し、1〜4は合格', () => {
  assert.ok(codes(checkNumbering(fixture('case3-excluded.md'))).includes('NUM_NOT_FROM_ONE'));
  assert.ok(codes(checkNumbering('1 A\n2 B\n4 C\n5 D')).includes('NUM_GAP'));
  assert.equal(checkNumbering('1 A\n2 B\n3 C\n4 D').ok, true);
});

test('フェンス・引用を無視し、括弧番号を検出する', () => {
  assert.equal(checkNumbering('```\n1. 前金\n2. 入金\n```\n> 3. 引用').ok, true);
  assert.ok(codes(checkNumbering('（1）確認\n（2）送信')).includes('NUM_PAREN'));
});

test('見出しで区切った独立リストは各1からで合格', () => {
  assert.equal(checkNumbering('# A\n1 一\n2 二\n\n# B\n1 一\n2 二').ok, true);
  assert.equal(checkNumbering('1 親\n2\n2－1 枝A\n2‐2 枝B\n3 終了').ok, true);
});

test('字面適用は意図記録を要求し、手間増には提案を要求する', () => {
  assert.ok(codes(checkLiteralApplication('ご指示どおり全項目を枝番に統一しました')).includes('LITERAL_NO_INTENT'));
  assert.equal(checkLiteralApplication('ご指示どおり統一しました\n[INTENT-CHECK]\n目的: 読みやすくする\n適用条件: 複数枝がある\n手間: 減る\n[/INTENT-CHECK]').ok, true);
  assert.ok(codes(checkLiteralApplication('指示に従いました\n[INTENT-CHECK]\n目的: 統一\n適用条件: 全件\n手間: 増える\n[/INTENT-CHECK]')).includes('LITERAL_MORE_EFFORT'));
});

test('箇条書き記号の後ろの3桁以上の数字は番号行にしない', () => {
  assert.equal(checkNumbering('- 2140 は根3の修正に「個人メールを DWD で読める社内の受信箱へ転送」を挙げた').ok, true);
  assert.equal(checkNumbering('   - 2130 案の M2…').ok, true);
  assert.equal(checkNumbering('- 2125 の3本…').ok, true);
});

test('見出しの数字は番号行にしない（飛び番でも合格）', () => {
  assert.equal(checkNumbering('### 1. 実物で…\n### 2. 内容を確認する').ok, true);
});

test('日付・時刻は番号行にしない', () => {
  assert.equal(checkNumbering('2026-12-15').ok, true);
  assert.equal(checkNumbering('12/15').ok, true);
  assert.equal(checkNumbering('07:1x').ok, true);
});

test('箇条書きの枝番は認識する', () => {
  const result = checkNumbering('- 2-1 送ってよいか\n- 2-2 日程は');
  const numbers = result.items.filter(i => i.type === 'number');
  assert.equal(numbers.length, 2);
  assert.equal(numbers[0].top, 2);
  assert.equal(numbers[0].branch, 1);
  assert.equal(numbers[1].top, 2);
  assert.equal(numbers[1].branch, 2);
});

test('NUM_SINGLE_BRANCH は実際の親番号を出す', () => {
  const result = checkNumbering('1 A\n3-1 B\n4 C');
  const finding = result.findings.find(f => f.code === 'NUM_SINGLE_BRANCH');
  assert.ok(finding);
  assert.match(finding.message, /`3`/);
});

test('CLI は合格0・違反2・suggestを返す', () => {
  const good = spawnSync(process.execPath, ['tools/numbering-check.mjs', '--file', 'tools/test-fixtures/numbering/case1-good.md'], { encoding: 'utf8' });
  assert.equal(good.status, 0); assert.match(good.stdout, /番号チェック: 合格/);
  const bad = spawnSync(process.execPath, ['tools/numbering-check.mjs', '--file', 'tools/test-fixtures/numbering/case1-bad.md', '--suggest'], { encoding: 'utf8' });
  assert.equal(bad.status, 2); assert.match(bad.stdout, /NUM_SINGLE_BRANCH/); assert.match(bad.stdout, /最小手間の形/);
});
