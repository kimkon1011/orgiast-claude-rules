import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from './board-snapshot.mjs';
import { RULES_ORIGIN_URL } from './lib/seat-github.mjs';

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snapshot-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const clone = path.join(dir, 'repo');
  const out = path.join(clone, 'board-snapshot');
  const now = new Date('2026-12-21T21:40:00Z');
  const meta = { ok: true, version: '版: 1', fetchedAt: now.toISOString(),
    tabs: ['必読', '決まり'], rowCounts: { 必読: 1, 決まり: 2 } };
  const save = (name, data) => fs.writeFileSync(path.join(dir, name + '.json'), JSON.stringify(data));
  save('必読', [['改\r\n行', 'タ\tブ', 'a\nb', 0, false]]);
  save('決まり', [['R-001'], ['R-002']]);
  const messages = [], calls = [], prs = [];
  const log = s => messages.push(s);
  const deps = { dir, clone, now, log, error: log,
    run(file, args) {
      calls.push([file, ...args]);
      if (args[0] === 'clone') fs.mkdirSync(path.join(clone, '.git'), { recursive: true });
      return args[0] === 'remote' ? RULES_ORIGIN_URL : '';
    },
    publishSeatPr(opts) {
      prs.push(opts);
      opts.run('gh', ['pr', 'create']);
      return { url: 'mock' };
    },
  };
  const execute = (args = ['write', '--repo', clone]) => {
    save('meta', meta);
    return main(args, deps);
  };
  return { clone, out, meta, deps, execute, messages, calls, prs };
}

test('各タブをTSVに変換し、行数と取得・保存日時を記録する', async t => {
  const f = fixture(t);
  assert.equal(await f.execute(), 0);
  const read = name => fs.readFileSync(path.join(f.out, name), 'utf8');
  assert.equal(read('必読.tsv'), '改\\n行\tタ\\tブ\ta\\nb\t0\tfalse\n');
  assert.equal(read('決まり.tsv'), 'R-001\nR-002\n');
  const { ok, ...expected } = f.meta;
  assert.deepEqual(JSON.parse(read('meta.json')), { ...expected, snapshotAt: f.deps.now.toISOString() });
  assert.deepEqual(f.calls, []);
});

for (const [reason, change] of [
  ['行数不一致', meta => { meta.rowCounts.決まり = 1; }],
  ['fetchedAt', meta => { meta.fetchedAt = '2026-12-20T19:39:59Z'; }],
  ['meta.ok', meta => { meta.ok = false; }],
]) {
  test(reason + ' なら一切書き込まない', async t => {
    const f = fixture(t);
    change(f.meta);
    assert.equal(await f.execute(), 2);
    assert.ok(f.messages[0].includes(reason));
    assert.equal(fs.existsSync(f.out), false);
    assert.equal(await f.execute(['publish']), 2);
    assert.deepEqual(f.calls, []);
  });
}

test('取得・保存時刻だけの差ならファイルを更新しない', async t => {
  const f = fixture(t);
  assert.equal(await f.execute(), 0);
  const files = fs.readdirSync(f.out).map(name => path.join(f.out, name));
  for (const file of files) fs.utimesSync(file, 1000, 1000);
  f.deps.now = new Date('2026-12-22T21:40:00Z');
  f.meta.fetchedAt = f.deps.now.toISOString();
  assert.equal(await f.execute(), 0);
  assert.equal(f.messages.at(-1), '変化なし');
  for (const file of files) assert.equal(fs.statSync(file).mtimeMs, 1000000);
});

test('専用クローンから日本時間の日付で公開し、変化なしなら再公開しない', async t => {
  const f = fixture(t);
  assert.equal(await f.execute(['publish']), 0);
  const branch = 'auto/board-snapshot-20261222';
  assert.deepEqual(f.calls[0], ['git', 'clone', RULES_ORIGIN_URL, f.clone]);
  assert.deepEqual(f.calls.slice(3, 6), [
    ['git', 'fetch', 'origin', 'main'], ['git', 'checkout', '-B', branch, 'origin/main'],
    ['git', 'add', '-A', '--', 'board-snapshot'],
  ]);
  assert.equal(f.calls[6][1], 'commit');
  assert.deepEqual(f.calls[7], ['gh', 'pr', 'create']);
  assert.equal(f.prs[0].branch, branch);
  assert.equal(f.prs[0].cwd, f.clone);
  assert.equal(await f.execute(['publish']), 0);
  assert.equal(f.prs.length, 1);
  assert.equal(f.calls.filter(c => c[1] === 'commit').length, 1);
});
