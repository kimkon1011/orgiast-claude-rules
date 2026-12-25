import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  toCp932, trimCp932, csvRow, csvEscape, formatCsvDate,
  formatSummary, formatPayee, generateCsvRows, generateCsv,
  normalizeExtraction, needsReview, EXTRACT_PROMPT,
  LEDGER_HEADER, MAX_RETRY, CSV_MAX_BYTES, TARGET_MIMES,
} from './lahaina-receipt-intake.mjs';

// ─── CP932 変換 ─────────────────────────────────────
test('CP932: ASCII文字はそのまま', () => {
  const buf = toCp932('abc123');
  assert.equal(buf.toString('ascii'), 'abc123');
});

test('CP932: 日本語文字が変換される', () => {
  const buf = toCp932('株式会社');
  // Should produce multi-byte Shift_JIS sequence
  assert.ok(buf.length > 4);
  // All bytes should be non-NUL
  assert.ok(!buf.some(b => b === 0));
});

test('CP932: 変換できない文字は?に置換', () => {
  const buf = toCp932('abc☀xyz'); // ☀ (sun symbol) not in CP932
  assert.equal(buf.toString('ascii'), 'abc?xyz');
});

test('CP932: 全角記号の正規化フォールバック', () => {
  const buf = toCp932('ＡＢＣ'); // Fullwidth ABC
  assert.equal(new TextDecoder('shift_jis').decode(buf), 'ＡＢＣ');
});

test('trimCp932: バイト数制限でカット', () => {
  const buf = trimCp932('abcde', 3);
  assert.equal(buf.toString('ascii'), 'abc');
});

test('trimCp932: 日本語のバイト数制限', () => {
  const buf = trimCp932('株式会社テスト', 10);
  // Each Japanese char is 2 bytes in CP932, so 10 bytes = 5 chars
  assert.ok(buf.length <= 10);
});

// ─── CSV エスケープ ──────────────────────────────────
test('csvEscape: 通常の値はそのまま', () => {
  assert.equal(csvEscape('abc'), 'abc');
});

test('csvEscape: カンマを含む値は引用', () => {
  assert.equal(csvEscape('a,b'), '"a,b"');
});

test('csvEscape: 引用符を含む値は二重化', () => {
  assert.equal(csvEscape('a"b'), '"a""b"');
});

// ─── CSV 行 ─────────────────────────────────────────
test('csvRow: CRLFで終わる', () => {
  const line = csvRow(['a', 'b', 'c']);
  assert.equal(line, 'a,b,c\r\n');
});

test('csvRow: カンマを含む値のエスケープ', () => {
  const line = csvRow(['a,b', 'c']);
  assert.equal(line, '"a,b",c\r\n');
});

// ─── 日付書式 ───────────────────────────────────────
test('formatCsvDate: YYYY-MM-DD → YYYY/M/D', () => {
  assert.equal(formatCsvDate('2024-01-05'), '2024/1/5');
});

test('formatCsvDate: null は空文字', () => {
  assert.equal(formatCsvDate(null), '');
});

test('formatCsvDate: 不正な日付は空文字', () => {
  assert.equal(formatCsvDate('abc'), '');
});

// ─── 摘要 ───────────────────────────────────────────
test('formatSummary: 科目+支払先+摘要を結合', () => {
  const buf = formatSummary('消耗品費', '株式会社A', '文房具');
  assert.ok(buf.includes('消耗品費'));
  assert.ok(buf.includes('株式会社A'));
  assert.ok(buf.includes('文房具'));
});

test('formatSummary: 80バイト以内', () => {
  const long = 'あ'.repeat(50);
  const buf = formatSummary('消耗品費', long, 'テスト');
  assert.ok([...buf].length <= 80);
});

// ─── 取引先名 ───────────────────────────────────────
test('formatPayee: 15バイト以内', () => {
  const buf = formatPayee('株式会社テスト', 15);
  assert.ok([...buf].length <= 15);
});

test('formatPayee: 短い名前はそのまま', () => {
  const buf = formatPayee('株式会社A', 15);
  assert.equal(buf, '株式会社A');
});

// ─── CSV 行生成 ─────────────────────────────────────
test('generateCsvRows: 10%のみの行', () => {
  const rows = generateCsvRows([{
    状態: 'CSV化済', 取引日: '2024-01-15', 税込金額: '1100',
    '10%対象額': '100', '8%対象額': '0',
    推定科目: '消耗品費', 支払先: '株式会社A', 摘要: '文房具',
    登録番号: 'T1234567890123', CSV月: '2024-01',
  }]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].date, '2024/1/15');
  assert.equal(rows[0].withdrawal, 1100);
  assert.equal(rows[0].taxRate, ''); // 10% = empty
  assert.equal(rows[0].invoiceType, '適格'); // has invoice reg number
});

test('generateCsvRows: 8%のみの行は※', () => {
  const rows = generateCsvRows([{
    状態: 'CSV化済', 取引日: '2024-01-15', 税込金額: '550',
    '10%対象額': '0', '8%対象額': '50',
    推定科目: '仕入高', 支払先: '(株)テスト', 摘要: '仕入れ',
    登録番号: '', CSV月: '2024-01',
  }]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].taxRate, '※');
  assert.equal(rows[0].invoiceType, '区分記載');
});

test('generateCsvRows: 8%+10%混在は2行に分割', () => {
  const rows = generateCsvRows([{
    状態: 'CSV化済', 取引日: '2024-01-15', 税込金額: '1650',
    '10%対象額': '1000', '8%対象額': '650',
    推定科目: '雑費', 支払先: 'テスト商店', 摘要: '混在購入',
    登録番号: '', CSV月: '2024-01',
  }]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].withdrawal, 650);
  assert.equal(rows[0].taxRate, '※');
  assert.equal(rows[1].withdrawal, 1000);
  assert.equal(rows[1].taxRate, '');
});

test('generateCsvRows: 状態=CSV化済以外はスキップ', () => {
  const rows = generateCsvRows([{
    状態: '要確認', 取引日: '2024-01-15', 税込金額: '1100',
    '10%対象額': '100', '8%対象額': '0',
    推定科目: '消耗品費', 支払先: '株式会社A', 摘要: '',
    登録番号: '', CSV月: '2024-01',
  }]);
  assert.equal(rows.length, 0);
});

// ─── CSV 全体生成 ───────────────────────────────────
test('generateCsv: 完全なCSVが生成される', () => {
  const parts = generateCsv([{
    状態: 'CSV化済', 取引日: '2024-01-15', 税込金額: '1100',
    '10%対象額': '100', '8%対象額': '0',
    推定科目: '消耗品費', 支払先: '株式会社A', 摘要: '文房具',
    登録番号: 'T1234567890123', CSV月: '2024-01',
  }], '2024-01');
  assert.ok(parts);
  assert.equal(parts.length, 1);
  const csv = new TextDecoder('shift_jis').decode(parts[0].content);
  assert.ok(csv.includes('日付'));
  assert.ok(csv.includes('2024/1/15'));
  assert.ok(csv.includes('1100'));
  assert.ok(csv.endsWith('\r\n'));
});

test('generateCsv: 月でフィルタ', () => {
  const parts = generateCsv([
    { 状態: 'CSV化済', 取引日: '2024-01-15', 税込金額: '1100', '10%対象額': '100', '8%対象額': '0', 推定科目: '消耗品費', 支払先: 'A', 摘要: '', 登録番号: '', CSV月: '2024-01' },
    { 状態: 'CSV化済', 取引日: '2024-02-15', 税込金額: '2200', '10%対象額': '200', '8%対象額': '0', 推定科目: '旅費交通費', 支払先: 'B', 摘要: '', 登録番号: '', CSV月: '2024-02' },
  ], '2024-01');
  assert.equal(parts.length, 1);
  const csv = new TextDecoder('shift_jis').decode(parts[0].content);
  assert.ok(csv.includes('1100'));
  assert.ok(!csv.includes('2200'));
});

test('generateCsv: 該当行なしはnull', () => {
  const parts = generateCsv([], '2024-01');
  assert.equal(parts, null);
});

// ─── 列数一定の確認 ─────────────────────────────────
test('CSV: 全行同じ列数（8列）', () => {
  const parts = generateCsv([{
    状態: 'CSV化済', 取引日: '2024-01-15', 税込金額: '1100',
    '10%対象額': '100', '8%対象額': '0',
    推定科目: '消耗品費', 支払先: '株式会社A', 摘要: '文房具',
    登録番号: 'T1234567890123', CSV月: '2024-01',
  }], '2024-01');
  const csv = new TextDecoder('shift_jis').decode(parts[0].content);
  const lines = csv.split(/\r?\n/).filter(Boolean);
  for (const line of lines) {
    const count = line.split(',').length;
    assert.equal(count, 8, `Expected 8 columns, got ${count}: ${line}`);
  }
});

// ─── 正常化 ─────────────────────────────────────────
test('normalizeExtraction: 正常な値', () => {
  const result = normalizeExtraction({
    documentType: 'レシート',
    transactionDate: '2024-01-15',
    payee: '株式会社テスト',
    amount: 1100,
    tax10Percent: 100,
    tax8Percent: 0,
    invoiceRegNumber: 'T1234567890123',
    description: '文房具',
    estimatedAccount: '消耗品費',
    confidence: 'high',
  });
  assert.equal(result.documentType, 'レシート');
  assert.equal(result.transactionDate, '2024-01-15');
  assert.equal(result.amount, 1100);
  assert.equal(result.invoiceRegNumber, 'T1234567890123');
  assert.equal(result.estimatedAccount, '消耗品費');
  assert.equal(result.confidence, 'high');
});

test('normalizeExtraction: 単一税率の消費税額を税込対象額に補正', () => {
  const result = normalizeExtraction({ amount: 890, tax10Percent: 81, tax8Percent: 0 });
  assert.equal(result.tax10Percent, 890);
  assert.equal(result.tax8Percent, 0);
});

test('normalizeExtraction: 混在税率の不一致は要確認、2円差は許容', () => {
  const base = { transactionDate: '2024-01-15', payee: 'A', amount: 890, tax10Percent: 500, tax8Percent: 300 };
  const mismatch = normalizeExtraction(base);
  assert.ok(needsReview(mismatch));
  assert.equal(mismatch.tax10Percent, 500);
  assert.equal(mismatch.tax8Percent, 300);
  assert.equal(needsReview(normalizeExtraction({ ...base, tax8Percent: 388 })), false);
});

test('normalizeExtraction: 不明な値はデフォルト', () => {
  const result = normalizeExtraction({
    documentType: '不明',
    amount: 'abc',
    estimatedAccount: '架空科目',
    confidence: '超高',
  });
  assert.equal(result.documentType, 'その他');
  assert.equal(result.amount, null);
  assert.equal(result.estimatedAccount, '雑費');
  assert.equal(result.confidence, 'low');
});

test('normalizeExtraction: 金額の端数は丸め', () => {
  const result = normalizeExtraction({ amount: 1100.7 });
  assert.equal(result.amount, 1101);
});

test('normalizeExtraction: 登録番号の形式チェック', () => {
  const valid = normalizeExtraction({ invoiceRegNumber: 'T1234567890123' });
  assert.equal(valid.invoiceRegNumber, 'T1234567890123');
  const invalid = normalizeExtraction({ invoiceRegNumber: 'T123' });
  assert.equal(invalid.invoiceRegNumber, '');
});

// ─── 要確認判定 ─────────────────────────────────────
test('needsReview: 日付欠落で要確認', () => {
  assert.ok(needsReview({ transactionDate: null, amount: 1100, payee: 'A' }));
});

test('needsReview: 金額欠落で要確認', () => {
  assert.ok(needsReview({ transactionDate: '2024-01-15', amount: null, payee: 'A' }));
});

test('needsReview: 支払先欠落で要確認', () => {
  assert.ok(needsReview({ transactionDate: '2024-01-15', amount: 1100, payee: null }));
});

test('needsReview: 全て揃っていれば不要', () => {
  assert.ok(!needsReview({ transactionDate: '2024-01-15', amount: 1100, payee: 'A' }));
});

// ─── サンプル生成のテスト ────────────────────────────
test('generateSample: CSVファイルが生成される', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lahaina-sample-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const { generateSample } = await import('./lahaina-receipt-intake.mjs');
  const result = await generateSample({ outputDir: tmpDir, month: '2024-01' });
  assert.ok(result);
  assert.ok(result.files.length >= 1);
  assert.ok(fs.existsSync(result.files[0]));
});

// ─── CP932 バイト列の検証 ──────────────────────────
test('CSV: CP932 バイト列であること', () => {
  const parts = generateCsv([{
    状態: 'CSV化済', 取引日: '2024-01-15', 税込金額: '1100',
    '10%対象額': '100', '8%対象額': '0',
    推定科目: '消耗品費', 支払先: '株式会社テスト', 摘要: 'テスト',
    登録番号: '', CSV月: '2024-01',
  }], '2024-01');
  const buf = parts[0].content;
  // Verify it's valid Shift_JIS by decoding it back
  const dec = new TextDecoder('shift_jis');
  const decoded = dec.decode(buf);
  assert.ok(decoded.includes('消耗品費'));
  assert.ok(decoded.includes('株式会社テスト'));
});

// ─── 定数テスト ─────────────────────────────────────
test('LEDGER_HEADER: 19列', () => {
  assert.equal(LEDGER_HEADER.length, 19);
});

test('TARGET_MIMES: PDF/JPEG/PNG のみ', () => {
  assert.ok(TARGET_MIMES.has('application/pdf'));
  assert.ok(TARGET_MIMES.has('image/jpeg'));
  assert.ok(TARGET_MIMES.has('image/png'));
  assert.equal(TARGET_MIMES.has('image/heic'), false);
  assert.equal(TARGET_MIMES.has('text/plain'), false);
});

test('MAX_RETRY: 3', () => {
  assert.equal(MAX_RETRY, 3);
});

test('EXTRACT_PROMPT: JSONスキーマを含む', () => {
  assert.ok(EXTRACT_PROMPT.includes('documentType'));
  assert.ok(EXTRACT_PROMPT.includes('transactionDate'));
  assert.ok(EXTRACT_PROMPT.includes('amount'));
  assert.ok(EXTRACT_PROMPT.includes('estimatedAccount'));
});

// ─── 200KB分割テスト ───────────────────────────────
test('CSV: 200KB超で分割される', () => {
  const manyRows = [];
  for (let i = 0; i < 5000; i++) {
    manyRows.push({
      状態: 'CSV化済', 取引日: '2024-01-15', 税込金額: String(1000 + i),
      '10%対象額': String(100 + (i % 100)), '8%対象額': '0',
      推定科目: '消耗品費', 支払先: '株式会社テスト', 摘要: 'テストデータ',
      登録番号: '', CSV月: '2024-01',
    });
  }
  const parts = generateCsv(manyRows, '2024-01');
  assert.ok(parts.length >= 1);
  for (const part of parts) {
    assert.ok(part.content.length <= CSV_MAX_BYTES + 1000, `Part too large: ${part.content.length}`);
  }
  if (parts.length > 1) {
    assert.ok(parts[1].name.includes('_part2'));
  }
});

// ─── 重複の疑い ─────────────────────────────────────
test('generateCsvRows: 重複の疑いはCSVに含めない', () => {
  const rows = generateCsvRows([{
    状態: '重複の疑い', 取引日: '2024-01-15', 税込金額: '1100',
    '10%対象額': '100', '8%対象額': '0',
    推定科目: '消耗品費', 支払先: '株式会社A', 摘要: '',
    登録番号: '', CSV月: '2024-01',
  }]);
  assert.equal(rows.length, 0);
});

test('generateCsvRows: 要確認はCSVに含めない', () => {
  const rows = generateCsvRows([{
    状態: '要確認', 取引日: '2024-01-15', 税込金額: '1100',
    '10%対象額': '100', '8%対象額': '0',
    推定科目: '消耗品費', 支払先: '株式会社A', 摘要: '',
    登録番号: '', CSV月: '2024-01',
  }]);
  assert.equal(rows.length, 0);
});

test('generateCsvRows: 非対応はCSVに含めない', () => {
  const rows = generateCsvRows([{
    状態: '非対応', 取引日: '2024-01-15', 税込金額: '1100',
    '10%対象額': '100', '8%対象額': '0',
    推定科目: '消耗品費', 支払先: '株式会社A', 摘要: '',
    登録番号: '', CSV月: '2024-01',
  }]);
  assert.equal(rows.length, 0);
});

test('generateCsvRows: OCR失敗はCSVに含めない', () => {
  const rows = generateCsvRows([{
    状態: 'OCR失敗', 取引日: '2024-01-15', 税込金額: '1100',
    '10%対象額': '100', '8%対象額': '0',
    推定科目: '消耗品費', 支払先: '株式会社A', 摘要: '',
    登録番号: '', CSV月: '2024-01',
  }]);
  assert.equal(rows.length, 0);
});
test('Drive list requests all metadata, paginates, and excludes folders', async () => {
  const { listReceiptFiles } = await import('./lahaina-receipt-intake.mjs');
  const urls = [];
  const files = await listReceiptFiles('token', 'parent', { fetchImpl: async url => { urls.push(new URL(url)); return { ok: true, json: async () => urls.length === 1 ? { files: [{ id: 'a', name: 'a.heic', mimeType: 'image/heic' }, { id: 'b', name: '弥生取込CSV', mimeType: 'application/vnd.google-apps.folder' }], nextPageToken: 'next' } : { files: [{ id: 'c', name: 'c.pdf', mimeType: 'application/pdf' }] } }; } });
  assert.deepEqual(files.map(f => f.id), ['a', 'c']);
  for (const field of ['md5Checksum', 'createdTime', 'modifiedTime', 'webViewLink', 'lastModifyingUser(displayName,emailAddress)', 'trashed']) assert.ok(urls[0].searchParams.get('fields').includes(field));
  assert.equal(urls[1].searchParams.get('pageToken'), 'next');
});
test('multipart create and update retain CP932 bytes', async () => {
  const { uploadCsv } = await import('./lahaina-receipt-intake.mjs');
  const content = toCp932('領収書,123\r\n');
  for (const fileId of [undefined, 'existing']) {
    let request;
    await uploadCsv('token', { fileId, name: 'x.csv', parentId: 'folder', content, fetchImpl: async (url, options) => { request = { url, ...options }; return { ok: true, json: async () => ({ id: 'id' }) }; } });
    assert.equal(request.method, fileId ? 'PATCH' : 'POST'); assert.ok(request.body.includes(content)); assert.ok(request.url.includes('uploadType=multipart'));
  }
});
test('CSV months include all eligible months and honor filter', async () => {
  const { csvMonths } = await import('./lahaina-receipt-intake.mjs');
  const rows = [{ 状態: 'CSV化済', CSV月: '2024-01' }, { 状態: 'CSV化済', 取引日: '2024-02-10' }, { 状態: '非対応', CSV月: '2024-03' }];
  assert.deepEqual(csvMonths(rows), ['2024-01', '2024-02']); assert.deepEqual(csvMonths(rows, '2024-02'), ['2024-02']);
});
test('sample produces CP932 only', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lahaina-cp932-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { generateSample } = await import('./lahaina-receipt-intake.mjs');
  await generateSample({ outputDir: dir }); assert.ok(fs.readdirSync(dir).every(n => !n.includes('utf8')));
});

test('OCR retries twice without ledger row and records the third failure once', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lahaina-retry-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { main } = await import('./lahaina-receipt-intake.mjs'); const rows = []; let attempts = 0;
  const deps = { tokenFn: async () => 't', listFn: async () => [{ id: 'x', name: 'x.pdf', mimeType: 'application/pdf' }], sheetClientFn: () => ({}), ensureFn: async () => 'sheet', readFn: async () => [...rows], appendFn: async (_, row) => rows.push(row), downloadFn: async () => Buffer.from('x'), extractFn: async () => { attempts++; throw new Error('offline'); } };
  for (let i = 1; i <= 3; i++) { await main({ statePath: path.join(dir, 'state.json'), deps }); assert.equal(rows.length, i === 3 ? 1 : 0); }
  assert.equal(rows[0].状態, 'OCR失敗'); await main({ statePath: path.join(dir, 'state.json'), deps }); assert.equal(attempts, 3); assert.equal(rows.length, 1);
});
test('unsupported file recorded once and never downloaded or included in CSV', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lahaina-unsupported-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { main } = await import('./lahaina-receipt-intake.mjs'); const rows = [];
  const deps = { tokenFn: async () => 't', listFn: async () => [{ id: 'h', name: 'h.heic', mimeType: 'image/heic' }], sheetClientFn: () => ({}), ensureFn: async () => 'sheet', readFn: async () => [...rows], appendFn: async (_, row) => rows.push(row), downloadFn: async () => { throw new Error('unexpected download'); }, folderFn: async () => { throw new Error('unexpected CSV'); } };
  await main({ statePath: path.join(dir, 'state.json'), deps }); await main({ statePath: path.join(dir, 'state.json'), deps }); assert.equal(rows.length, 1); assert.equal(rows[0].状態, '非対応');
});
test('rebuilds every ledger month even without new files and month limits rebuild', async () => {
  const { main } = await import('./lahaina-receipt-intake.mjs'); const uploads = [];
  const rows = ['2024-01', '2024-02'].map(m => ({ 状態: 'CSV化済', CSV月: m, 取引日: m + '-01', 税込金額: '100' }));
  const deps = { tokenFn: async () => 't', listFn: async () => [], sheetClientFn: () => ({}), ensureFn: async () => 'sheet', readFn: async () => rows, folderFn: async () => ({ id: 'folder' }), findFn: async () => [], uploadFn: async (_, item) => { uploads.push(item.name); return { id: 'csv' }; } };
  await main({ deps }); assert.equal(uploads.length, 2); uploads.length = 0; await main({ deps, month: '2024-02' }); assert.equal(uploads.length, 1); assert.ok(uploads[0].includes('2024-02'));
});


test('malformed Gemini JSON becomes review rather than a retry', async () => {
  const { extractReceiptViaGemini, needsReview } = await import('./lahaina-receipt-intake.mjs');
  const previous = process.env.GEMINI_API_KEY; process.env.GEMINI_API_KEY = 'test';
  try { const extracted = await extractReceiptViaGemini(Buffer.from('x'), 'image/png', { fetchImpl: async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{broken' }] } }] }) }) }); assert.ok(needsReview(extracted)); }
  finally { if (previous === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = previous; }
});

test('Gemini 402 falls back to OpenRouter with PDF and image payloads', async t => {
  const { extractReceiptWithFallback } = await import('./lahaina-receipt-intake.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lahaina-or-'));
  fs.mkdirSync(path.join(dir, '.claude'));
  fs.writeFileSync(path.join(dir, '.claude', 'openrouter.env'), 'export OPENROUTER_API_KEY="fixture-secret"\n');
  const previous = { gemini: process.env.GEMINI_API_KEY, router: process.env.OPENROUTER_API_KEY, model: process.env.LAHAINA_OCR_OPENROUTER_MODEL };
  process.env.GEMINI_API_KEY = 'gemini-fixture'; delete process.env.OPENROUTER_API_KEY; delete process.env.LAHAINA_OCR_OPENROUTER_MODEL;
  t.after(() => { for (const [name, value] of Object.entries({ GEMINI_API_KEY: previous.gemini, OPENROUTER_API_KEY: previous.router, LAHAINA_OCR_OPENROUTER_MODEL: previous.model })) { if (value === undefined) delete process.env[name]; else process.env[name] = value; } fs.rmSync(dir, { recursive: true, force: true }); });
  for (const mime of ['application/pdf', 'image/png']) {
    const requests = [];
    const extracted = await extractReceiptWithFallback(Buffer.from('abc'), mime, { home: dir, filename: 'test.pdf', fetchImpl: async (url, opts) => {
      requests.push({ url, ...opts });
      if (requests.length === 1) return { ok: false, status: 402 };
      return { ok: true, json: async () => ({ choices: [{ message: { content: '{"amount":1100,"confidence":"high"}' } }] }) };
    } });
    assert.equal(extracted.ocrProvider, 'openrouter'); assert.equal(extracted.amount, 1100);
    const body = JSON.parse(requests[1].body); assert.equal(body.model, 'google/gemini-3.8-flash');
    const attachment = body.messages[0].content[1];
    if (mime === 'application/pdf') assert.deepEqual(attachment, { type: 'file', file: { filename: 'test.pdf', file_data: 'data:application/pdf;base64,YWJj' } });
    else assert.deepEqual(attachment, { type: 'image_url', image_url: { url: 'data:image/png;base64,YWJj' } });
    assert.ok(!JSON.stringify(extracted).includes('fixture-secret'));
  }
});

test('both OCR providers fail: retry is recorded without exposing keys', async t => {
  const { main } = await import('./lahaina-receipt-intake.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lahaina-or-fail-'));
  const oldGemini = process.env.GEMINI_API_KEY, oldRouter = process.env.OPENROUTER_API_KEY;
  process.env.GEMINI_API_KEY = 'secret-gemini'; process.env.OPENROUTER_API_KEY = 'secret-router';
  t.after(() => { for (const [name, value] of [['GEMINI_API_KEY', oldGemini], ['OPENROUTER_API_KEY', oldRouter]]) { if (value === undefined) delete process.env[name]; else process.env[name] = value; } fs.rmSync(dir, { recursive: true, force: true }); });
  const rows = []; let calls = 0;
  const deps = { tokenFn: async () => 't', listFn: async () => [{ id: 'x', name: 'x.pdf', mimeType: 'application/pdf' }], sheetClientFn: () => ({}), ensureFn: async () => 'sheet', readFn: async () => rows, appendFn: async (_, row) => rows.push(row), downloadFn: async () => Buffer.from('x') };
  const result = await main({ statePath: path.join(dir, 'state.json'), deps, fetchImpl: async () => { calls++; return { ok: false, status: calls === 1 ? 402 : 503, text: async () => 'secret-gemini secret-router' }; } });
  assert.equal(calls, 2); assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'state.json'))).retries.x, 1); assert.equal(rows.length, 0);
  assert.match(result.errors[0], /retry 1\/3/); assert.doesNotMatch(JSON.stringify(result), /secret-gemini|secret-router/);
});
