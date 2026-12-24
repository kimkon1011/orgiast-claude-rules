import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const toolsDir = path.dirname(fileURLToPath(import.meta.url));
const bom = Buffer.from([0xef, 0xbb, 0xbf]);

test('tools 配下の PowerShell スクリプトは ASCII または UTF-8 BOM 付き', () => {
  const violations = [];
  function inspect(dir) {
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, item.name);
      if (item.isDirectory()) inspect(file);
      if (!item.isFile() || !/\.ps1$/i.test(item.name)) continue;
      const bytes = fs.readFileSync(file);
      if (!bytes.subarray(0, bom.length).equals(bom) && bytes.some(byte => byte > 0x7f)) {
        violations.push(path.relative(toolsDir, file));
      }
    }
  }
  inspect(toolsDir);
  assert.equal(violations.length, 0, `非 ASCII 文字を含み、UTF-8 BOM がないファイル\n${violations.sort().join('\n')}`);
});
