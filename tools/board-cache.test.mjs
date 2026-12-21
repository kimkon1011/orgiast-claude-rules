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

const tabs = ['必読', '業務の目次', '決めてほしい', '憲法', '枠と残高', '数字', '使い方', '運用ナレッジ', '決まり', 'カイゼン', 'ログイン・アクセスノウハウ'];
const tabCalls = tabs.map(tab => `'${tab}'`);

test('同版なら版だけ確認し、変更時と強制時に全タブを各1回更新', async () => {
  const { calls, opts, run, json } = fixture();
  await run('refresh');
  const before = json('meta');
  calls.length = 0;
  opts.now = new Date(+opts.now + 1000);
  await run('refresh');
  assert.deepEqual(calls, ["'必読'!A1:B1"]);
  assert.deepEqual(json('meta'), { ...before, lastCheckAt: opts.now.toISOString() });
  const read = opts.read;
  opts.read = async (...args) => { await read(...args); return [['版: 2']]; };
  for (const args of [[], ['--force']]) {
    calls.length = 0;
    await run('refresh', ...args);
    assert.deepEqual(calls, ["'必読'!A1:B1", ...tabCalls]);
    assert.equal(json('meta').version, '版: 2');
    assert.deepEqual(json('meta').tabs, tabs);
    assert.deepEqual(json('meta').rowCounts, Object.fromEntries(tabs.map(tab => [tab, 1])));
    for (const tab of json('meta').tabs) assert.deepEqual(json(tab), [['版: 2']]);
  }
});

test('版が同じでも写しのタブが足りなければ全タブを取り直す', async () => {
  const { calls, opts, run, json } = fixture();
  fs.writeFileSync(path.join(opts.dir, 'meta.json'), JSON.stringify(
    { version: '版: 1', fetchedAt: '2026-11-30T00:00:00.000Z', lastCheckAt: '2026-11-30T00:00:00.000Z',
      ok: true, lastError: null, tabs: ['必読', '憲法', '業務の目次', '決まり'] }), 'utf8');
  await run('refresh');
  assert.deepEqual(calls, ["'必読'!A1:B1", ...tabCalls]);
  assert.deepEqual(json('meta').tabs, tabs);
  assert.deepEqual(Object.keys(json('meta').rowCounts), tabs);
});

test('status の出力に11タブの行数が含まれる', async () => {
  const { output, run } = fixture();
  await run('refresh');
  assert.equal(await run('status'), 0);
  const meta = JSON.parse(output.at(-1));
  assert.deepEqual(Object.keys(meta.rowCounts), tabs);
  assert.deepEqual(meta.tabs, tabs);
});

test('最後のタブで429でも旧版を保持し、4回で警告、同版の確認成功で復旧', async () => {
  const { opts, run, json } = fixture();
  await run('refresh');
  const read = opts.read;
  opts.read = async (_, range) => {
    if (range === tabCalls.at(-1)) throw new Error('429 rate limit');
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
