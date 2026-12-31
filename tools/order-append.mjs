#!/usr/bin/env node
// orderファイル(order-<PC>.md)への追記専用ツール。
// 読む → 末尾に追記 → 読み戻して「新しい指示IDがある」「既存の指示IDが全数残っている」を検証する。
// 欠けていたら非0終了(2026-12-09 018の未実行2件が全体差し替えで消失した再発防止)。
// 使い方: node tools/order-append.mjs --file <order-PC.md> --body-file <新指示.md>
//   新指示は「指示ID: <ID>」を含むこと。--- 区切りで末尾に足す。
import fs from 'node:fs';
import { isEntry } from './is-entry.mjs';
import { checkEffortMax } from './lib/effort-utils.mjs';

const ID_RE = /指示ID\s*[:：]\s*([A-Za-z0-9._-]+)/g;

export function extractIds(text) {
  return [...text.matchAll(ID_RE)].map((m) => m[1]);
}

// 追記前後の本文を突き合わせる。問題があれば文字列の配列で返す(空なら合格)。
export function verifyAppend(before, after, newId) {
  const problems = [];
  const afterIds = new Set(extractIds(after));
  if (!afterIds.has(newId)) problems.push(`新しい指示ID ${newId} が読み戻しに無い`);
  const lost = [...new Set(extractIds(before))].filter((id) => !afterIds.has(id));
  if (lost.length) problems.push(`既存の指示IDが欠落: ${lost.join(', ')}`);
  return problems;
}

export function buildAppended(before, block) {
  const sep = before.length === 0 ? '' : (before.endsWith('\n') ? '' : '\n') + '---\n';
  return before + sep + block.replace(/\s+$/, '') + '\n';
}

export function appendOrder(file, block, { effortCheckOff } = {}) {
  const ids = [...block.matchAll(/^[ \t]*指示ID[ \t]*[:：][ \t]*([A-Za-z0-9._-]+)[ \t]*\r?$/gm)].map(match => match[1]);
  if (!ids.length) throw new Error('指示ID: 行が必要');
  if (ids.length !== 1) throw new Error(`新指示には「指示ID:」がちょうど1つ必要(検出 ${ids.length})`);
  const effort = checkEffortMax(block);
  if (!effort.ok && !effortCheckOff) throw new Error(`effort 未指定: ${effort.reason}`);
  if (!effort.ok && effortCheckOff) {
    if (effortCheckOff.length < 10) throw new Error(`effort-check-off の理由は10文字以上必要(現在 ${effortCheckOff.length}文字)`);
    console.error(`INFO: effort 検査を上書き: ${effortCheckOff}（見つけた語: ${effort.words.join(', ')}）`);
  }
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (extractIds(before).includes(ids[0])) throw new Error(`指示ID ${ids[0]} は既に存在する`);
  fs.writeFileSync(file, buildAppended(before, block));
  const after = fs.readFileSync(file, 'utf8');
  return { newId: ids[0], problems: verifyAppend(before, after, ids[0]) };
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
