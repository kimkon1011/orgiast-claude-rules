#!/usr/bin/env node
/**
 * llmo-weekly-measure.mjs — X-0150: LLMOプロンプト選定の週次計測ツール
 *
 * LLMOで狙うプロンプトの週次測定データを記録・レポートする。
 * プロンプトレジストリ（seo/llmo-prompt-registry.json）の全アクティブプロンプトを対象に、
 * Ahrefs/GSC から取得した計測値を記録し、週次レポートを生成する。
 *
 * 使い方:
 *   node tools/llmo-weekly-measure.mjs --list              # 登録プロンプト一覧
 *   node tools/llmo-weekly-measure.mjs --record            # 今週の計測値を記録（インタラクティブ）
 *   node tools/llmo-weekly-measure.mjs --record --json <  # 今週の計測値をJSONで記録
 *   node tools/llmo-weekly-measure.mjs --report            # 最新の週次レポートを出力
 *   node tools/llmo-weekly-measure.mjs --report --weeks 4  # 過去4週間のレポート
 *   node tools/llmo-weekly-measure.mjs --init              # 計測ログファイルを初期化
 *
 * オプション:
 *   --list          登録プロンプト一覧を表示
 *   --record        計測値を記録（標準入力からJSONを受け取る）
 *   --report        週次レポートを出力（Markdown）
 *   --weeks <N>     レポート対象週数（デフォルト: 1、--report時）
 *   --output <path> 出力先（デフォルト: stdout）
 *   --registry <path> プロンプトレジストリのパス
 *   --init          計測ログファイルを初期化（空の配列で上書き）
 *   --help          このヘルプ
 *
 * 入力JSON形式（--record --json）:
 *   [
 *     {
 *       "promptId": "small-01",
 *       "estimatedMonthlyVolume": 1200,
 *       "selfImpressions": 45,
 *       "competitorAImpressions": 230,
 *       "competitorBImpressions": 180,
 *       "selfRankChange": "→",
 *       "aiCitationCount": 2,
 *       "note": "先週から微増"
 *     },
 *     ...
 *   ]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// =========================================================================
// 設定
// =========================================================================

const REPO_ROOT = path.resolve(__dirname, '..');
const DEFAULT_REGISTRY_PATH = path.join(REPO_ROOT, 'seo', 'llmo-prompt-registry.json');
const DEFAULT_LOG_PATH = path.join(REPO_ROOT, 'seo', 'llmo-weekly-measurement-log.json');

// =========================================================================
// ヘルパー
// =========================================================================

function getWeekId(date = new Date()) {
  // ISO週番号 + 年 → "2026-W52"
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function fmtDate(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function loadJSON(filePath) {
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw);
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

function saveJSON(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf-8');
}

// =========================================================================
// コア機能
// =========================================================================

function listPrompts(registryPath) {
  const registry = loadJSON(registryPath);
  if (!registry) {
    console.error('エラー: プロンプトレジストリが見つかりません:', registryPath);
    process.exit(1);
  }

  console.log(`\n## LLMO プロンプトレジストリ\n`);
  console.log(`戦略: ${registry.meta.strategy}`);
  console.log(`対象サイト: ${registry.meta.site}`);
  console.log(`更新日: ${registry.meta.updated}\n`);

  const categories = ['small', 'middle', 'big'];
  const labels = { small: 'スモール', middle: 'ミドル', big: 'ビッグ' };

  for (const cat of categories) {
    const prompts = registry.prompts.filter(p => p.category === cat);
    if (prompts.length === 0) continue;

    console.log(`### ${labels[cat]}プロンプト（${prompts.length}件）\n`);
    console.log('| # | プロンプト | ステータス | 優先度 | 目標コンテンツ |');
    console.log('|---|-----------|-----------|-------|---------------|');

    for (const p of prompts) {
      const statusMark = p.status === 'active' ? '🟢 active' : '⚪ planned';
      console.log(`| ${p.id} | ${p.prompt} | ${statusMark} | ${p.priority} | ${p.targetContent} |`);
    }
    console.log('');
  }

  console.log(`### 計測設定`);
  console.log(`- 頻度: ${registry.measurement.frequency}（${registry.measurement.dayOfWeek}）`);
  console.log(`- ツール: ${registry.measurement.tools.join(', ')}`);
  console.log(`- 指標: ${registry.measurement.metrics.join(', ')}`);
  console.log(`- 競合: ${registry.measurement.targetCompetitors.join(', ')}\n`);
}

function initLog(logPath) {
  if (fs.existsSync(logPath)) {
    console.error(`警告: ログファイルが既に存在します: ${logPath}`);
    console.error('上書きするには --force を付けて再実行してください。');
    process.exit(1);
  }
  saveJSON(logPath, {
    meta: {
      title: 'LLMO 週次計測ログ',
      description: 'プロンプト別の週次計測値を記録する',
      created: fmtDate(),
      updated: fmtDate()
    },
    records: []
  });
  console.log(`ログファイルを初期化しました: ${logPath}`);
}

function recordMeasurement(registryPath, logPath, inputData) {
  const registry = loadJSON(registryPath);
  if (!registry) {
    console.error('エラー: プロンプトレジストリが見つかりません:', registryPath);
    process.exit(1);
  }

  const log = loadJSON(logPath) || { meta: { created: fmtDate(), updated: fmtDate() }, records: [] };
  const weekId = getWeekId();
  const date = fmtDate();

  // 今週の既存レコードをチェック
  const existingIdx = log.records.findIndex(r => r.weekId === weekId);
  if (existingIdx >= 0) {
    console.error(`警告: 週 ${weekId} の計測値は既に記録済みです。`);
    console.error('上書きするには --force を付けて再実行してください。');
    process.exit(1);
  }

  // プロンプトIDの存在確認
  const validIds = new Set(registry.prompts.map(p => p.id));
  for (const entry of inputData) {
    if (!validIds.has(entry.promptId)) {
      console.error(`エラー: 不明なプロンプトID: ${entry.promptId}`);
      process.exit(1);
    }
  }

  const record = {
    weekId,
    date,
    measurements: inputData
  };

  log.records.push(record);
  log.meta.updated = date;
  saveJSON(logPath, log);

  console.log(`計測値を記録しました（${weekId} / ${date}）: ${inputData.length}件`);
}

function generateReport(registryPath, logPath, weeks = 1) {
  const registry = loadJSON(registryPath);
  const log = loadJSON(logPath);

  if (!registry) {
    console.error('エラー: プロンプトレジストリが見つかりません:', registryPath);
    process.exit(1);
  }

  if (!log || !log.records || log.records.length === 0) {
    console.log('## LLMO 週次計測レポート\n\n計測データがまだありません。--record でデータを記録してください。\n');
    return;
  }

  // 直近N週のレコードを取得
  const recentRecords = log.records.slice(-weeks).reverse();
  const activePrompts = registry.prompts.filter(p => p.status === 'active');

  let report = `# LLMO 週次計測レポート\n\n`;
  report += `生成日: ${fmtDate()}\n`;
  report += `対象期間: ${recentRecords[recentRecords.length - 1]?.weekId} 〜 ${recentRecords[0]?.weekId}\n`;
  report += `戦略: ${registry.meta.strategy}\n\n`;

  // プロンプト別サマリ
  report += `## プロンプト別サマリ\n\n`;

  for (const prompt of activePrompts) {
    report += `### ${prompt.prompt}（${prompt.id}）\n\n`;
    report += `| 週 | 月間ボリューム | 自社表示 | 競合A | 競合B | 順位変動 | AI引用 |\n`;
    report += `|---|--------------|---------|------|------|---------|-------|\n`;

    for (const rec of recentRecords) {
      const m = rec.measurements.find(x => x.promptId === prompt.id);
      if (m) {
        report += `| ${rec.weekId} | ${m.estimatedMonthlyVolume ?? '-'} | ${m.selfImpressions ?? '-'} | ${m.competitorAImpressions ?? '-'} | ${m.competitorBImpressions ?? '-'} | ${m.selfRankChange ?? '-'} | ${m.aiCitationCount ?? '-'} |\n`;
      } else {
        report += `| ${rec.weekId} | — | — | — | — | — | — |\n`;
      }
    }
    report += '\n';
  }

  // 週ごとのサマリ
  report += `## 週次サマリ\n\n`;
  for (const rec of recentRecords) {
    const totalSelf = rec.measurements.reduce((s, m) => s + (m.selfImpressions ?? 0), 0);
    const totalAI = rec.measurements.reduce((s, m) => s + (m.aiCitationCount ?? 0), 0);
    report += `- **${rec.weekId}**（${rec.date}）: 自社表示合計 ${totalSelf} / AI引用合計 ${totalAI}\n`;
  }

  report += `\n---\n*このレポートは tools/llmo-weekly-measure.mjs によって自動生成されました*\n`;

  return report;
}

// =========================================================================
// CLI
// =========================================================================

function parseArgs() {
  const args = process.argv.slice(2);
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '--list':
        flags.list = true;
        break;
      case '--record':
        flags.record = true;
        break;
      case '--report':
        flags.report = true;
        break;
      case '--init':
        flags.init = true;
        break;
      case '--force':
        flags.force = true;
        break;
      case '--weeks':
        flags.weeks = parseInt(args[++i], 10);
        break;
      case '--output':
        flags.output = args[++i];
        break;
      case '--registry':
        flags.registry = path.resolve(args[++i]);
        break;
      case '--json':
        flags.json = true;
        break;
      case '--help':
        flags.help = true;
        break;
    }
  }
  return flags;
}

function showHelp() {
  const help = fs.readFileSync(__filename, 'utf-8');
  const start = help.indexOf('/**');
  const end = help.indexOf(' */');
  console.log(help.slice(start + 3, end).trim());
}

async function main() {
  const flags = parseArgs();
  const registryPath = flags.registry || DEFAULT_REGISTRY_PATH;
  const logPath = DEFAULT_LOG_PATH;

  if (flags.help) {
    showHelp();
    return;
  }

  if (flags.list) {
    listPrompts(registryPath);
    return;
  }

  if (flags.init) {
    initLog(logPath);
    return;
  }

  if (flags.record) {
    // 標準入力からJSONを読む
    const inputChunks = [];
    for await (const chunk of process.stdin) {
      inputChunks.push(chunk);
    }
    const input = JSON.parse(Buffer.concat(inputChunks).toString('utf-8'));
    recordMeasurement(registryPath, logPath, input);
    return;
  }

  if (flags.report) {
    const weeks = flags.weeks || 1;
    const report = generateReport(registryPath, logPath, weeks);
    if (report) {
      if (flags.output) {
        fs.writeFileSync(flags.output, report, 'utf-8');
        console.log(`レポートを出力しました: ${flags.output}`);
      } else {
        console.log(report);
      }
    }
    return;
  }

  // デフォルト: ヘルプ表示
  showHelp();
}

main().catch(err => {
  console.error('エラー:', err.message);
  process.exit(1);
});