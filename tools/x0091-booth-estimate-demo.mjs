#!/usr/bin/env node
// X-0091 価格表から見積が出る短いデモ — 典型依頼文（小間数・壁面・照明・グラフィック）を
// 既存のブース部材・施工価格表（config/x0091-booth-price-table.json / Drive「制作物価格表テンプレート」
// 2026-12-13 実読み）に通して、依頼→見積の流れだけを一瞬で見せるツール。
// LLMは使わない。数量×単価の決定論的計算のみ（PRODUCER AGENT型。AIに数字を考えさせない）。
// 見積の困りごと（漏れ・暗黙の追加・無視された条件）対策として、
//  ① 語彙に無い単語が依頼文に残ったら落としてエラー（黙って無視しない）
//  ② 照明・LED UPがあるのに電気工事が無い場合は自動計上（見積に入れ忘れを機械が防ぐ）
// 前提: 依頼文は半角数字。単価の正本は Drive のシート（このJSONは 2026-12-13 時点の抽出）。
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_PRICE_TABLE = path.join(root, 'config/x0091-booth-price-table.json');

const AREA = '(?:㎡|m²|m2)';
const NUM = '(\\d+(?:\\.\\d+)?)';
// 「照明は8個」「運搬を大阪」のような助詞を項目語と数量の間に許す
const PARTICLE = '\\s*[はをのにでがと]?\\s*';
const kw = (word) => `${word}${PARTICLE}`;

// 依頼文のうちは価格項目に対応しない「つなぎ」の語。これだけ残っていてもエラーにしない。
const FILLER = new Set(['', 'と', 'の', 'に', 'を', 'は', 'が', 'で', 'も', 'や', '等', '程度', 'くらい', '概算',
  '見積', '見積書', '見積もり', 'お見積', '価格表', 'から', '作成', '依頼', '下さい', 'ください', 'お願い',
  'します', 'したい', 'いたします', 'いただきたい', '希望', '予定', 'です', 'ます', 'また', 'あと', 'ほか',
  'その他', 'ブース', '展示会', '出展', 'Reブース', 'レンタル', '部材', '施工', '典型', '条件', '以下', '通り',
  '内訳', '小間数', '壁面', 'グラフィック', '当日', '対応', '目安']);

function flatten(spec, note, auto = false) {
  return { label: spec.label, unit: spec.unit || '式', unitPrice: spec.unitPrice, qty: 1, note, auto };
}

/**
 * 依頼文を価格表項目へ変換する。変換できなかった語が残れば Error（語彙外を黙って無視しない）。
 * @param {string} request 典型依頼文（半角数字・項目語彙は本文のルール一覧参照）
 * @param {object} table config/x0091-booth-price-table.json の内容
 */
export function parseRequest(request, table) {
  let text = String(request ?? '');
  const items = [];
  const take = (re) => {
    const m = re.exec(text);
    if (!m) return null;
    text = text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length);
    return m;
  };
  const flat = (spec, note) => items.push(flatten(spec, note));
  const qtyItem = (spec, qty, unit, note) => {
    if (!(qty > 0)) throw new Error(`数量が0以下の項目: ${spec.label}`);
    items.push({ label: spec.label, unit, unitPrice: spec.unitPrice, qty, note });
  };

  // --- 小間数（設営/撤去スタッフのティア択一） ---
  const komama = take(new RegExp(`小間数?${NUM}小間`)) || take(new RegExp(`${NUM}小間`)) || take(new RegExp(`小間数${NUM}`));
  const isTruss = /トラス/.test(text) || /高所作業/.test(text);
  if (komama) {
    const k = komama[1];
    let tier = table.setup.setupTeardown.tiersByKomakan[k];
    if (tier == null) throw new Error(`価格表に ${k}小間 の設営/撤去ティアが無い（0.5〜10小間のみ）`);
    const trussNote = isTruss ? '（トラス高所作業のため1.5倍）' : '';
    if (isTruss) tier = Math.round(tier * 1.5);
    items.push({ label: `${table.setup.setupTeardown.label}（${k}小間）`, unit: '式', unitPrice: tier, qty: 1, note: table.setup.setupTeardown.note + trussNote });
  }
  // トラス/高所作業の語は消費して語彙外エラーを防ぐ
  if (isTruss) text = text.replace(/トラス|高所作業/g, ' ');
  // --- 木工ブース一式（概算） ---
  const moku = take(/木工(\d+x\d+)/);
  if (moku) {
    const price = table.boothLumpSum.bySize[moku[1]];
    if (price == null) throw new Error(`木工一式の価格が無い: ${moku[1]}（2x2/2x4/3x3/4x4/6x3/6x4/6x6/6x9）`);
    items.push({ label: `${table.boothLumpSum.label}（${moku[1]}m）`, unit: '式', unitPrice: price, qty: 1, note: table.boothLumpSum.note });
  }
  // --- 壁面・グラフィック ---
  if (take(/グラフィック壁一面|壁一面/)) flat(table.graphics.wallFull, table.graphics.wallFull.note);
  const gPieces = take(new RegExp(`グラフィック\\s*${NUM}\\s*枚`));
  if (gPieces) qtyItem({ label: table.graphics.perPiece.label, unit: '枚', unitPrice: table.graphics.perPiece.unitPrice }, Number(gPieces[1]), '枚', table.graphics.perPiece.note);
  const tarporin = take(new RegExp(`${kw('全面?ターポリン')}${NUM}\\s*${AREA}`)) || take(new RegExp(`${kw('ターポリン')}${NUM}\\s*${AREA}`));
  if (tarporin) qtyItem({ label: table.graphics.tarporin.label, unit: '㎡', unitPrice: table.graphics.tarporin.unitPrice }, Number(tarporin[1]), '㎡');
  const tromat = take(new RegExp(`${kw('防炎トロマット')}${NUM}\\s*${AREA}`)) || take(new RegExp(`${kw('トロマット')}${NUM}\\s*${AREA}`));
  if (tromat) qtyItem({ label: table.graphics.tromat.label, unit: '㎡', unitPrice: table.graphics.tromat.unitPrice }, Number(tromat[1]), '㎡');
  const styrene = take(new RegExp(`${kw('スチレンボード')}${NUM}\\s*${AREA}`)) || take(new RegExp(`${kw('スチレン')}${NUM}\\s*${AREA}`));
  if (styrene) qtyItem({ label: table.graphics.styrene.label, unit: '㎡', unitPrice: table.graphics.styrene.unitPrice }, Number(styrene[1]), '㎡');
  if (take(/チャンネルサイン/)) flat(table.graphics.channelSign);
  const ledArea = take(new RegExp(`LED\\s*UP?${PARTICLE}${NUM}\\s*${AREA}`)) || take(new RegExp(`LED${PARTICLE}${NUM}\\s*${AREA}`));
  if (ledArea) qtyItem({ label: table.graphics.ledPrint.label, unit: '㎡', unitPrice: table.graphics.ledPrint.unitPrice }, Number(ledArea[1]), '㎡');
  const ledFrame = take(new RegExp(`LED\\s*骨組み${PARTICLE}${NUM}\\s*セット`));
  if (ledFrame) qtyItem({ label: table.graphics.ledFrame.label, unit: 'セット', unitPrice: table.graphics.ledFrame.unitPrice }, Number(ledFrame[1]), 'セット', table.graphics.ledFrame.note);
  const ledLabor = take(new RegExp(`LED\\s*設営${PARTICLE}${NUM}\\s*日`));
  if (ledLabor) qtyItem({ label: table.graphics.ledInstallLabor.label, unit: '日', unitPrice: table.graphics.ledInstallLabor.unitPrice }, Number(ledLabor[1]), '日', table.graphics.ledInstallLabor.note);
  // --- 照明・電気 ---
  const lighting = take(new RegExp(`${kw('照明')}${NUM}\\s*個`));
  if (lighting) qtyItem({ label: table.setup.lighting.label, unit: '個', unitPrice: table.setup.lighting.unitPrice }, Number(lighting[1]), '個', table.setup.lighting.note);
  const noElectrical = take(/電気工事なし/);
  const explicitElectrical = take(/電気工事/);
  const needsWiring = (lighting && Number(lighting[1]) > 0) || ledArea || ledFrame;
  if (explicitElectrical) flat(table.setup.electricalWork);
  else if (needsWiring && !noElectrical) items.push(flatten(table.setup.electricalWork, '照明・LED UPのため自動計上', true));
  // --- 床 ---
  const floorPanel = take(new RegExp(`${kw('床パネル')}${NUM}\\s*${AREA}`));
  if (floorPanel) qtyItem({ label: table.setup.floorPanel.label, unit: '㎡', unitPrice: table.setup.floorPanel.unitPrice }, Number(floorPanel[1]), '㎡');
  const carpet91 = take(new RegExp(`${kw('パンチカーペット91')}\\D{0,4}${NUM}\\s*${AREA}`));
  if (carpet91) qtyItem({ label: table.setup.carpet91.label, unit: '㎡', unitPrice: table.setup.carpet91.unitPrice }, Number(carpet91[1]), '㎡');
  const carpet182 = take(new RegExp(`${kw('パンチカーペット182')}\\D{0,4}${NUM}\\s*${AREA}`));
  if (carpet182) qtyItem({ label: table.setup.carpet182.label, unit: '㎡', unitPrice: table.setup.carpet182.unitPrice }, Number(carpet182[1]), '㎡');
  // --- 企画・パース ---
  if (take(/企画運営パース含む/)) flat(table.planning.withPers);
  if (take(/企画運営パースなし/)) flat(table.planning.withoutPers);
  if (take(/パース図面デザイナー/)) flat(table.planning.persDesigner);
  if (take(/パース図面AI/)) flat(table.planning.persAi);
  // --- 当日スタッフ（名×日。アシスタントディレクターを先に判定） ---
  const staffOf = (word, spec) => {
    const m = take(new RegExp(`${kw(word)}${NUM}\\s*名\\s*${NUM}\\s*日`));
    if (m) qtyItem({ label: spec.label, unit: '名日', unitPrice: spec.unitPrice }, Number(m[1]) * Number(m[2]), '名日');
  };
  staffOf('アシスタントディレクター', table.staff.assistantDirector);
  staffOf('ディレクター', table.staff.director);
  staffOf('コンパニオン', table.staff.companion);
  staffOf('声掛けスタッフ', table.staff.caller);
  // --- 備品・モニター ---
  const mon42 = take(new RegExp(`${kw('モニター42')}インチ?\\s*${NUM}\\s*台`));
  if (mon42) qtyItem({ label: table.equipment.monitor42.label, unit: '台', unitPrice: table.equipment.monitor42.unitPrice }, Number(mon42[1]), '台');
  const mon55 = take(new RegExp(`${kw('モニター55')}インチ?\\s*${NUM}\\s*台`));
  if (mon55) qtyItem({ label: table.equipment.monitor55.label, unit: '台', unitPrice: table.equipment.monitor55.unitPrice }, Number(mon55[1]), '台');
  const meeting = take(new RegExp(`商談セット${PARTICLE}${NUM}`));
  if (meeting) qtyItem({ label: table.equipment.meetingSet.label, unit: 'セット', unitPrice: table.equipment.meetingSet.unitPrice }, Number(meeting[1]), 'セット');
  const wifi = take(new RegExp(`Wi-?Fi${PARTICLE}${NUM}\\s*台`));
  if (wifi) qtyItem({ label: table.equipment.wifi.label, unit: '台', unitPrice: table.equipment.wifi.unitPrice }, Number(wifi[1]), '台');
  const logoBox = take(new RegExp(`${kw('ロゴボックス')}${NUM}\\s*台`));
  if (logoBox) qtyItem({ label: table.equipment.logoBox.label, unit: '台', unitPrice: table.equipment.logoBox.unitPrice }, Number(logoBox[1]), '台');
  // --- デザイン修正 ---
  const fixPartial = take(new RegExp(`デザイン修正一部\\s*${NUM}\\s*枚`));
  if (fixPartial) qtyItem({ label: table.graphics.designFixPartial.label, unit: '枚', unitPrice: table.graphics.designFixPartial.unitPrice }, Number(fixPartial[1]), '枚');
  const fixFull = take(new RegExp(`デザイン修正\\s*${NUM}\\s*枚`));
  if (fixFull) qtyItem({ label: table.graphics.designFixFull.label, unit: '枚', unitPrice: table.graphics.designFixFull.unitPrice }, Number(fixFull[1]), '枚');
  // --- 運搬（地域択一） ---
  const region = take(new RegExp(`運搬${PARTICLE}(東京|名古屋|大阪|広島|福岡)`));
  if (region) items.push({ label: `${table.transport.label}（${region[1]}）`, unit: '式', unitPrice: table.transport.byRegion[region[1]], qty: 1 });

  // --- 語彙外チェック: つなぎの語を取り除いた残りがあれば「見積に反映できない語」として落とす ---
  const fillerRe = new RegExp([...FILLER].filter((w) => w).sort((a, b) => b.length - a.length).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
  const leftovers = text.replace(fillerRe, ' ').split(/[\s・、。,.（）()「」/]+/).map((w) => w.trim()).filter(Boolean);
  if (leftovers.length) throw new Error(`見積に反映できなかった語（価格表に対応なし）: ${leftovers.join(' / ')}`);
  if (!items.length) throw new Error('依頼文に価格項目が1つも無い');
  return items;
}

/** 明細→小計→管理手数料20%（初回は15%へ割引）→税。すべて整数円。 */
export function buildEstimate(items, table, { firstTime = false } = {}) {
  const lines = items.map((item) => ({ ...item, amount: Math.round(item.unitPrice * item.qty) }));
  const subtotal = lines.reduce((sum, line) => sum + line.amount, 0);
  const managementFee = Math.round(subtotal * table.managementFee.rate);
  const discount = firstTime ? Math.round(subtotal * (table.managementFee.firstTimeDiscount.discountedRate - table.managementFee.rate)) : 0;
  const totalExTax = subtotal + managementFee + discount;
  const tax = Math.round(totalExTax * table.tax.rate);
  const notes = [
    table.source ? `単価正本: Drive「${table.source.spreadsheetName}」タブ ${table.source.tabs.join('・')}（${table.source.observedAt} 実読み）` : null,
    firstTime ? table.managementFee.firstTimeDiscount.label : null,
  ].filter(Boolean);
  return { lines, subtotal, managementFee, discount, totalExTax, tax, total: totalExTax + tax, firstTime, notes };
}

const yen = (n) => `¥${n.toLocaleString('ja-JP')}`;

/** 商談でそのまま見せる「短い見積」。説明は省き、明細と合計だけ。 */
export function renderEstimate(estimate) {
  const rows = estimate.lines.map((line, i) => {
    const auto = line.auto ? '（自動計上）' : '';
    return `${String(i + 1).padStart(2)}. ${line.label}${auto}  ${line.qty} ${line.unit} × ${yen(line.unitPrice)}  = ${yen(line.amount)}${line.note ? `  ※${line.note}` : ''}`;
  });
  return [
    '御見積（デモ・価格表から自動作成）',
    '--------------------------------------------------',
    ...rows,
    '--------------------------------------------------',
    `小計（税抜） ${yen(estimate.subtotal)}`,
    `管理手数料（20%） ${yen(estimate.managementFee)}`,
    estimate.discount ? `初回限定割引（管理手数料15%へ） ${yen(estimate.discount)}` : null,
    `税抜合計 ${yen(estimate.totalExTax)}`,
    `消費税（10%） ${yen(estimate.tax)}`,
    '==========================================',
    `税込合計 ${yen(estimate.total)}`,
    ...estimate.notes.map((n) => `※${n}`),
  ].filter((l) => l !== null).join('\n');
}

export async function run(args = process.argv.slice(2)) {
  const value = (f) => { const i = args.indexOf(f); return i < 0 ? undefined : args[i + 1]; };
  const request = value('--request');
  const tablePath = value('--price-table') || DEFAULT_PRICE_TABLE;
  const firstTime = args.includes('--first-time');
  const json = args.includes('--json');
  if (!request) throw new Error('使い方: node tools/x0091-booth-estimate-demo.mjs --request "2小間 照明8個 グラフィック壁一面 ..." [--first-time] [--json] [--price-table <path>]');
  const table = JSON.parse(await readFile(tablePath, 'utf8'));
  const items = parseRequest(request, table);
  const estimate = buildEstimate(items, table, { firstTime });
  const result = { request, ...estimate };
  if (json) console.log(JSON.stringify(result, null, 2));
  else console.log(renderEstimate(estimate));
  return result;
}

if (isEntry(import.meta.url)) run().catch((e) => { console.error(e.message); process.exit(1); });
