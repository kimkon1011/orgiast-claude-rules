import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { syncOne } from './gbreports-drive-sync.mjs';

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
  assert.equal(d.calls.search, 1);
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
