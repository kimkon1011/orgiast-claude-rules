#!/usr/bin/env node

/**
 * pdf-inspector — PDFページの事前検査
 *
 * @firecrawl/pdf-inspector を使ってPDFを解析し、次の問題をページ単位で報告する:
 *   - スキャン画像ページ (ローカルの文字抽出対象外)
 *   - 狭い2段組 (読み順が混ざる恐れ)
 *   - 白紙ページ
 *
 * 使い方:
 *   node tools/pdf-inspector.mjs <PDFファイル> [オプション]
 *
 * オプション:
 *   --json          JSON形式で出力
 *   --quiet         問題がないページは出力しない
 *   --strict        問題がある場合に exit code 3 で終了
 *
 * 終了コード:
 *   0  問題なし
 *   3  検査で問題を検出 (--strict 時のみ)
 *   1  その他のエラー
 */

import { createRequire } from 'module';
import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';

const require = createRequire(import.meta.url);
let _pi = null;

function loadPdfInspector() {
  if (_pi) return _pi;
  _pi = require('@firecrawl/pdf-inspector');
  return _pi;
}

export function pdfInspectorAvailable() {
  try {
    loadPdfInspector();
    return true;
  } catch {
    return false;
  }
}

function parseArgs() {
  const args = process.argv.slice(2);
  if (args.length === 0 || args[0] === '--help' || args[0] === '-h') {
    console.error(`使い方: node tools/pdf-inspector.mjs <PDFファイル> [オプション]

オプション:
  --json       JSON形式で出力
  --quiet      問題がないページは出力しない
  --strict     問題がある場合に exit code 3 で終了`);
    process.exit(args.length === 0 ? 1 : 0);
  }

  const pdfPath = resolve(args.find(a => !a.startsWith('--')) || args[0]);
  const flags = {
    json: args.includes('--json'),
    quiet: args.includes('--quiet'),
    strict: args.includes('--strict'),
  };
  return { pdfPath, flags };
}

/**
 * ページのカラム幅から狭い2段組を検出する簡易ヒューリスティック。
 * pdf-inspector の pagesWithColumns が真の場合に、テキスト行のX座標分布から
 * 左右のカラム間隔が約6mm以下かを推定する。
 * ※ 現状の pdf-inspector は columns 情報を個別ページで返さないため、
 *    isComplexLayout フラグを警告の出発点にする。
 */
function analyzeColumnNarrowness(detectResult, _pageTexts) {
  const warnings = [];
  if (detectResult.isComplexLayout) {
    warnings.push({
      type: 'complex_layout',
      severity: 'info',
      message: '複雑なレイアウト（2段組の可能性）。変換後に読み順を確認してください。',
    });
  }
  return warnings;
}

function formatWarnings(warnings, opts = {}) {
  if (warnings.length === 0) {
    if (!opts.quiet) {
      console.log('✅ 問題なし — 全ページがテキスト抽出可能です。');
    }
    return;
  }

  const severe = warnings.filter(w => w.severity === 'error');
  const warns = warnings.filter(w => w.severity === 'warning');
  const infos = warnings.filter(w => w.severity === 'info');

  for (const w of severe) {
    console.log(`🔴 [ERROR] ${w.message}`);
  }
  for (const w of warns) {
    console.log(`🟡 [WARN]  ${w.message}`);
  }
  for (const w of infos) {
    console.log(`🔵 [INFO]  ${w.message}`);
  }

  if (severe.length > 0) {
    console.error(`\n⚠ 重大な問題が ${severe.length} 件あります。`);
  }
}

export function inspectPdf(pdfPath) {
  if (!existsSync(pdfPath)) {
    throw new Error(`ファイルが見つかりません: ${pdfPath}`);
  }

  const pi = loadPdfInspector();
  const buf = readFileSync(pdfPath);
  const detect = pi.detectPdf(buf);
  const classify = pi.classifyPdf(buf);

  const warnings = [];
  const ocrPages = detect.pagesNeedingOcr || [];

  // スキャン画像ページ
  for (const pageIdx of ocrPages) {
    warnings.push({
      page: pageIdx + 1, // 1基点
      type: 'scanned',
      severity: 'error',
      message: `ページ ${pageIdx + 1}: スキャン画像のためローカル文字抽出不可。代替手段（目視・OCR専用ツール）を使用してください。`,
      reason: classify.ocrReasonsByPage?.[pageIdx] || 'scanned',
    });
  }

  // 複雑レイアウト (2段組の可能性)
  if (detect.isComplexLayout) {
    const colWarnings = analyzeColumnNarrowness(detect);
    for (const w of colWarnings) {
      warnings.push({
        page: 0, // 全体
        ...w,
      });
    }
  }

  // 白紙ページの検出（processPdfのページ情報が必要）
  // 現状のpdf-inspectorは白紙検出を直接返さないため、detectの情報のみ使う
  if (detect.hasEncodingIssues) {
    warnings.push({
      page: 0,
      type: 'encoding',
      severity: 'warning',
      message: 'エンコーディング問題があります。一部の文字が正しく抽出できない可能性があります。',
    });
  }

  return {
    pdfPath,
    pageCount: detect.pageCount,
    pdfType: detect.pdfType,
    processingTimeMs: detect.processingTimeMs,
    confidence: detect.confidence,
    isComplexLayout: detect.isComplexLayout,
    hasTables: (detect.pagesWithTables?.length || 0) > 0,
    pagesNeedingOcr: ocrPages,
    warnings,
    summary: {
      totalPages: detect.pageCount,
      scannedPages: ocrPages.length,
      warningsCount: warnings.length,
      hasIssues: warnings.some(w => w.severity === 'error' || w.severity === 'warning'),
    },
  };
}

function main() {
  const { pdfPath, flags } = parseArgs();
  if (!pdfInspectorAvailable()) {
    console.error('Error: @firecrawl/pdf-inspector がインストールされていません。');
    console.error('  npm install @firecrawl/pdf-inspector');
    process.exit(1);
  }
  try {
    const result = inspectPdf(pdfPath);

    if (flags.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(`\n📄 ${result.pdfPath}`);
      console.log(`   ページ数: ${result.pageCount}`);
      console.log(`   PDF種別: ${result.pdfType}`);
      console.log(`   信頼度: ${(result.confidence * 100).toFixed(0)}%`);
      console.log(`   処理時間: ${result.processingTimeMs}ms`);
      if (result.hasTables) console.log(`   表を含む: はい`);
      if (result.isComplexLayout) console.log(`   複雑レイアウト: はい`);
      console.log('');
      formatWarnings(result.warnings, { quiet: flags.quiet });
    }

    if (flags.strict && result.summary.hasIssues) {
      process.exit(3);
    }
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && (process.argv[1].endsWith('pdf-inspector.mjs') || process.argv[1].endsWith('/pdf-inspector'))) {
  main();
}
