#!/usr/bin/env node
/**
 * cache-cliff-audit.mjs
 *
 * Claude Code セッションログを解析し、キャッシュ崖（60分超の応答間隔）を検出する。
 * 会話ログJSONLのusageだけを読み、直前応答からの間隔を
 * 5分未満・5〜30・30〜60・60分超に分け、
 * 書き込みが読み出しより多い応答を作り直し（cache miss）と数える。
 *
 * AIニュース提案 X-0049 の実装。
 * オージャストのブース案件Claude Codeログに集計をかけ、60分超えたら
 * 要約をレポートする。
 *
 * 使い方:
 *   node tools/cache-cliff-audit.mjs [--projects-dir <path>] [--min-gap <minutes>]
 *   node tools/cache-cliff-audit.mjs --session <path/to/session.jsonl>
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';

const PROJECTS_DIR = path.resolve(process.env.CLAUDE_PROJECTS_DIR || path.join(os.homedir(), '.claude', 'projects'));
const DEFAULT_MIN_GAP = 60; // 分

function usage() {
  console.error(`使い方:
  node tools/cache-cliff-audit.mjs [options]

オプション:
  --projects-dir <path>  プロジェクトディレクトリ（既定: ~/.claude/projects）
  --min-gap <minutes>    警告する最小間隔（分、既定: 60）
  --session <path>       単一セッションファイルを解析
  --json                 JSON形式で出力
  --help                 このヘルプを表示`);
}

export function parseSessionLog(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split('\n').filter(Boolean);
  const assistantEntries = [];

  for (const line of lines) {
    try {
      const obj = JSON.parse(line);
      if (obj.type === 'assistant' && obj.message?.usage && obj.timestamp) {
        assistantEntries.push({
          timestamp: new Date(obj.timestamp).getTime(),
          usage: obj.message.usage,
          sessionId: obj.sessionId,
          requestId: obj.requestId,
        });
      }
    } catch {
      // 不正なJSON行はスキップ
    }
  }

  return assistantEntries;
}

export function analyzeGaps(entries) {
  if (entries.length < 2) {
    return {
      totalResponses: entries.length,
      gaps: [],
      categories: { under5min: 0, '5to30min': 0, '30to60min': 0, over60min: 0 },
      rewrites: 0,
      rewritesByCategory: { under5min: 0, '5to30min': 0, '30to60min': 0, over60min: 0 },
    };
  }

  const gaps = [];
  const categories = { under5min: 0, '5to30min': 0, '30to60min': 0, over60min: 0 };
  let rewrites = 0;
  const rewritesByCategory = { under5min: 0, '5to30min': 0, '30to60min': 0, over60min: 0 };

  for (let i = 1; i < entries.length; i++) {
    const prev = entries[i - 1];
    const curr = entries[i];
    const gapMs = curr.timestamp - prev.timestamp;
    const gapMin = gapMs / 60000;

    const usage = curr.usage;
    const cacheCreated = usage.cache_creation_input_tokens || 0;
    const cacheRead = usage.cache_read_input_tokens || 0;
    const isRewrite = cacheCreated > cacheRead;

    let category;
    if (gapMin < 5) category = 'under5min';
    else if (gapMin < 30) category = '5to30min';
    else if (gapMin < 60) category = '30to60min';
    else category = 'over60min';

    categories[category]++;
    if (isRewrite) {
      rewrites++;
      rewritesByCategory[category]++;
    }

    gaps.push({
      index: i,
      gapMinutes: Math.round(gapMin * 100) / 100,
      category,
      prevTimestamp: new Date(prev.timestamp).toISOString(),
      currTimestamp: new Date(curr.timestamp).toISOString(),
      cacheCreated,
      cacheRead,
      isRewrite,
    });
  }

  return {
    totalResponses: entries.length,
    gaps,
    categories,
    rewrites,
    rewritesByCategory,
  };
}

export function analyzeSession(filePath) {
  const entries = parseSessionLog(filePath);
  const analysis = analyzeGaps(entries);

  // セッション情報を取得
  let sessionId = path.basename(filePath, '.jsonl');
  let title = '';

  try {
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split('\n').filter(Boolean);
    for (const line of lines) {
      try {
        const obj = JSON.parse(line);
        if (obj.type === 'ai-title' && obj.aiTitle) {
          title = obj.aiTitle;
        }
        if (obj.sessionId) {
          sessionId = obj.sessionId;
        }
      } catch {}
    }
  } catch {}

  return {
    file: filePath,
    sessionId,
    title,
    ...analysis,
    cliffGaps: analysis.gaps.filter(g => g.category === 'over60min'),
  };
}

export function scanProjects(projectsDir) {
  const results = [];
  if (!fs.existsSync(projectsDir)) {
    console.error(`プロジェクトディレクトリが見つかりません: ${projectsDir}`);
    return results;
  }

  // ルートディレクトリの.jsonlファイルもスキャン
  const rootFiles = fs.readdirSync(projectsDir).filter(f => f.endsWith('.jsonl'));
  for (const file of rootFiles) {
    const filePath = path.join(projectsDir, file);
    try {
      const result = analyzeSession(filePath);
      results.push(result);
    } catch (err) {
      console.error(`解析エラー ${filePath}: ${err.message}`);
    }
  }

  // サブディレクトリ内の.jsonlファイルをスキャン
  const dirs = fs.readdirSync(projectsDir);
  for (const dir of dirs) {
    const dirPath = path.join(projectsDir, dir);
    if (!fs.statSync(dirPath).isDirectory()) continue;

    const sessionFiles = fs.readdirSync(dirPath).filter(f => f.endsWith('.jsonl'));
    for (const file of sessionFiles) {
      const filePath = path.join(dirPath, file);
      try {
        const result = analyzeSession(filePath);
        results.push(result);
      } catch (err) {
        console.error(`解析エラー ${filePath}: ${err.message}`);
      }
    }
  }

  return results;
}

export function formatReport(results, minGap) {
  const totalSessions = results.length;
  const totalResponses = results.reduce((s, r) => s + r.totalResponses, 0);
  const totalCliffs = results.reduce((s, r) => s + r.cliffGaps.length, 0);
  const cliffSessions = results.filter(r => r.cliffGaps.length > 0);

  const aggregatedCategories = { under5min: 0, '5to30min': 0, '30to60min': 0, over60min: 0 };
  const aggregatedRewrites = { under5min: 0, '5to30min': 0, '30to60min': 0, over60min: 0 };
  let totalRewrites = 0;

  for (const r of results) {
    for (const [cat, count] of Object.entries(r.categories)) {
      aggregatedCategories[cat] += count;
    }
    for (const [cat, count] of Object.entries(r.rewritesByCategory)) {
      aggregatedRewrites[cat] += count;
    }
    totalRewrites += r.rewrites;
  }

  const totalGaps = Object.values(aggregatedCategories).reduce((s, v) => s + v, 0);

  const lines = [];
  lines.push('=== キャッシュ崖分析レポート ===');
  lines.push(`解析セッション数: ${totalSessions}`);
  lines.push(`総応答数: ${totalResponses}`);
  lines.push(`総ギャップ数: ${totalGaps}`);
  lines.push('');
  lines.push('--- ギャップ分布 ---');
  for (const [cat, count] of Object.entries(aggregatedCategories)) {
    const pct = totalGaps > 0 ? ((count / totalGaps) * 100).toFixed(1) : '0.0';
    const label = { under5min: '5分未満', '5to30min': '5〜30分', '30to60min': '30〜60分', over60min: '60分超' }[cat];
    lines.push(`  ${label}: ${count}件 (${pct}%)`);
  }
  lines.push('');
  lines.push('--- 作り直し（cache miss）分布 ---');
  for (const [cat, count] of Object.entries(aggregatedRewrites)) {
    const total = aggregatedCategories[cat];
    const pct = total > 0 ? ((count / total) * 100).toFixed(1) : '0.0';
    const label = { under5min: '5分未満', '5to30min': '5〜30分', '30to60min': '30〜60分', over60min: '60分超' }[cat];
    lines.push(`  ${label}: ${count}件/${total}件 (${pct}%)`);
  }
  lines.push(`  合計作り直し: ${totalRewrites}件/${totalGaps}件 (${totalGaps > 0 ? ((totalRewrites / totalGaps) * 100).toFixed(1) : '0.0'}%)`);
  lines.push('');

  if (cliffSessions.length > 0) {
    lines.push(`--- ${minGap}分超のキャッシュ崖 (${totalCliffs}件) ---`);
    for (const s of cliffSessions) {
      lines.push(`  📄 ${s.title || s.sessionId}`);
      lines.push(`    ファイル: ${s.file}`);
      lines.push(`    セッションID: ${s.sessionId}`);
      lines.push(`    応答数: ${s.totalResponses}, 崖ギャップ: ${s.cliffGaps.length}件`);
      for (const g of s.cliffGaps.slice(0, 5)) {
        const label = `      - ${g.gapMinutes.toFixed(0)}分間隔 (${g.prevTimestamp} → ${g.currTimestamp})`;
        const cacheInfo = ` cache作成:${g.cacheCreated} read:${g.cacheRead} ${g.isRewrite ? '🔄作り直し' : '✓'}`;
        lines.push(label + cacheInfo);
      }
      if (s.cliffGaps.length > 5) {
        lines.push(`      ... 他 ${s.cliffGaps.length - 5}件`);
      }
      lines.push('');
    }
  } else {
    lines.push(`--- ${minGap}分超のキャッシュ崖: なし ---`);
    lines.push('');
  }

  return lines.join('\n');
}

// CLIエントリポイント
const _isEntry = () => {
  try {
    const entry = process.argv[1];
    if (!entry) return false;
    const url = fileURLToPath(import.meta.url);
    const normalize = (p) => fs.realpathSync(p).toLowerCase();
    return normalize(url) === normalize(entry);
  } catch { return false; }
};
if (_isEntry()) {
  const args = process.argv.slice(2);
  const flags = {};

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '--projects-dir':
        flags.projectsDir = args[++i];
        break;
      case '--min-gap':
        flags.minGap = parseInt(args[++i], 10) || DEFAULT_MIN_GAP;
        break;
      case '--session':
        flags.sessionFile = args[++i];
        break;
      case '--json':
        flags.json = true;
        break;
      case '--help':
        usage();
        process.exit(0);
    }
  }

  const minGap = flags.minGap || DEFAULT_MIN_GAP;

  if (flags.sessionFile) {
    const result = analyzeSession(flags.sessionFile);
    if (flags.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(formatReport([result], minGap));
    }
  } else {
    const projectsDir = flags.projectsDir || PROJECTS_DIR;
    const results = scanProjects(projectsDir);
    if (flags.json) {
      console.log(JSON.stringify(results, null, 2));
    } else {
      console.log(formatReport(results, minGap));
    }
  }
}