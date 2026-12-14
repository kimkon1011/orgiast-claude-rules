import { describe, it } from 'node:test';
import assert from 'node:assert';
import { existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { parsePagesSpec } from './pdf-local-convert.mjs';
import { pdfInspectorAvailable } from './pdf-inspector.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FIXTURE_DIR = resolve(__dirname, '..', 'tests', 'fixtures', 'pdf');

describe('pdf-local-convert', () => {
  describe('parsePagesSpec', () => {
    it('should parse single page', () => {
      assert.deepStrictEqual(parsePagesSpec('3'), [2]);
    });

    it('should parse page range', () => {
      assert.deepStrictEqual(parsePagesSpec('3-5'), [2, 3, 4]);
    });

    it('should parse mixed spec', () => {
      assert.deepStrictEqual(parsePagesSpec('1,3-5,7'), [0, 2, 3, 4, 6]);
    });

    it('should return null for empty spec', () => {
      assert.strictEqual(parsePagesSpec(null), null);
    });

    it('should handle single digit range', () => {
      assert.deepStrictEqual(parsePagesSpec('1-1'), [0]);
    });

    it('should throw on invalid spec', () => {
      assert.throws(() => parsePagesSpec('abc'));
    });
  });

  describe('integration', () => {
    it('should inspect a PDF without converting (check-only)', async (t) => {
      if (!pdfInspectorAvailable()) {
        t.skip('@firecrawl/pdf-inspector 未インストール');
        return;
      }
      const realPdf = 'C:\\Users\\test\\Desktop\\ClaudeCode\\keiri-hub\\scratch\\amazon-invoices\\Amazon_0522_13320_Amazfit_249-1050650-7904613.pdf';
      if (!existsSync(realPdf)) {
        t.skip('テスト用PDFが見つかりません');
        return;
      }
      const mod = await import('./pdf-local-convert.mjs');
      const result = mod.convertPdf(realPdf, { checkOnly: true });
      assert.ok(result.inspection);
      assert.strictEqual(result.converted, null);
      assert.strictEqual(result.inspection.pdfType, 'TextBased');
    });
  });
});