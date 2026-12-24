#!/usr/bin/env node
/**
 * stuck-value-rank CLI — 詰まりを効果額で並べ、承認待ちを効果額で追いかける
 *
 * 使い方:
 *   node tools/stuck-value-rank.mjs --in items.json [--new measures.json] [--now ISO] [--json]
 *
 * is-entry.mjs の流儀に合わせる。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';
import { longTermValue, resolveValues, tierOf, rankStuck, dailyLoopPlan, chasePolicy, nextChase, formatChaseLine } from './lib/stuck-value-rank.mjs';

function readJson(file) {
  return JSON.parse(fs.readFileSync(path.resolve(file), 'utf8').replace(/^\uFEFF/, ''));
}

function parseArgs(argv) {
  const flag = (key) => {
    const i = argv.indexOf(key);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  return {
    inFile: flag('--in'),
    newFile: flag('--new'),
    now: flag('--now') || new Date().toISOString(),
    json: argv.includes('--json'),
  };
}

function jst(value) {
  if (!value) return '未記入';
  const d = new Date(value);
  const q = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d).map(x => [x.type, x.value]));
  return `${q.year}-${q.month}-${q.day} ${q.hour}:${q.minute} JST`;
}

const DEFAULT_CONFIG = { quietHours: { start: '23:00', end: '07:00', advanceFrom: '22:00' } };

function formatRanked(entries, now) {
  const lines = [
    `# 詰まりの順位付け（${jst(now)}）`,
    '',
    `| 順位 | 階級 | 件名 | 長期効果額 | 1日あたりの損 | 期限 | 前提 | 次の追いかけ |`,
    `|---|---|---|---|---|---|---|---|`,
  ];
  for (const e of entries) {
    const yen = e.longTermYen > 0 ? `¥${e.longTermYen.toLocaleString()}` : (e.needsEstimate ? '未記入（見積もり依頼）' : '¥0');
    const daily = e.dailyLossYen > 0 ? `¥${Math.round(e.dailyLossYen).toLocaleString()}` : (e.needsEstimate ? '未記入' : '¥0');
    const deadline = e.item.deadlineAt ? jst(e.item.deadlineAt) : '未記入';
    const prereq = e.isPrerequisite ? '前提' : '';
    const needsEst = e.needsEstimate ? '効果額未記入' : '';
    const label = prereq || needsEst || '';
    const tierLabel = e.needsEstimate ? 'U' : e.tier;
    const chaseEntry = { ...e.item, tier: e.tier };
    const chase = nextChase(chaseEntry, { now, posts: e.item.posts || [], config: DEFAULT_CONFIG });
    const chaseLabel = chase && chase.stage ? (chase.stage === 'repost' ? '24時間後に再提示' : chase.stage === 'kim-inbox' ? 'kim-inbox' : chase.stage === 'incident-candidate' ? 'インシデント候補' : '—') : '—';
    lines.push(`| ${e.rank} | ${tierLabel} | ${(e.item.title || e.item.id || '').replace(/\|/g, '／')} | ${yen} | ${daily} | ${deadline} | ${label} | ${chaseLabel} |`);
  }
  lines.push('');
  return lines.join('\n');
}

function formatPlan(plan, now) {
  const lines = [
    `## 今日の対策`,
    '',
    `1番目: ${plan.firstAction ? `${plan.firstAction.title}（長期効果額 ¥${plan.firstAction.longTermYen.toLocaleString()}）` : '（なし）'}`,
    `理由: ${plan.reason}`,
    plan.changeMethod ? `⚠️ 前提の詰まりが2日以上続いています。方法の変更を検討してください。` : '',
    '',
    `### 優先順位`,
    ...plan.order.map((item, i) => `  ${i + 1}. ${item.title || item.id}（長期効果額 ¥${(item._longTermYen || 0).toLocaleString()}）`),
    ...(plan.blocked && plan.blocked.length > 0 ? [
      '',
      `### 前提待ち（blocked）`,
      ...plan.blocked.map(item => `  - ${item.title || item.id}（前提: ${item.blockedBy}）`),
    ] : []),
    '',
  ].filter(Boolean).join('\n');
  return lines;
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (!args.inFile) {
    console.error('使い方: node tools/stuck-value-rank.mjs --in items.json [--new measures.json] [--now ISO] [--json]');
    return 1;
  }

  const items = readJson(args.inFile);
  const newMeasures = args.newFile ? readJson(args.newFile) : [];
  const now = args.now;

  // 解決
  const { items: resolved, warnings } = resolveValues(items);

  // ランク付け
  const ranked = rankStuck(resolved, { now });

  // Daily loop plan
  const plan = dailyLoopPlan(resolved, newMeasures, { now });

  if (args.json) {
    const output = { ranked, plan, warnings, now };
    console.log(JSON.stringify(output, null, 2));
    return 0;
  }

  // テキスト出力
  console.log(formatRanked(ranked, now));
  if (warnings.length > 0) {
    console.log('### 警告');
    for (const w of warnings) console.log(`- ${w}`);
    console.log('');
  }
  console.log(formatPlan(plan, now));
  return 0;
}

if (isEntry(import.meta.url)) {
  try {
    process.exitCode = await main();
  } catch (error) {
    console.error(error.stack || error.message);
    process.exitCode = 1;
  }
}