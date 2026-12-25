import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { main } from './board-cache.mjs';

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'board-'));
  const calls = [], output = [];
  const opts = { dir, now: new Date('2026-12-01T00:00Z'), log: s => output.push(s),
    read: async (_, range) => {
      calls.push(range);
      return range.includes('!') ? [['', '版: 1']] : [[range]];
    } };
  const run = (...args) => main(args, opts);
  const json = name => JSON.parse(fs.readFileSync(path.join(dir, name + '.json'), 'utf8'));
  return { calls, output, opts, run, json };
}

test('同版なら版と2タブを確認し、変更時と強制時に全タブを各1回更新', async () => {
  const { calls, opts, run, json } = fixture();
  await run('refresh');
  const before = json('meta');
  calls.length = 0;
  opts.now = new Date(+opts.now + 1000);
  await run('refresh');
  assert.deepEqual(calls, ["'必読'!A1:B1", "'業務の目次'", "'決まり'"]);
  assert.deepEqual(json('meta'), { ...before, lastCheckAt: opts.now.toISOString() });
  const read = opts.read;
  opts.read = async (...args) => { await read(...args); return [['版: 2']]; };
  for (const args of [[], ['--force']]) {
    calls.length = 0;
    await run('refresh', ...args);
    assert.deepEqual(calls, ["'必読'!A1:B1", "'必読'", "'業務の目次'", "'決めてほしい'", "'憲法'",
      "'枠と残高'", "'数字'", "'使い方'", "'運用ナレッジ'", "'決まり'", "'カイゼン'",
      "'ログイン・アクセスノウハウ'"]);
    assert.equal(json('meta').version, '版: 2');
    for (const tab of json('meta').tabs) assert.deepEqual(json(tab), [['版: 2']]);
    assert.deepEqual(json('meta').rowCounts,
      Object.fromEntries(json('meta').tabs.map(tab => [tab, 1])));
  }
});

test('最後のタブで429でも旧版を保持し、4回で警告、同版の確認成功で復旧', async () => {
  const { opts, run, json } = fixture();
  await run('refresh');
  const read = opts.read;
  opts.read = async (_, range) => {
    if (range === "'決まり'") throw new Error('429 rate limit');
    return [['版: 2']];
  };
  for (let i = 1; i <= 4; i++) {
    assert.equal(await run('refresh'), 0);
    assert.equal(json('meta').consecutiveFailures, i);
    assert.equal(await run('status'), i === 4 ? 2 : 0);
  }
  assert.equal(json('meta').version, '版: 1');
  assert.match(json('meta').lastError, /429/);
  for (const tab of json('meta').tabs) assert.deepEqual(json(tab), [[`'${tab}'`]]);
  opts.read = read;
  await run('refresh');
  assert.equal(json('meta').consecutiveFailures, 0);
  assert.equal(await run('status'), 0);
});

test('写しなしでも正常終了、24時間を超えると stale', async () => {
  const { output, opts, run } = fixture();
  const get = () => run('get', '--tab', '憲法', '--json');
  assert.equal(await get(), 0);
  assert.equal(output.at(-1), '[board-cache] MISSING');
  await run('refresh');
  opts.now = new Date(+opts.now + 86400000);
  await get();
  assert.match(output.at(-2), /ageMin=1440 stale=false/);
  assert.deepEqual(JSON.parse(output.at(-1)), [["'憲法'"]]);
  opts.now = new Date(+opts.now + 1);
  await get();
  assert.match(output.at(-2), /stale=true/);
});

test('statusの出力に全タブのrowCountsを含む', async () => {
  const { output, run, json } = fixture();
  await run('refresh');
  output.length = 0;
  assert.equal(await run('status'), 0);
  assert.deepEqual(JSON.parse(output[0]).rowCounts, json('meta').rowCounts);
  assert.equal(Object.keys(json('meta').rowCounts).length, 11);
});

test('途中のrename失敗時も書き換え済みタブを旧版に戻す', async t => {
  const { opts, run, json } = fixture();
  await run('refresh');
  opts.read = async () => [['版: 2']];
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (path.basename(to) === '業務の目次.json') throw new Error('保存失敗');
    rename(from, to);
  });
  assert.equal(await run('refresh'), 0);
  assert.equal(json('meta').version, '版: 1');
  assert.equal(json('meta').ok, false);
  for (const tab of json('meta').tabs) assert.deepEqual(json(tab), [[`'${tab}'`]]);
});

for (const [tab, rows] of [
  ['決まり', [["'決まり'"], ['追加の行']]],
  ['業務の目次', [['更新した文']]],
]) {
  test('同版でも' + tab + 'の変更で全タブを各1回取得する', async () => {
    const { calls, opts, run, json } = fixture();
    await run('refresh');
    const before = json('meta');
    const read = opts.read;
    opts.read = async (id, range) => {
      const original = await read(id, range);
      return range === `'${tab}'` ? rows : original;
    };
    calls.length = 0;
    opts.now = new Date(+opts.now + 1000);
    await run('refresh');
    assert.deepEqual(calls.sort(), ["'必読'!A1:B1", ...before.tabs.map(t => `'${t}'`)].sort());
    assert.deepEqual(json(tab), rows);
    assert.equal(json('meta').fetchedAt, opts.now.toISOString());
    assert.notEqual(json('meta').hashes[tab], before.hashes[tab]);
  });

  test('同版で' + tab + 'が読めないときは失敗を記録し、写しを保持する', async () => {
    const { opts, run, json } = fixture();
    await run('refresh');
    const before = json('meta');
    const read = opts.read;
    opts.read = async (id, range) => {
      if (range === `'${tab}'`) throw new Error('読み取り失敗');
      return range === "'業務の目次'" ? [['変更あり']] : read(id, range);
    };
    opts.now = new Date(+opts.now + 1000);
    for (let i = 1; i <= 2; i++) {
      await run('refresh');
      assert.deepEqual(json('meta'), { ...before, ok: false, lastError: '読み取り失敗',
        lastAttemptAt: opts.now.toISOString(), consecutiveFailures: i });
      for (const t of before.tabs) assert.deepEqual(json(t), [[`'${t}'`]]);
    }
  });
}

for (const legacy of [true, false]) {
  test(legacy ? 'ハッシュのない写しは1回だけ更新する' : '強制更新の次は確認だけで済む', async () => {
    const { calls, opts, run, json } = fixture();
    if (legacy) {
      await run('refresh');
      const old = json('meta');
      delete old.hashes;
      fs.writeFileSync(path.join(opts.dir, 'meta.json'), JSON.stringify(old));
    }
    calls.length = 0;
    opts.now = new Date(+opts.now + 1000);
    await run('refresh', ...(legacy ? [] : ['--force']));
    const saved = json('meta');
    assert.equal(calls.length, saved.tabs.length + 1);
    assert.equal(saved.fetchedAt, opts.now.toISOString());
    for (const tab of ['業務の目次', '決まり']) assert.match(saved.hashes[tab], /^[a-f0-9]{64}$/);
    calls.length = 0;
    opts.now = new Date(+opts.now + 1000);
    await run('refresh');
    assert.deepEqual(calls, ["'必読'!A1:B1", "'業務の目次'", "'決まり'"]);
    assert.deepEqual(json('meta'), { ...saved, lastCheckAt: opts.now.toISOString() });
  });
}

test('同版で変更を検知した後に最終タブが失敗しても、次回に変更を再検知できる', async () => {
  const { opts, run, json } = fixture();
  await run('refresh');
  const before = json('meta');
  const read = opts.read;
  let fail = true;
  opts.read = async (id, range) => {
    if (range === "'決まり'") return [['変更後']];
    if (fail && range === `'${before.tabs.at(-1)}'`) throw new Error('取得失敗');
    return read(id, range);
  };
  await run('refresh');
  assert.equal(json('meta').ok, false);
  assert.deepEqual(json('meta').hashes, before.hashes);
  for (const tab of before.tabs) assert.deepEqual(json(tab), [[`'${tab}'`]]);
  fail = false;
  await run('refresh');
  assert.equal(json('meta').ok, true);
  assert.deepEqual(json('決まり'), [['変更後']]);
});
