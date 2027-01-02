#!/usr/bin/env node
// orderファイル(order-<PC>.md)への追記専用ツール。
// 読む → 末尾に追記 → 読み戻して「新しい指示IDがある」「既存の指示IDが全数残っている」を検証する。
// 欠けていたら非0終了(2026-12-09 018の未実行2件が全体差し替えで消失した再発防止)。
// 使い方: node tools/order-append.mjs --file <order-PC.md> --body-file <新指示.md>
//   新指示は「指示ID: <ID>」を含むこと。--- 区切りで末尾に足す。
import fs from 'node:fs';
import { normalizeToStandardBlocks, readOrders, findUnreadable } from './lib/order-parse.mjs';
import { isEntry } from './is-entry.mjs';
import { checkEffortMax } from './lib/effort-utils.mjs';

const ID_RE = /指示ID\s*[:：]\s*([A-Za-z0-9._-]+)/g;

export function extractIds(text) {
  return [...text.matchAll(ID_RE)].map((m) => m[1]);
}

// 旧式のID行と見出しだけの指示の両方を重複検査する。
export function knownIds(text) {
  return [...new Set([...extractIds(text), ...readOrders(text).map(o => o.id)])];
}

export function verifyAppend(before, after, newId) {
  const problems = [];
  const fields = new Set(extractIds(after));
  const orders = readOrders(after);
  const afterIds = new Set(orders.map(o => o.id));
  if (!fields.has(newId) || !orders.some(o => o.id === newId && o.legacyReadable)) {
    problems.push(`新しい指示ID ${newId} が読み戻しに無い`);
  }
  const lost = [...new Set([
    ...extractIds(before).filter(id => !fields.has(id)),
    ...readOrders(before).map(o => o.id).filter(id => !afterIds.has(id)),
  ])];
  if (lost.length) problems.push(`既存の指示IDが欠落: ${lost.join(', ')}`);
  return problems;
}

export function buildAppended(before, block) {
  const newline = before && !before.endsWith('\n') ? '\n' : '';
  const sep = before && !/^---[ \t]*(?:\r?\n|$)/.test(block) ? newline + '---\n' : newline;
  return before + sep + block.replace(/\s+$/, '') + '\n';
}

export function prepareOrder(block) {
  const normalized = normalizeToStandardBlocks(block);
  const orders = readOrders(normalized);
  const ids = extractIds(normalized);
  if (!orders.length || !ids.length) throw new Error('指示ID: 行が必要');
  if (orders.length !== 1 || ids.length !== 1 || orders[0].id !== ids[0]
      || !orders[0].legacyReadable || findUnreadable(normalized).length) {
    throw new Error('新指示には旧式でも読める一致した「指示ID:」がちょうど1つ必要');
  }
  return { block: normalized, orderId: ids[0] };
}

export function appendOrder(file, block, { effortCheckOff } = {}) {
  const prepared = prepareOrder(block);
  block = prepared.block;
  const { orderId } = prepared;
  const effort = checkEffortMax(block);
  if (!effort.ok && !effortCheckOff) throw new Error(`effort 未指定: ${effort.reason}`);
  if (!effort.ok && effortCheckOff) {
    if (effortCheckOff.length < 10) throw new Error(`effort-check-off の理由は10文字以上必要(現在 ${effortCheckOff.length}文字)`);
    console.error(`INFO: effort 検査を上書き: ${effortCheckOff}（見つけた語: ${effort.words.join(', ')}）`);
  }
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (knownIds(before).includes(orderId)) throw new Error(`指示ID ${orderId} は既に存在する`);
  fs.writeFileSync(file, buildAppended(before, block));
  const after = fs.readFileSync(file, 'utf8');
  return { newId: orderId, problems: verifyAppend(before, after, orderId) };
}

if (isEntry(import.meta.url)) {
  const args = process.argv.slice(2);
  const get = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
  const file = get('--file'); const bodyFile = get('--body-file');
  if (!file || !bodyFile) {
    console.error('usage: node tools/order-append.mjs --file <order-PC.md> --body-file <新指示.md>');
    process.exit(64);
  }
  try {
    const effortCheckOff = get('--effort-check-off');
    const { newId, problems } = appendOrder(file, fs.readFileSync(bodyFile, 'utf8'), { effortCheckOff });
    if (problems.length) { console.error('NG: ' + problems.join(' / ')); process.exit(2); }
    console.log(`OK: ${newId} を追記し、読み戻しで既存IDの全数残存を確認`);
  } catch (e) { console.error('NG: ' + e.message); process.exit(1); }
}
