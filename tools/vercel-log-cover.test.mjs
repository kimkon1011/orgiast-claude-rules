import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { collect } from './vercel-log-cover.mjs';

const now = new Date('2026-12-24T01:00:00Z');
const row = id => JSON.stringify({ id, timestamp: +now, message: 'Bearer secret1 key=secret2&token=secret3 a@b.com', extra: { token: 'secret4' } });
const page = (name, next = null) => JSON.stringify({ projects: [{ name }], pagination: { next } });
function fixture(logs) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cover-'));
  const calls = [], items = [];
  const options = { home, scope: 'team_test', now, notify: (_, item) => items.push(item), vercel(args) {
    calls.push(args);
    if (args[0] === 'api') return args[1].includes('until=42') ? page('b') : page('a', 42);
    return logs(args);
  } };
  return { options, calls, items, root: path.join(home, '.claude', 'vercel-log-cover') };
}

test('scope 必須。dry は全ページ・全条件を読み保存も通知もしない', async () => {
  await assert.rejects(collect(), /scope/);
  const { options, calls, items, root } = fixture(args => row(args.includes('fatal') ? 'fatal' : 'shared'));
  const r = await collect({ ...options, dry: true, threshold: 0 });
  assert.equal(r.projectCount, 2);
  assert.equal(r.fetched, 4);
  assert.match(calls[0][1], /teamId=team_test/);
  assert.equal(calls.length, 8);
  for (const flag of ['error', 'fatal', '5xx']) assert.ok(calls.some(a => a.includes(flag)));
  for (const args of calls.filter(a => a[0] === 'logs')) {
    for (const flag of ['--no-follow', '--no-branch', '--json', 'production', '1000', 'team_test', '2026-12-23T01:00:00.000Z']) assert.ok(args.includes(flag));
  }
  assert.equal(fs.existsSync(root), false);
  assert.deepEqual(items, []);
});

test('日別にマスクして重複なく追記し、前回成功時刻を使う', async () => {
  const { options, calls, root, items } = fixture(() => row('one'));
  assert.equal((await collect({ ...options, threshold: 1 })).added, 2);
  assert.equal((await collect({ ...options, now: new Date(+now + 60000) })).added, 0);
  assert.ok(calls.at(-1).includes(now.toISOString()));
  const data = fs.readFileSync(path.join(root, '2026-12-24/a.jsonl'), 'utf8');
  assert.equal(JSON.parse(data).id, 'one');
  assert.doesNotMatch(data, /secret|a@b/);
  assert.deepEqual(items, []);
});

test('一部の取得失敗でも他を継続。成功時刻は進めず、通知をまとめて同じキーにする', async () => {
  const { options, root, items } = fixture(args => {
    if (args.includes('a') && args.includes('fatal')) throw new Error('token=secret');
    return row('one');
  });
  for (let i = 0; i < 2; i++) {
    const r = await collect(options);
    assert.equal(r.failures.length, 1);
    assert.equal(r.fetched, 2);
  }
  assert.equal(fs.existsSync(path.join(root, '.state/team_test/a.json')), false);
  assert.equal(items.length, 2);
  assert.equal(items[0].dedupeKey, items[1].dedupeKey);
  assert.doesNotMatch(items[0].text, /secret/);
});

test('50件を超え、上限にも達したらプロジェクトごとに info 1件', async () => {
  const { options, items } = fixture(args => args.includes('error') ? Array.from({ length: 1000 }, (_, i) => row(String(i))).join('\n') : '');
  await collect(options);
  assert.equal(items.length, 2);
  assert.equal(items[0].kind, 'info');
  assert.match(items[0].text, /取りこぼし.*閾値 50/);
  assert.notEqual(items[0].dedupeKey, items[1].dedupeKey);
});

test('一覧取得失敗を空のチームと区別', async () => {
  const { options, items } = fixture();
  const r = await collect({ ...options, vercel() { throw new Error('403'); } });
  assert.equal(r.projectCount, null);
  assert.equal(items.length, 1);
  assert.match(r.failures[0], /認証/);
});
