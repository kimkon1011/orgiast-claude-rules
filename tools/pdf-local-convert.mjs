#!/usr/bin/env node

/**
 * pdf-local-convert — PDFをローカルでMarkdown化
 *
 * anydoc ( @firecrawl/anydoc ) を使ってPDFをローカルでMarkdownに変換する。
 * 変換前に pdf-inspector で事前検査を行い、問題があれば警告する。
 *
 * 使い方:
 *   node tools/pdf-local-convert.mjs <PDFファイル> [オプション]
 *
 * オプション:
 *   -o, --out <ファイル>  出力先ファイル (省略時はstdout)
 *   --pages <指定>        変換するページ (1基点, 例: 3,7-9)
 *                         ページ選択が必要な場合はpymupdf4llmを使用
 *   --strict              事前検査で問題がある場合に変換を中止する
 *   --engine <エンジン>   変換エンジン (anydoc / pymupdf4llm, 既定: anydoc)
 *   --check-only          変換せず検査のみ実行
 *
 * 終了コード:
 *   0  成功
 *   3  検査で問題を検出 (--strict 時)
 *   1  エラー
 */

import { execFileSync, execSync } from 'child_process';
import { existsSync, writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { inspectPdf } from './pdf-inspector.mjs';

function parseArgs() {
  const args = process.argv.slice(2);
  if (args.length === 0 || args[0] === '--help' || args[0] === '-h') {
    console.error(`使い方: node tools/pdf-local-convert.mjs <PDFファイル> [オプション]

オプション:
  -o, --out <ファイル>  出力先ファイル (省略時はstdout)
  --pages <指定>        変換するページ (1基点, 例: 3,7-9)
  --strict              事前検査で問題がある場合に変換を中止する
  --engine <エンジン>   変換エンジン (anydoc / pymupdf4llm, 既定: anydoc)
  --check-only          変換せず検査のみ実行`);
    process.exit(args.length === 0 ? 1 : 0);
  }

  const flags = { strict: false, checkOnly: false, engine: 'anydoc', out: null, pages: null };
  const positional = [];

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '--strict':
        flags.strict = true;
        break;
      case '--check-only':
        flags.checkOnly = true;
        break;
      case '--engine':
        flags.engine = args[++i];
        if (flags.engine !== 'anydoc' && flags.engine !== 'pymupdf4llm') {
          console.error(`エラー: 不明なエンジン "${flags.engine}"。anydoc または pymupdf4llm を指定してください。`);
          process.exit(1);
        }
        break;
      case '--pages':
        flags.pages = args[++i];
        break;
      case '-o':
      case '--out':
        flags.out = resolve(args[++i]);
        break;
      default:
        if (!args[i].startsWith('--')) {
          positional.push(args[i]);
        }
        break;
    }
  }

  return { pdfPath: resolve(positional[0]), flags };
}

/**
 * anydoc を使ってPDF全体をMarkdownに変換する。
 * ページ選択はサポートされていないため、全ページ変換のみ。
 */
function convertWithAnydoc(pdfPath) {
  try {
    // シェルのリダイレクト構文は使わない。`2>/dev/null` は Windows では
    // `/dev/null` が存在せず、変換前に失敗するため、引数配列で直接起動する。
    let command = 'anydoc';
    let args = [pdfPath];
    if (process.platform === 'win32') {
      // Node は .cmd を execFileSync で直接起動できない。where.exe で npm の
      // shim を見つけ、同じディレクトリにある実体の cli.js を node で起動する。
      const shim = execFileSync('where.exe', ['anydoc.cmd'], {
        encoding: 'utf-8',
        windowsHide: true,
      }).split(/\r?\n/).find(Boolean);
      const cli = join(dirname(shim), 'node_modules', '@firecrawl', 'anydoc', 'cli.js');
      if (!existsSync(cli)) {
        throw new Error(`anydoc の実行ファイルが見つかりません: ${cli}`);
      }
      command = process.execPath;
      args = [cli, pdfPath];
    }
    return execFileSync(command, args, {
      encoding: 'utf-8',
      maxBuffer: 50 * 1024 * 1024,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    // anydoc exit code 3 = needs OCR
    if (err.status === 3) {
      throw new Error('OCRが必要なページがあります。--strict を外すか、画像ページを別途処理してください。');
    }
    throw new Error(`anydoc変換エラー: ${err.message}`);
  }
}

/**
 * ページ指定がある場合、pymupdf4llm で特定ページのみ変換する。
 * Python の pymupdf4llm に依存。
 */
function convertPagesWithPymupdf(pdfPath, pagesSpec) {
  try {
    execSync('python3 -c "import pymupdf4llm"', { encoding: 'utf-8', stdio: 'pipe', windowsHide: true });
  } catch {
    throw new Error(
      'pymupdf4llm がインストールされていません。 pip install pymupdf4llm を実行してください。'
    );
  }

  // ページ指定をPythonリストに変換 (1基点→0基点)
  const pages = parsePagesSpec(pagesSpec);
  const pagesJson = JSON.stringify(pages);

  const script = `
import pymupdf4llm, json, sys
pages = ${pagesJson}
md = pymupdf4llm.to_markdown(r"${pdfPath.replace(/\\/g, '\\\\')}", pages=pages)
print(md)
`;
  try {
    return execSync(`python3 -c "${script.replace(/"/g, '\\"').replace(/\n/g, ' ')}"`, {
      encoding: 'utf-8',
      maxBuffer: 50 * 1024 * 1024,
      windowsHide: true,
    });
  } catch (err) {
    throw new Error(`pymupdf4llm変換エラー: ${err.message}`);
  }
}

/**
 * 変換結果にヘッダメタデータを付加する。
 */
function wrapOutput(markdown, meta) {
  const header = [
    `<!--`,
    `  pdf-local-convert 変換結果`,
    `  変換元: ${meta.pdfPath}`,
    `  変換エンジン: ${meta.engine}`,
    `  ページ数: ${meta.pageCount}`,
    `  対象ページ: ${meta.pages || '全ページ'}`,
    `  検査結果: ${meta.hasIssues ? '警告あり' : '問題なし'}`,
    `-->`,
    '',
  ].join('\n');
  return header + markdown;
}

export function parsePagesSpec(spec) {
  if (!spec) return null;
  const pages = [];
  for (let part of spec.split(',')) {
    part = part.trim();
    if (part.includes('-')) {
      const [start, end] = part.split('-').map(s => parseInt(s.trim(), 10));
      if (isNaN(start) || isNaN(end)) throw new Error(`ページ指定が無効: ${part}`);
      for (let i = start; i <= end; i++) pages.push(i - 1); // 1基点→0基点
    } else {
      const p = parseInt(part, 10);
      if (isNaN(p)) throw new Error(`ページ指定が無効: ${part}`);
      pages.push(p - 1);
    }
  }
  return pages;
}

export function convertPdf(pdfPath, opts = {}) {
  const strict = opts.strict || false;
  const engine = opts.engine || 'anydoc';
  const pages = opts.pages || null;
  const checkOnly = opts.checkOnly || false;

  if (!existsSync(pdfPath)) {
    throw new Error(`ファイルが見つかりません: ${pdfPath}`);
  }

  // 事前検査
  const inspection = inspectPdf(pdfPath);
  const hasIssues = inspection.summary.hasIssues;

  if (strict && hasIssues) {
    throw new Error(
      `事前検査で問題を検出しました (${inspection.summary.warningsCount}件)。--strict を外すか問題を確認してください。`
    );
  }

  if (checkOnly) {
    return { inspection, converted: null };
  }

  // 変換
  let markdown;
  if (pages && engine === 'anydoc') {
    // anydoc はページ選択非対応 → pymupdf4llm にフォールバック
    markdown = convertPagesWithPymupdf(pdfPath, pages);
  } else if (pages) {
    markdown = convertPagesWithPymupdf(pdfPath, pages);
  } else {
    markdown = convertWithAnydoc(pdfPath);
  }

  const result = wrapOutput(markdown, {
    pdfPath,
    engine,
    pageCount: inspection.pageCount,
    pages,
    hasIssues,
  });

  return { inspection, converted: result };
}

function main() {
  const { pdfPath, flags } = parseArgs();

  try {
    const result = convertPdf(pdfPath, {
      strict: flags.strict,
      engine: flags.engine,
      pages: flags.pages,
      checkOnly: flags.checkOnly,
    });

    // 検査結果をstderrに表示
    const w = result.inspection.warnings;
    if (w.length > 0) {
      console.error(`\n⚠ 事前検査: ${w.length}件の警告`);
      for (const ww of w) {
        console.error(`   ${ww.severity === 'error' ? '🔴' : ww.severity === 'warning' ? '🟡' : '🔵'} ${ww.message}`);
      }
      console.error('');
    } else {
      console.error('✅ 事前検査: 問題なし\n');
    }

    if (flags.checkOnly) {
      return;
    }

    if (flags.out) {
      writeFileSync(flags.out, result.converted, 'utf-8');
      console.error(`✅ 変換完了: ${flags.out}`);
    } else {
      console.log(result.converted);
    }
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && (process.argv[1].endsWith('pdf-local-convert.mjs') || process.argv[1].endsWith('/pdf-local-convert'))) {
  main();
}
