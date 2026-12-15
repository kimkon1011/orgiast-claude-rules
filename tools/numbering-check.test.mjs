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

const relapseCase = `1 ペレンク様の請求書：経理確認が済んだので送ってよいか
2 ビッグ東北様の見積：(1) 増額なしで出すか (2) 送付は本日中でよいか
3 抗加齢学会：催促メールを送ってよいか`;

test('ケースR: 行内の半角・全角括弧番号と丸数字を個数どおり検出する', () => {
  assert.equal(codes(checkNumbering(relapseCase)).filter(code => code === 'NUM_PAREN').length, 2);
  assert.equal(codes(checkNumbering('1 親：（1）A（2）B\n2 終了')).filter(code => code === 'NUM_PAREN').length, 2);
  assert.equal(codes(checkNumbering('1 親：①A②B\n2 終了')).filter(code => code === 'NUM_PAREN').length, 2);
  assert.equal(codes(checkNumbering('1 親\n(1) A\n(2) B\n2 終了')).filter(code => code === 'NUM_PAREN').length, 2);
  assert.equal(checkNumbering('1 ペレンク\n2-1 ビッグ東北：増額なし\n2-2 ビッグ東北：本日送付\n3 抗加齢').ok, true);
});

test('ケースR: suggestは行内の決める点を枝番へ直し、再チェックに合格する', () => {
  const suggestion = renumberSuggestion(relapseCase);
  assert.match(suggestion, /2-1 ビッグ東北様の見積：増額なしで出すか/);
  assert.match(suggestion, /2-2 ビッグ東北様の見積：送付は本日中でよいか/);
  assert.doesNotMatch(suggestion, /\(1\)/);
  assert.equal(checkNumbering(suggestion).ok, true);
});

test('親行の下の括弧番号を枝番へまとめ、1件だけなら親番号のままにする', () => {
  const multiple = renumberSuggestion('1 前件\n2 親\n(1) A\n(2) B\n3 後件');
  assert.equal(multiple, '1 前件\n2-1 親：A\n2-2 親：B\n3 後件');
  assert.equal(checkNumbering(multiple).ok, true);
  const single = renumberSuggestion('1 前件\n2 親\n(1) A\n3 後件');
  assert.equal(single, '1 前件\n2 親：A\n3 後件');
  assert.equal(checkNumbering(single).ok, true);
});

test('親行の無い括弧付き数字と丸数字は通常番号へ直し、再チェックに合格する', () => {
  for (const [input, expected] of [
    ['1) 送ってよいか\n2) 日程は', '1 送ってよいか\n2 日程は'],
    ['（1）確認\n（2）送信', '1 確認\n2 送信'],
    ['①確認\n②送信', '1 確認\n2 送信'],
  ]) {
    const suggestion = renumberSuggestion(input);
    assert.equal(suggestion, expected);
    assert.doesNotMatch(suggestion, /[)）①-⑳]/u);
    assert.equal(checkNumbering(suggestion).ok, true);
  }
});

test('括弧番号でない普通の文、インラインコード、リンクを誤検知しない', () => {
  const text = '年度は (2026)、台数は (1台)、価格は (税込) です。\n時刻は (10:04)、関数は f(1) です。\n日付は (12/15)、期間は (12/1〜14)、例は `(1)` です。\nリンクは [x](1) です。';
  assert.equal(checkNumbering(text).ok, true);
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
  const relapse = spawnSync(process.execPath, ['tools/numbering-check.mjs', '--text', relapseCase], { encoding: 'utf8' });
  assert.equal(relapse.status, 2); assert.equal((relapse.stdout.match(/NUM_PAREN/g) || []).length, 2);
  const parentless = spawnSync(process.execPath, ['tools/numbering-check.mjs', '--text', '1) 送ってよいか\n2) 日程は', '--suggest'], { encoding: 'utf8' });
  assert.equal(parentless.status, 2);
  assert.match(parentless.stdout, /1 送ってよいか\r?\n2 日程は/);
  assert.doesNotMatch(parentless.stdout.split('最小手間の形（提案）:')[1], /\)/);
});
