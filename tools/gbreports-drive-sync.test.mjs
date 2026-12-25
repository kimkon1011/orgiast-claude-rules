import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { preserveUsageRecords, syncOne, validatePinnedParent, appendUsageSections, buildModelUsageSection, insertModelUsageSection, ensureDriveFolder, isGwsForbidden, syncData011Tree, resolveDataRoot, formatRate } from './gbreports-drive-sync.mjs';
import { createHash } from 'node:crypto';

const parent = process.env.GREPORTS_FOLDER_ID || '1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi';

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-sync-'));
  const local = join(dir, 'summary.md');
  writeFileSync(local, '# current\n', 'utf8');
  return { dir, local, remoteName: 'summary-011.md' };
}

function deps(overrides = {}) {
  const calls = { search: 0, create: 0, patch: [], logs: [] };
  return {
    calls,
    value: {
      skipEnsureKimEditor: true,
      log: (line) => { calls.logs.push(line); },
      impersonate: 'seisaku-team@orgiast.jp',
      get: async id => ({ id, parents: [parent], trashed: false }),
      search: async () => { calls.search += 1; return []; },
      create: async () => { calls.create += 1; return { id: 'created-id', modifiedTime: '2026-12-12T00:00:00Z' }; },
      patch: async (fileId) => { calls.patch.push(fileId); return { id: fileId, modifiedTime: '2026-12-12T00:00:00Z' }; },
      ...overrides,
    },
  };
}

test('固定 fileId があれば検索せず、その fileId だけを PATCH する', async (t) => {
  const f = fixture(); t.after(() => rmSync(f.dir, { recursive: true, force: true }));
  const state = { [f.remoteName]: { fileId: 'fixed-id', hash: 'old' } };
  const d = deps();
  await syncOne('token', f, state, d.value);
  assert.equal(d.calls.search, 0);
  assert.equal(d.calls.create, 0);
  assert.deepEqual(d.calls.patch, ['fixed-id']);
});

test('名前検索失敗では新規作成しない', async (t) => {
  const f = fixture(); t.after(() => rmSync(f.dir, { recursive: true, force: true }));
  const d = deps({ search: async () => { d.calls.search += 1; throw new Error('HTTP 503'); } });
  await assert.rejects(syncOne('token', f, {}, d.value), /HTTP 503/);
  assert.equal(d.calls.create, 0);
  assert.deepEqual(d.calls.patch, []);
});

test('検索成功0件なら1回だけ作成し fileId を状態へ記録する', async (t) => {
  const f = fixture(); t.after(() => rmSync(f.dir, { recursive: true, force: true }));
  const state = {};
  const d = deps();
  await syncOne('token', f, state, d.value);
  assert.equal(d.calls.search, 2);
  assert.equal(d.calls.create, 1);
  assert.deepEqual(d.calls.patch, []);
  assert.equal(state[f.remoteName].fileId, 'created-id');
});

test('同名複数では API 名義の最新だけを固定して PATCH する', async (t) => {
  const f = fixture(); t.after(() => rmSync(f.dir, { recursive: true, force: true }));
  const state = {};
  const files = [
    { id: 'other-new', modifiedTime: '2026-12-12T03:00:00Z', lastModifyingUser: { emailAddress: 'other@example.com' } },
    { id: 'api-old', modifiedTime: '2026-12-12T01:00:00Z', lastModifyingUser: { emailAddress: 'seisaku-team@orgiast.jp' } },
    { id: 'api-new', modifiedTime: '2026-12-12T02:00:00Z', lastModifyingUser: { emailAddress: 'seisaku-team@orgiast.jp' } },
  ];
  const d = deps({ search: async () => { d.calls.search += 1; return files; } });
  const result = await syncOne('token', f, state, d.value);
  assert.equal(d.calls.create, 0);
  assert.deepEqual(d.calls.patch, ['api-new']);
  assert.equal(state[f.remoteName].fileId, 'api-new');
  assert.deepEqual(result.duplicates, ['other-new', 'api-old', 'api-new']);
  assert.deepEqual(d.calls.logs, ['summary-011.md: 同名重複 selected=api-new ids=other-new,api-old,api-new']);
});

test('PATCH 失敗でも別名や新規ファイルを作らない', async (t) => {
  const f = fixture(); t.after(() => rmSync(f.dir, { recursive: true, force: true }));
  const state = { [f.remoteName]: { fileId: 'fixed-id', hash: 'old' } };
  const d = deps({ patch: async (fileId) => { d.calls.patch.push(fileId); throw new Error('PATCH 500'); } });
  await assert.rejects(syncOne('token', f, state, d.value), /PATCH 500/);
  assert.equal(d.calls.search, 0);
  assert.equal(d.calls.create, 0);
  assert.deepEqual(d.calls.patch, ['fixed-id']);
});

test('退避された固定 ID は内容が同じでも解除して名前検索からやり直す', async t => {
  const f = fixture(); t.after(() => rmSync(f.dir, { recursive: true, force: true }));
  const state = { [f.remoteName]: { fileId: 'archived', hash: createHash('sha256').update('# current\n').digest('hex') } };
  const d = deps({ get: async () => ({ parents: ['archive'] }), search: async () => { d.calls.search++; return [{ id: 'canonical' }]; } });
  await syncOne('token', f, state, d.value);
  assert.equal(d.calls.search, 1);
  assert.deepEqual(d.calls.patch, ['canonical']);
  assert.equal(d.calls.create, 0);
  assert.equal(state[f.remoteName].fileId, 'canonical');
});

for (const mode of ['moved', 'trashed', '404']) test(`固定 ID の ${mode} 後、検索0件なら作成`, async t => {
  const f = fixture(); t.after(() => rmSync(f.dir, { recursive: true, force: true }));
  const state = { [f.remoteName]: { fileId: 'old' } };
  const d = deps({ get: async () => {
    if (mode === '404') throw new Error('404 not found');
    return { parents: mode === 'moved' ? ['archive'] : [parent], trashed: mode === 'trashed' };
  } });
  await syncOne('token', f, state, d.value);
  assert.equal(d.calls.create, 1);
  assert.equal(state[f.remoteName].fileId, 'created-id');
});

test('親取得エラーでは状態を消さず、検索・作成・PATCH しない', async t => {
  const f = fixture(); t.after(() => rmSync(f.dir, { recursive: true, force: true }));
  const state = { [f.remoteName]: { fileId: 'old' } };
  const d = deps({ get: async () => { throw new Error('403 forbidden'); } });
  await assert.rejects(syncOne('token', f, state, d.value), /403/);
  assert.equal(state[f.remoteName].fileId, 'old');
  assert.equal(d.calls.search + d.calls.create + d.calls.patch.length, 0);
});

test('退避後に検索が失敗しても古い固定 ID は状態から除外される', async t => {
  const f = fixture(); t.after(() => rmSync(f.dir, { recursive: true, force: true }));
  const state = { [f.remoteName]: { fileId: 'old' } };
  const d = deps({ get: async () => ({ parents: ['archive'] }), search: async () => { throw new Error('503'); } });
  await assert.rejects(syncOne('token', f, state, d.value), /503/);
  assert.equal(state[f.remoteName], undefined);
  assert.equal(d.calls.create, 0);
});

test('直下で内容も同じなら GET 後スキップ、PATCH しない', async t => {
  const f = fixture(); t.after(() => rmSync(f.dir, { recursive: true, force: true }));
  const state = { [f.remoteName]: { fileId: 'fixed', hash: createHash('sha256').update('# current\n').digest('hex') } };
  let gets = 0;
  const d = deps({ get: async () => { gets++; return { parents: [parent] }; } });
  assert.equal((await syncOne('token', f, state, d.value)).skipped, true);
  assert.equal(gets, 1);
  assert.equal(d.calls.search + d.calls.create + d.calls.patch.length, 0);
});

test('data 同期の親は gb-reports 直下ではなく、そのファイルの同期先', async () => {
  const state = { 'sub/data.json': { fileId: 'data-file' } };
  await validatePinnedParent('token', state, 'sub/data.json', 'data-subfolder', { get: async () => ({ parents: ['data-subfolder'] }) });
  assert.equal(state['sub/data.json'].fileId, 'data-file');
  await validatePinnedParent('token', state, 'sub/data.json', 'data-subfolder', { get: async () => ({ parents: [parent] }) });
  assert.equal(state['sub/data.json'], undefined);
});

// ── appendUsageSections tests ──

test('appendUsageSections: 節ファイルが2つともあるとき、本文の後ろに指定の順で連結される', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-sections-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const base = '- 取得時刻: 2026-12-14 12:00:00 JST\n- 週間使用率: 50%\n- リセット日時: 2026-12-15 00:00:00 JST\n- 理由: なし\n';
  writeFileSync(join(dir, 'cc-usage-099-section.md'), '## Claude Code 使用量\n| 項目 | 値 |\n|---|---|\n| 最大 | 80% |\n', 'utf8');
  writeFileSync(join(dir, 'cheap-ai-aggregate-099-section.md'), '## 安いAI 24時間集計\n| モデル | 回数 |\n|---|---|\n| deepseek | 10 |\n', 'utf8');
  const result = appendUsageSections(base, '099', dir);
  assert.ok(result.includes('## Claude Code 使用量'));
  assert.ok(result.includes('## 安いAI 24時間集計'));
  const ccIdx = result.indexOf('## Claude Code 使用量');
  const cheapIdx = result.indexOf('## 安いAI 24時間集計');
  assert.ok(ccIdx < cheapIdx, 'cc-usage が cheap-ai-aggregate より先に出現する');
});

test('appendUsageSections: disk節を既存2節の末尾に連結する', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-sections-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const base = '- 取得時刻: 2026-12-16 12:00:00 JST\n';
  writeFileSync(join(dir, 'cc-usage-099-section.md'), '## Claude Code 使用量\n', 'utf8');
  writeFileSync(join(dir, 'cheap-ai-aggregate-099-section.md'), '## 安いAI 24時間集計\n', 'utf8');
  writeFileSync(join(dir, 'disk-099-section.md'), '## ディスク空き容量\n- C: 空き 50.0 GB / 全体 100.0 GB\n', 'utf8');
  const result = appendUsageSections(base, '099', dir);
  const ccIdx = result.indexOf('## Claude Code 使用量');
  const cheapIdx = result.indexOf('## 安いAI 24時間集計');
  const diskIdx = result.indexOf('## ディスク空き容量');
  assert.ok(ccIdx < cheapIdx && cheapIdx < diskIdx);
});

test('appendUsageSections: model-usage節をdisk節の後に連結する', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-sections-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const base = '- 取得時刻: 2026-12-16 12:00:00 JST\n';
  writeFileSync(join(dir, 'disk-099-section.md'), '## ディスク空き容量\n- C: 空き 50.0 GB / 全体 100.0 GB\n', 'utf8');
  writeFileSync(join(dir, 'model-usage-099-section.md'), '## 実行モデル記録（当日）\n| 指示 | モデル |\n|---|---|\n| x | codex |\n', 'utf8');
  const result = appendUsageSections(base, '099', dir);
  const diskIdx = result.indexOf('## ディスク空き容量');
  const modelIdx = result.indexOf('## 実行モデル記録（当日）');
  assert.ok(diskIdx !== -1 && modelIdx !== -1 && diskIdx < modelIdx);
});

test('appendUsageSections: 本文に実行モデル節の見出しが既にあればmodel-usage節を二重に足さない', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-sections-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const base = '- 取得時刻: 2026-12-16 12:00:00 JST\n## 実行モデル記録（当日）\n- 既存\n';
  writeFileSync(join(dir, 'model-usage-099-section.md'), '## 実行モデル記録（当日）\n| 指示 | モデル |\n|---|---|\n| x | codex |\n', 'utf8');
  const result = appendUsageSections(base, '099', dir);
  const occurrences = result.split('## 実行モデル記録（当日）').length - 1;
  assert.strictEqual(occurrences, 1);
});

test('appendUsageSections: 節ファイルが1つも無いとき、本文がそのまま返る', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-sections-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const base = '- 取得時刻: 2026-12-14 12:00:00 JST\n- 週間使用率: 50%\n- リセット日時: 2026-12-15 00:00:00 JST\n- 理由: なし\n';
  const result = appendUsageSections(base, '099', dir);
  assert.equal(result, base);
});

test('appendUsageSections: 本文に既に同じ見出しがあるとき、その節が二重に足されない', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-sections-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const base = '- 取得時刻: 2026-12-14 12:00:00 JST\n## Claude Code 使用量\n| 項目 | 値 |\n';
  writeFileSync(join(dir, 'cc-usage-099-section.md'), '## Claude Code 使用量\n| 項目 | 値 |\n| 最大 | 80% |\n', 'utf8');
  const result = appendUsageSections(base, '099', dir);
  const matches = result.match(/## Claude Code 使用量/g);
  assert.equal(matches.length, 1);
});

// ── buildModelUsageSection tests ──

test('buildModelUsageSection: 当日の記録があるとき、節が作られて行が出る', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-mu-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const jsonlPath = join(dir, 'model-usage.jsonl');
  writeFileSync(jsonlPath, [
    '{"ts":"2026-12-14T10:00:00+09:00","model":"opus","cheapAI":"はい: DeepSeek","reason":"テスト作業1"}',
    '{"ts":"2026-12-14T11:00:00+09:00","model":"opus","cheapAI":"はい: DeepSeek","reason":"テスト作業2"}',
    '',
  ].join('\n'), 'utf8');
  const result = buildModelUsageSection('2026-12-14 12:34:56 JST', jsonlPath);
  assert.ok(result.includes('## 実行モデル記録（当日）'), '見出しがある');
  assert.ok(result.includes('- 件数: 2'), '件数2');
  assert.ok(result.includes('モデル=opus'), 'モデル表記が出る');
  assert.ok(result.includes('安いAIに回した: はい: DeepSeek'), '安いAI行が出る');
});

test('buildModelUsageSection: cheapAI が空の行は「未記載」として数えられる', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-mu-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const jsonlPath = join(dir, 'model-usage.jsonl');
  writeFileSync(jsonlPath, [
    '{"ts":"2026-12-14T10:00:00+09:00","model":"opus","cheapAI":"はい: DeepSeek","reason":"テスト"}',
    '{"ts":"2026-12-14T11:00:00+09:00","model":"opus","cheapAI":"","reason":"テスト"}',
    '',
  ].join('\n'), 'utf8');
  const result = buildModelUsageSection('2026-12-14 12:34:56 JST', jsonlPath);
  assert.ok(result.includes('安いAIに回したか: この記録には未記載'), '未記載行が出る');
  assert.ok(result.includes('安いAI欄の未記載: 1件'), '未記載1件と出る');
});

test('buildModelUsageSection: 前日の記録は当日の節に出ない', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-mu-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const jsonlPath = join(dir, 'model-usage.jsonl');
  writeFileSync(jsonlPath, [
    '{"ts":"2026-12-13T23:00:00+09:00","model":"opus","cheapAI":"はい: DeepSeek","reason":"昨日の作業"}',
    '',
  ].join('\n'), 'utf8');
  const result = buildModelUsageSection('2026-12-14 12:34:56 JST', jsonlPath);
  assert.ok(!result.includes('昨日の作業'), '前日の行は含まれない');
  assert.ok(result.includes('- 件数: 0'), '件数0で行が出る');
});

test('buildModelUsageSection: delegation行がstart行のcheapAIを補完する', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-mu-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const jsonlPath = join(dir, 'model-usage.jsonl');
  writeFileSync(jsonlPath, [
    '{"ts":"2026-12-14T10:00:00+09:00","model":"opus","kind":"start","case":"task-1","reason":"開始"}',
    '{"ts":"2026-12-14T10:05:00+09:00","model":"codex","kind":"delegation","case":"task-1","cheapAI":"DeepSeek","reason":"委譲"}',
    '',
  ].join('\n'), 'utf8');
  const result = buildModelUsageSection('2026-12-14 12:34:56 JST', jsonlPath);
  assert.ok(result.includes('安いAIに回した: DeepSeek'), '委譲行のcheapAIがstart行を補完');
  assert.ok(result.includes('- 件数: 2'), '2行（start+delegation）');
  assert.ok(result.includes('安いAI欄の未記載: 0件'), '未記載0');
});

test('buildModelUsageSection: start行自身にcheapAIがあればそれを表示', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-mu-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const jsonlPath = join(dir, 'model-usage.jsonl');
  writeFileSync(jsonlPath, [
    '{"ts":"2026-12-14T10:00:00+09:00","model":"opus","kind":"start","case":"task-1","cheapAI":"はい: DeepSeek","reason":"開始"}',
    '',
  ].join('\n'), 'utf8');
  const result = buildModelUsageSection('2026-12-14 12:34:56 JST', jsonlPath);
  assert.ok(result.includes('安いAIに回した: はい: DeepSeek'), 'start行自身のcheapAI');
  assert.ok(result.includes('- 件数: 1'), '1行');
  assert.ok(result.includes('安いAI欄の未記載: 0件'), '未記載0');
});

test('buildModelUsageSection: 委譲もcheapAIも無ければ未記載1件', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-mu-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const jsonlPath = join(dir, 'model-usage.jsonl');
  writeFileSync(jsonlPath, [
    '{"ts":"2026-12-14T10:00:00+09:00","model":"opus","kind":"start","case":"task-1","reason":"開始"}',
    '',
  ].join('\n'), 'utf8');
  const result = buildModelUsageSection('2026-12-14 12:34:56 JST', jsonlPath);
  assert.ok(result.includes('安いAIに回したか: この記録には未記載'), '未記載表示');
  assert.ok(result.includes('安いAI欄の未記載: 1件'), '未記載1件');
});

test('buildModelUsageSection: 同じcaseの再起動2回がそれぞれ正しい委譲行に対応', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-mu-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const jsonlPath = join(dir, 'model-usage.jsonl');
  writeFileSync(jsonlPath, [
    '{"ts":"2026-12-14T10:00:00+09:00","model":"opus","kind":"start","case":"task-1","reason":"開始"}',
    '{"ts":"2026-12-14T10:05:00+09:00","model":"codex","kind":"delegation","case":"task-1","cheapAI":"DeepSeek","reason":"委譲"}',
    '{"ts":"2026-12-14T10:10:00+09:00","model":"opus","kind":"start","case":"task-1","reason":"再開"}',
    '{"ts":"2026-12-14T10:15:00+09:00","model":"codex","kind":"delegation","case":"task-1","cheapAI":"Gemini","reason":"委譲"}',
    '',
  ].join('\n'), 'utf8');
  const result = buildModelUsageSection('2026-12-14 12:34:56 JST', jsonlPath);
  const cheapLines = result.split('\n').filter(l => l.includes('安いAI'));
  assert.ok(cheapLines.some(l => l.includes('DeepSeek')), '最初のstartはDeepSeek');
  assert.ok(cheapLines.some(l => l.includes('Gemini')), '2回目のstartはGemini');
  assert.ok(result.includes('- 件数: 4'), '4行');
  assert.ok(result.includes('安いAI欄の未記載: 0件'), '未記載0');
});

test('buildModelUsageSection: 日またぎでstart行が翌日の委譲行を参照する', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-mu-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const jsonlPath = join(dir, 'model-usage.jsonl');
  writeFileSync(jsonlPath, [
    '{"ts":"2026-12-13T23:50:00+09:00","model":"opus","kind":"start","case":"task-1","reason":"夜間開始"}',
    '{"ts":"2026-12-14T00:10:00+09:00","model":"codex","kind":"delegation","case":"task-1","cheapAI":"DeepSeek","reason":"委譲"}',
    '',
  ].join('\n'), 'utf8');
  // 12/13の視点: start行(23:50)が翌日0:10の委譲行を参照できる
  const result = buildModelUsageSection('2026-12-13 23:55:00 JST', jsonlPath);
  assert.ok(result.includes('DeepSeek'), '翌日の委譲行を参照');
  assert.ok(result.includes('- 件数: 1'), '1行（start行のみ）');
  assert.ok(result.includes('安いAI欄の未記載: 0件'), '未記載0');
});

test('buildModelUsageSection: cheapAIが「未記載」で始まる行は未記載に数える', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-mu-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const jsonlPath = join(dir, 'model-usage.jsonl');
  writeFileSync(jsonlPath, [
    '{"ts":"2026-12-14T10:00:00+09:00","model":"opus","cheapAI":"未記載（何らかの理由）","reason":"テスト"}',
    '',
  ].join('\n'), 'utf8');
  const result = buildModelUsageSection('2026-12-14 12:34:56 JST', jsonlPath);
  assert.ok(result.includes('安いAIに回したか: この記録には未記載'), '未記載表示');
  assert.ok(result.includes('安いAI欄の未記載: 1件'), '未記載1件');
});

test('buildModelUsageSection: 「回した」で始まる値は接頭辞が「安いAI:」になる', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-mu-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const jsonlPath = join(dir, 'model-usage.jsonl');
  writeFileSync(jsonlPath, [
    '{"ts":"2026-12-14T10:00:00+09:00","model":"opus","cheapAI":"回した: DeepSeek","reason":"テスト"}',
    '',
  ].join('\n'), 'utf8');
  const result = buildModelUsageSection('2026-12-14 12:34:56 JST', jsonlPath);
  assert.ok(result.includes('安いAI: 回した: DeepSeek'), '接頭辞が「安いAI:」');
  assert.ok(!result.includes('安いAIに回した'), '旧接頭辞は出現しない');
});

test('insertModelUsageSection: 理由行がない場合も実行モデル記録を末尾に残す', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-mu-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const result = insertModelUsageSection('# 使用量\n', '2026-12-14 12:34:56 JST', join(dir, 'missing.jsonl'));
  assert.ok(result.startsWith('# 使用量\n## 実行モデル記録（当日）\n'));
});

test('insertModelUsageSection: 理由行の直後に記録を挿入し、作業名の $& をそのまま残す', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-mu-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'model-usage.jsonl');
  writeFileSync(path, JSON.stringify({ ts: '2026-12-14T10:00:00+09:00', reason: '$&' }));
  const result = insertModelUsageSection('- 理由: 取得済み\n## 詳細', '2026-12-14 12:34:56 JST', path);
  assert.ok(result.startsWith('- 理由: 取得済み\n## 実行モデル記録（当日）\n'));
  assert.ok(result.includes('作業=$&'));
  assert.ok(result.endsWith('\n## 詳細'));
});

// ── GWS 403 フォールバックのテスト ────────────────────────────────

function mockRes(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) };
}

test('isGwsForbidden: GWS 403 のエラーメッセージを検出する', () => {
  assert.ok(isGwsForbidden(new Error('403 {"error":"GWS request rejected or upstream unavailable","reason":"operation_not_allowed"}')));
  assert.ok(isGwsForbidden(new Error('channel gws: HTTP 403 {"error":"GWS request rejected or upstream unavailable","reason":"operation_not_allowed"}')));
  assert.ok(!isGwsForbidden(new Error('500 Internal Server Error')));
  assert.ok(!isGwsForbidden(new Error('401 Unauthorized')));
  assert.ok(!isGwsForbidden(new Error('404 Not Found')));
  assert.ok(!isGwsForbidden(new Error('')));
  assert.ok(!isGwsForbidden(null));
});

test('ensureDriveFolder: 既存フォルダが見つかれば ID を返す', async (t) => {
  const methods = [];
  const mockDrive = async (_token, _url, opts) => {
    methods.push(opts.method);
    return mockRes({ files: [{ id: 'existing-folder' }] });
  };
  let editorCalls = 0;
  const id = await ensureDriveFolder('token', 'my-folder', 'parent-id', 'test', {
    driveApiFn: mockDrive, ensureKimEditorFn: async () => { editorCalls++; },
  });
  assert.equal(id, 'existing-folder');
  assert.deepEqual(methods, ['GET']);
  assert.equal(editorCalls, 0, '既存フォルダの共有変更を呼ばない');
});

test('ensureDriveFolder: 未存在なら POST を送らず null を返す', async () => {
  const methods = [];
  let editorCalls = 0;
  const mockDrive = async (_token, _url, opts) => {
    methods.push(opts.method);
    return mockRes({ files: [] });
  };
  const id = await ensureDriveFolder('token', 'my-folder', 'parent-id', 'test', {
    driveApiFn: mockDrive, ensureKimEditorFn: async () => { editorCalls++; },
  });
  assert.equal(id, null);
  assert.deepEqual(methods, ['GET']);
  assert.equal(editorCalls, 0);
});

for (const allowCreate of [false, true]) test(`ensureDriveFolder: 検索が GWS 403 なら null（allowCreate=${allowCreate}）`, async () => {
  const methods = [];
  const mockDrive = async (_token, _url, opts) => {
    methods.push(opts.method);
    throw new Error('403 {"error":"GWS request rejected or upstream unavailable","reason":"operation_not_allowed"}');
  };
  const logs = [];
  const id = await ensureDriveFolder('token', 'my-folder', 'parent-id', 'test', { allowCreate, driveApiFn: mockDrive, appendLogFn: (m) => logs.push(m) });
  assert.equal(id, null);
  assert.deepEqual(methods, ['GET']);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /合成名フォールバック/);
});

for (const message of ['500 Internal Server Error', '403 Forbidden']) test(`ensureDriveFolder: 検索の ${message} は throw する`, async () => {
  const methods = [];
  const error = new Error(message);
  const mockDrive = async (_token, _url, opts) => {
    methods.push(opts.method);
    throw error;
  };
  await assert.rejects(() => ensureDriveFolder('token', 'my-folder', 'parent-id', 'test', { driveApiFn: mockDrive }), error);
  assert.deepEqual(methods, ['GET']);
});

for (const forbidden of [true, false]) test(`ensureDriveFolder: allowCreate:true で作成 ${forbidden ? 'GWS 403 は null' : '500 は throw'}`, async () => {
  const methods = [];
  const error = new Error(forbidden ? '403 operation_not_allowed' : '500 Internal Server Error');
  const mockDrive = async (_token, _url, opts) => {
    methods.push(opts.method);
    if (opts.method === 'GET') return mockRes({ files: [] });
    throw error;
  };
  const logs = [];
  const run = () => ensureDriveFolder('token', 'my-folder', 'parent-id', 'test', {
    allowCreate: true, driveApiFn: mockDrive, appendLogFn: (m) => logs.push(m),
  });
  if (forbidden) {
    assert.equal(await run(), null);
    assert.equal(logs.length, 1);
    assert.match(logs[0], /合成名フォールバック/);
  } else {
    await assert.rejects(run, error);
    assert.deepEqual(logs, []);
  }
  assert.deepEqual(methods, ['GET', 'POST']);
});

test('ensureDriveFolder: allowCreate:true で multipart 作成し、新規フォルダだけ共有を確認する', async () => {
  const methods = [];
  const editors = [];
  const mockDrive = async (_token, url, opts) => {
    methods.push(opts.method);
    if (opts.method === 'GET') return mockRes({ files: [] });
    assert.ok(url.includes('uploadType=multipart'));
    assert.match(opts.headers['Content-Type'], /^multipart\/related; boundary=/);
    assert.deepEqual(multipartMetadata(opts.body), { name: 'my-folder', mimeType: 'application/vnd.google-apps.folder', parents: ['parent-id'] });
    return mockRes({ id: 'new-folder' });
  };
  const id = await ensureDriveFolder('token', 'my-folder', 'parent-id', 'test', {
    allowCreate: true, driveApiFn: mockDrive,
    ensureKimEditorFn: async (fileId, opts) => editors.push({ fileId, created: opts.created }),
  });
  assert.equal(id, 'new-folder');
  assert.deepEqual(methods, ['GET', 'POST']);
  assert.deepEqual(editors, [{ fileId: 'new-folder', created: true }]);
});

test('syncData011Tree: サブフォルダが無いとき、ファイルが親フォルダ直下へ <dir>__<file> で作成され unuploaded が空', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-sync403-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const subDir = join(dir, 'sub');
  mkdirSync(subDir, { recursive: true });
  writeFileSync(join(subDir, 'a.txt'), 'hello', 'utf8');

  const capturedFiles = [];
  let folderPosts = 0;
  const mockDrive = async (_token, url, opts) => {
    const bodyStr = Buffer.isBuffer(opts.body) ? opts.body.toString('utf8') : String(opts.body ?? '');
    const urlStr = typeof url === 'string' ? url : String(url);
    const isFolderBody = bodyStr.includes('application/vnd.google-apps.folder');

    if (opts.method === 'GET' && urlStr.includes('mimeType')) {
      // フォルダ検索 → 未存在
      return mockRes({ files: [] });
    }
    if (opts.method === 'POST' && isFolderBody) {
      folderPosts++;
      throw new Error('403 {"error":"GWS request rejected or upstream unavailable","reason":"operation_not_allowed"}');
    }
    if (opts.method === 'GET') {
      // ファイル検索 → 未存在
      return mockRes({ files: [] });
    }
    if (opts.method === 'POST') {
      // ファイル作成 → 名前を捕捉
      const jsonStart = bodyStr.indexOf('{"name":');
      const jsonEnd = bodyStr.indexOf('}', jsonStart) + 1;
      const meta = JSON.parse(bodyStr.slice(jsonStart, jsonEnd));
      capturedFiles.push(meta);
      return mockRes({ id: `file-${meta.name}`, name: meta.name });
    }
    if (opts.method === 'PATCH') {
      return mockRes({ id: 'patched' });
    }
    return mockRes({});
  };

  const state = {};
  const unuploaded = [];
  const duplicates = [];
  await syncData011Tree('token', 'parent-id', dir, '', state, unuploaded, duplicates, 'test', '', {
    driveApiFn: mockDrive,
    ensureKimEditorFn: async () => {},
    appendLogFn: () => {},
  });

  assert.equal(unuploaded.length, 0, 'unuploaded は空');
  assert.ok(state['sub/a.txt'], 'state に sub/a.txt のエントリがある');
  assert.deepEqual(capturedFiles, [{ name: 'sub__a.txt', parents: ['parent-id'] }]);
  assert.equal(folderPosts, 0, 'フォルダ作成 POST は送らない');
});

test('syncData011Tree: a が無ければ a__b__file.txt になり、b の名前検索を送らない', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-sync403nest-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const nested = join(dir, 'a', 'b');
  mkdirSync(nested, { recursive: true });
  writeFileSync(join(nested, 'file.txt'), 'data', 'utf8');

  const capturedFiles = [];
  const folderQueries = [];
  let folderPosts = 0;
  const mockDrive = async (_token, url, opts) => {
    const bodyStr = Buffer.isBuffer(opts.body) ? opts.body.toString('utf8') : String(opts.body ?? '');
    const urlStr = typeof url === 'string' ? url : String(url);
    const isFolderBody = bodyStr.includes('application/vnd.google-apps.folder');

    if (opts.method === 'GET' && urlStr.includes('mimeType')) {
      const q = new URL(urlStr).searchParams.get('q');
      folderQueries.push(q);
      // b が親直下にあっても a/b の代わりには使わない
      return mockRes({ files: q.includes("name='b'") ? [{ id: 'unrelated-b' }] : [] });
    }
    if (opts.method === 'POST' && isFolderBody) {
      folderPosts++;
      throw new Error('403 {"error":"GWS request rejected or upstream unavailable","reason":"operation_not_allowed"}');
    }
    if (opts.method === 'GET') {
      return mockRes({ files: [] });
    }
    if (opts.method === 'POST') {
      const jsonStart = bodyStr.indexOf('{"name":');
      const jsonEnd = bodyStr.indexOf('}', jsonStart) + 1;
      const meta = JSON.parse(bodyStr.slice(jsonStart, jsonEnd));
      capturedFiles.push(meta);
      return mockRes({ id: `file-${meta.name}`, name: meta.name });
    }
    if (opts.method === 'PATCH') {
      return mockRes({ id: 'patched' });
    }
    return mockRes({});
  };

  const state = {};
  const unuploaded = [];
  const duplicates = [];
  await syncData011Tree('token', 'parent-id', dir, '', state, unuploaded, duplicates, 'test', '', {
    driveApiFn: mockDrive,
    ensureKimEditorFn: async () => {},
    appendLogFn: () => {},
  });

  assert.equal(unuploaded.length, 0, 'unuploaded は空');
  assert.ok(state['a/b/file.txt'], 'state に a/b/file.txt のエントリがある');
  assert.deepEqual(capturedFiles, [{ name: 'a__b__file.txt', parents: ['parent-id'] }]);
  assert.equal(folderQueries.length, 1, 'a の名前検索だけを送る');
  assert.ok(folderQueries[0].includes("name='a'"));
  assert.equal(folderPosts, 0);
});

/** multipart 作成リクエストのメタデータを取り出す。 */
function multipartMetadata(body) {
  return JSON.parse(body.toString('utf8').split('\r\n\r\n')[1].split('\r\n')[0]);
}

test('syncData011Tree: 既存サブフォルダの ID を親にしてファイルを作成する', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-existing-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'sub'));
  writeFileSync(join(dir, 'sub', 'file.txt'), 'hello', 'utf8');
  const capturedFiles = [];
  const editors = [];
  const mockDrive = async (_token, url, opts) => {
    if (opts.method === 'GET') {
      const q = new URL(url).searchParams.get('q');
      if (q.includes('mimeType')) {
        assert.ok(q.includes("'parent-id' in parents and name='sub'"));
        return mockRes({ files: [{ id: 'existing-sub' }] });
      }
      assert.ok(q.includes("'existing-sub' in parents and name='file.txt'"));
      return mockRes({ files: [] });
    }
    assert.equal(opts.method, 'POST');
    capturedFiles.push(multipartMetadata(opts.body));
    return mockRes({ id: 'created-file' });
  };
  const unuploaded = [];
  await syncData011Tree('token', 'parent-id', dir, '', {}, unuploaded, [], 'test', '', {
    driveApiFn: mockDrive, appendLogFn: () => {},
    ensureKimEditorFn: async (id) => editors.push(id),
  });
  assert.deepEqual(unuploaded, []);
  assert.deepEqual(capturedFiles, [{ name: 'file.txt', parents: ['existing-sub'] }]);
  assert.deepEqual(editors, ['created-file'], '既存フォルダの共有変更を呼ばない');
});

test('resolveDataRoot: 既存ルートを使い、null なら親直下の合成名へ切り替える', () => {
  assert.deepEqual(resolveDataRoot('data-folder', 'parent-id', 'data-011'), { rootId: 'data-folder', namePrefix: '' });
  assert.deepEqual(resolveDataRoot(null, 'parent-id', 'data-011'), { rootId: 'parent-id', namePrefix: 'data-011__' });
});

for (const forbidden of [false, true]) test(`ルートフォールバック: ${forbidden ? '検索 GWS 403' : '未存在'}なら data-011__a__file.txt を親直下へ置く`, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-root-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'a'));
  writeFileSync(join(dir, 'a', 'file.txt'), 'hello', 'utf8');
  const folderQueries = [];
  const capturedFiles = [];
  const mockDrive = async (_token, url, opts) => {
    if (opts.method === 'GET') {
      const q = new URL(url).searchParams.get('q');
      if (q.includes('mimeType')) {
        folderQueries.push(q);
        if (forbidden) throw new Error('403 operation_not_allowed');
      }
      return mockRes({ files: [] });
    }
    assert.equal(opts.method, 'POST');
    capturedFiles.push(multipartMetadata(opts.body));
    return mockRes({ id: 'created-file' });
  };
  const deps = { driveApiFn: mockDrive, appendLogFn: () => {}, ensureKimEditorFn: async () => {} };
  const folderId = await ensureDriveFolder('token', 'data-011', 'parent-id', 'test', deps);
  const { rootId, namePrefix } = resolveDataRoot(folderId, 'parent-id', 'data-011');
  const unuploaded = [];
  await syncData011Tree('token', rootId, dir, '', {}, unuploaded, [], 'test', namePrefix, deps);
  assert.deepEqual(unuploaded, []);
  assert.deepEqual(capturedFiles, [{ name: 'data-011__a__file.txt', parents: ['parent-id'] }]);
  assert.equal(folderQueries.length, 1, 'data-011 の検索だけを送る');
  assert.ok(folderQueries[0].includes("name='data-011'"));
});

const gwsDenied = '403 operation_not_allowed';

function fileSyncFixture(t, route, name, { prefix = '', existing = [], errors = [] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-file-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const local = join(dir, name);
  const content = '日本語\r\nline 2\n';
  writeFileSync(local, content);
  const state = {};
  const searches = [], posts = [], patches = [], logs = [], unuploaded = [];
  const log = line => logs.push(line);
  const driveApiFn = async (_token, url, { method, body }) => {
    const { pathname, searchParams } = new URL(url);
    const id = pathname.split('/').at(-1);
    if (method === 'GET') {
      const q = searchParams.get('q');
      if (!q) return mockRes({ id, parents: [parent] });
      const target = q.match(/name='([^']+)'/)[1];
      searches.push(target);
      return mockRes({ files: existing.filter(file => file.name === target) });
    }
    if (method === 'PATCH') {
      patches.push({ id, content: body.toString() });
      return mockRes({ id });
    }
    assert.equal(method, 'POST');
    const raw = body.toString();
    const boundary = raw.split('\r\n')[0];
    const [, mime, payload] = raw.split(boundary)[2].match(/^\r\nContent-Type: ([^\r]+)\r\n\r\n([\s\S]*)\r\n$/);
    posts.push({ name: multipartMetadata(body).name, mime, payload });
    const error = errors[posts.length - 1];
    if (error) throw new Error(error);
    return mockRes({ id: 'created' });
  };
  const run = () => route === 'syncOne'
    ? syncOne('token', { local, remoteName: name }, state, { driveApiFn, log, skipEnsureKimEditor: true })
    : syncData011Tree('token', parent, dir, '', state, unuploaded, [], 'test', prefix, {
      driveApiFn, appendLogFn: log, ensureKimEditorFn: async () => {},
    });
  return { run, local, content, state, searches, posts, patches, logs, unuploaded };
}

for (const route of ['syncOne', 'syncData011Tree']) {
  for (const name of ['a.md', 'b.mjs', 'c.Md', 'd.MJS']) {
    test(`${route}: ${name} の GWS 403 後は同じ本文を .txt で作成し、次回は固定 ID を更新`, async t => {
      const prefix = route === 'syncData011Tree' ? 'sub__' : '';
      const target = prefix + name;
      const f = fileSyncFixture(t, route, name, { prefix, errors: [gwsDenied] });
      await f.run();
      assert.deepEqual(f.unuploaded, []);
      assert.deepEqual(f.searches, [target, target + '.txt']);
      assert.deepEqual(f.posts.map(p => p.name), f.searches);
      assert.deepEqual(f.posts.map(p => p.payload), [f.content, f.content]);
      assert.equal(f.posts[1].mime, 'text/plain');
      assert.deepEqual(Object.keys(f.state), [name]);
      assert.equal(f.state[name].fileId, 'created');
      assert.equal(f.logs.length, 1);
      assert.ok(f.logs[0].includes(`${target} → ${target}.txt`));

      writeFileSync(f.local, 'updated');
      await f.run();
      assert.deepEqual(f.unuploaded, []);
      assert.equal(f.searches.length, 2);
      assert.equal(f.posts.length, 2);
      assert.deepEqual(f.patches, [{ id: 'created', content: 'updated' }]);
    });
  }

  test(`${route}: state が空でも a.md.txt を再利用する`, async t => {
    const f = fileSyncFixture(t, route, 'a.md', { existing: [{ name: 'a.md.txt', id: 'existing' }] });
    await f.run();
    assert.deepEqual(f.searches, ['a.md', 'a.md.txt']);
    assert.deepEqual(f.posts, []);
    assert.equal(f.state['a.md'].fileId, 'existing');
    assert.deepEqual(f.patches, [{ id: 'existing', content: f.content }]);
  });

  test(`${route}: .txt 側の重複も API 名義を選んで記録する`, async t => {
    const existing = [
      { name: 'a.md.txt', id: 'other' },
      { name: 'a.md.txt', id: 'api', lastModifyingUser: { emailAddress: process.env.GREPORTS_IMPERSONATE || 'seisaku-team@orgiast.jp' } },
    ];
    const f = fileSyncFixture(t, route, 'a.md', { existing });
    await f.run();
    assert.deepEqual(f.posts, []);
    assert.deepEqual(f.patches, [{ id: 'api', content: f.content }]);
    assert.match(f.logs[0], /selected=api ids=other,api/);
  });

  for (const [name, errors] of [
    ['a.json', [gwsDenied]], ['a.md', ['500 Internal Server Error']],
    ['a.md', ['403 Forbidden']], ['a.md', [gwsDenied, gwsDenied]],
  ]) {
    test(`${route}: ${name} 作成失敗を残す（${errors.join(' → ')}）`, async t => {
      const f = fileSyncFixture(t, route, name, { errors });
      if (route === 'syncOne') {
        await assert.rejects(f.run, { message: errors.at(-1) });
      } else {
        await f.run();
        assert.deepEqual(f.unuploaded, [{ path: name, reason: '失敗: ' + errors.at(-1) }]);
      }
      assert.deepEqual(f.searches, name === 'a.json' ? [name] : [name, name + '.txt']);
      assert.deepEqual(f.posts.map(p => p.name), [name, name + '.txt'].slice(0, errors.length));
      assert.deepEqual(f.state, {});
      assert.deepEqual(f.logs, []);
      assert.deepEqual(f.patches, []);
    });
  }
}

test('formatRate は 1 以下の数値もパーセント値として表示する', () => {
  assert.equal(formatRate(0), '0%');
  assert.equal(formatRate(0.4), '0.4%');
  assert.equal(formatRate(1), '1%');
  assert.equal(formatRate(2), '2%');
  assert.equal(formatRate(100), '100%');
  assert.equal(formatRate(null), null);
  assert.equal(formatRate(''), null);
  assert.equal(formatRate('12%'), '12%');
  assert.equal(formatRate('abc'), 'abc');
});

const retainedHeading = '## 直前版の記録（今回の取得では作れなかったため保持）';
const stub = '# usage-014\n- 週間: 未取得\n- 理由: 失敗\n## 実行モデル記録（当日）\n- 件数: 0\n- 安いAI欄の未記載: 0件\n';
const table = '## 実行ごとの使用モデルと振り分け（詳細）\r\n| 実行時刻 | 使用モデル |\r\n|:---|---:|\r\n';
const row = '| 2026-12-25 09:10 | Gemini |\r\n';
const one = '## モデル使用記録\n- 実行1\n';

test('約120バイトのスタブでも約27KBの直前版の記録節全文を保持する', () => {
  const records = table + row.repeat(900);
  const prev = '# usage-014\n' + records + '## ディスク\n- 空き容量\n';
  assert.equal(preserveUsageRecords(stub, prev), stub + '\n' + retainedHeading + '\n' + records);
});

test('記録が増えたときは新しい本文をそのまま返す', () => {
  const next = one + '- 実行2\n- 実行3\n';
  assert.equal(preserveUsageRecords(next, one + '- 実行2\n'), next);
});

test('初回と空ファイルでは本文を変更しない', () => {
  assert.equal(preserveUsageRecords(stub), stub);
  assert.equal(preserveUsageRecords(stub, ''), stub);
});

test('表と箇条書きが同数なら列見出し・区切り・集計行を数えず変更しない', () => {
  assert.equal(preserveUsageRecords(one, stub + table + row), one);
});

test('表の実データが1行多ければ保持し、別の節は数えない', () => {
  assert.ok(preserveUsageRecords(one, table + row.repeat(2)).includes(retainedHeading));
  assert.equal(preserveUsageRecords(one, table + row + '### 注記\n- その他'), one);
});

test('保持済みの本文に再適用しても保持見出しを重複させない', () => {
  const saved = preserveUsageRecords(stub, one);
  assert.equal(saved.split(retainedHeading).length, 2);
  assert.equal(preserveUsageRecords(saved, one + '- 追加\n'), saved);
  const retry = preserveUsageRecords(stub, saved);
  assert.equal(retry.split(retainedHeading).length, 2);
  assert.ok(retry.endsWith(one));
});

test('複数の記録節を合算し、間の無関係な節を除いて元の順で保持する', () => {
  const daily = stub.slice(stub.indexOf('##')) + '- 実行A\n';
  const prev = daily + '## 別の節\n- その他\n' + table + row;
  assert.ok(preserveUsageRecords(one, prev).endsWith(daily + table + row));
});
