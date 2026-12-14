#!/usr/bin/env node
// X-0107: PDFをAIに渡す前のページ単位検査（ローカル専用・ネットワーク呼び出しなし）
//   - テキスト抽出できないページ（スキャン画像・白紙）を警告 … ローカル変換が停止/空出力になる箇所
//   - 狭い2段組（列間が狭い）を警告 … 行の読み取り順が混線しやすい箇所（投稿の既知弱点: 左右間隔約6mm）
// anydoc(firecrawl) は変換時に画像ページで NeedsOcr で止まるが、どのページか教えない。
// 本ツールは変換の前に「どのページをどう扱うか」を決めるためのもの（firecrawl/pdf-inspector の Node 側）。
// 使い方: node tools/pdf-inspector.mjs <file.pdf> [--pages 1,3-5] [--json] [--narrow-gutter-mm 8] [--quiet]
//   終了コード: 0=警告なし / 2=警告あり（該当ページは列確認・代替手段を） / 1=エラー
// mupdf 未導入なら先に node tools/pdf-page-check.mjs --install（同じローカルwasmを共用）。
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PDF_RENDER_DIR } from './pdf-page-check.mjs';

const MUPDF_ENTRY = path.join(PDF_RENDER_DIR, 'node_modules', 'mupdf', 'dist', 'mupdf.js');
const PT_TO_MM = 25.4 / 72;

async function loadMupdf() {
  if (!fs.existsSync(MUPDF_ENTRY)) throw new Error('mupdf がありません。先に node tools/pdf-page-check.mjs --install を実行してください');
  return import(pathToFileURL(MUPDF_ENTRY).href);
}

// --- 純関数（テストで直接検査） -------------------------------------------------

// "--pages 1,3-5" → [1,3,4,5]。未指定・"all"・"*" は null（全ページ）。
export function parsePageSelection(raw) {
  if (raw == null || raw === '' || raw === 'all' || raw === '*') return null;
  const pages = [];
  for (const part of String(raw).split(',')) {
    const token = part.trim();
    if (!token) throw new Error(`ページ指定が不正です: ${raw}`);
    const range = token.match(/^(\d+)-(\d+)$/);
    if (range) {
      const from = Number(range[1]), to = Number(range[2]);
      if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to > 9999) throw new Error(`ページ範囲が不正です: ${token}`);
      for (let p = from; p <= to; p++) pages.push(p);
      continue;
    }
    if (!/^\d+$/.test(token)) throw new Error(`ページ指定が不正です: ${token}`);
    const n = Number(token);
    if (n < 1) throw new Error(`ページ指定が不正です: ${token}`);
    pages.push(n);
  }
  if (!pages.length) throw new Error(`ページ指定が空です: ${raw}`);
  return [...new Set(pages)].sort((a, b) => a - b);
}

// 2段組の検出。lines: [{bbox:{x,y,w,h}, text}]（y は上から。mupdf asJSON の形式）。
// 内容幅（本文の最大 x1 − 最小 x0）の中で最大の縦隙間（ガター）を取り、
// 両側に十分な行があり、左右の縦範囲が半分以上重なるときだけ 2段組と判定する。
// 狭いガター（既定 8mm 未満）は行混線の危険があるため two-column-narrow（警告）。
export function detectColumns(lines, { narrowGutterMm = 8 } = {}) {
  const body = (lines || []).filter(l => l?.bbox && typeof l.text === 'string' && l.text.trim());
  if (body.length < 6) return { layout: 'single-column', reason: 'too-few-lines', gutterMm: 0, leftLines: 0, rightLines: 0 };
  const x0 = Math.min(...body.map(l => l.bbox.x));
  const x1 = Math.max(...body.map(l => l.bbox.x + l.bbox.w));
  const contentWidth = Math.max(1, x1 - x0);
  // 両段をまたぐ見出し・フッタはガター計算から外す
  const spans = body.filter(l => l.bbox.w <= contentWidth * 0.85).map(l => [l.bbox.x, l.bbox.x + l.bbox.w]);
  if (spans.length < 6) return { layout: 'single-column', reason: 'too-few-body-lines', gutterMm: 0, leftLines: 0, rightLines: 0 };
  spans.sort((a, b) => a[0] - b[0]);
  const merged = [spans[0].slice()];
  for (const [s, e] of spans.slice(1)) {
    const last = merged[merged.length - 1];
    if (s <= last[1] + 2) last[1] = Math.max(last[1], e); // 2pt 未満の隙間は同段の揺れとして結合
    else merged.push([s, e]);
  }
  let gutter = null;
  for (let i = 1; i < merged.length; i++) {
    const gap = merged[i][0] - merged[i - 1][1];
    if (!gutter || gap > gutter.size) gutter = { size: gap, from: merged[i - 1][1], to: merged[i][0] };
  }
  if (!gutter || gutter.size <= 0) return { layout: 'single-column', reason: 'no-gutter', gutterMm: 0, leftLines: 0, rightLines: 0 };
  const center = (gutter.from + gutter.to) / 2;
  const left = body.filter(l => l.bbox.x + l.bbox.w / 2 < center && l.bbox.w <= contentWidth * 0.85);
  const right = body.filter(l => l.bbox.x + l.bbox.w / 2 >= center && l.bbox.x >= gutter.to - 2);
  if (left.length < 3 || right.length < 3) return { layout: 'single-column', reason: 'column-line-count', gutterMm: 0, leftLines: left.length, rightLines: right.length };
  const yRange = ls => ls.length ? [Math.min(...ls.map(l => l.bbox.y)), Math.max(...ls.map(l => l.bbox.y + l.bbox.h))] : [0, 0];
  const [ly0, ly1] = yRange(left), [ry0, ry1] = yRange(right);
  const overlap = Math.min(ly1, ry1) - Math.max(ly0, ry0);
  const shorter = Math.min(ly1 - ly0, ry1 - ry0);
  if (overlap <= shorter * 0.5) return { layout: 'single-column', reason: 'no-vertical-overlap', gutterMm: 0, leftLines: left.length, rightLines: right.length };
  const gutterMm = gutter.size * PT_TO_MM;
  return {
    layout: gutterMm < narrowGutterMm ? 'two-column-narrow' : 'two-column',
    reason: 'gutter',
    gutterMm: Math.round(gutterMm * 10) / 10,
    leftLines: left.length,
    rightLines: right.length,
  };
}

// asJSON は版によって文字列を返すことがあるため両対応
export function structuredLines(structured) {
  const json = structured.asJSON();
  const data = typeof json === 'string' ? JSON.parse(json) : json;
  const lines = [];
  for (const block of data?.blocks || []) {
    if (block?.type !== 'text') continue;
    for (const line of block.lines || []) lines.push({ bbox: line.bbox, text: line.text ?? '' });
  }
  return lines;
}

export const MIN_TEXT_CHARS = 10; // これ未満のページは画像/白紙扱い（レンダリングして判別）

// --- ページ検査 ----------------------------------------------------------------

export async function inspectPdfLayout(pdfFile, { pages = null, narrowGutterMm = 8, minTextChars = MIN_TEXT_CHARS } = {}) {
  const absolutePdf = path.resolve(pdfFile || '');
  if (!fs.statSync(absolutePdf, { throwIfNoEntry: false })?.isFile()) throw new Error(`PDF がありません: ${absolutePdf}`);
  const mupdf = await loadMupdf();
  const bytes = fs.readFileSync(absolutePdf);
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  try {
    const pageCount = doc.countPages();
    if (pageCount < 1) throw new Error('PDF にページがありません');
    const invalidPages = pages?.filter(p => p < 1 || p > pageCount) || [];
    if (invalidPages.length) throw new Error(`PDFは${pageCount}ページです。範囲外: ${invalidPages.join(',')}`);
    const wanted = pages || Array.from({ length: pageCount }, (_, i) => i + 1);
    const pageResults = [];
    for (const pageNo of wanted) {
      const page = doc.loadPage(pageNo - 1);
      let pixmap;
      try {
        const lines = structuredLines(page.toStructuredText('preserve-whitespace'));
        const textChars = lines.reduce((sum, l) => sum + l.text.replace(/\s+/g, '').length, 0);
        const result = { page: pageNo, textChars };
        const warnings = [];
        if (textChars >= minTextChars) {
          const columns = detectColumns(lines, { narrowGutterMm });
          result.columns = columns.layout;
          result.gutterMm = columns.gutterMm;
          if (columns.layout === 'two-column-narrow') {
            warnings.push({ page: pageNo, type: 'narrow-two-column', severity: 'warn', gutterMm: columns.gutterMm,
              message: `列間${columns.gutterMm}mmの2段組です。変換で行が混線する恐れ — このページは列ごとの確認か別手段を` });
          } else if (columns.layout === 'two-column') {
            warnings.push({ page: pageNo, type: 'two-column', severity: 'info', gutterMm: columns.gutterMm,
              message: `2段組（列間${columns.gutterMm}mm）です。変換後の行順を一度確認してください` });
          }
        } else {
          // テキストがほぼ無いページはレンダリングして「画像か白紙か」を判別
          pixmap = page.toPixmap(mupdf.Matrix.scale(0.5, 0.5), mupdf.ColorSpace.DeviceRGB, false, true);
          const pixels = pixmap.getPixels();
          const width = pixmap.getWidth(), height = pixmap.getHeight(), stride = pixmap.getStride(), components = pixmap.getNumberOfComponents();
          let ink = 0;
          for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
            const o = y * stride + x * components;
            if (pixels[o] < 250 || pixels[o + 1] < 250 || pixels[o + 2] < 250) ink++;
          }
          const inkRatio = ink / (width * height);
          result.inkRatio = Math.round(inkRatio * 10000) / 10000;
          result.columns = 'n/a';
          if (inkRatio > 0.005) {
            warnings.push({ page: pageNo, type: 'scanned-image', severity: 'warn', inkRatio: result.inkRatio,
              message: 'テキスト抽出できない画像ページです。ローカル変換は停止/空出力になります（OCRは別手段・外部送信はしない）' });
          } else {
            warnings.push({ page: pageNo, type: 'blank-page', severity: 'info', inkRatio: result.inkRatio, message: 'ほぼ白紙のページです' });
          }
        }
        result.warnings = warnings;
        pageResults.push(result);
      } finally {
        page?.destroy?.();
        pixmap?.destroy?.();
      }
    }
    const warnings = pageResults.flatMap(r => r.warnings);
    return { file: absolutePdf, pageCount, inspectedPages: wanted.length, pageResults, warnings,
      blocked: warnings.some(w => w.severity === 'warn') };
  } finally {
    doc.destroy?.();
  }
}

// --- CLI ------------------------------------------------------------------------

function usage(code = 0) {
  console.log(`使い方: node tools/pdf-inspector.mjs <file.pdf> [--pages 1,3-5] [--json] [--narrow-gutter-mm 8] [--quiet]
  --pages          検査するページ（1基点）。未指定は全ページ
  --narrow-gutter-mm  狭い2段組のしきい値（mm。未満で警告。既定8）
  --json          JSON出力
  --quiet          人間向けの表を抑制（--json と併用想定）
終了コード: 0=警告なし / 2=warnあり（該当ページは列確認・代替手段） / 1=エラー`);
  process.exit(code);
}

export async function main(argv = process.argv.slice(2)) {
  const args = [];
  let opts = { pages: null, json: false, quiet: false, narrowGutterMm: 8 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--pages') opts.pages = parsePageSelection(argv[++i]);
    else if (a === '--narrow-gutter-mm') opts.narrowGutterMm = Number(argv[++i]);
    else if (a === '--json') opts.json = true;
    else if (a === '--quiet') opts.quiet = true;
    else if (a === '--help' || a === '-h') usage(0);
    else if (a.startsWith('-')) usage(1);
    else args.push(a);
  }
  if (!args.length) usage(1);
  if (!Number.isFinite(opts.narrowGutterMm) || opts.narrowGutterMm <= 0) usage(1);
  const file = args[0];
  let result;
  try {
    result = await inspectPdfLayout(file, opts);
  } catch (error) {
    console.error(`エラー: ${error.message}`);
    process.exit(1);
  }
  if (opts.json) console.log(JSON.stringify(result, null, 2));
  if (!opts.quiet) {
    for (const r of result.pageResults) {
      const flags = r.warnings.map(w => `[${w.type}${w.gutterMm ? ' ' + w.gutterMm + 'mm' : ''}] ${w.message}`).join(' / ');
      console.log(`page ${String(r.page).padStart(3)}: textChars=${String(r.textChars).padStart(5)} columns=${r.columns}${flags ? '  ⚠ ' + flags : '  ok'}`);
    }
    console.log(`=> ${result.file}: ${result.pageCount}ページ中${result.inspectedPages}ページ検査、警告${result.warnings.filter(w => w.severity === 'warn').length}件`);
  }
  process.exit(result.blocked ? 2 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
