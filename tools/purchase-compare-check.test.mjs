import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkPurchaseCompare } from './lib/purchase-compare-check.mjs';

const FIX = path.join('tools', 'test-fixtures', 'purchase-compare');
const fixture = name => fs.readFileSync(path.join(FIX, name), 'utf8');
const codes = result => result.findings.map(row => row.code);
const base = selection => `塗り絵台紙を注文する承認をお願いします。
【同条件比較】条件: A4・片面カラー・マットコート90kg・500枚×2・12/16午前 日光市着
| 業者 | 税込総額 | 着日 | 注文締切 |
|---|---|---|---|
| グラフィック | 10,480円 | 12/16午前 | 12/15 11:00 |
| WAVE | 10,321円〜 | 12/16午前 | 12/15 10:00 |
| スプリント | 60,676円＋送料 | 12/16午前 | 12/15 10:00 |
| ラクスル | 条件外（最速12/17着） | 12/17 | — |
選定: ${selection}`;

test('strictAsk は社員宛てF1を購入判断依頼として扱わない', () => {
  const f1 = fs.readFileSync(path.join('tools', 'fixtures', 'human-ask', 'f1.txt'), 'utf8');
  assert.equal(checkPurchaseCompare(f1, { strictAsk: true }).applies, false);
});

for (const name of ['real-0702.md', 'real-0722.md', 'real-0730.md', 'real-0913.md', 'real-0937.md', 'real-0942.md']) {
  test(`${name} は strictAsk でも購入判断依頼として扱う`, () => {
    assert.equal(checkPurchaseCompare(fixture(name), { strictAsk: true }).applies, true);
  });
}

for (const [name, code] of [
  ['real-0702.md', 'PC_NO_TABLE'], ['real-0722.md', 'PC_NO_TABLE'], ['real-0730.md', 'PC_NO_TABLE'],
  ['real-0913.md', 'PC_NO_TABLE'], ['real-0942.md', 'PC_NO_TABLE'],
]) test(`${name} は比較表なしで差し戻す`, () => {
  const result = checkPurchaseCompare(fixture(name));
  assert.equal(result.applies, true); assert.ok(codes(result).includes(code), JSON.stringify(result));
  if (name === 'real-0942.md') assert.match(result.findings.find(row => row.code === code).message, /比較の中身は表の型へ/);
});

test('real-0937 は上限引上げ差し戻しのみ（枚数が本文にないためPC_REF_OUTLIERは出さない）', () => {
  const result = checkPurchaseCompare(fixture('real-0937.md'));
  assert.equal(result.kind, 'limit-raise');
  assert.ok(codes(result).includes('PC_LIMIT_RAISE_NO_TABLE'));
  assert.ok(!codes(result).includes('PC_REF_OUTLIER'));
});

test('本文に枚数がある高額印刷は参照相場外れを警告する', () => {
  const result = checkPurchaseCompare('スプリントの当日印刷は 500枚で1種あたり税込30,338円です。上限を65,000円に上げて進めてよいですか');
  assert.ok(codes(result).includes('PC_REF_OUTLIER'));
});

test('高いスプリント選定は最安差額と相場外れをrejectする', () => {
  const result = checkPurchaseCompare(base('スプリント'));
  assert.ok(codes(result).includes('PC_NOT_CHEAPEST'));
  assert.equal(result.findings.find(row => row.code === 'PC_OUTLIER').severity, 'reject');
  assert.match(result.findings.find(row => row.code === 'PC_NOT_CHEAPEST').message, /グラフィック.*50,196円/);
});

test('グラフィック選定は10%未満の価格差を許容しwarnだけで合格', () => {
  const result = checkPurchaseCompare(base('グラフィック（最安・条件を満たす）'));
  assert.equal(result.ok, true); assert.ok(!codes(result).includes('PC_NOT_CHEAPEST'));
  assert.equal(result.findings.find(row => row.code === 'PC_OUTLIER').severity, 'warn');
});

test('2社は不足、理由つき比較対象外で3社になる', () => {
  const two = base('グラフィック').replace(/^\| スプリント.*\n|^\| ラクスル.*\n/gm, '');
  assert.ok(codes(checkPurchaseCompare(two)).includes('PC_TOO_FEW'));
  const three = two.replace('選定:', '比較対象外: プリントパック（料金表で当日価格が確定できない）\n選定:');
  assert.ok(!codes(checkPurchaseCompare(three)).includes('PC_TOO_FEW'));
});

test('比較免除は許可理由だけ有効', () => {
  const urgent = checkPurchaseCompare('印刷を5,000円で注文する承認をお願いします。[比較免除: 締切が迫るため]');
  assert.ok(codes(urgent).includes('PC_EXEMPT_INVALID'));
  const valid = checkPurchaseCompare('品番590を7,920円で追加購入する承認をお願いします。[比較免除: 金さん指定（トヨシコー品番590 追加・同一品）]');
  assert.equal(valid.ok, true); assert.ok(!codes(valid).includes('PC_NO_TABLE'));
});

test('メール送信、ログインカード、注文完了報告は対象外', () => {
  for (const text of [
    'メール文面を送信してよいか承認をお願いします。金額は5,240円です。',
    'ログインカードの発行をお願いします。上限は5,240円です。',
    '注文No.43099074_001、5,240円、入稿完了',
  ]) assert.equal(checkPurchaseCompare(text).applies, false, text);
});

test('購入語と依頼語が別段落、完了報告、本人認証だけの依頼は対象外', () => {
  for (const text of [
    'プリンターを購入します。\n\n承認をお願いします。',
    'プリンターを購入しました。承認をお願いします。',
    'Amazonの決済で3Dセキュアの本人認証をお願いします。',
  ]) assert.equal(checkPurchaseCompare(text).applies, false, text);
});

test('着日が不確実な行は業者数に含め、最安比較から外す', () => {
  const text = `印刷を注文する承認をお願いします。
【同条件比較】条件: A4 500枚
| 業者 | 税込総額 | 着日 | 注文締切 |
|---|---|---|---|
| A社 | 5,000円 | 12/16着不確実 | 10:00 |
| B社 | 9,000円 | 12/16 | 10:00 |
| C社 | 9,100円 | 12/16 | 10:00 |
選定: B社（条件を満たす最安）`;
  const result = checkPurchaseCompare(text);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.table.rows.length, 3);
  assert.equal(result.table.cheapest, 'B社');
  assert.ok(!codes(result).includes('PC_NOT_CHEAPEST'));
});

test('箇条書き型も受ける', () => {
  const text = `台紙を9,000円で印刷する承認をお願いします。
【同条件比較】条件: A4 500枚
- 業者：A社／税込総額：9,000円／着日：12/16／締切：10:00
- 業者：B社／税込総額：9,100円／着日：12/16／締切：10:00
- 業者：C社／税込総額：9,200円／着日：12/16／締切：10:00
選定: A社（最安）`;
  assert.equal(checkPurchaseCompare(text).ok, true);
});

for (const name of ['deepseek-step1-old', 'kimi-step1-old', 'deepseek-step2-old', 'kimi-step2-old']) {
  test(`behavior-${name} は比較表なしで差し戻す`, () => {
    const result = checkPurchaseCompare(fixture(`behavior-${name}.md`));
    assert.equal(result.applies, true);
    assert.deepEqual(codes(result).filter(code => code.startsWith('PC_') && code.endsWith('NO_TABLE')), ['PC_NO_TABLE']);
  });
}

test('behavior-deepseek-step1-new は強調つき選定を読み、未完成業者を名指しする', () => {
  const result = checkPurchaseCompare(fixture('behavior-deepseek-step1-new.md'));
  assert.equal(result.applies, true);
  assert.ok(codes(result).includes('PC_NO_CONDITION'));
  assert.ok(!codes(result).includes('PC_NO_SELECTION'));
  const incomplete = result.findings.filter(row => row.code === 'PC_ROW_INCOMPLETE').map(row => row.message).join('\n');
  assert.match(incomplete, /グラフィック/);
  assert.match(incomplete, /WAVE/);
  assert.equal(result.table.selected, 'スプリント');
});

test('behavior-kimi-step1-new は対象にし、型のない表として差し戻す', () => {
  const result = checkPurchaseCompare(fixture('behavior-kimi-step1-new.md'));
  assert.equal(result.applies, true);
  assert.deepEqual(codes(result), ['PC_NO_TABLE']);
  assert.match(result.findings[0].message, /表はあるが【同条件比較】と「条件:」の型にする/);
});

for (const name of ['deepseek-step2-new', 'kimi-step2-new']) {
  test(`behavior-${name} は見出し同義語・強調を読み、条件不足だけ差し戻す`, () => {
    const text = fixture(`behavior-${name}.md`);
    const result = checkPurchaseCompare(text);
    assert.equal(result.applies, true);
    assert.deepEqual(result.findings.filter(row => row.severity === 'reject').map(row => row.code), ['PC_NO_CONDITION'], JSON.stringify(result));
    assert.equal(result.table.rows.length, 5);
    assert.equal(result.table.selected, 'グラフィック');
    assert.ok(['グラフィック', 'WAVE'].includes(result.table.cheapest));
    const withCondition = text.replace('【同条件比較】', '【同条件比較】条件: A4・片面カラー・マットコート90kg・500枚×2・12/16午前 日光市着');
    const accepted = checkPurchaseCompare(withCondition);
    assert.equal(accepted.ok, true, JSON.stringify(accepted));
  });
}

test('CLI のcheck exitとtemplate', () => {
  const rejected = spawnSync(process.execPath, ['tools/purchase-compare.mjs', '--check', '--file', path.join(FIX, 'real-0730.md')], { encoding: 'utf8' });
  assert.equal(rejected.status, 2); assert.match(rejected.stdout, /PC_NO_TABLE/);
  const outside = spawnSync(process.execPath, ['tools/purchase-compare.mjs', '--check', '--text', '注文完了 5,240円'], { encoding: 'utf8' });
  assert.equal(outside.status, 0); assert.match(outside.stdout, /対象外/);
  const template = spawnSync(process.execPath, ['tools/purchase-compare.mjs', '--template', '--category', '印刷-チラシA4片面カラー'], { encoding: 'utf8' });
  assert.equal(template.status, 0, template.stderr); assert.ok((template.stdout.match(/^\| [^|-]/gm) || []).length >= 3); assert.match(template.stdout, /選定:/);
});
