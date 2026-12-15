import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { parseRequest, buildEstimate, renderEstimate, DEFAULT_PRICE_TABLE } from './x0091-booth-estimate-demo.mjs';

const table = JSON.parse(await readFile(DEFAULT_PRICE_TABLE, 'utf8'));
const byLabel = (items) => Object.fromEntries(items.map((i) => [i.label, i]));
const typical = '2小間の壁面はターポリン18㎡、照明8個、グラフィックは壁一面でモニター55インチ1台、運搬は大阪、当日ディレクター1名3日';

test('1 典型依頼（小間数・壁面・照明・グラフィック）が全部価格表に載る', () => {
  const items = parseRequest(typical, table);
  const m = byLabel(items);
  assert.equal(m['設営/撤去スタッフ 3日分（2小間）'].unitPrice, 288900);
  assert.equal(m['全面ターポリン'].amount ?? m['全面ターポリン'].unitPrice * m['全面ターポリン'].qty, 126000);
  assert.equal(m['照明'].qty, 8);
  assert.equal(m['印刷物・出力物 作成（壁一面の場合）'].unitPrice, 240000);
  assert.equal(m['55インチモニター（会期中3日間）'].unitPrice, 30000);
  assert.equal(m['運搬（チャーター2回分）（大阪）'].unitPrice, 400000);
  assert.equal(m['当日ディレクター'].qty, 3);
  assert.equal(items.length, 8);
});

test('2 照明があると電気工事が自動計上される', () => {
  const m = byLabel(parseRequest('照明8個', table));
  const e = m[table.setup.electricalWork.label];
  assert.ok(e, '電気工事作業が入っている');
  assert.equal(e.auto, true);
  assert.match(e.note, /自動計上/);
});

test('3 電気工事なしは明示的に外せる・電気工事だけ書けば二重にならない', () => {
  const off = byLabel(parseRequest('照明8個 電気工事なし', table));
  assert.ok(!off[table.setup.electricalWork.label]);
  const explicit = parseRequest('照明8個 電気工事', table);
  assert.equal(explicit.filter((i) => i.label === table.setup.electricalWork.label).length, 1);
  assert.ok(!explicit.find((i) => i.label === table.setup.electricalWork.label).auto, '明示電気工事は自動計上扱いでない');
});

test('4 管理手数料20%・初回割引で15%へ・消費税10%が正しい（木工シートと同じ式）', () => {
  const est = buildEstimate(parseRequest(typical, table), table);
  const expectSubtotal = 288900 + 126000 + 8000 + 30000 + 240000 + 30000 + 400000 + 198000;
  assert.equal(est.subtotal, expectSubtotal);
  assert.equal(est.managementFee, Math.round(expectSubtotal * 0.2));
  const first = buildEstimate(parseRequest(typical, table), table, { firstTime: true });
  assert.equal(first.discount, -Math.round(expectSubtotal * 0.05));
  assert.equal(first.managementFee + first.discount, Math.round(expectSubtotal * 0.15));
  assert.equal(first.tax, Math.round(first.totalExTax * 0.1));
  assert.equal(first.total, first.totalExTax + first.tax);
  // 木工パターンタブの実値で検算: 3,850,000+833,000=4,683,000 → 管理手数料20%=936,600
  assert.equal(Math.round((3850000 + 833000) * table.managementFee.rate), 936600);
});

test('5 語彙に無い語は黙って無視せずエラーで落とす', () => {
  assert.throws(() => parseRequest('2小間 エスカレーター1基', table), /見積に反映できなかった語.*エスカレーター/);
  assert.throws(() => parseRequest('概算見積を希望します', table), /価格項目が1つも無い/);
});

test('6 0.5小間・11小間・木工一式のティア判定', () => {
  assert.equal(byLabel(parseRequest('0.5小間 照明1個', table))['設営/撤去スタッフ 3日分（0.5小間）'].unitPrice, 221400);
  assert.throws(() => parseRequest('11小間 照明1個', table), /11小間 の設営\/撤去ティアが無い/);
  assert.equal(byLabel(parseRequest('木工6x9', table))['ブース制作費一式（木工・概算）（6x9m）'].unitPrice, 3850000);
});

test('7 アシスタントディレクターをディレクターに誤計上しない', () => {
  const m = byLabel(parseRequest('アシスタントディレクター2名3日', table));
  assert.equal(m['当日アシスタントディレクター'].qty, 6);
  assert.equal(m['当日アシスタントディレクター'].unitPrice, 44000);
  assert.ok(!m['当日ディレクター']);
});

test('8 LED UP・骨組み・デザイン修正・カーペット', () => {
  const m = byLabel(parseRequest('LED UP 10㎡ LED骨組み2セット グラフィック3枚 デザイン修正2枚 パンチカーペット182を36㎡', table));
  assert.equal(m['LED UP 印刷物'].qty, 10);
  assert.equal(m['パネル用骨組み（LEDUP）'].qty, 2);
  assert.equal(m['印刷物・出力物 作成（1枚の場合）'].amount ?? 26000 * 3, 78000);
  assert.equal(m['デザイン修正費用（全体）'].qty, 2);
  assert.equal(m['パンチカーペット（幅182cm）'].unitPrice, 4125);
});

test('9 トラス高所作業で設営/撤去が1.5倍になる', () => {
  const m = byLabel(parseRequest('2小間 トラス 照明8個', table));
  const setup = m['設営/撤去スタッフ 3日分（2小間）'];
  assert.equal(setup.unitPrice, Math.round(288900 * 1.5));
  assert.match(setup.note, /1\.5倍/);
});

test('10 高所作業も同じ1.5倍', () => {
  const m = byLabel(parseRequest('2小間 高所作業 照明8個', table));
  const setup = m['設営/撤去スタッフ 3日分（2小間）'];
  assert.equal(setup.unitPrice, Math.round(288900 * 1.5));
});

test('11 トラス無しは通常価格のまま', () => {
  const m = byLabel(parseRequest('2小間 照明8個', table));
  assert.equal(m['設営/撤去スタッフ 3日分（2小間）'].unitPrice, 288900);
});

test('12 --json と表示文が揃う（商談でそのまま見せる短い見積）', () => {
  const est = buildEstimate(parseRequest(typical, table), table, { firstTime: true });
  const text = renderEstimate(est);
  assert.match(text, /税込合計 ¥[\d,]+/);
  assert.match(text, /初回限定割引（管理手数料15%へ）/);
  assert.match(text, /自動計上/);
  assert.match(text, /制作物価格表テンプレート/);
  // Node.js 22 のテストランナーに CLI の日本語 stdout を混ぜず、出力を直接検証する。
  const cli = fileURLToPath(new URL('./x0091-booth-estimate-demo.mjs', import.meta.url));
  const args = [cli, '--request', typical, '--first-time'];
  const options = { encoding: 'utf8' };
  assert.equal(execFileSync(process.execPath, args, options), text + '\n');
  const json = execFileSync(process.execPath, [...args, '--json'], options);
  const expectedJson = JSON.stringify({ request: typical, ...est });
  assert.deepEqual(JSON.parse(json), JSON.parse(expectedJson));
});
