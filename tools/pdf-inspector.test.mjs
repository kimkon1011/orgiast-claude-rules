import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import { inspectPdf, pdfInspectorAvailable } from './pdf-inspector.mjs';
import { writeFileSync, existsSync, mkdtempSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

let tmpDir;

before(() => {
  tmpDir = mkdtempSync(join(tmpdir(), 'pdf-inspector-test-'));
});

after(() => {
  rmSync(tmpDir, { recursive: true, force: true });
});

/**
 * 単純なテキストベースの最小PDFを生成する。
 * PDFの最小構成: %PDF-1.4 ヘッダ + 1ページのテキストオブジェクト
 */
function createMinimalTextPdf(text = 'Hello World') {
  // 最小限のPDF (1ページ、テキスト含む)
  const pdf = [
    '%PDF-1.4',
    '1 0 obj',
    '<< /Type /Catalog /Pages 2 0 R >>',
    'endobj',
    '2 0 obj',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    'endobj',
    '3 0 obj',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792]',
    '   /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    'endobj',
    '4 0 obj',
    '<< /Length 44 >>',
    'stream',
    'BT /F1 12 Tf 72 720 Td (' + text + ') Tj ET',
    'endstream',
    'endobj',
    '5 0 obj',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    'endobj',
    'xref',
    '0 6',
    '0000000000 65535 f ',
    '0000000009 00000 n ',
    '0000000058 00000 n ',
    '0000000115 00000 n ',
    '0000000266 00000 n ',
    '0000000359 00000 n ',
    'trailer',
    '<< /Size 6 /Root 1 0 R >>',
    'startxref',
    '420',
    '%%EOF',
  ].join('\r\n');
  return Buffer.from(pdf, 'binary');
}

function createSamplePdfFile(name, buffer) {
  const filePath = join(tmpDir, name);
  writeFileSync(filePath, buffer);
  return filePath;
}

const pkgSkip = !pdfInspectorAvailable() && '@firecrawl/pdf-inspector 未インストール';

describe('pdf-inspector', () => {
  it('should detect a text-based PDF', { skip: pkgSkip }, () => {
    const buf = createMinimalTextPdf('Test content for inspection');
    const filePath = createSamplePdfFile('test-text.pdf', buf);
    const result = inspectPdf(filePath);
    assert.strictEqual(result.pdfType, 'TextBased');
    assert.strictEqual(result.pageCount, 1);
    assert.ok(result.confidence > 0);
    assert.ok(Array.isArray(result.pagesNeedingOcr));
    assert.strictEqual(result.pagesNeedingOcr.length, 0);
    assert.ok(Array.isArray(result.warnings));
  });

  it('should return page count correctly', { skip: pkgSkip }, () => {
    const buf = createMinimalTextPdf('Page 1');
    const filePath = createSamplePdfFile('test-pagecount.pdf', buf);
    const result = inspectPdf(filePath);
    assert.strictEqual(result.pageCount, 1);
  });

  it('should report error for non-existent file', () => {
    assert.throws(() => {
      inspectPdf(join(tmpDir, 'non-existent.pdf'));
    }, /ファイルが見つかりません/);
  });

  it('should have correct result structure', { skip: pkgSkip }, () => {
    const buf = createMinimalTextPdf('Structure test');
    const filePath = createSamplePdfFile('test-structure.pdf', buf);
    const result = inspectPdf(filePath);
    assert.ok(typeof result.pdfPath === 'string');
    assert.ok(typeof result.pageCount === 'number');
    assert.ok(typeof result.pdfType === 'string');
    assert.ok(typeof result.processingTimeMs === 'number');
    assert.ok(typeof result.confidence === 'number');
    assert.ok(typeof result.isComplexLayout === 'boolean');
    assert.ok(typeof result.summary === 'object');
    assert.ok(typeof result.summary.hasIssues === 'boolean');
    assert.ok(Array.isArray(result.warnings));
  });

  it('should handle real Amazon invoice PDF', { skip: pkgSkip }, () => {
    const realPdf = 'C:\\Users\\test\\Desktop\\ClaudeCode\\keiri-hub\\scratch\\amazon-invoices\\Amazon_0522_13320_Amazfit_249-1050650-7904613.pdf';
    if (!existsSync(realPdf)) {
      console.log('Skipping: real PDF not found');
      return;
    }
    const result = inspectPdf(realPdf);
    assert.strictEqual(result.pdfType, 'TextBased');
    assert.strictEqual(result.pageCount, 1);
    assert.ok(result.confidence >= 0.5);
  });
});