import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { convertPdf, pickEngine, engineAvailability, runPymupdf4llm } from './pdf-local-convert.mjs';
import { makePdf } from './lib/test-pdf-fixture.mjs';

const ok = status => ({ status });
const ng = () => ({ status: 1 });

test('engineAvailability: PATH上のCLIとpythonモジュールを実際に確かめる', () => {
  const all = engineAvailability({ spawnImpl: () => ok(0) });
  assert.deepEqual(all, { anydoc: true, pymupdf4llm: true, mupdf: fs.existsSync(path.join(os.homedir(), '.claude', 'pdf-render', 'node_modules', 'mupdf', 'dist', 'mupdf.js')) });
  const none = engineAvailability({ spawnImpl: () => ng() });
  assert.equal(none.anydoc, false);
  assert.equal(none.pymupdf4llm, false);
});

test('pickEngine: auto の順とページ絞り時のanydoc除外・未導入エラー', () => {
  assert.equal(pickEngine('auto', { anydoc: true, pymupdf4llm: true, mupdf: true }), 'anydoc');
  assert.equal(pickEngine('auto', { anydoc: false, pymupdf4llm: true, mupdf: true }), 'pymupdf4llm');
  assert.equal(pickEngine('auto', { anydoc: false, pymupdf4llm: false, mupdf: true }), 'mupdf');
  assert.equal(pickEngine('auto', { anydoc: false, pymupdf4llm: true, mupdf: true }, { subset: true }), 'pymupdf4llm');
  assert.equal(pickEngine('auto', { anydoc: true, pymupdf4llm: false, mupdf: true }, { subset: true }), 'mupdf');
  assert.throws(() => pickEngine('anydoc', { anydoc: true }, { subset: true }), /ページ選択/);
  assert.throws(() => pickEngine('anydoc', { anydoc: false, mupdf: true }), /エンジン anydoc/);
  assert.throws(() => pickEngine('auto', { anydoc: false, pymupdf4llm: false, mupdf: false }), /使えるローカル変換エンジン/);
});

const MUPDF = path.join(process.env.ORGIAST_HOME || os.homedir(), '.claude', 'pdf-render', 'node_modules', 'mupdf', 'dist', 'mupdf.js');
const skipIfNoMupdf = fs.existsSync(MUPDF) ? false : `mupdf未導入: ${MUPDF}`;

test('convertPdf: mupdfエンジンでページ絞り変換（必要なページだけAIに渡す）', { skip: skipIfNoMupdf }, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-conv-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'doc.pdf');
  fs.writeFileSync(file, makePdf([
    { lines: [{ x: 54, y: 700, text: 'FIRSTPAGE_TEXT' }] },
    { lines: [{ x: 54, y: 700, text: 'SECONDPAGE_TEXT' }] },
  ]));
  const out = path.join(root, 'slice.md');
  const result = await convertPdf(file, { out, pages: [2], engine: 'mupdf', quiet: true });
  const md = fs.readFileSync(out, 'utf8');
  assert.ok(md.includes('SECONDPAGE_TEXT'), md);
  assert.ok(!md.includes('FIRSTPAGE_TEXT'), md);
  assert.ok(md.includes('<!-- page 2 -->'), md);
  assert.ok(md.includes('engine=mupdf'), md);
  assert.equal(result.engine, 'mupdf');
  assert.equal(result.blocked, false);
});

test('convertPdf: 狭い2段組は警告コメントを残し --strict は止める', { skip: skipIfNoMupdf }, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-strict-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const twoCol = [];
  for (let i = 0; i < 6; i++) twoCol.push({ x: 54, y: 700 - i * 15, text: `LEFT_COLUMN_${i}_ABCDEFGHIJKLMNOP` });
  for (let i = 0; i < 6; i++) twoCol.push({ x: 271, y: 700 - i * 15, text: `RIGHT_COLUMN_${i}_ABCDEFGHIJKLMN` });
  const file = path.join(root, 'twocol.pdf');
  fs.writeFileSync(file, makePdf([{ lines: twoCol }]));
  const out = path.join(root, 'out.md');
  const result = await convertPdf(file, { out, engine: 'mupdf', quiet: true });
  const md = fs.readFileSync(out, 'utf8');
  assert.ok(md.includes('pdf-inspector warning: page 1 narrow-two-column'), md);
  assert.equal(result.blocked, false);
  const strictOut = path.join(root, 'strict.md');
  await assert.rejects(() => convertPdf(file, { out: strictOut, engine: 'mupdf', strict: true, quiet: true }), e => e.code === 'WARN_BLOCKED');
  assert.ok(!fs.existsSync(strictOut));
});

const HAS_ANYDOC = () => spawnSync('anydoc', ['--version'], { windowsHide: true }).status === 0;
test('convertPdf: anydoc（公式CLI）で全ページ変換', { skip: HAS_ANYDOC() ? false : 'anydoc未導入' }, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-anydoc-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'doc.pdf');
  fs.writeFileSync(file, makePdf([{ lines: [{ x: 54, y: 700, text: 'ANYDOC_TEXT_PAGE' }] }]));
  const out = path.join(root, 'anydoc.md');
  const result = await convertPdf(file, { out, engine: 'anydoc', quiet: true });
  assert.equal(result.engine, 'anydoc');
  const md = fs.readFileSync(out, 'utf8');
  assert.ok(md.includes('ANYDOC_TEXT_PAGE'), md);
  assert.ok(md.includes('engine=anydoc'), md);
});

const HAS_PYMUPDF4LLM = () => spawnSync('python', ['-c', 'import pymupdf4llm'], { windowsHide: true }).status === 0;
test('convertPdf: pymupdf4llmエンジンでページ絞り（0基点変換の実測）', { skip: HAS_PYMUPDF4LLM() ? false : 'pymupdf4llm未導入/壊れているPCではskip' }, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-pmu-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'doc.pdf');
  fs.writeFileSync(file, makePdf([
    { lines: [{ x: 54, y: 700, text: 'FIRSTPAGE_TEXT' }] },
    { lines: [{ x: 54, y: 700, text: 'SECONDPAGE_TEXT' }] },
  ]));
  const out = path.join(root, 'slice.md');
  const result = await convertPdf(file, { out, pages: [2], engine: 'pymupdf4llm', quiet: true });
  const md = fs.readFileSync(out, 'utf8');
  assert.ok(md.includes('SECONDPAGE_TEXT'), md);
  assert.ok(!md.includes('FIRSTPAGE_TEXT'), md);
  assert.equal(result.engine, 'pymupdf4llm');
});

test('runPymupdf4llm: 失敗時にエラー（モックspawn）', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-pmufail-'));
  fs.rmSync(root, { recursive: true, force: true });
  assert.throws(() => runPymupdf4llm('missing.pdf', [1], path.join(root, 'x.md'), { spawnImpl: () => ng() }), /pymupdf4llm 変換に失敗/);
});

test('convertPdf: 入力PDF自身を出力先に指定しても上書きしない', { skip: skipIfNoMupdf }, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-same-out-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'doc.pdf');
  const original = makePdf([{ lines: [{ x: 54, y: 700, text: 'KEEP_ORIGINAL_PDF' }] }]);
  fs.writeFileSync(file, original);
  await assert.rejects(
    () => convertPdf(file, { out: file, engine: 'mupdf', quiet: true }),
    /出力先を入力PDFと同じファイルにはできません/,
  );
  assert.deepEqual(fs.readFileSync(file), Buffer.from(original));
});
