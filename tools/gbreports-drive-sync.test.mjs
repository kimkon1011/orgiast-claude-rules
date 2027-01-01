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

/**
 * 900行の互いに異なる行を持つ記録節を生成する。
 * 各行に異なる時刻を埋め込む。
 */
function nineHundredRows() {
  const rows = [];
  for (let i = 0; i < 900; i++) {
    const h = String(Math.floor(i / 60)).padStart(2, '0');
    const m = String(i % 60).padStart(2, '0');
    rows.push(`| 2026-12-25 ${h}:${m} | Gemini |`);
  }
  return '## 実行ごとの使用モデルと振り分け（詳細）\r\n| 実行時刻 | 使用モデル |\r\n|:---|---:|\r\n' + rows.join('\r\n') + '\r\n';
}

const stub = '# usage-014\n- 週間: 未取得\n- 理由: 失敗\n## 実行モデル記録（当日）\n- 件数: 0\n- 安いAI欄の未記載: 0件\n';
const row = '| 2026-12-25 09:10 | Gemini |\r\n';
const one = '## モデル使用記録\n- 実行1\n';
const two = '## モデル使用記録\n- 実行1\n- 実行2\n';
const three = '## モデル使用記録\n- 実行1\n- 実行2\n- 実行3\n';

// stub に新規の実行記録行を追加したヘルパー
function stubWith(lines) {
  return '# usage-014\n- 週間: 未取得\n- 理由: 失敗\n## 実行モデル記録（当日）\n' + lines.join('\n') + '\n- 件数: 0\n- 安いAI欄の未記載: 0件\n';
}

test('約120バイトのスタブでも900行の直前版の記録節全文を保持する（900行は互いに異なる）', () => {
  const records = nineHundredRows();
  const prev = '# usage-014\n' + records + '## ディスク\n- 空き容量\n';
  const result = preserveUsageRecords(stub, prev);
  assert.ok(result.startsWith(stub), '先頭はstub');
  assert.ok(result.includes(retainedHeading), '保持見出しがある');
  // 全ての行が含まれている
  for (let i = 0; i < 900; i++) {
    const h = String(Math.floor(i / 60)).padStart(2, '0');
    const m = String(i % 60).padStart(2, '0');
    assert.ok(result.includes(`| 2026-12-25 ${h}:${m} | Gemini |`), `行 ${i} が含まれる`);
  }
  // retainedHeading は1回
  assert.equal(result.split(retainedHeading).length, 2);
});

test('prevがnextより多くの記録を持つとき、prevの固有行が保持される', () => {
  // one にない行 実行2 を prev が持っている → 保持される
  const result = preserveUsageRecords(one, two);
  assert.ok(result.includes(retainedHeading), '保持が作られる');
  assert.ok(result.includes('- 実行2'), '実行2が保持される');
  assert.equal(result.split(retainedHeading).length, 2);
});

test('prevの固有行が全てnextにあれば保持節を作らない', () => {
  const result = preserveUsageRecords(three, one);
  assert.ok(!result.includes(retainedHeading), '保持が作られない');
  assert.equal(result, three);
});

test('初回と空ファイルでは本文を変更しない', () => {
  assert.equal(preserveUsageRecords(stub), stub);
  assert.equal(preserveUsageRecords(stub, ''), stub);
});

test('prevの表の実データがnextに無ければ保持し、別の節（箇条書き）は記録として保持しない', () => {
  const result = preserveUsageRecords(one, stub + '## 実行ごとの使用モデルと振り分け（詳細）\n' + row);
  assert.ok(result.includes(retainedHeading), '保持が作られる');
  // 箇条書きの「- 週間: 未取得」などは保持しない（記録節ではない）
  assert.ok(!result.includes('- 週間: 未取得'));
  // 別の節は残さないが、指定のテストでは「別の節は数えない」
  assert.equal(preserveUsageRecords(one, stub + '## 実行ごとの使用モデルと振り分け（詳細）\n' + row + '### 注記\n- その他'), one + '\n' + retainedHeading + '\n## 実行ごとの使用モデルと振り分け（詳細）\n' + row.trimEnd() + '\n\n');
});

test('保持済みの本文に再適用しても保持見出しを重複させない', () => {
  const saved = preserveUsageRecords(stub, two);
  assert.equal(saved.split(retainedHeading).length, 2, '初回は保持見出しが1つ');
  // 同じ入力を再度（next=新しいstub, prev=古いsaved）→ 新しい固有行はないので保持節は変わらず
  const retry = preserveUsageRecords(stub, saved);
  assert.equal(retry.split(retainedHeading).length, 2, '再適用でも保持見出しは1つ');
});

test('保持された記録と新しいprevの固有行がマージされる', () => {
  const saved = preserveUsageRecords(stub, one);
  const result = preserveUsageRecords(saved, two);
  assert.equal(result.match(/^- 実行1$/gm)?.length, 1);
  assert.equal(result.match(/^- 実行2$/gm)?.length, 1);
  assert.equal(result.split(retainedHeading).length, 2);
  assert.equal(preserveUsageRecords(result, two), result);
});

test('複数の記録節を合算し、間の無関係な節を除いて元の順で保持する', () => {
  const daily = '## 実行モデル記録（当日）\n- 実行A\n';
  const prev = daily + '## 別の節\n- その他\n' + '## 実行ごとの使用モデルと振り分け（詳細）\n' + row;
  const result = preserveUsageRecords(one, prev);
  assert.ok(result.includes(retainedHeading));
  // 保持節内に2つの記録節の見出しと行がある
  const retainedIdx = result.indexOf(retainedHeading);
  const afterRetained = result.slice(retainedIdx);
  assert.ok(afterRetained.includes('## 実行モデル記録（当日）'));
  assert.ok(afterRetained.includes('## 実行ごとの使用モデルと振り分け（詳細）'));
  assert.ok(afterRetained.includes('- 実行A'));
  assert.ok(afterRetained.includes(row.replace(/\r\n$/, '').trim()));
  // 「別の節」は含まれない
  assert.ok(!afterRetained.includes('別の節'));
});

// ── 追加テスト ──

test('113回くり返された同一行が1行になる', () => {
  const repeatedLine = '- 2026-12-25 10:00:00 JST モデル=opus 安いAIに回した: deepseek 作業=test\n';
  const next = '## 実行モデル記録（当日）\n- 件数: 0\n- 安いAI欄の未記載: 0件\n';
  const prev = '## 実行モデル記録（当日）\n' + repeatedLine.repeat(113) + '- 件数: 113\n';
  const result = preserveUsageRecords(next, prev);
  assert.ok(result.includes(retainedHeading));
  const retainedIdx = result.indexOf(retainedHeading);
  const retainedContent = result.slice(retainedIdx);
  // 行は1回だけ出現
  const matches = retainedContent.match(/- 2026-12-25 10:00:00 JST モデル=opus 安いAIに回した: deepseek 作業=test/g);
  assert.equal(matches.length, 1, '同一行は1回だけ');
});

test('50回連続の同期を模擬しても全固有行が残り、重複0、retainedHeadingは1回以下', () => {
  const expected = new Set(['- 実行=初期']);
  let result = '## 実行モデル記録（当日）\n- 実行=初期\n';
  let daily = [];
  for (let i = 0; i < 50; i++) {
    if (i === 25) daily = [];
    const line = `- 実行=2026-12-${i < 25 ? '25' : '26'} モデル=Gemini 作業=${i}`;
    daily.push(line);
    expected.add(line);
    const next = stubWith(daily);
    result = preserveUsageRecords(next, result);
    const rows = result.split('\n').filter(line => line.startsWith('- 実行='));
    assert.deepEqual(new Set(rows), expected, `同期${i}: 全行を保持`);
    assert.equal(rows.length, expected.size, `同期${i}: 重複なし`);
    assert.ok(result.split(retainedHeading).length <= 2);
    assert.equal(preserveUsageRecords(result, result), result);
  }
});

test('同時刻でもモデルか作業が違う行は両方残る', () => {
  const next = '## 実行モデル記録（当日）\n- 件数: 0\n';
  const prev = '## 実行モデル記録（当日）\n' +
    '- 2026-12-25 10:00:00 JST モデル=opus 作業=A\n' +
    '- 2026-12-25 10:00:00 JST モデル=sonnet 作業=A\n' +
    '- 2026-12-25 10:00:00 JST モデル=opus 作業=B\n';
  const result = preserveUsageRecords(next, prev);
  assert.ok(result.includes('- 2026-12-25 10:00:00 JST モデル=opus 作業=A'));
  assert.ok(result.includes('- 2026-12-25 10:00:00 JST モデル=sonnet 作業=A'));
  assert.ok(result.includes('- 2026-12-25 10:00:00 JST モデル=opus 作業=B'));
});

test('next自体に同じ見出しの節が複数ある場合も畳まれる', () => {
  const next =
    '# usage\n' +
    '## 実行モデル記録（当日）\n' +
    '- 2026-12-25 10:00 JST モデル=opus 作業=A\n' +
    '- 件数: 1\n' +
    '## 実行モデル記録（当日）\n' + // 2つ目の同一見出し → 保持候補へ
    '- 2026-12-25 11:00 JST モデル=opus 作業=B\n' +
    '- 件数: 1\n' +
    '## 別の節\n' +
    '内容\n';
  const result = preserveUsageRecords(next, '');
  // 2つ目の実行モデル記録節の内容が保持節にある
  assert.ok(result.includes('- 2026-12-25 11:00 JST モデル=opus 作業=B'), '2つ目の節の行が保持される');
  // retainedHeading がある
  assert.ok(result.includes(retainedHeading));
  // retainedHeading は1回
  assert.equal(result.split(retainedHeading).length, 2);
  // 別の節は残る
  assert.ok(result.includes('## 別の節'));
});

test('retainedHeadingより後ろの無関係な節が残る', () => {
  const prev = '## 実行モデル記録（当日）\n- 2026-12-25 10:00 JST モデル=opus 作業=A\n';
  const next =
    '# usage\n' +
    '## 実行モデル記録（当日）\n' +
    '- 件数: 0\n' +
    '## 直前版の記録（今回の取得では作れなかったため保持）\n' +
    '何か\n' +
    '## ディスク空き容量\n' +
    'C: 50GB\n';
  const result = preserveUsageRecords(next, prev);
  assert.ok(result.includes('## ディスク空き容量'), '無関係な節が残る');
  assert.ok(result.includes('C: 50GB'), '内容が残る');
});

test('台帳の同一行が1行になる', () => {
  // buildModelUsageSection の出力で同一行がある場合
  // 台帳（記録節）の同一行重複排除をテスト
  const next = '## 実行モデル記録（当日）\n- 件数: 0\n';
  const prev = '## 実行モデル記録（当日）\n' +
    '- 2026-12-25 10:00 JST モデル=opus 安いAIに回した: deepseek 作業=A\n' +
    '- 2026-12-25 10:00 JST モデル=opus 安いAIに回した: deepseek 作業=A\n' + // 重複
    '- 2026-12-25 11:00 JST モデル=sonnet 安いAIに回さなかった: Claude 作業=B\n';
  const result = preserveUsageRecords(next, prev);
  const retainedIdx = result.indexOf(retainedHeading);
  const retainedContent = result.slice(retainedIdx);
  const count = (retainedContent.match(/- 2026-12-25 10:00 JST モデル=opus 安いAIに回した: deepseek 作業=A/g) || []).length;
  assert.equal(count, 1, '重複行は1回だけ');
});

test('同一行がない場合、nextとprevを分けた時に行が変わらない冪等性', () => {
  const prev = '## 実行モデル記録（当日）\n- 2026-12-25 10:00 JST モデル=opus 作業=A\n';
  const next = '## 実行モデル記録（当日）\n- 件数: 0\n';
  const once = preserveUsageRecords(next, prev);
  const twice = preserveUsageRecords(next, once);
  const thrice = preserveUsageRecords(next, twice);
  assert.equal(once.split(retainedHeading).length, 2);
  assert.equal(twice, once, '冪等: 2回目は1回目と同じ');
  assert.equal(thrice, once, '冪等: 3回目も同じ');
});

test('保留見出しは1回だけ', () => {
  const prev = '## 実行モデル記録（当日）\n- 2026-12-25 10:00 JST モデル=opus 作業=A\n';
  const next = '## 実行モデル記録（当日）\n- 件数: 0\n';
  const result = preserveUsageRecords(next, prev);
  // retainedHeading の出現回数
  assert.equal(result.match(/^## 直前版の記録/gm)?.length || 0, 1, '保留見出しは1回');
});

// ── buildModelUsageSection cheapSkipReason tests ──

test('buildModelUsageSection: cheapAI あり行は「安いAIに回した:」かつ未記載にカウントされない', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-mu-cheap-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const jsonlPath = join(dir, 'model-usage.jsonl');
  writeFileSync(jsonlPath, [
    '{"ts":"2026-12-25T10:00:00+09:00","model":"opus","cheapAI":"deepseek/deepseek-v4-flash（summarize）","reason":"要約作業"}',
    '',
  ].join('\n'), 'utf8');
  const result = buildModelUsageSection('2026-12-25 12:00:00 JST', jsonlPath);
  assert.ok(result.includes('安いAIに回した: deepseek/deepseek-v4-flash（summarize）'), 'cheapAI 行が出る');
  assert.ok(result.includes('安いAI欄の未記載: 0件'), '未記載0件');
  assert.ok(result.includes('安いAIへ回した割合: 1/1件（100.0%）'), '割合100%');
});

test('buildModelUsageSection: cheapSkipReason のみの行は「安いAIに回さなかった:」かつ未記載にカウントされない', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-mu-skip-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const jsonlPath = join(dir, 'model-usage.jsonl');
  writeFileSync(jsonlPath, [
    '{"ts":"2026-12-25T10:00:00+09:00","model":"opus","cheapSkipReason":"回さない: 実装のためClaudeが担当","category":"implement","reason":"実装作業"}',
    '',
  ].join('\n'), 'utf8');
  const result = buildModelUsageSection('2026-12-25 12:00:00 JST', jsonlPath);
  assert.ok(result.includes('安いAIに回さなかった: 回さない: 実装のためClaudeが担当'), 'cheapSkipReason 行が出る');
  assert.ok(result.includes('安いAI欄の未記載: 0件'), '未記載0件');
  assert.ok(result.includes('安いAIへ回した割合: 0/1件（0.0%）'), '割合0%');
});

test('buildModelUsageSection: cheapAI と cheapSkipReason どちらも無い旧形式の行は従来どおり未記載としてカウントされる', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-mu-old-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const jsonlPath = join(dir, 'model-usage.jsonl');
  writeFileSync(jsonlPath, [
    '{"ts":"2026-12-25T10:00:00+09:00","model":"opus","reason":"旧形式"}',
    '',
  ].join('\n'), 'utf8');
  const result = buildModelUsageSection('2026-12-25 12:00:00 JST', jsonlPath);
  assert.ok(result.includes('安いAIに回したか: この記録には未記載'), '旧形式は未記載行');
  assert.ok(result.includes('安いAI欄の未記載: 1件'), '未記載1件');
  assert.ok(result.includes('安いAIへ回した割合: 0/1件（0.0%）'), '割合0%');
});

test('buildModelUsageSection: 混在行で正しく集計される', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-mu-mix-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const jsonlPath = join(dir, 'model-usage.jsonl');
  writeFileSync(jsonlPath, [
    '{"ts":"2026-12-25T10:00:00+09:00","model":"opus","cheapAI":"deepseek（summarize）","reason":"A"}',
    '{"ts":"2026-12-25T11:00:00+09:00","model":"opus","cheapSkipReason":"回さない: Claude担当","reason":"B"}',
    '{"ts":"2026-12-25T12:00:00+09:00","model":"opus","reason":"C（旧形式）"}',
    '',
  ].join('\n'), 'utf8');
  const result = buildModelUsageSection('2026-12-25 12:00:00 JST', jsonlPath);
  assert.ok(result.includes('安いAIに回した: deepseek（summarize）'), 'routed 行が出る');
  assert.ok(result.includes('安いAIに回さなかった: 回さない: Claude担当'), 'skip 行が出る');
  assert.ok(result.includes('安いAIに回したか: この記録には未記載'), '未記載行が出る');
  assert.ok(result.includes('安いAI欄の未記載: 1件'), '未記載1件');
  assert.ok(result.includes('安いAIへ回した割合: 1/3件（33.3%）'), '割合33.3%');
});

test('buildModelUsageSection: count が 0 のとき割合行は 0/0件（0.0%）', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-mu-zero-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const jsonlPath = join(dir, 'model-usage.jsonl');
  writeFileSync(jsonlPath, [
    '{"ts":"2026-12-24T10:00:00+09:00","model":"opus","cheapAI":"deepseek","reason":"昨日"}',
    '',
  ].join('\n'), 'utf8');
  const result = buildModelUsageSection('2026-12-25 12:00:00 JST', jsonlPath);
  assert.ok(result.includes('- 件数: 0'), '件数0');
  assert.ok(result.includes('- 安いAIへ回した割合: 0/0件（0.0%）'), '割合0/0');
});


test('buildModelUsageSection: 同一出力行を除いて件数・未記載・割合を集計する', t => {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-dedup-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'model-usage.jsonl');
  const base = { ts: '2026-12-25T01:00:00Z', model: 'Gemini', reason: 'A' };
  const rows = [base, { ...base, extra: '出力に無関係' },
    { ...base, cheapAI: 'Groq' }, { ...base, cheapAI: 'Groq' },
    { ...base, cheapSkipReason: '不要' }, { ...base, cheapSkipReason: '不要' },
    { ...base, model: 'Groq' }, { ...base, reason: 'B' }];
  writeFileSync(path, rows.map(row => JSON.stringify(row)).join('\n'));
  const result = buildModelUsageSection('2026-12-25 12:00:00 JST', path);
  assert.equal(result.split('\n').filter(line => line.startsWith('- 2026')).length, 5);
  assert.ok(result.includes('- 件数: 5'));
  assert.ok(result.includes('- 安いAI欄の未記載: 3件'));
  assert.ok(result.includes('- 安いAIへ回した割合: 1/5件（20.0%）'));
});

test('同数・nextの方が多い場合もprevだけの固有行を保持する', () => {
  for (const next of [one, three]) {
    const result = preserveUsageRecords(next, '## モデル使用記録\n- 別の実行\n');
    assert.ok(result.startsWith(next));
    assert.equal(result.match(/^- 別の実行$/gm)?.length, 1);
  }
});

test('混在改行の表を畳み、最初の列見出しを一度だけ残す', () => {
  const heading = '## モデル使用記録';
  const current = heading + '\r\n- 現在  \r\n- 件数: 1\r\n';
  const table = heading + '\n説明\r\n| 時刻 | モデル |\r\n|---|---|\r\n| 1 | Gemini |  \r\n';
  const next = current + table + heading + '\r\n| 別 | 列 |\n|---|---|\n| 1 | Gemini |\n| 2 | Groq |\n- 現在\n- 件数: 9\n- 安いAI欄の未記載: 9件\n- 安いAIへ回した割合: 0/9件\n';
  const result = preserveUsageRecords(next);
  assert.ok(result.startsWith(current));
  const retained = result.slice(result.indexOf(retainedHeading));
  assert.equal(retained.match(/^\| 時刻/gm)?.length, 1);
  assert.equal(retained.match(/^\|---/gm)?.length, 1);
  assert.equal(retained.match(/^\| 1 /gm)?.length, 1);
  assert.equal(retained.match(/^\| 2 /gm)?.length, 1);
  assert.ok(!retained.includes('| 別 |'));
  assert.ok(!retained.includes('- 現在'));
  assert.ok(!retained.includes('- 件数:'));
  assert.ok(!retained.includes('- 安いAI'));
  assert.equal(preserveUsageRecords(result), result);
  assert.equal(preserveUsageRecords(current, result), result);
});

test('数万行の固有記録とその重複を欠落なく畳む', () => {
  const rows = Array.from({ length: 30000 }, (_, i) => `- 実行${i}`);
  const prev = '## モデル使用記録\n' + rows.concat(rows).join('\n');
  const result = preserveUsageRecords(stub, prev);
  assert.deepEqual(result.split('\n').filter(line => /^- 実行/.test(line)), rows);
  assert.equal(preserveUsageRecords(result, prev), result);
});
