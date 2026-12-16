import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  formatDiskUsageMarkdown,
  loadOrScanTopFolders,
  sortAndLimitTopFolders,
} from './disk-usage-section.mjs';

test('空き20GB未満のときだけ警告行を出す', () => {
  const low = formatDiskUsageMarkdown({ drives: [{ name: 'C:', freeGb: 19.9, totalGb: 100 }], top: [] });
  const enough = formatDiskUsageMarkdown({ drives: [{ name: 'C:', freeGb: 20, totalGb: 100 }], top: [] });
  assert.match(low, /- 警告: 空きが 20 GB を下回っています/);
  assert.doesNotMatch(enough, /警告:/);
});

test('容量上位フォルダをGB降順の5件に切り詰める', () => {
  const input = [6, 2, 9, 1, 8, 7].map((gb) => ({ path: `C:\\folder-${gb}`, gb }));
  assert.deepEqual(sortAndLimitTopFolders(input).map(({ gb }) => gb), [9, 8, 7, 6, 2]);
});

test('24時間以内のキャッシュでは再スキャンしない', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'disk-usage-cache-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cachePath = join(dir, 'cache.json');
  const now = new Date('2026-12-16T10:00:00.000Z');
  writeFileSync(cachePath, JSON.stringify({
    at: new Date(now.getTime() - 23 * 60 * 60 * 1000).toISOString(),
    top: [{ path: 'C:\\cached', gb: 4 }],
  }));
  let calls = 0;
  const result = loadOrScanTopFolders({ cachePath, now, scanFn: () => { calls += 1; return []; } });
  assert.equal(calls, 0);
  assert.deepEqual(result, [{ path: 'C:\\cached', gb: 4 }]);
});

test('壊れたキャッシュJSONでも落ちずに再スキャンして保存する', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'disk-usage-cache-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cachePath = join(dir, 'cache.json');
  writeFileSync(cachePath, '{broken');
  let calls = 0;
  const result = loadOrScanTopFolders({
    cachePath,
    now: new Date('2026-12-16T10:00:00.000Z'),
    scanFn: () => { calls += 1; return [{ path: 'C:\\rescanned', gb: 3 }]; },
  });
  assert.equal(calls, 1);
  assert.deepEqual(result, [{ path: 'C:\\rescanned', gb: 3 }]);
  assert.doesNotThrow(() => JSON.parse(readFileSync(cachePath, 'utf8')));
});

test('見出しがMarkdownの1行目に来る', () => {
  const markdown = formatDiskUsageMarkdown({ drives: [], top: [] });
  assert.equal(markdown.split('\n')[0], '## ディスク空き容量');
});
