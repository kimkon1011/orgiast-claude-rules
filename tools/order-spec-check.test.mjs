import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { extractOriginalSpec, checkOrderSpec, parseSpecBlock, renderSpec, sameSpec, constraintStale } from './lib/order-spec-check.mjs';
import { initLedger, setSpecItem, writeLedger, checkOrderSpecInReports } from './lib/order-spec-ledger.mjs';
import { checkPurchaseCompare } from './lib/purchase-compare-check.mjs';
import { evaluateJudgment } from './lib/judgment-gate.mjs';
import { checkTema } from './lib/tema-check.mjs';
import { auditInterim } from './lib/kaizen-interim-audit.mjs';
import { renderFeed } from './lib/approval-waiting-feed.mjs';

const fixture = id => fs.readFileSync(path.join(import.meta.dirname, 'fixtures/order-spec', fs.readdirSync(path.join(import.meta.dirname, 'fixtures/order-spec')).find(name => name.startsWith(`real-${id}-`))), 'utf8');
const base = () => initLedger('sample', fixture(72572), { item: '塗り絵', ref: 'beeper:chat#72572' });
const codes = (text, opts) => checkOrderSpec(text, opts).findings.map(row => row.code);
const alternative = () => {
  const ledger = base(); ledger.conditions = { vendor: 'スプリント', cap: 15000 };
  ledger.constraints.push({ id: 'C1', text: '普通紙は上限超過', vendor: 'スプリント', cap: 15000, deadline: null });
  setSpecItem(ledger, { attr: '用紙', value: 'マットコート90kg', origin: '代替:C1' });
  return ledger;
};

test('72572 は指定行だけから7属性を抽出する', () => {
  const { attrs } = extractOriginalSpec(fixture(72572), undefined, { item: '塗り絵' });
  assert.deepEqual(Object.fromEntries(Object.entries(attrs).map(([key, value]) => [key, value.value])), {
    用紙: '普通紙', 面: '片面', 色: 'カラー', サイズ: 'A4', 数量: '1000枚', 納期: '16日午前中', 届け先: '新オフィス',
  });
  assert.equal(attrs.種類, undefined); assert.equal(attrs.用紙厚, undefined);
});
test('同値・独立した厚み・全角・日付・届け先・種類', () => {
  for (const value of ['上質紙90kg', 'PPC用紙', 'コピー用紙']) assert.equal(sameSpec('用紙', '普通紙', value), true);
  assert.equal(sameSpec('用紙', '普通紙', 'マットコート90kg'), false);
  assert.equal(sameSpec('サイズ', 'Ａ４', 'a4'), true);
  assert.equal(sameSpec('用紙厚', '90kg', '110kg'), false);
  assert.equal(sameSpec('数量', '1000枚', '1,000枚（500×2）'), true);
  assert.equal(sameSpec('納期', '16日午前中', '12/16午前'), true);
  assert.equal(sameSpec('納期', '12月16日午前', '11/16午前'), false);
  assert.equal(sameSpec('納期', '16日午前', '16日午後'), false);
  assert.equal(sameSpec('届け先', '新オフィス', '新オフィス受付'), true);
  const attrs = extractOriginalSpec('２種（ブル／ケイ）、届け先: 第二倉庫').attrs;
  assert.equal(attrs.種類.value, '2種（ブル/ケイ）'); assert.equal(attrs.届け先.value, '第二倉庫');
});
for (const id of [73449, 73688, 73826, 73918, 73956]) test(`${id} の実発言は仕様表不足`, () => assert.ok(codes(fixture(id)).includes('SPEC_TABLE_MISSING')));
for (const id of [72572, 73849, 73939]) test(`${id} の本人発言は対象外`, () => assert.deepEqual(codes(fixture(id)), []));
test('完了報告・認証だけ・一般報告は対象外', () => {
  for (const text of ['印刷を10,480円で注文しました。注文番号123です。', '注文の本人認証だけお願いします。10,480円です。', '印刷費10,480円の報告です。']) assert.deepEqual(codes(text), []);
});
test('仕様のない購入・完了報告・デザイン案・刷り直し経緯は対象外', () => {
  for (const text of [
    '印刷データは送信済みです。',
    '決済は完了しました。',
    'デザインはA案・B案・C案です。推奨はB案です。',
    '仕様のない490円の袋を購入してよいですか。',
    '刷り直しが必要だったと判明しました。追加10,480円でした。',
  ]) assert.deepEqual(codes(text), []);
});
test('73956 は既存合計で通らず20,960円を示し、73995 は総額に合格', () => {
  const finding = checkOrderSpec(fixture(73956)).findings.find(row => row.code === 'SPEC_FAIL_COST');
  assert.match(finding.message, /合計20,960円（無駄になる10,480円＋刷り直し10,480円）/u);
  assert.ok(!codes(fixture(73995)).includes('SPEC_FAIL_COST'));
  assert.match(checkOrderSpec('刷り直しの判断です。無駄になる10,480円、追加10,480円です。').findings.find(row => row.code === 'SPEC_FAIL_COST').message, /合計20,960円/u);
  assert.ok(!codes('刷り直しの判断です。合計20,960円（無駄10,480円＋追加10,480円）です。').includes('SPEC_FAIL_COST'));
});
test('原指示の表と制約つき代替の表は合格', () => {
  for (const ledger of [base(), alternative()]) assert.deepEqual(checkOrderSpec(renderSpec(ledger)).findings, []);
});
test('見出しのゆれを吸収し、隣の表を解析しない', () => {
  const text = renderSpec(base()).replace('| 項目 | 値 | 由来 | 根拠 |', '| 属性 | 注文値 | 出典 | 証拠 |') + '\n【購入候補】\n| 品目 | 値 |\n| 用紙 | 不正 |';
  assert.equal(parseSpecBlock(text).items.length, 7); assert.deepEqual(codes(text), []);
  assert.equal(parseSpecBlock('【条件】業者: A社／上限: 10,000円／締切: 12/15 10:00').conditions.deadline, '12/15 10:00');
});
test('由来の不正・判断待ち・原指示の不一致・制約欠落', () => {
  const ledger = base();
  ledger.items.push({ attr: '種類', value: '2種', origin: '手元のデータ' });
  assert.ok(codes(renderSpec(ledger)).includes('SPEC_ORIGIN_INVALID'));
  ledger.items.at(-1).origin = '決定記録:beeper:chat#74083'; assert.deepEqual(codes(renderSpec(ledger)), []);
  ledger.items.at(-1).origin = '決定記録:未確認'; assert.ok(codes(renderSpec(ledger)).includes('SPEC_ORIGIN_INVALID'));
  ledger.items.pop(); ledger.items[0].origin = '判断待ち'; assert.ok(codes(renderSpec(ledger)).includes('SPEC_PENDING'));
  ledger.items[0].value = 'マットコート'; ledger.items[0].origin = '原指示'; assert.ok(codes(renderSpec(ledger)).includes('SPEC_ORIGIN_MISMATCH'));
  ledger.items[0].origin = '代替:C9'; assert.ok(codes(renderSpec(ledger)).includes('SPEC_SUBSTITUTE_NO_CONSTRAINT'));
});
test('原文参照と引用、全属性、空表を必須にする', () => {
  const text = renderSpec(base());
  assert.ok(codes(text.replace(/【元の指示】[^\n]+/u, '【元の指示】beeper:chat#1')).includes('SPEC_ORIGINAL_MISSING'));
  assert.ok(codes(text.replace(/\| 数量[^\n]+/u, '')).includes('SPEC_TABLE_MISSING'));
  assert.ok(codes('【注文仕様】').includes('SPEC_TABLE_MISSING'));
});
test('差分の漏れ・空理由・違う変更値・違う元の値を止める', () => {
  const text = renderSpec(alternative());
  for (const changed of [text.replace(/- 用紙：[^\n]+/u, 'なし'), text.replace(/- 用紙：[^\n]+/u, '- 用紙：普通紙 → マットコート90kg（）'), text.replace(/- 用紙：[^\n]+/u, '- 用紙：普通紙 → コート紙（安い）'), text.replace(/- 用紙：[^\n]+/u, '- 用紙：コート紙 → マットコート90kg（安い）')]) assert.ok(codes(changed).includes('SPEC_DIFF_UNDECLARED'));
});
test('制約は業者・上限・締切の変更と期限切れで無効', () => {
  const constraint = { vendor: 'A社', cap: 100, deadline: '2026-12-15T10:00+09:00' }, now = new Date('2026-12-15T09:00+09:00');
  assert.equal(constraintStale(constraint, constraint, now), false);
  for (const changed of [{ vendor: 'B社' }, { cap: 200 }, { deadline: '2026-12-15T11:00+09:00' }]) assert.equal(constraintStale(constraint, { ...constraint, ...changed }, now), true);
  assert.equal(constraintStale(constraint, constraint, new Date('2026-12-15T10:01+09:00')), true);
  const ledger = alternative(); ledger.conditions.cap = 65000;
  assert.ok(codes(renderSpec(ledger)).includes('SPEC_STALE_SUBSTITUTE'));
});

const comparison = `【同条件比較】条件: A4 1000枚
| 業者 | 税込総額 | 着日 | 注文締切 |
|---|---|---|---|
| グラフィック | 10,480円 | 12/16午前 | 12/15 11:00 |
| WAVE | 11,000円 | 12/16午前 | 12/15 11:00 |
| スプリント | 12,000円 | 12/16午前 | 12/15 10:00 |
選定: グラフィック（最安）`;
test('比較の選定と注文の業者を照合する', () => {
  const ledger = alternative();
  assert.ok(codes(`印刷の承認をお願いします。\n${comparison}\n${renderSpec(ledger)}`).includes('SPEC_ROUTE_CHANGED'));
});
test('3様式を併用してすべて合格し、K-051機械チェックを監査できる', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spec-interim-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'kaizen-interim'));
  fs.writeFileSync(path.join(dir, 'kaizen-interim/K-051.md'), '- 事故: 51（52 の種類を含む）\n- カイゼン指示: sample\n- 発行: 2026-12-15 10:00\n- 期限: 2026-12-20\n- 対象: purchase-approval, vendor-switch, spec-change\n- 機械チェック: spec-table,spec-pending,spec-stale-substitute,spec-diff-undeclared,spec-origin,spec-fail-cost\n- 手作業チェック: 原文照合\n');
  const ledger = base(); ledger.conditions = { vendor: 'グラフィック', cap: 65000 };
  const sourceId = '20261215-1000-014-sample', sourceDir = path.join(dir, `order-${sourceId}`);
  fs.mkdirSync(sourceDir); fs.writeFileSync(path.join(sourceDir, 'DONE.txt'), 'done');
  fs.writeFileSync(path.join(sourceDir, 'summary.md'), 'https://www.amazon.co.jp/dp/B000000001\nhttps://item.rakuten.co.jp/example/paper/');
  const text = `購入と印刷を10,480円で承認してください。\n【判断元】${sourceId}\n【購入候補】条件: 1000枚
| 品目 | 採用（URL） | 単価 | 数量 | 購入可能数量（上限・在庫・販売単位） | 比較1 | 比較2 | 個数計算（仕様・計算・照合） | 代替ショップ |
|---|---|---|---|---|---|---|---|---|
| 台紙 | https://www.amazon.co.jp/dp/B000000001 | 10円 | 1000枚 | 在庫1000枚 | 11円 | 12円 | 指示1000枚 | https://item.rakuten.co.jp/example/paper/ |
${comparison}\n${renderSpec(ledger)}`;
  assert.equal(checkPurchaseCompare(text).ok, true);
  assert.deepEqual(codes(text), []);
  const judged = evaluateJudgment(text, { reports: dir, now: new Date('2026-12-16') });
  assert.deepEqual(judged.findings.filter(row => row.severity === 'reject'), []);
  assert.equal(judged.interim.find(row => row.id === 'K-051').passed, true);
  const bad = evaluateJudgment('A4カラー印刷を1000枚、10,000円で購入する推奨です。', { reports: dir, now: new Date('2026-12-16') });
  assert.ok(bad.interim.find(row => row.id === 'K-051').codes.includes('SPEC_TABLE_MISSING'));
  assert.ok(!bad.findings.some(row => row.code === 'INTERIM_UNKNOWN_CHECK'));
  fs.mkdirSync(path.join(dir, 'approval-chat-watch'));
  fs.writeFileSync(path.join(dir, 'approval-chat-watch/events.jsonl'), JSON.stringify({ at: '2026-12-16T00:00:00Z', type: 'order-spec-check', ok: false, interim: [{ id: 'K-051', passed: false }] }));
  const audit = auditInterim({ reports: dir, now: new Date('2026-12-16') });
  assert.equal(audit.metrics.find(row => row.id === 'K-051').redo, 1);
});
test('temaは購入の判断要求に注文仕様チェックを適用', () => {
  assert.ok(checkTema('A4カラー印刷を1000枚、10,480円で購入する承認をお願いします。').findings.some(row => row.code === 'SPEC_TABLE_MISSING'));
  assert.ok(!checkTema('印刷費10,480円を報告します。').findings.some(row => row.code.startsWith('SPEC_')));
});
test('承認待ちフィードには注文仕様の差し戻し行を出す', () => {
  const feed = renderFeed({ sample: { id: 'AW-SAMPLE', origin: 'hook', status: 'open', title: '台紙', fullText: fixture(73449), nextKim: '購入の承認', firstSeenAt: '2026-12-15T00:00:00Z', updatedAt: '2026-12-15T00:00:00Z' } });
  assert.match(feed, /様式差し戻し・注文仕様: SPEC_TABLE_MISSING/u);
});
test('台帳の経路変更は案件キーまたは原文参照で照合し、他案件は巻き込まない', t => {
  const reports = fs.mkdtempSync(path.join(os.tmpdir(), 'spec-route-')); t.after(() => fs.rmSync(reports, { recursive: true, force: true }));
  writeLedger(reports, alternative());
  assert.ok(checkOrderSpecInReports('sample はグラフィックに切り替えます', { reports }).findings.some(row => row.code === 'SPEC_ROUTE_CHANGED'));
  assert.deepEqual(checkOrderSpecInReports('他案件はグラフィックに切り替えます', { reports }).findings, []);
  assert.deepEqual(checkOrderSpecInReports('sample はグラフィックに切り替えない', { reports }).findings, []);
  const ledger = base(); ledger.conditions = { vendor: 'グラフィック', cap: 65000 }; writeLedger(reports, ledger);
  assert.ok(checkOrderSpecInReports('sample はグラフィックからスプリントに切り替えます', { reports }).findings.some(row => row.code === 'SPEC_ROUTE_CHANGED'));
});
