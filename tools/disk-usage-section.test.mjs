import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  appendUsageReport,
  formatDiskUsageMarkdown,
  formatUsageDiskMarkdown,
  loadOrScanTopFolders,
  parseArgs,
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

test('既存内容の末尾へ空行1つを挟んで節を追記する', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'disk-usage-append-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const outputPath = join(dir, 'usage-018.md');
  writeFileSync(outputPath, '# 既存\n\n既存の内容\n\n', 'utf8');
  appendUsageReport(outputPath, '## ディスク空き容量 2026/12/16 20:15 JST\n\n- C: 空き 100.0 GB\n');
  assert.equal(
    readFileSync(outputPath, 'utf8'),
    '# 既存\n\n既存の内容\n\n## ディスク空き容量 2026/12/16 20:15 JST\n\n- C: 空き 100.0 GB\n',
  );
});

test('2回連続で呼んでもディスク節が1個しか残らない', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'disk-usage-append-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const outputPath = join(dir, 'usage-999.md');
  writeFileSync(outputPath, '## 最新\n\n- 使用率: 10.0%\n', 'utf8');
  appendUsageReport(outputPath, '## ディスク空き容量 2026/12/17 09:42 JST\n\n- C: 空き 35.1 GB\n');
  appendUsageReport(outputPath, '## ディスク空き容量 2026/12/18 06:20 JST\n\n- C: 空き 30.0 GB\n');
  const final = readFileSync(outputPath, 'utf8');
  const occurrences = final.match(/^## ディスク空き容量/gm) || [];
  assert.equal(occurrences.length, 1);
  assert.doesNotMatch(final, /09:42/);
  assert.match(final, /30\.0 GB/);
  assert.match(final, /- 使用率: 10\.0%/);
});

test('追記先が無ければ新規作成する', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'disk-usage-append-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const outputPath = join(dir, 'nested', 'usage-018.md');
  appendUsageReport(outputPath, '## ディスク空き容量 2026/12/16 20:15 JST\n');
  assert.equal(readFileSync(outputPath, 'utf8'), '## ディスク空き容量 2026/12/16 20:15 JST\n');
});

test('usage追記用だけ見出しに日時とJSTを付ける', () => {
  const now = new Date('2026-12-16T11:15:00.000Z');
  const sectionMarkdown = formatDiskUsageMarkdown({ drives: [], top: [], now });
  const usageMarkdown = formatUsageDiskMarkdown(sectionMarkdown, now);
  assert.equal(sectionMarkdown.split('\n')[0], '## ディスク空き容量');
  assert.equal(usageMarkdown.split('\n')[0], '## ディスク空き容量 2026/12/16 20:15 JST');
});

test('--append-usageを付けないと追記モードにならない', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'disk-usage-no-append-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const outputPath = join(dir, 'usage-018.md');
  writeFileSync(outputPath, '変更しない\n', 'utf8');
  assert.equal(parseArgs(['--pc', '018', '--force']).appendUsage, false);
  assert.equal(readFileSync(outputPath, 'utf8'), '変更しない\n');
});

test('--append-usageは--pcと--forceに併用できる', () => {
  assert.deepEqual(parseArgs(['--pc', '018', '--force', '--append-usage']), {
    pc: '018',
    force: true,
    appendUsage: true,
  });
});
