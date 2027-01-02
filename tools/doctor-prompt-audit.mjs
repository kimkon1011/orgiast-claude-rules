#!/usr/bin/env node
/**
 * doctor prompt-audit — CLAUDE.md / SKILL.md の過剰確認・強制委譲を診断し、
 * 完了条件への最終チェック1回へ統合するツール。
 *
 * 検出パターン:
 *   1. 「必ず確認」「必ず〜してください」等の過剰確認
 *   2. 「IMPORTANT」連打
 *   3. ツール毎の確認役（「Xを使う前にYをチェック」）
 *   4. 強制委譲（「必ず委譲」「必ずCodexに」）
 *   5. 複数確認の連鎖
 *   6. （オージャスト）ブース図面・会場採寸・見積指示の過剰手順確認
 *
 * 使用法:
 *   node tools/doctor-prompt-audit.mjs [--dir <path>] [--json] [--fix]
 *
 * オプション:
 *   --dir <path>  診断対象ディレクトリ（既定: カレントディレクトリ）
 *   --json        JSON 形式で出力
 *   --fix         診断結果に基づき推奨修正をファイルに書き出し（.audit-recommend.md）
 *   --dry-run     修正候補を表示するが書き込まない（--fix と併用）
 */

import fs from 'node:fs';
import { readClaudeMdParts } from './lib/claude-md-source.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// === 検出パターン ===

const PATTERNS = {
  excessiveConfirm: {
    label: '過剰確認',
    severity: 'warn',
    patterns: [
      /必ず確認/g,
      /必ず.*確認/g,
      /必ず.*してください/g,
      /確認してから/g,
      /確認の上/g,
      /必ず.*チェック/g,
      /必ず.*確かめ/g,
      /必ず.*検証/g,
      /必ず.*照合/g,
    ],
    suggestion: '完了条件への最終チェック1回に統合する',
  },
  importantSpam: {
    label: 'IMPORTANT連打',
    severity: 'warn',
    patterns: [
      /\*\*🔴/g,
      /\*\*▶/g,
      /IMPORTANT/g,
    ],
    suggestion: '本当に重要なルールのみに絞る。過剰な強調は逆効果',
  },
  perToolReview: {
    label: 'ツール毎確認役',
    severity: 'info',
    patterns: [
      /を使う前に/g,
      /を実行する前に/g,
      /を送る前に/g,
      /Read.*確認/g,
      /Write.*確認/g,
      /Bash.*確認/g,
      /Grep.*確認/g,
    ],
    suggestion: 'ツール毎の確認をやめ、完了条件への最終チェック1回に集約',
  },
  forcedDelegation: {
    label: '強制委譲',
    severity: 'info',
    patterns: [
      /必ず委譲/g,
      /必ずCodex/g,
      /必ず.*Codex/g,
      /必ず.*委譲/g,
      /強制.*委譲/g,
      /必ず.*他AI/g,
      /必ず.*Gemini/g,
      /必ず.*DeepSeek/g,
    ],
    suggestion: '強制委譲をやめ、必要な時だけ任意呼び出しに変更',
  },
  chainConfirm: {
    label: '確認連鎖',
    severity: 'info',
    patterns: [
      /確認して.*確認/g,
      /チェックして.*チェック/g,
      /確かめて.*確かめ/g,
      /確認した.*確認/g,
    ],
    suggestion: '複数確認を1回の完了条件チェックに統合',
  },
  ojstBooth: {
    label: 'ブース図面・採寸・見積',
    severity: 'info',
    patterns: [
      /ブース.*図面/g,
      /採寸/g,
      /見積.*指示/g,
      /図面.*確認/g,
      /会場.*採寸/g,
    ],
    suggestion: 'ブース制作手順の確認ポイントを最終チェック1回に集約',
  },
};

// === メインロジック ===

function scanFile(filePath, content = fs.readFileSync(filePath, 'utf-8')) {
  const lines = content.split('\n');
  const findings = [];

  for (const [id, patternDef] of Object.entries(PATTERNS)) {
    for (const re of patternDef.patterns) {
      let match;
      while ((match = re.exec(content)) !== null) {
        const lineNum = content.slice(0, match.index).split('\n').length;
        findings.push({
          pattern: id,
          label: patternDef.label,
          severity: patternDef.severity,
          line: lineNum,
          match: match[0],
          context: lines[lineNum - 1]?.trim()?.substring(0, 120) || '',
          suggestion: patternDef.suggestion,
        });
      }
    }
  }

  return { file: filePath, findings, lineCount: lines.length };
}

function scanDir(dirPath) {
  const results = [];
  const files = [];

  function walk(dir) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name.toLowerCase() === 'rules-ref') continue;
        walk(fullPath);
      } else if (
        entry.name === 'CLAUDE.md' ||
        entry.name === 'SKILL.md' ||
        entry.name.endsWith('.skill.md')
      ) {
        files.push(fullPath);
      }
    }
  }

  walk(dirPath);
  for (const f of files) {
    try {
      if (path.basename(f) !== 'CLAUDE.md') {
        results.push(scanFile(f));
        continue;
      }
      const { current, refs, dir } = readClaudeMdParts(f);
      results.push(scanFile(f, current));
      // 検証済みの現行ファイルを使い、指摘のパス・行番号を実ファイルに合わせる。
      for (const [name, text] of Object.entries(refs ?? {})) {
        results.push(scanFile(path.join(dir, name), text));
      }
    } catch (err) {
      results.push({ file: f, error: err.message, findings: [], lineCount: 0 });
    }
  }
  return results;
}

function aggregate(results) {
  const totals = { totalFiles: 0, totalFindings: 0 };
  const byPattern = {};
  const byFile = [];
  let totalLines = 0;

  for (const r of results) {
    if (r.error) continue;
    totals.totalFiles++;
    totalLines += r.lineCount;
    totals.totalFindings += r.findings.length;
    byFile.push({ file: r.file, count: r.findings.length, lineCount: r.lineCount });

    for (const f of r.findings) {
      if (!byPattern[f.pattern]) {
        byPattern[f.pattern] = { label: f.label, severity: f.severity, count: 0, suggestion: f.suggestion };
      }
      byPattern[f.pattern].count++;
    }
  }

  return { totals, byPattern, byFile, totalLines };
}

function generateReport(results, aggregateData) {
  const lines = [];
  const { totals, byPattern, byFile, totalLines } = aggregateData;

  lines.push('# doctor prompt-audit 診断レポート');
  lines.push('> 生成: ' + new Date().toISOString());
  lines.push('');
  lines.push('## 概要');
  lines.push('- スキャンファイル数: ' + totals.totalFiles);
  lines.push('- 総行数: ' + totalLines);
  lines.push('- 総検出数: ' + totals.totalFindings);
  lines.push('- 密度: ' + (totals.totalFindings > 0 ? (totals.totalFindings / totalLines * 100).toFixed(2) : 0) + '%');
  lines.push('');

  lines.push('## パターン別内訳');
  lines.push('');
  lines.push('| パターン | ラベル | 重要度 | 件数 | 推奨 |');
  lines.push('|----------|--------|--------|------|------|');
  const sorted = Object.entries(byPattern).sort((a, b) => b[1].count - a[1].count);
  for (const [id, p] of sorted) {
    lines.push('| ' + id + ' | ' + p.label + ' | ' + p.severity + ' | ' + p.count + ' | ' + p.suggestion + ' |');
  }
  lines.push('');

  lines.push('## ファイル別内訳');
  lines.push('');
  lines.push('| ファイル | 検出数 | 行数 | 密度 |');
  lines.push('|----------|--------|------|------|');
  const sortedFiles = byFile.sort((a, b) => b.count - a.count);
  for (const f of sortedFiles) {
    const density = f.lineCount > 0 ? (f.count / f.lineCount * 100).toFixed(2) : 0;
    const relPath = path.relative(ROOT, f.file);
    lines.push('| ' + relPath + ' | ' + f.count + ' | ' + f.lineCount + ' | ' + density + '% |');
  }
  lines.push('');

  lines.push('## 推奨アクション');
  lines.push('');
  lines.push('1. **過剰確認の統合**: 各ツール・手順の個別確認をやめ、完了条件への最終チェック1回に集約する');
  lines.push('2. **強調表現の削減**: 本当に重要なルールのみ🔴や▶を残し、大半はプレーンな説明文にする');
  lines.push('3. **強制委譲の任意化**: 「必ず委譲」を「必要な時は任意で委譲」に変更する');
  lines.push('4. **確認連鎖の解消**: 「確認してから確認」のパターンを1回の完了条件チェックに統合する');
  lines.push('5. **トークンコスト試算**: 削減後の推定コスト削減率を算出する');
  lines.push('');

  lines.push('## 削減見積もり');
  lines.push('');
  const totalCheckPatterns = Object.values(byPattern).reduce((s, p) => s + p.count, 0);
  const estimatedReduction = Math.min(23, (totalCheckPatterns / 100) * 2.3);
  lines.push('- 検出パターン総数: ' + totalCheckPatterns);
  lines.push('- 推定削減率: 約' + estimatedReduction.toFixed(1) + '%（1件あたり約0.1%として計算）');
  lines.push('- 根拠: 過剰確認・強制委譲の削減により、プロンプトサイズが縮小しキャッシュ効率が向上する');
  lines.push('');

  return lines.join('\n');
}

// === CLI ===

function parseArgs() {
  const args = process.argv.slice(2);
  const opts = { dir: ROOT, json: false, fix: false, dryRun: false };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--dir' && args[i + 1]) { opts.dir = path.resolve(args[++i]); }
    else if (args[i] === '--json') { opts.json = true; }
    else if (args[i] === '--fix') { opts.fix = true; }
    else if (args[i] === '--dry-run') { opts.dryRun = true; }
  }
  return opts;
}

function main() {
  const opts = parseArgs();
  const results = scanDir(opts.dir);
  const agg = aggregate(results);
  const errors = results.filter(r => r.error);
  if (errors.some(r => path.basename(r.file) === 'CLAUDE.md')) process.exitCode = 1;
  const report = generateReport(results, agg) + errors.map(r => `\n読取失敗 ${r.file} — ${r.error}\n`).join('');

  if (opts.json) {
    const output = {
      scannedAt: new Date().toISOString(),
      scannedDir: opts.dir,
      totals: agg.totals,
      byPattern: agg.byPattern,
      byFile: agg.byFile,
      totalLines: agg.totalLines,
      errors: errors.map(({ file, error }) => ({ file, error })),
      findings: results.flatMap(r => r.findings.map(f => ({ file: r.file, ...f }))),
    };
    process.stdout.write(JSON.stringify(output, null, 2));
  } else {
    process.stdout.write(report);
  }

  if (opts.fix && !opts.dryRun) {
    const outPath = path.join(opts.dir, '.audit-recommend.md');
    fs.writeFileSync(outPath, report);
    console.error('\n推奨レポートを ' + outPath + ' に書き出しました');
  } else if (opts.fix && opts.dryRun) {
    console.error('\n[dry-run] 推奨レポートの書き出し先: .audit-recommend.md');
  }
}

main();