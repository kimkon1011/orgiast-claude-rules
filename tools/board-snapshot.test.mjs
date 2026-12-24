import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from './board-snapshot.mjs';

const url = 'https://github.com/kimkon1011/orgiast-board-snapshot.git';

function fixture(t, { visibility = 'private', repoUrl = url, pushUrl = repoUrl } = {}) {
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
  const messages = [], calls = [];
  let refs = '';
  const log = s => messages.push(s);
  const deps = { dir, clone, now, repoUrl, log, error: log,
    run(file, args) {
      calls.push([file, ...args]);
      if (file === 'gh') {
        assert.equal(args[0], 'api');
        if (visibility instanceof Error) throw visibility;
        return typeof visibility === 'function' ? visibility() : visibility;
      }
      assert.equal(file, 'git');
      if (args[0] === 'clone') fs.mkdirSync(path.join(clone, '.git'), { recursive: true });
      if (args[0] === 'remote') return args.includes('--push') ? pushUrl : repoUrl;
      if (args[0] === 'ls-remote') return refs;
      if (args[0] === 'push') refs = 'abc123\trefs/heads/main';
      return '';
    },
  };
  const execute = (args = ['write', '--repo', clone]) => {
    save('meta', meta);
    return main(args, deps);
  };
  return { clone, out, meta, deps, execute, messages, calls };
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

test('空の非公開リポジトリに main を作成し、PR を使わず直接 push する', async t => {
  const f = fixture(t);
  assert.equal(await f.execute(['publish']), 0);
  assert.deepEqual(f.calls, [
    ['gh', 'api', 'repos/kimkon1011/orgiast-board-snapshot', '--jq', '.visibility', '--hostname', 'github.com'],
    ['git', 'clone', url, f.clone],
    ['git', 'remote', 'get-url', 'origin'],
    ['git', 'remote', 'get-url', '--push', '--all', 'origin'],
    ['git', 'status', '--porcelain'],
    ['git', 'ls-remote', '--refs', 'origin'],
    ['git', 'checkout', '-B', 'main'],
    ['git', 'add', 'board-snapshot'],
    ['git', 'commit', '-m', 'board snapshot 版: 1 ' + f.meta.fetchedAt],
    ['gh', 'api', 'repos/kimkon1011/orgiast-board-snapshot', '--jq', '.visibility', '--hostname', 'github.com'],
    ['git', 'push', 'origin', 'HEAD:main'],
  ]);
  assert.ok(fs.existsSync(path.join(f.out, '必読.tsv')));
});

test('既存の main と同じ内容なら再度の commit も push もしない', async t => {
  const f = fixture(t);
  assert.equal(await f.execute(['publish']), 0);
  f.calls.length = 0;
  assert.equal(await f.execute(['publish']), 0);
  assert.equal(f.calls[0][0], 'gh');
  assert.deepEqual(f.calls.slice(-2), [
    ['git', 'fetch', 'origin', 'main'],
    ['git', 'checkout', '-B', 'main', 'FETCH_HEAD'],
  ]);
  assert.equal(f.calls.some(c => ['clone', 'add', 'commit', 'push'].includes(c[1])), false);
  assert.equal(f.messages.at(-1), '変化なし');
});

for (const visibility of ['public', 'internal', '', new Error('API unavailable')]) {
  test('非公開を確認できなければ書き込みも push もせず終了コード2 (' + visibility + ')', async t => {
    const f = fixture(t, { visibility, repoUrl: 'https://github.com/example/other.git' });
    assert.equal(await f.execute(['publish']), 2);
    assert.deepEqual(f.calls, [
      ['gh', 'api', 'repos/example/other', '--jq', '.visibility', '--hostname', 'github.com'],
    ]);
    assert.match(f.messages[0], /非公開/);
    assert.equal(fs.existsSync(f.clone), false);
  });
}

test('別の push 先が追加されていれば書き込まない', async t => {
  const f = fixture(t, { pushUrl: url + '\nhttps://github.com/example/public.git' });
  assert.equal(await f.execute(['publish']), 2);
  assert.equal(fs.existsSync(f.out), false);
  assert.equal(f.calls.some(c => c[1] === 'push'), false);
});

test('処理中に公開へ切り替わった場合も push 直前に止める', async t => {
  const states = ['private', 'public'];
  const f = fixture(t, { visibility: () => states.shift() });
  assert.equal(await f.execute(['publish']), 2);
  assert.equal(f.calls.some(c => c[1] === 'push'), false);
  assert.match(f.messages[0], /public/);
});
