import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FOLDER_ID, ARCHIVE_NAME, makePlan, planCsv, parsePlan, createDriveClient, applyPlan, undoLog, verifyPlan, main } from './gbreports-dup-archive.mjs';

const apiUser = 'seisaku-team@orgiast.jp';
const file = (id, modifiedTime, user = apiUser, name = 'usage-999.md') => ({ id, name, modifiedTime, createdTime: '2026-01-01T00:00:00Z',
  parents: [FOLDER_ID], mimeType: 'text/markdown', size: '12', md5Checksum: 'abc', lastModifyingUser: { emailAddress: user }, owners: [{ emailAddress: user }] });
const files = () => [file('canonical', '2026-12-12T00:00:00Z'), file('extra', '2026-12-13T00:00:00Z', 'human@example.com')];
function fixture(t, initial = files()) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gbr-archive-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const log = path.join(dir, 'moves.jsonl'), rows = makePlan(initial), map = new Map(initial.map(f => [f.id, structuredClone(f)]));
  const calls = [], moves = [];
  const client = {
    async list(parent) { calls.push(['list', parent]); return [...map.values()].filter(f => !f.trashed && f.parents.includes(parent)).map(f => structuredClone(f)); },
    async get(id) { calls.push(['get', id]); if (!map.has(id)) throw new Error('404'); return structuredClone(map.get(id)); },
    async createArchive(parent) { calls.push(['create', parent]); const folder = { id: 'archive', name: ARCHIVE_NAME, parents: [parent], mimeType: 'application/vnd.google-apps.folder' }; map.set(folder.id, folder); return folder; },
    async ensureEditor(id, created) { calls.push(['ensure', id, created]); },
    async move(id, from, to) {
      calls.push(['move', id, from, to]); moves.push({ id, from, to });
      const item = map.get(id); item.parents = [...item.parents.filter(p => p !== from), to]; return structuredClone(item);
    },
  };
  return { dir, log, rows, map, calls, moves, client };
}

test('API 名義を優先し、その中の最新版。API 名義なしなら全体の最新', () => {
  const rows = makePlan([...files(), file('api-old', '2026-12-11T00:00:00Z'),
    file('human-old', '2026-12-11T00:00:00Z', 'other', 'summary-011.md'), file('human-new', '2026-12-12T00:00:00Z', 'other', 'summary-011.md'),
    file('single', '2026-12-13T00:00:00Z', apiUser, 'summary-014.md'), file('unrelated', '2026-12-13', apiUser, 'latest-job.md')]);
  assert.deepEqual(rows.filter(r => r.is_canonical).map(r => r.id).sort(), ['canonical', 'human-new']);
  assert.equal(rows.length, 5);
  const custom = makePlan(files(), 'HUMAN@EXAMPLE.COM');
  assert.equal(custom.find(r => r.is_canonical).id, 'extra');
});

test('CSV は引用符・カンマ・改行を復元し、不正な計画を拒否', () => {
  const rows = makePlan(files()); rows[0].owner = 'comma, quote"\nnewline';
  assert.deepEqual(parsePlan(planCsv(rows)), rows);
  assert.throws(() => parsePlan(planCsv(rows.map(r => ({ ...r, is_canonical: false })))), /canonical/);
  assert.throws(() => parsePlan(planCsv([rows[0], rows[0]])), /duplicate/);
  assert.throws(() => parsePlan('wrong\n'), /columns/);
});

test('Drive list は全ページを読み、移動は addParents/removeParents のみ', async () => {
  const calls = [];
  const client = createDriveClient('mock', { api: async (token, url, opts) => {
    assert.equal(token, 'mock'); const u = new URL(url); calls.push({ u, opts });
    return { json: async () => opts.method === 'PATCH' ? { id: 'extra' } : u.searchParams.has('pageToken') ? { files: [files()[1]] } : { files: [files()[0]], nextPageToken: 'next' } };
  } });
  assert.equal((await client.list(FOLDER_ID)).length, 2);
  assert.match(calls[0].u.searchParams.get('q'), /trashed=false/);
  assert.equal(calls[1].u.searchParams.get('pageToken'), 'next');
  await client.move('extra', FOLDER_ID, 'archive');
  assert.equal(calls[2].u.searchParams.get('addParents'), 'archive');
  assert.equal(calls[2].u.searchParams.get('removeParents'), FOLDER_ID);
  assert.equal(calls[2].opts.body, '{}');
});

test('apply はフォルダ権限・親を読み戻し、直前に両版を確認して移動・ログ記録', async t => {
  const f = fixture(t);
  const results = await applyPlan(f.rows, f);
  assert.equal(results[0].result, 'success');
  const move = f.calls.findIndex(c => c[0] === 'move');
  assert.deepEqual(f.calls.slice(move - 2, move), [['get', 'extra'], ['get', 'canonical']]);
  assert.ok(f.calls.some(c => c[0] === 'ensure' && c[1] === 'archive' && c[2]));
  assert.deepEqual(JSON.parse(fs.readFileSync(f.log, 'utf8')), results[0]);
  assert.equal((await verifyPlan(f.rows, f)).ok, true);
});

for (const changed of ['canonical', 'extra']) test(`${changed} が直下から移動済みなら skip`, async t => {
  const f = fixture(t); f.map.get(changed).parents = ['elsewhere'];
  const results = await applyPlan(f.rows, f);
  assert.equal(results[0].result, 'skip'); assert.equal(f.moves.length, 0);
});

test('正の版が404なら skip、空の計画はフォルダ作成せず verify 成功', async t => {
  const f = fixture(t); f.map.delete('canonical');
  assert.equal((await applyPlan(f.rows, f))[0].result, 'skip');
  assert.equal(f.moves.length, 0);
  const empty = fixture(t, []);
  assert.deepEqual(await applyPlan([], empty), []);
  assert.equal((await verifyPlan([], empty)).ok, true);
  assert.ok(empty.calls.every(call => call[0] === 'list'));
});

test('改名・ゴミ箱・退避フォルダの同名複数も移動を止める', async t => {
  for (const change of ['renamed', 'trashed', 'ambiguous']) {
    const f = fixture(t);
    if (change === 'renamed') f.map.get('canonical').name = 'renamed.md';
    if (change === 'trashed') f.map.get('extra').trashed = true;
    if (change === 'ambiguous') {
      await f.client.createArchive(FOLDER_ID);
      f.map.set('archive2', { ...f.map.get('archive'), id: 'archive2' });
      await assert.rejects(applyPlan(f.rows, f), /Ambiguous/);
    } else assert.equal((await applyPlan(f.rows, f))[0].result, 'skip');
    assert.equal(f.moves.length, 0);
  }
});

test('失敗は記録して次の重複へ続行', async t => {
  const f = fixture(t, [...files(), file('extra2', '2026-12-10', 'other')]);
  const move = f.client.move;
  f.client.move = async (...args) => { if (args[0] === 'extra') throw new Error('403 permission denied'); return move(...args); };
  const results = await applyPlan(f.rows, f);
  assert.deepEqual(results.map(r => r.result), ['failed', 'success']);
  assert.equal(fs.readFileSync(f.log, 'utf8').trim().split('\n').length, 2);
});

test('権限の読み戻し失敗ではファイルを移動しない', async t => {
  const f = fixture(t); f.client.ensureEditor = async () => { throw new Error('writer read-back failed'); };
  await assert.rejects(applyPlan(f.rows, f), /writer read-back/); assert.equal(f.moves.length, 0);
});

test('undo は成功ログだけを逆向きに戻し、再実行で再移動しない', async t => {
  const f = fixture(t); await applyPlan(f.rows, f);
  fs.appendFileSync(f.log, JSON.stringify({ id: 'missing', result: 'failed' }) + '\n');
  const undone = await undoLog(f.log, f);
  assert.equal(undone[0].result, 'success');
  assert.deepEqual(f.moves[1], { id: 'extra', from: 'archive', to: FOLDER_ID });
  assert.equal((await undoLog(f.log, f))[0].result, 'skip');
  assert.equal(f.moves.length, 2);
});

test('verify CLI は正の ID・件数・退避先のずれで exit 1', async t => {
  const f = fixture(t); await applyPlan(f.rows, f);
  const csv = path.join(f.dir, 'plan.csv'); fs.writeFileSync(csv, planCsv(f.rows));
  const run = () => main(['--verify', '--plan-file', csv], { client: f.client, output: () => {} });
  assert.equal(await run(), 0);
  f.map.get('extra').parents = [FOLDER_ID]; assert.equal(await run(), 1);
  f.map.get('extra').parents = ['archive']; f.map.get('canonical').parents = ['elsewhere']; assert.equal(await run(), 1);
});

test('CLI は矛盾するオプションを認証・Drive 操作前に拒否', async () => {
  await assert.rejects(main(['--plan', 'unused', '--apply'], { getToken: () => assert.fail('token requested') }), /Choose/);
  await assert.rejects(main(['--apply', '--plan-file', 'unused'], { getToken: () => assert.fail('token requested') }), /arguments/);
});
