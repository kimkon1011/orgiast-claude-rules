#!/usr/bin/env node
// 実行準備カード CLI: detect / init / check
//   detect --text-file <f>                          文から取り消せない期限つきの実行を検出
//   init --title <t> --kind <k> --cutoff <ISO>      6項目 todo のカードを作り、約束台帳の1行を標準出力
//        --out <card.json> [--now <ISO>]
//   check --card <card.json> [--now <ISO>]          判定（不足があれば exit 2）
import fs from 'node:fs';
import path from 'node:path';
import { detect, createCard, checkCard, promiseLine, jstStamp, EXEC_KINDS } from './lib/exec-readiness.mjs';

const args = process.argv.slice(2);
const value = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };

function usage() {
  console.error('使い方: node tools/exec-readiness.mjs detect --text-file <f> | init --title <t> --kind <k> --cutoff <ISO> --out <card.json> [--now <ISO>] | check --card <card.json> [--now <ISO>]');
}

function nowArg() {
  const raw = value('--now');
  if (raw === undefined) return new Date();
  const ms = Date.parse(raw);
  if (Number.isNaN(ms)) {
    console.error(`--now が日付として読めません: ${raw}`);
    process.exit(2);
  }
  return new Date(ms);
}

const command = args[0];

if (command === 'detect') {
  const textFile = value('--text-file');
  if (!textFile) { usage(); process.exit(2); }
  const text = fs.readFileSync(textFile, 'utf8');
  console.log(JSON.stringify(detect(text, nowArg())));
  process.exit(0);
}

if (command === 'init') {
  const title = value('--title');
  const kind = value('--kind');
  const cutoff = value('--cutoff');
  const out = value('--out');
  if (!title || !kind || !cutoff || !out) { usage(); process.exit(2); }
  if (!EXEC_KINDS.includes(kind)) {
    console.error(`kind は ${EXEC_KINDS.join('|')} のどれかです: ${kind}`);
    process.exit(2);
  }
  if (Number.isNaN(Date.parse(cutoff))) {
    console.error(`--cutoff が日付として読めません: ${cutoff}`);
    process.exit(2);
  }
  const now = nowArg();
  const card = createCard({ title, kind, cutoffAt: cutoff, createdAt: value('--now') ?? now.toISOString() });
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(card, null, 2) + '\n', 'utf8');
  const deadline = checkCard(card, now).readinessDeadline;
  console.log(`実行準備カード: ${out}（kind=${kind}・締切 ${cutoff}・準備期限 ${jstStamp(deadline.getTime())} JST）`);
  console.log(promiseLine(card));
  process.exit(0);
}

if (command === 'check') {
  const cardFile = value('--card');
  if (!cardFile) { usage(); process.exit(2); }
  let card;
  try {
    card = JSON.parse(fs.readFileSync(cardFile, 'utf8'));
  } catch (err) {
    console.error(`カードを読めません: ${cardFile}（${err.message}）`);
    process.exit(2);
  }
  const result = checkCard(card, nowArg());
  const dl = jstStamp(result.readinessDeadline.getTime());
  if (result.ok) {
    console.log(`実行準備: 合格（準備期限 ${dl} JST）`);
    for (const w of result.warnings) console.log(`! ${w}`);
    process.exit(0);
  }
  console.log(`実行準備: 不合格（不足 ${result.missing.length}件${result.overdue ? '・準備期限超過' : ''}）`);
  for (const m of result.missing) console.log(`- ${m}`);
  for (const w of result.warnings) console.log(`! ${w}`);
  console.log(`準備期限: ${dl} JST（6項目を済ませ、本人の一点だけ残す）`);
  process.exit(2);
}

usage();
process.exit(2);
