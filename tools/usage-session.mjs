#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const PLANS = [
  { name: 'Pro', monthlyUsd: 20 },
  { name: 'Max', monthlyUsd: 100 },
  { name: 'Ultra', monthlyUsd: 200 }
];

function dataFile(home) {
  return path.join(home, '.claude', 'usage-sessions.jsonl');
}

function readRows(file) {
  try {
    return fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return [];
  }
}

function nonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function markdownCell(value) {
  return String(value ?? '').replace(/\r?\n/g, ' ').replace(/\|/g, '\\|');
}

/**
 * Record a usage session entry.
 * @param {object} opts
 * @param {string} opts.sid - Session identifier (required)
 * @param {number} opts.usd - USD estimate (required, non-negative)
 * @param {string} [opts.pc] - PC name (default: hostname)
 * @param {string} [opts.job] - Task type (default: 'unknown')
 * @param {string} [opts.memo] - Optional memo
 * @param {string} [opts.home] - Home directory override
 * @returns {{ recorded: boolean, row?: object, error?: string }}
 */
export function recordUsage({ sid, usd, pc = os.hostname(), job = 'unknown', memo = '', home = process.env.ORGIAST_HOME || os.homedir(), now = new Date() } = {}) {
  if (!nonEmptyString(sid)) return { recorded: false, error: 'sid is required' };
  if (typeof usd !== 'number' || usd < 0 || !Number.isFinite(usd)) return { recorded: false, error: 'usd must be a non-negative number' };
  if (!nonEmptyString(pc)) return { recorded: false, error: 'pc must be a non-empty string' };
  if (!nonEmptyString(job)) return { recorded: false, error: 'job must be a non-empty string' };
  if (typeof memo !== 'string') return { recorded: false, error: 'memo must be a string' };
  const recordedAt = new Date(now);
  if (!Number.isFinite(recordedAt.getTime())) return { recorded: false, error: 'now must be a valid date' };

  sid = sid.trim();
  pc = pc.trim();
  job = job.trim();

  const file = dataFile(home);
  const existing = readRows(file);
  if (existing.some(row => row.sid === sid)) return { recorded: false, error: `duplicate sid: ${sid}` };

  const row = {
    t: recordedAt.toISOString(),
    pc,
    job,
    sid,
    usd: Math.round(usd * 10000) / 10000,
    memo
  };

  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(row) + '\n', 'utf8');
  return { recorded: true, row };
}

/**
 * Aggregate usage sessions from the past 7 days.
 * @param {object} opts
 * @param {string} [opts.home]
 * @param {number} [opts.now] - Reference timestamp (ms)
 * @returns {{ rows: object[], total: number, count: number, since: string, to: string }}
 */
export function weeklyAggregation({ home = process.env.ORGIAST_HOME || os.homedir(), now = Date.now() } = {}) {
  const since = now - WEEK_MS;
  const rows = readRows(dataFile(home)).filter(r => {
    const t = Date.parse(r.t);
    return Number.isFinite(t) && t >= since && t <= now;
  });

  const total = rows.reduce((sum, r) => sum + (Number(r.usd) || 0), 0);
  return {
    rows,
    total: Math.round(total * 10000) / 10000,
    count: rows.length,
    since: new Date(since).toISOString(),
    to: new Date(now).toISOString()
  };
}

/**
 * Compare weekly total against monthly plans.
 * @param {number} weeklyUsd
 * @returns {{ weeklyUsd: number, monthlyEstimate: number, plans: object[] }}
 */
export function comparePlans(weeklyUsd = 0) {
  const monthlyEstimate = weeklyUsd * 4;
  return {
    weeklyUsd: Math.round(weeklyUsd * 10000) / 10000,
    monthlyEstimate: Math.round(monthlyEstimate * 10000) / 10000,
    plans: PLANS.map(plan => ({
      name: plan.name,
      monthlyUsd: plan.monthlyUsd,
      ratio: monthlyEstimate / plan.monthlyUsd,
      fits: monthlyEstimate <= plan.monthlyUsd
    }))
  };
}

/**
 * Format weekly aggregation as Markdown.
 * @param {{ rows: object[], total: number, count: number, since: string, to: string }} weekly
 * @param {{ weeklyUsd: number, monthlyEstimate: number, plans: object[] }} comparison
 * @returns {string}
 */
export function formatMarkdown(weekly, comparison) {
  const from = weekly.since.split('T')[0];
  const to = weekly.to.split('T')[0];
  const lines = [
    '# Usage Sessions（直近7日）',
    '',
    `- 期間: ${from} ～ ${to}`,
    `- セッション数: ${weekly.count}`,
    `- 合計: $${weekly.total.toFixed(4)}`,
    '',
    '| 日時 | PC | 案件/作業 | セッションID | USD | メモ |',
    '|---|---|---|---:|---:|:---|'
  ];

  const sorted = [...weekly.rows].sort((a, b) => Date.parse(b.t) - Date.parse(a.t));
  for (const row of sorted) {
    const dt = row.t.split('.')[0].replace('T', ' ');
    lines.push(`| ${dt} | ${markdownCell(row.pc)} | ${markdownCell(row.job)} | ${markdownCell(row.sid)} | $${Number(row.usd).toFixed(4)} | ${markdownCell(row.memo)} |`);
  }

  lines.push(
    '',
    '## プラン比較（月額推定）',
    '',
    '| プラン | 月額 | 推定月額 | 利用率 | 判定 |',
    '|---|---:|---:|---:|---|'
  );
  for (const plan of comparison.plans) {
    lines.push(`| ${plan.name} | $${plan.monthlyUsd.toFixed(2)} | $${comparison.monthlyEstimate.toFixed(2)} | ${(plan.ratio * 100).toFixed(1)}% | ${plan.fits ? '収まる' : '超過'} |`);
  }

  return lines.join('\n') + '\n';
}

/**
 * Format weekly aggregation as JSON.
 * @param {{ rows: object[], total: number, count: number, since: string, to: string }} weekly
 * @param {{ weeklyUsd: number, monthlyEstimate: number, plans: object[] }} comparison
 * @returns {string}
 */
export function formatJson(weekly, comparison) {
  return JSON.stringify({
    period: { from: weekly.since, to: weekly.to },
    sessions: weekly.count,
    totalUsd: weekly.total,
    monthlyEstimate: comparison.monthlyEstimate,
    plans: comparison.plans,
    records: weekly.rows
  }, null, 2);
}

if (isEntry(import.meta.url)) {
  const args = process.argv.slice(2);
  const cmd = args[0];

  function getArg(name) {
    const prefix = `--${name}=`;
    const match = args.find(a => a.startsWith(prefix));
    return match ? match.slice(prefix.length) : undefined;
  }

  if (cmd === 'record') {
    const sid = getArg('sid') || '';
    const usdArg = getArg('usd');
    const usd = usdArg !== undefined ? Number(usdArg) : NaN;
    const recordArgs = { sid, usd };
    const pc = getArg('pc');
    if (pc !== undefined) recordArgs.pc = pc;
    const job = getArg('job');
    if (job !== undefined) recordArgs.job = job;
    const memo = getArg('memo');
    if (memo !== undefined) recordArgs.memo = memo;
    const result = recordUsage(recordArgs);
    if (!result.recorded) {
      console.error(`Error: ${result.error}`);
      process.exitCode = 1;
    } else {
      console.log(`Recorded: $${result.row.usd.toFixed(4)} (sid: ${result.row.sid})`);
    }
  } else if (cmd === 'weekly') {
    const format = getArg('format') || 'markdown';
    if (!['markdown', 'json'].includes(format)) {
      console.error('Error: format must be markdown or json');
      process.exitCode = 1;
    } else {
      const weekly = weeklyAggregation();
      const comparison = comparePlans(weekly.total);
      if (format === 'json') {
        console.log(formatJson(weekly, comparison));
      } else {
        console.log(formatMarkdown(weekly, comparison));
      }
    }
  } else {
    console.error('Usage: node tools/usage-session.mjs <record|weekly> [options]');
    console.error('');
    console.error('Commands:');
    console.error('  record   Record a usage session');
    console.error('    --sid=<id>       Session identifier (required)');
    console.error('    --usd=<amount>   USD estimate (required)');
    console.error('    --pc=<name>      PC name (default: hostname)');
    console.error('    --job=<type>     Task type (default: unknown)');
    console.error("    --memo=<text>    Memo (default: '')");
    console.error('');
    console.error('  weekly   Show weekly aggregation');
    console.error('    --format=<fmt>   Output format: markdown (default) or json');
    process.exitCode = 2;
  }
}
