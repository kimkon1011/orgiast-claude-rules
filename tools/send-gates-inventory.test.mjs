import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inventory, markdown } from './send-gates-inventory.mjs';

test('架空の送信入口から循環 import をたどり定義行と案内を取得する', async t => {
  const root = mkdtempSync(join(tmpdir(), 'inventory-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'tools/lib'), { recursive: true });
  writeFileSync(join(root, 'tools/beeper-send.mjs'), "import './lib/check.mjs';");
  // 作り物の import 文。この試験ファイル自身の import と数えられないよう、行き先は組み立てて書く。
  const parentImport = ['..', 'beeper-send.mjs'].join('/');
  writeFileSync(join(root, 'tools/lib/check.mjs'), [
    `import '${parentImport}';`,
    "if (env.SAMPLE_GATE) block('DATE_PAST');",
    "const result = { code: 'UNREAD_IMAGE', severity: 'warning', remedy: '画像を確認' };",
  ].join('\n'));
  const rows = await inventory(root);
  assert.deepEqual(rows[0], { code: 'DATE_PAST', file: 'tools/lib/check.mjs', line: 2,
    severity: '停止', env: ['SAMPLE_GATE'], entries: ['beeper-send'], remedy: '' });
  assert.equal(rows[1].severity, '警告');
  assert.match(markdown(rows), /UNREAD_IMAGE.*check.mjs:3.*画像を確認/);
});
