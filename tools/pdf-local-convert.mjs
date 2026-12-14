#!/usr/bin/env node
// X-0107: PDFを外部送信せず手元でMarkdown化し、必要なページだけをAIに渡す。
// エンジン（auto の順）:
//   1. anydoc  — firecrawl/anydoc（公式 https://github.com/firecrawl/anydoc 。Rust・完全ローカル・高速）
//                ただしページ選択は非対応 → 全ページ変換のときだけ優先。--ocr hosted は外部送信なので絶対に使わない
//   2. pymupdf4llm — Python のローカルMarkdown化（pip install pymupdf4llm）pages指定が可能
//   3. mupdf   — pdf-page-check と共用のローカルwasm（--install 済みなら常に使える）。ページ区切り付きの抽出
// 変換前に tools/pdf-inspector.mjs で該当ページを検査し、画像ページ・狭い2段組を警告コメントとして
// 出力に残す（--strict なら変換を止める）。ネットワーク呼び出しは一切行わない。
// 使い方: node tools/pdf-local-convert.mjs <file.pdf> [--out <file.md|dir>] [--pages 1,3-5]
//            [--engine auto|anydoc|pymupdf4llm|mupdf] [--strict] [--json] [--quiet]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { inspectPdfLayout, parsePageSelection, MIN_TEXT_CHARS } from './pdf-inspector.mjs';

// --- エンジン検出 -----------------------------------------------------------------

export function engineAvailability({ spawnImpl = spawnSync, python = 'python' } = {}) {
  const anydoc = spawnImpl('anydoc', ['--version'], { windowsHide: true }).status === 0;
  const pymupdf4llm = spawnImpl(python, ['-c', 'import pymupdf4llm'], { windowsHide: true }).status === 0;
  return { anydoc, pymupdf4llm, mupdf: fs.existsSync(path.join(os.homedir(), '.claude', 'pdf-render', 'node_modules', 'mupdf', 'dist', 'mupdf.js')) };
}

// 全ページ: anydoc → pymupdf4llm → mupdf。ページ絞り: anydoc はページ選択非対応なので pymupdf4llm → mupdf。
export function pickEngine(requested, availability, { subset = false } = {}) {
  const order = subset ? ['pymupdf4llm', 'mupdf'] : ['anydoc', 'pymupdf4llm', 'mupdf'];
  if (requested && requested !== 'auto') {
    if (requested === 'anydoc' && subset) throw new Error('anydoc はページ選択に対応していません。全ページ変換か --engine pymupdf4llm|mupdf を使ってください');
    if (!availability[requested]) throw new Error(`エンジン ${requested} が使えません（導入: ${requested === 'anydoc' ? 'npm install -g @firecrawl/anydoc' : requested === 'pymupdf4llm' ? 'pip install pymupdf4llm' : 'node tools/pdf-page-check.mjs --install'}）`);
    return requested;
  }
  const engine = order.find(e => availability[e]);
  if (!engine) throw new Error('使えるローカル変換エンジンがありません（node tools/pdf-page-check.mjs --install で最低限の mupdf が入ります）');
  return engine;
}

// --- エンジン実装 -----------------------------------------------------------------

// pymupdf4llm は pages を 0 基点で受け取る（PyMuPDF のページ番号に合わせる。テストで実測確認）。
export function runPymupdf4llm(pdfFile, pages, outPath, { python = 'python', spawnImpl = spawnSync } = {}) {
  const pagesArg = pages ? pages.map(p => p - 1).join(',') : 'all';
  const code = [
    'import sys, pymupdf4llm',
    'pdf, pages_arg, out = sys.argv[1], sys.argv[2], sys.argv[3]',
    'pages = None if pages_arg == "all" else [int(p) for p in pages_arg.split(",")]',
    'md = pymupdf4llm.to_markdown(pdf, pages=pages)',
    'open(out, "w", encoding="utf-8").write(md or "")',
  ].join('\n');
  const run = spawnImpl(python, ['-c', code, '--', pdfFile, pagesArg, outPath], { windowsHide: true, encoding: 'utf8' });
  if (run.status !== 0 || !fs.existsSync(outPath) || fs.statSync(outPath).size === 0) {
    throw new Error(`pymupdf4llm 変換に失敗しました: ${(run.stderr || run.stdout || '').toString().split('\n').slice(-3).join(' ').trim()}`);
  }
}

export async function runMupdf(pdfFile, pages, outPath) {
  const mupdf = await import(pathToFileURL(path.join(os.homedir(), '.claude', 'pdf-render', 'node_modules', 'mupdf', 'dist', 'mupdf.js')).href);
  const doc = mupdf.Document.openDocument(fs.readFileSync(pdfFile), 'application/pdf');
  try {
    const pageCount = doc.countPages();
    const wanted = pages || Array.from({ length: pageCount }, (_, i) => i + 1);
    const parts = [];
    for (const pageNo of wanted.filter(p => p >= 1 && p <= pageCount)) {
      const page = doc.loadPage(pageNo - 1);
      try {
        const text = page.toStructuredText('preserve-whitespace').asText().replace(/\n{3,}/g, '\n\n').trim();
        parts.push(`<!-- page ${pageNo} -->\n${text || '(このページにテキストがありません)'}\n`);
      } finally { page.destroy?.(); }
    }
    fs.writeFileSync(outPath, parts.join('\n'), 'utf8');
  } finally { doc.destroy?.(); }
  if (!fs.statSync(outPath).size) throw new Error('mupdf 変換で出力が空になりました');
}

export function runAnydoc(pdfFile, outPath, { spawnImpl = spawnSync } = {}) {
  // --ocr hosted はドキュメント全体を外部へ送るため使用禁止。画像ページは NeedsOcr で失敗する（想定どおり）。
  const run = spawnImpl('anydoc', [pdfFile, '-o', outPath], { windowsHide: true, encoding: 'utf8' });
  const output = `${run.stdout || ''}\n${run.stderr || ''}`;
  if (/NeedsOcr|needs.?ocr|needs_ocr/i.test(output)) {
    throw new Error('anydoc: スキャン画像ページがあります（NeedsOcr）。--ocr hosted は外部送信になるため使いません。pdf-inspector の該当ページを確認してください');
  }
  if (run.status !== 0 || !fs.existsSync(outPath) || fs.statSync(outPath).size === 0) {
    throw new Error(`anydoc 変換に失敗しました: ${output.toString().split('\n').slice(-3).join(' ').trim()}`);
  }
}

// --- メイン -----------------------------------------------------------------------

export async function convertPdf(pdfFile, { out, pages = null, engine = 'auto', strict = false, quiet = false } = {}) {
  const absolutePdf = path.resolve(pdfFile || '');
  if (!fs.statSync(absolutePdf, { throwIfNoEntry: false })?.isFile()) throw new Error(`PDF がありません: ${absolutePdf}`);
  let outPath = out ? path.resolve(out) : absolutePdf.replace(/\.pdf$/i, '') + '.md';
  if (fs.existsSync(outPath) && fs.statSync(outPath).isDirectory()) outPath = path.join(outPath, path.basename(absolutePdf).replace(/\.pdf$/i, '') + '.md');
  if (path.normalize(outPath).toLowerCase() === path.normalize(absolutePdf).toLowerCase()) {
    throw new Error('出力先を入力PDFと同じファイルにはできません');
  }
  const started = Date.now();
  const inspection = await inspectPdfLayout(absolutePdf, { pages });
  const warn = inspection.warnings.filter(w => w.severity === 'warn');
  if (!quiet) for (const w of inspection.warnings) console.error(`pdf-inspector: page ${w.page} [${w.type}] ${w.message}`);
  if (strict && warn.length) {
    const e = new Error(`pdf-inspector の警告があるため変換を止めました（--strict）: ${warn.map(w => `page ${w.page} ${w.type}`).join(', ')}`);
    e.code = 'WARN_BLOCKED';
    throw e;
  }
  const subset = Array.isArray(pages) && inspection.pageCount > pages.length;
  const chosen = pickEngine(engine, engineAvailability(), { subset });
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const convertedAt = new Date().toISOString();
  const header = [
    `<!-- pdf-local-convert: source=${path.basename(absolutePdf)}, pages=${pages ? pages.join(',') : 'all'}, engine=${chosen}, convertedAt=${convertedAt} -->`,
    ...inspection.warnings.map(w => `<!-- pdf-inspector warning: page ${w.page} ${w.type}: ${w.message} -->`),
  ].join('\n');
  if (chosen === 'anydoc') {
    runAnydoc(absolutePdf, outPath);
    fs.writeFileSync(outPath, `${header}\n\n${fs.readFileSync(outPath, 'utf8')}`, 'utf8');
  } else if (chosen === 'pymupdf4llm') {
    const body = outPath + '.tmp.md';
    runPymupdf4llm(absolutePdf, pages, body);
    const bodyText = pages ? pages.map(p => `<!-- page ${p} -->\n`).join('') + '\n' + fs.readFileSync(body, 'utf8') : fs.readFileSync(body, 'utf8');
    fs.unlinkSync(body);
    fs.writeFileSync(outPath, `${header}\n${bodyText}`, 'utf8');
  } else {
    const bodyPath = `${outPath}.tmp.md`;
    await runMupdf(absolutePdf, pages, bodyPath);
    const bodyText = fs.readFileSync(bodyPath, 'utf8');
    fs.unlinkSync(bodyPath);
    fs.writeFileSync(outPath, `${header}\n\n${bodyText}`, 'utf8');
  }
  const elapsedMs = Date.now() - started;
  const size = fs.statSync(outPath).size;
  return { file: absolutePdf, out: outPath, engine: chosen, pages: pages || 'all', elapsedMs, size,
    warnings: inspection.warnings, blocked: false, pageCount: inspection.pageCount };
}

function usage(code = 0) {
  console.log(`使い方: node tools/pdf-local-convert.mjs <file.pdf> [--out <file.md|dir>] [--pages 1,3-5]
                 [--engine auto|anydoc|pymupdf4llm|mupdf] [--strict] [--json] [--quiet]
  PDFをローカルだけでMarkdown化し、必要なページだけをAIに渡します（ネットワーク送信なし）。
  --strict  pdf-inspector の警告（画像ページ・狭い2段組）があるときは変換しません
終了コード: 0=変換成功 / 2=--strictで停止 / 1=エラー`);
  process.exit(code);
}

export async function main(argv = process.argv.slice(2)) {
  const args = [];
  const opts = { pages: null, engine: 'auto', strict: false, json: false, quiet: false, out: undefined };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--pages') opts.pages = parsePageSelection(argv[++i]);
    else if (a === '--engine') opts.engine = argv[++i];
    else if (a === '--out') opts.out = argv[++i];
    else if (a === '--strict') opts.strict = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--quiet') opts.quiet = true;
    else if (a === '--help' || a === '-h') usage(0);
    else if (a.startsWith('-')) usage(1);
    else args.push(a);
  }
  if (!args.length) usage(1);
  let result;
  try {
    result = await convertPdf(args[0], opts);
  } catch (error) {
    console.error(`エラー: ${error.message}`);
    process.exit(error.code === 'WARN_BLOCKED' ? 2 : 1);
  }
  if (opts.json) console.log(JSON.stringify(result, null, 2));
  if (!opts.quiet) console.log(`=> ${result.out} (engine=${result.engine}, pages=${typeof result.pages === 'string' ? result.pages : result.pages.join(',')}, ${result.size}B, ${result.elapsedMs}ms)`);
  process.exit(0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
