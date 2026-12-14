import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { detectColumns, parsePageSelection, inspectPdfLayout, structuredLines } from './pdf-inspector.mjs';
import { makePdf } from './lib/test-pdf-fixture.mjs';

const line = (x, y, w, text) => ({ bbox: { x, y, w, h: 12 }, text });

test('parsePageSelection: カンマ・範囲・all', () => {
  assert.deepEqual(parsePageSelection('1,3-5'), [1, 3, 4, 5]);
  assert.deepEqual(parsePageSelection('2'), [2]);
  assert.equal(parsePageSelection(null), null);
  assert.equal(parsePageSelection('all'), null);
  assert.equal(parsePageSelection(''), null);
  assert.throws(() => parsePageSelection('0'));
  assert.throws(() => parsePageSelection('5-3'));
  assert.throws(() => parsePageSelection('a'));
  assert.throws(() => parsePageSelection('1,,'));
});

test('detectColumns: 狭い2段組(約6mm)を警告対象にする', () => {
  const lines = [];
  for (let i = 0; i < 5; i++) lines.push(line(54, 700 - i * 15, 200, `左列テキスト${i}`));
  for (let i = 0; i < 5; i++) lines.push(line(271, 700 - i * 15, 200, `右列テキスト${i}`)); // 隙間17pt≈6mm
  const result = detectColumns(lines);
  assert.equal(result.layout, 'two-column-narrow');
  assert.ok(result.gutterMm > 5.5 && result.gutterMm < 6.5, JSON.stringify(result));
});

test('detectColumns: 広いガター(約23mm)はinfo扱いの2段組', () => {
  const lines = [];
  for (let i = 0; i < 5; i++) lines.push(line(54, 700 - i * 15, 180, `左${i}`));
  for (let i = 0; i < 5; i++) lines.push(line(300, 700 - i * 15, 180, `右${i}`));
  const result = detectColumns(lines);
  assert.equal(result.layout, 'two-column');
});

test('detectColumns: 1段組・右余白の1行・行数不足は2段組にしない', () => {
  const single = [];
  for (let i = 0; i < 10; i++) single.push(line(54, 700 - i * 15, 400, `本文${i}`));
  assert.equal(detectColumns(single).layout, 'single-column');
  const marginNote = [...single, line(560, 60, 40, '3')];
  assert.equal(detectColumns(marginNote).layout, 'single-column');
  const few = [line(54, 700, 200, 'a'), line(271, 700, 200, 'b')];
  assert.equal(detectColumns(few).layout, 'single-column');
});

test('detectColumns: 両段をまたぐ見出しがあっても2段組を検出', () => {
  const lines = [line(54, 760, 500, '全体の見出し')];
  for (let i = 0; i < 5; i++) lines.push(line(54, 600 - i * 15, 200, `左${i}`));
  for (let i = 0; i < 5; i++) lines.push(line(271, 600 - i * 15, 200, `右${i}`));
  assert.equal(detectColumns(lines).layout, 'two-column-narrow');
});

const MUPDF = path.join(process.env.ORGIAST_HOME || os.homedir(), '.claude', 'pdf-render', 'node_modules', 'mupdf', 'dist', 'mupdf.js');
const hasMupdf = () => fs.existsSync(MUPDF);

test('inspectPdfLayout: 2段組・画像ページ・白紙を実PDFで分類', { skip: hasMupdf() ? false : `mupdf未導入: ${MUPDF}` }, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-insp-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const twoColLines = [];
  for (let i = 0; i < 6; i++) twoColLines.push({ x: 54, y: 700 - i * 15, text: `LEFT_COLUMN_${i}_ABCDEFGHIJKLMNOP` });
  for (let i = 0; i < 6; i++) twoColLines.push({ x: 271, y: 700 - i * 15, text: `RIGHT_COLUMN_${i}_ABCDEFGHIJKLMN` });
  const file = path.join(root, 'mixed.pdf');
  fs.writeFileSync(file, makePdf([
    { lines: [{ x: 54, y: 700, text: '普通の1段組テキストページです。' }] },
    { lines: twoColLines },
    { image: true },
    {},
  ]));
  const result = await inspectPdfLayout(file);
  assert.equal(result.pageCount, 4);
  assert.equal(result.blocked, true);
  assert.ok(result.warnings.some(w => w.type === 'narrow-two-column' && w.page === 2), JSON.stringify(result.warnings));
  assert.ok(result.warnings.some(w => w.type === 'scanned-image' && w.page === 3), JSON.stringify(result.warnings));
  assert.ok(result.warnings.some(w => w.type === 'blank-page' && w.page === 4), JSON.stringify(result.warnings));
  assert.equal(result.pageResults[0].warnings.length, 0);
  const partial = await inspectPdfLayout(file, { pages: [1, 2] });
  assert.equal(partial.inspectedPages, 2);
  assert.ok(partial.warnings.every(w => w.page <= 2));
  await assert.rejects(
    () => inspectPdfLayout(file, { pages: [1, 5] }),
    /PDFは4ページ.*範囲外: 5/,
  );
});

test('structuredLines: asJSON の文字列・オブジェクト両対応・画像ブロック除外', () => {
  const structured = { asJSON: () => JSON.stringify({ blocks: [{ type: 'text', lines: [{ bbox: { x: 1, y: 2, w: 3, h: 4 }, text: 'a' }] }] }) };
  assert.deepEqual(structuredLines(structured), [{ bbox: { x: 1, y: 2, w: 3, h: 4 }, text: 'a' }]);
  const structured2 = { asJSON: () => ({ blocks: [{ type: 'image' }, { type: 'text', lines: [] }] }) };
  assert.deepEqual(structuredLines(structured2), []);
});
