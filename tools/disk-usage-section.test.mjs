import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  appendUsageReport,
  formatDiskUsageMarkdown,
  formatUsageDiskMarkdown,
  loadOrScanTopFolders,
  parseArgs,
  readTopFoldersCache,
  runCli,
  sortAndLimitTopFolders,
} from './disk-usage-section.mjs';

test('空き20GB未満のときだけ警告行を出す', () => {
  const low = formatDiskUsageMarkdown({ drives: [{ name: 'C:', freeGb: 19.9, totalGb: 100 }], top: [] });
  const enough = formatDiskUsageMarkdown({ drives: [{ name: 'C:', freeGb: 20, totalGb: 100 }], top: [] });
  assert.match(low, /- 警告: 空きが 20 GB を下回っています/);
  assert.doesNotMatch(enough, /警告:/);
});

test('容量上位フォルダをGB降順の10件に切り詰める', () => {
  const input = [15, 14, 13, 12, 11, 6, 2, 9, 1, 8, 7].map((gb) => ({ path: `C:\\folder-${gb}`, gb }));
  assert.deepEqual(sortAndLimitTopFolders(input).map(({ gb }) => gb), [15, 14, 13, 12, 11, 9, 8, 7, 6, 2]);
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

test('容量上位フォルダが10件に切り詰められる', () => {
  const input = Array.from({ length: 15 }, (_, i) => ({ path: `C:\\folder-${i}`, gb: 15 - i }));
  const result = sortAndLimitTopFolders(input);
  assert.equal(result.length, 10);
  assert.deepEqual(result[0], { path: 'C:\\folder-0', gb: 15 });
  assert.deepEqual(result[9], { path: 'C:\\folder-9', gb: 6 });
});

test('readTopFoldersCacheが25時間前のキャッシュも返し、壊れたJSONではnull', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'disk-usage-cache-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cachePath = join(dir, 'cache.json');

  // Valid cache (even if older than 24 hours)
  const oldDate = new Date(Date.now() - 25 * 60 * 60 * 1000);
  writeFileSync(cachePath, JSON.stringify({
    at: oldDate.toISOString(),
    top: [{ path: 'C:\\test', gb: 5 }]
  }));

  const result = readTopFoldersCache(cachePath);
  assert.ok(result);
  assert.ok(result.at instanceof Date);
  assert.equal(result.top.length, 1);

  // Invalid JSON
  writeFileSync(cachePath, '{invalid');
  assert.equal(readTopFoldersCache(cachePath), null);

  // Non-array top
  writeFileSync(cachePath, JSON.stringify({
    at: new Date().toISOString(),
    top: 'not-an-array'
  }));
  assert.equal(readTopFoldersCache(cachePath), null);
});

test('topNote付きで「前回集計…・再集計中」行が出る／top空・note空で「集計中」が出る', () => {
  // With topNote
  const withNote = formatDiskUsageMarkdown({
    drives: [],
    top: [],
    topNote: '前回集計 2026/12/16 10:00 時点・再集計中'
  });
  assert.match(withNote, /- （前回集計 2026\/12\/16 10:00 時点・再集計中）/);

  // Empty top and empty note
  const empty = formatDiskUsageMarkdown({ drives: [], top: [] });
  assert.match(empty, /- 集計中/);
});

test('runCli相当の流れで、走査関数が呼ばれる前に節ファイルが書かれていること', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'disk-usage-cli-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const toolsDir = join(dir, '.claude', 'tools');
  const cachePath = join(toolsDir, 'disk-usage-cache.json');
  const sectionPath = join(toolsDir, 'disk-test-section.md');

  // Create cache data
  mkdirSync(toolsDir, { recursive: true });
  writeFileSync(cachePath, JSON.stringify({
    at: new Date(Date.now() - 30 * 60 * 1000).toISOString(), // 30 minutes ago
    top: [{ path: 'C:\\cached', gb: 10 }]
  }));

  const originalUserProfile = process.env.USERPROFILE;
  const originalHome = process.env.HOME;
  process.env.USERPROFILE = dir;
  process.env.HOME = dir;
  t.after(() => {
    if (originalUserProfile === undefined) delete process.env.USERPROFILE;
    else process.env.USERPROFILE = originalUserProfile;
    if (originalHome === undefined) delete process.env.HOME;
    else process.env.HOME = originalHome;
  });

  let scanCallCount = 0;

  // Mock functions
  const mockGetDrives = () => [{ name: 'C:', freeGb: 50, totalGb: 100 }];
  const mockScanFn = () => {
    scanCallCount++;
    assert.ok(existsSync(sectionPath), '節ファイルは走査の前に書かれているはず');
    const preliminary = readFileSync(sectionPath, 'utf8');
    assert.match(preliminary, /C: 空き 50\.0 GB/);
    assert.match(preliminary, /C:\\cached 10\.0 GB/);
    assert.match(preliminary, /（前回集計 /);
    assert.match(preliminary, /・再集計中）/);
    return [{ path: 'C:\\scanned', gb: 15 }];
  };

  // Run the CLI
  const result = runCli(['--pc', 'test', '--force'], {
    now: new Date('2026-12-16T10:00:00.000Z'),
    getDrives: mockGetDrives,
    scanFn: mockScanFn
  });

  // Check that scan was called
  assert.equal(scanCallCount, 1, 'Scan should have been called exactly once');
  assert.equal(result.outputPath, sectionPath);

  // Check final content contains scanned data and no preliminary note
  const finalContent = readFileSync(result.outputPath, 'utf8');
  assert.match(finalContent, /C:\\scanned 15\.0 GB/);
  assert.doesNotMatch(finalContent, /再集計中/);
});

test('キャッシュが無い状態の--forceでは走査前に「集計中」を書く', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'disk-usage-cli-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const sectionPath = join(dir, '.claude', 'tools', 'disk-test-section.md');

  const originalUserProfile = process.env.USERPROFILE;
  const originalHome = process.env.HOME;
  process.env.USERPROFILE = dir;
  process.env.HOME = dir;
  t.after(() => {
    if (originalUserProfile === undefined) delete process.env.USERPROFILE;
    else process.env.USERPROFILE = originalUserProfile;
    if (originalHome === undefined) delete process.env.HOME;
    else process.env.HOME = originalHome;
  });

  const mockScanFn = () => {
    assert.ok(existsSync(sectionPath), '節ファイルは走査の前に書かれているはず');
    assert.match(readFileSync(sectionPath, 'utf8'), /  - 集計中/);
    return [];
  };

  const result = runCli(['--pc', 'test', '--force'], {
    now: new Date('2026-12-16T10:00:00.000Z'),
    getDrives: () => [{ name: 'C:', freeGb: 50, totalGb: 100 }],
    scanFn: mockScanFn,
  });

  assert.equal(result.outputPath, sectionPath);
});
