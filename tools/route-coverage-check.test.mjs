import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { checkRouteCoverage, detectConstraintKinds, formatRouteCoverageFindings, isRouteCoverageTarget, loadRouteStrength, ROUTE_TABLE_TEMPLATE } from './lib/route-coverage-check.mjs';
import { checkPurchaseCompare } from './lib/purchase-compare-check.mjs';

const codes = result => result.findings.map(row => row.code);
const rejects = result => result.findings.filter(row => row.level === 'reject').map(row => row.code);

// T1: 2027-01-02 21:22 ふわの提示の再現（ヨドバシ・ビック・ジョーシンだけで4点・電子回路キットは在庫なしで置き換え）
const T1 = `明日1/3に大阪事務所へ届くギフト候補です。
①デジタル顕微鏡（ヨドバシ.com 4,980円・1/3着）
②ロボット工作キット（ビックカメラ.com 3,278円・1/3着）※電子回路キットは在庫なしのため置き換え
③トイドローン（ジョーシン 5,480円・1/3着）
④天体望遠鏡（ヨドバシ.com 9,800円・1/3着）`;

const ROUTE_TABLE_HEADER = `【経路表】最重要制約: 2027-01-03 着・大阪事務所（537-0001）／前提: 普段の経路=Amazon（運用ナレッジ）・Prime=未確認
| 経路 | 強さ（制約に対して） | 状態 | 結果 |
|---|---|---|---|`;

// T1 に【経路表】をつけても、必須経路（Amazon・楽天・店頭）が無ければ止まる
const T1_WITH_TABLE = `${T1}
④の天体望遠鏡がおすすめです。
${ROUTE_TABLE_HEADER}
| ヨドバシ.com | 翌日着○ | 見た | 顕微鏡1点 |
| ビックカメラ.com | 翌日着○ | 見た | ロボット工作キット1点 |
| ジョーシン | 翌日着○ | 見た | トイドローン1点 |`;

// T2: T1 に Amazon（見た）・楽天（委託・指示ID）・店頭（見た）を足す
const T2 = `${T1}
④の天体望遠鏡がおすすめです。
${ROUTE_TABLE_HEADER}
| ヨドバシ.com | 翌日着○ | 見た | 顕微鏡1点 |
| ビックカメラ.com | 翌日着○ | 見た | ロボット工作キット1点 |
| ジョーシン | 翌日着○ | 見た | トイドローン1点 |
| Amazon.co.jp（お急ぎ便・Prime） | 翌日着◎ | 見た | 顕微鏡3点・1/3 5:00〜13:00着 |
| 楽天市場（最強翌日配送） | 翌日着○ | 委託: 指示ID 20270102-2130-011-kaizen-gift | 返答待ち |
| 店頭（ビックカメラなんば・ヨドバシ梅田） | 当日受取◎ | 見た | 店頭在庫を電話で確認済み |`;

const T3 = `${T1}
④の天体望遠鏡がおすすめです。
${ROUTE_TABLE_HEADER}
| ヨドバシ.com | 翌日着○ | 見た | 顕微鏡1点 |
| ビックカメラ.com | 翌日着○ | 見た | ロボット工作キット1点 |
| ジョーシン | 翌日着○ | 見た | トイドローン1点 |
| Amazon.co.jp（お急ぎ便・Prime） | 翌日着◎ | 対象外: 既定で使わない | — |
| 楽天市場（最強翌日配送） | 翌日着○ | 委託: 指示ID 20270102-2130-011-kaizen-gift | 返答待ち |
| 店頭（ビックカメラなんば・ヨドバシ梅田） | 当日受取◎ | 見た | 店頭在庫を電話で確認済み |`;

const T4 = `${T1}
④の天体望遠鏡がおすすめです。
${ROUTE_TABLE_HEADER}
| ヨドバシ.com | 翌日着○ | 見た | 顕微鏡1点 |
| ビックカメラ.com | 翌日着○ | 見た | ロボット工作キット1点 |
| ジョーシン | 翌日着○ | 見た | トイドローン1点 |
| Amazon.co.jp（お急ぎ便・Prime） | 翌日着◎ | 対象外: 金さん「Amazonは使わないで」（01-02 21:20） | — |
| 楽天市場（最強翌日配送） | 翌日着○ | 委託: 指示ID 20270102-2130-011-kaizen-gift | 返答待ち |
| 店頭（ビックカメラなんば・ヨドバシ梅田） | 当日受取◎ | 見た | 店頭在庫を電話で確認済み |`;

const T5 = `${T1}
④の天体望遠鏡がおすすめです。
${ROUTE_TABLE_HEADER}
| ヨドバシ.com | 翌日着○ | 見た | 顕微鏡1点 |
| ビックカメラ.com | 翌日着○ | 見た | ロボット工作キット1点 |
| ジョーシン | 翌日着○ | 見た | トイドローン1点 |
| Amazon.co.jp（お急ぎ便・Prime） | 翌日着◎ | 503で開けない | — |
| 楽天市場（最強翌日配送） | 翌日着○ | 委託: 指示ID 20270102-2130-011-kaizen-gift | 返答待ち |
| 店頭（ビックカメラなんば・ヨドバシ梅田） | 当日受取◎ | 見た | 店頭在庫を電話で確認済み |`;

// T6: K-045 の再現（印刷・12/16午前 日光着・スプリント/プリントパック/ラクスルの3社）
const T6 = `チラシ注文の承認をお願いします。
【同条件比較】条件: A4・片面カラー・マットコート90kg・500枚×2・12/16午前 日光市着
| 業者 | 税込総額 | 着日 | 注文締切 |
|---|---|---|---|
| スプリント | 60,676円 | 12/16午前 | 12/15 10:00 |
| プリントパック | 61,200円 | 12/16午前 | 12/15 10:00 |
| ラクスル | 62,000円 | 12/16午前 | 12/15 11:00 |
選定: スプリント（3社のうち最安）
【経路表】最重要制約: 12/16 午前 日光着・A4チラシ500枚×2 ／前提: 印刷は5社候補
| 経路 | 強さ（制約に対して） | 状態 | 結果 |
|---|---|---|---|
| スプリント | 当日・翌日便○ | 見た | 60,676円・12/16午前 |
| プリントパック | 当日・翌日便◎ | 見た | 61,200円・12/16午前 |
| ラクスル | 当日・翌日便○ | 見た | 62,000円・12/16午前 |`;

// T7: K-046 の再現（KCT 9品目・サイコロ・スコップに別店なし・【経路表】無し）
const T7 = `KCTイベント用の購入候補です。
| 品目 | 採用（URL） | 単価 | 数量 | 購入可能数量（上限・在庫・販売単位） | 比較1 | 比較2 | 個数計算（仕様・計算・照合） | 代替ショップ |
|---|---|---|---|---|---|---|---|---|
| サイコロ | https://item.rakuten.co.jp/xxx/c/123 | 300円 | 10個 | 在庫あり | 320円 | 350円 | 10×1（指示どおり） | なし |
| スコップ | https://item.rakuten.co.jp/yyy/c/456 | 250円 | 10本 | 在庫あり | 260円 | 270円 | 10×1（指示どおり） | なし |`;

// T8: 購入と関係ない文（対象外）
const T8A = 'なっちゃんへ：1/3のイベント設営をお願いします。10時に店に来て、机を並べておいてください。';
const T8B = '1/5か1/6で打ち合わせの日程を調整してください。どちらでも参加できます。';
const T8C = '注文完了の報告です。注文番号 123-456789。顕微鏡は1/3着の予定です。';
const T8D = `## 事故の説明
> ふわが「明日1/3に大阪事務所へ届くギフト候補です。①デジタル顕微鏡（ヨドバシ.com 4,980円・1/3着）」と出した。`;

// T9: 「最安で」とだけ書いた購入候補
const T9 = `最安で買える購入候補です。
①デジタル顕微鏡（Amazon 4,980円）
②天体望遠鏡（楽天 9,800円）`;
const T9_WITH_TABLE = `${T9}
【経路表】最重要制約: 最安（予算上限なし）／前提: 普段の経路=Amazon・Prime=未確認
| 経路 | 強さ（制約に対して） | 状態 | 結果 |
|---|---|---|---|
| Amazon.co.jp | 最安◎ | 見た | 4,980円 |
| 楽天市場 | 最安○ | 見た | 9,800円 |`;

test('config/route-strength.json は3種類の制約と必須経路を持つ', () => {
  const strength = loadRouteStrength();
  assert.deepEqual(Object.keys(strength.kinds), ['next-day', 'cheapest', 'print-same-day']);
  const nextDay = strength.kinds['next-day'].routes.filter(route => route.required).map(route => route.id);
  assert.deepEqual(nextDay, ['amazon', 'rakuten', 'store-pickup']);
  const cheapest = strength.kinds.cheapest.routes.filter(route => route.required).map(route => route.id);
  assert.deepEqual(cheapest, ['kakaku', 'amazon', 'rakuten', 'yahoo']);
  const print = strength.kinds['print-same-day'].routes.filter(route => route.required).map(route => route.id);
  assert.deepEqual(print, ['graphic', 'wave', 'printpac', 'raksul', 'suprint']);
  for (const def of Object.values(strength.kinds)) for (const route of def.routes) {
    assert.ok(route.name && Array.isArray(route.aliases) && route.aliases.length, route.id);
    assert.ok(['◎', '○'].includes(route.strength), route.id);
    assert.ok(Array.isArray(route.reachableBy) && Array.isArray(route.unreachableBy), route.id);
    assert.ok(route.basis, route.id);
  }
});

test('T1 今回の提示の再現は【経路表】なしで差し戻す', () => {
  const result = checkRouteCoverage(T1);
  assert.equal(result.applies, true);
  assert.deepEqual(result.constraintKinds, ['next-day']);
  assert.deepEqual(codes(result), ['ROUTE_NO_TABLE']);
  assert.equal(result.ok, false);
});

test('T1 表をつけても必須経路が無ければ STRONG_MISSING と THIN で差し戻す', () => {
  const result = checkRouteCoverage(T1_WITH_TABLE);
  assert.equal(result.applies, true);
  assert.equal(result.ok, false);
  assert.ok(codes(result).includes('ROUTE_STRONG_MISSING'), JSON.stringify(result));
  assert.ok(codes(result).includes('ROUTE_THIN_NOT_WIDENED'), JSON.stringify(result));
  const strong = result.findings.find(row => row.code === 'ROUTE_STRONG_MISSING');
  assert.match(strong.message, /Amazon\.co\.jp（お急ぎ便・Prime）/);
  assert.match(strong.message, /楽天市場（最強翌日配送）/);
  assert.match(strong.message, /店頭受取（届け先の近く）/);
  assert.ok(!codes(result).includes('ROUTE_NO_TABLE'));
  assert.ok(!codes(result).includes('ROUTE_NO_CONSTRAINT'));
  assert.ok(!codes(result).includes('ROUTE_NO_PREMISE'));
});

test('T2 必須経路を埋めれば合格。楽天の返答待ちなら DELEGATED_PENDING の警告だけ', () => {
  const result = checkRouteCoverage(T2);
  assert.equal(result.applies, true);
  assert.deepEqual(result.constraintKinds, ['next-day']);
  assert.equal(result.ok, true);
  assert.deepEqual(rejects(result), []);
  assert.deepEqual(codes(result), ['ROUTE_DELEGATED_PENDING']);
});

test('T3 「対象外: 既定で使わない」は差し戻す', () => {
  const result = checkRouteCoverage(T3);
  assert.equal(result.ok, false);
  assert.ok(codes(result).includes('ROUTE_EXCLUDED_NO_QUOTE'), JSON.stringify(result));
  assert.ok(!codes(result).includes('ROUTE_STRONG_MISSING'));
  assert.ok(!codes(result).includes('ROUTE_THIN_NOT_WIDENED'));
  assert.match(result.findings.find(row => row.code === 'ROUTE_EXCLUDED_NO_QUOTE').message, /Amazon\.co\.jp/);
});

test('T4 「対象外: 金さんの原文の引用＋日時」は合格', () => {
  const result = checkRouteCoverage(T4);
  assert.equal(result.ok, true);
  assert.deepEqual(rejects(result), []);
  assert.deepEqual(codes(result), ['ROUTE_DELEGATED_PENDING']);
});

test('T5 「503で開けない」に委託の指示IDが無ければ差し戻す', () => {
  const result = checkRouteCoverage(T5);
  assert.equal(result.ok, false);
  assert.ok(codes(result).includes('ROUTE_UNREACHABLE_NOT_DELEGATED'), JSON.stringify(result));
  assert.ok(!codes(result).includes('ROUTE_EXCLUDED_NO_QUOTE'));
  assert.ok(!codes(result).includes('ROUTE_STRONG_MISSING'));
  assert.match(result.findings.find(row => row.code === 'ROUTE_UNREACHABLE_NOT_DELEGATED').message, /Amazon\.co\.jp/);
});

test('T6 K-045 の再現は purchase-compare に合格のまま、print-same-day の必須5社で止まる', () => {
  const compare = checkPurchaseCompare(T6);
  assert.equal(compare.applies, true);
  assert.equal(compare.ok, true, JSON.stringify(compare));
  const result = checkRouteCoverage(T6);
  assert.equal(result.applies, true);
  assert.deepEqual(result.constraintKinds, ['print-same-day']);
  assert.equal(result.ok, false);
  assert.ok(codes(result).includes('ROUTE_STRONG_MISSING'), JSON.stringify(result));
  assert.match(result.findings.find(row => row.code === 'ROUTE_STRONG_MISSING').message, /グラフィック/);
  assert.match(result.findings.find(row => row.code === 'ROUTE_STRONG_MISSING').message, /WAVE/);
  assert.ok(!codes(result).includes('ROUTE_THIN_NOT_WIDENED'));
});

test('T7 K-046 の再現は【経路表】なしで差し戻す', () => {
  const result = checkRouteCoverage(T7);
  assert.equal(result.applies, true);
  assert.deepEqual(codes(result), ['ROUTE_NO_TABLE']);
  assert.equal(result.ok, false);
});

test('T8 購入と関係ない文は対象外', () => {
  for (const [name, text] of [['社員あての設営依頼', T8A], ['日程調整', T8B], ['注文番号つきの完了報告', T8C], ['事故の説明の見出し下の引用', T8D]]) {
    const result = checkRouteCoverage(text);
    assert.equal(result.applies, false, name);
    assert.equal(result.ok, true, name);
    assert.deepEqual(result.findings, [], name);
    assert.equal(isRouteCoverageTarget(text), false, name);
  }
});

test('T9 「最安で」は cheapest の必須（価格.com・Amazon・楽天・Yahoo）を要求する', () => {
  const plain = checkRouteCoverage(T9);
  assert.equal(plain.applies, true);
  assert.deepEqual(plain.constraintKinds, ['cheapest']);
  assert.deepEqual(codes(plain), ['ROUTE_NO_TABLE']);
  assert.equal(plain.ok, false);

  const withTable = checkRouteCoverage(T9_WITH_TABLE);
  assert.equal(withTable.applies, true);
  assert.deepEqual(withTable.constraintKinds, ['cheapest']);
  assert.equal(withTable.ok, false);
  assert.ok(codes(withTable).includes('ROUTE_STRONG_MISSING'), JSON.stringify(withTable));
  const strong = withTable.findings.find(row => row.code === 'ROUTE_STRONG_MISSING');
  assert.match(strong.message, /価格\.com（価格比較サイト）/);
  assert.match(strong.message, /Yahoo!ショッピング/);
  assert.ok(!strong.message.includes('店頭'), JSON.stringify(strong));
});

test('【経路表】の見出しに最重要制約が無ければ差し戻し、前提が無ければ警告', () => {
  const text = `${T1}
【経路表】
| 経路 | 強さ（制約に対して） | 状態 | 結果 |
|---|---|---|---|
| Amazon.co.jp（お急ぎ便・Prime） | 翌日着◎ | 見た | 顕微鏡3点・1/3 5:00〜13:00着 |
| 楽天市場（最強翌日配送） | 翌日着○ | 委託: 指示ID 20270102-2130-011-kaizen-gift | 返答待ち |
| 店頭（ビックカメラなんば・ヨドバシ梅田） | 当日受取◎ | 見た | 店頭在庫を電話で確認済み |`;
  const result = checkRouteCoverage(text);
  assert.equal(result.applies, true);
  assert.equal(result.ok, false);
  assert.ok(codes(result).includes('ROUTE_NO_CONSTRAINT'), JSON.stringify(result));
  assert.ok(codes(result).includes('ROUTE_NO_PREMISE'), JSON.stringify(result));
  assert.ok(!codes(result).includes('ROUTE_STRONG_MISSING'));
  const noPremise = result.findings.find(row => row.code === 'ROUTE_NO_PREMISE');
  assert.equal(noPremise.level, 'warn');
});

test('種類を判定できなければ next-day と cheapest の両方を求める', () => {
  const kinds = detectConstraintKinds('在庫の確認をお願いします。');
  assert.deepEqual(kinds, ['next-day', 'cheapest']);
});

test('ROUTE_TABLE_TEMPLATE は必須経路・開ける席・委託の書き方つきの表を出す', () => {
  const template = ROUTE_TABLE_TEMPLATE('next-day', '537-0001');
  assert.match(template, /【経路表】最重要制約: /);
  assert.match(template, /前提: /);
  assert.match(template, /届け先 537-0001/);
  assert.match(template, /\| Amazon\.co\.jp（お急ぎ便・Prime）（※必須） \| 翌日着◎ \|  \|  \|/);
  assert.match(template, /状態は3つだけ: 見た（結果を書く）／委託: 指示ID/);
  assert.match(template, /対象外: 金さん「原文の引用」（日時）/);
  assert.match(template, /Claude Code＝.*（LA-013）/);
  assert.match(template, /ふわからは開けない（LA-014）/);
  const cheapest = ROUTE_TABLE_TEMPLATE('cheapest');
  assert.match(cheapest, /価格\.com（価格比較サイト）（※必須）/);
  const print = ROUTE_TABLE_TEMPLATE('print-same-day');
  assert.ok([...print.matchAll(/^\| (.+?) \|/gm)].length >= 5);
  assert.equal(ROUTE_TABLE_TEMPLATE('unknown-kind'), null);
});

test('formatRouteCoverageFindings はコード・レベル・直し方つきで整形する', () => {
  const formatted = formatRouteCoverageFindings([
    { code: 'ROUTE_NO_TABLE', level: 'reject', message: '購入・手配の候補には【経路表】を付ける' },
    { code: 'ROUTE_DELEGATED_PENDING', level: 'warn', message: '返答が無いまま推奨を出している' },
  ]);
  assert.match(formatted, /経路網羅チェック: 差し戻し・警告/);
  assert.match(formatted, /- ROUTE_NO_TABLE \[reject\]: 購入・手配の候補には【経路表】を付ける/);
  assert.match(formatted, /直し方: node tools\/route-coverage\.mjs --template/);
  assert.match(formatted, /- ROUTE_DELEGATED_PENDING \[warn\]: 返答が無いまま推奨を出している/);
});

test('CLI: --check は reject で exit 2、対象外は exit 0', () => {
  const reject = spawnSync(process.execPath, ['tools/route-coverage.mjs', '--check', '--text', T1], { encoding: 'utf8' });
  assert.equal(reject.status, 2);
  assert.match(reject.stdout, /経路網羅チェック: 差し戻し・警告/);
  assert.match(reject.stdout, /ROUTE_NO_TABLE/);
  const pass = spawnSync(process.execPath, ['tools/route-coverage.mjs', '--check', '--text', T4], { encoding: 'utf8' });
  assert.equal(pass.status, 0);
  assert.match(pass.stdout, /経路網羅チェック: 差し戻し・警告/);
  assert.match(pass.stdout, /ROUTE_DELEGATED_PENDING \[warn\]/);
  const outside = spawnSync(process.execPath, ['tools/route-coverage.mjs', '--check', '--text', T8A], { encoding: 'utf8' });
  assert.equal(outside.status, 0);
  assert.match(outside.stdout, /経路網羅チェック: 対象外/);
  const json = spawnSync(process.execPath, ['tools/route-coverage.mjs', '--check', '--json', '--text', T1], { encoding: 'utf8' });
  assert.equal(json.status, 2);
  assert.deepEqual(JSON.parse(json.stdout).findings.map(row => row.code), ['ROUTE_NO_TABLE']);
});

test('CLI: --template は種類つきで表を出す。未知の種類は exit 2', () => {
  const template = spawnSync(process.execPath, ['tools/route-coverage.mjs', '--template', '--constraint', 'next-day', '--to', '537-0001'], { encoding: 'utf8' });
  assert.equal(template.status, 0);
  assert.match(template.stdout, /【経路表】最重要制約: /);
  assert.match(template.stdout, /届け先 537-0001/);
  const bad = spawnSync(process.execPath, ['tools/route-coverage.mjs', '--template', '--constraint', 'unknown-kind'], { encoding: 'utf8' });
  assert.equal(bad.status, 2);
});
