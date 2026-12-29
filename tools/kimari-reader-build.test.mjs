import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { build } from './kimari-reader-build.mjs';

function fixture(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'reader-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (file, body) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), body);
  };
  const out = path.join(root, 'site');
  const read = file => readFileSync(path.join(out, file), 'utf8');
  put('INDEX.md', '目次');
  put('kimari/a.md', '本文');
  return { root, out, read, put, run: (maskFile = '') => build({ root, out, maskFile }) };
}

test('直下の対象だけを列挙し、前回の余分なファイルも配信しない', t => {
  const { put, read, run, root } = fixture(t);
  for (const file of ['config/a.md', 'other.md', 'rules/data.json', 'kimari/sub/a.md',
    'portable-knowhow/b.md', 'protocols/c.md', 'rules/d.md']) put(file, 'text');
  if (process.platform !== 'win32') symlinkSync(path.join(root, 'config/a.md'), path.join(root, 'rules/link.md'));
  assert.equal(run().files, 5);
  put('site/public/config/a.md', 'old');
  assert.equal(run().changed, true);
  assert.throws(() => read('public/config/a.md'), { code: 'ENOENT' });
  assert.equal(read('public/index.txt'), 'INDEX.md\nkimari/a.md\nportable-knowhow/b.md\nprotocols/c.md\nrules/d.md\n');
  assert.equal(run().changed, false);
});

test('メール・電話・クエリ・名簿を伏せ、日付と通常のクエリを保つ', t => {
  const { put, read, run, root } = fixture(t);
  put('INDEX.md', '仮名A a+b@example.invalid 000-0000-0000 03(0000)0000 +81 90 0000 0000 2026-12-27\nhttps://example.invalid/?token=AAA&KEY=BBB&secret=CCC&ref=abc');
  run(path.join(root, 'missing.json'));
  assert.match(read('public/INDEX.md'), /^仮名A （メール） （電話） （電話） （電話） 2026-12-27\n.*token=（非表示）&KEY=（非表示）&secret=（非表示）&ref=abc$/);
  for (const data of [['仮名A'], { names: ['仮名A'] }]) {
    put('names.json', JSON.stringify(data));
    run(path.join(root, 'names.json'));
    assert.match(read('public/INDEX.md'), /^（名前） /);
  }
  put('names.json', 'invalid');
  assert.throws(() => run(path.join(root, 'names.json')), /名簿/);
});

test('GitHub と raw の実在する対象のみ、本文の位置から相対化する', t => {
  const { put, read, run } = fixture(t);
  const blob = 'https://github.com/kimkon1011/orgiast-claude-rules/blob/main/';
  const raw = 'https://raw.githubusercontent.com/kimkon1011/orgiast-claude-rules/main/';
  put('INDEX.md', '[a](' + blob + 'kimari/a.md#part)');
  put('kimari/a.md', raw + 'INDEX.md ' + blob + 'config/a.md ' + raw + 'rules/missing.md');
  run();
  assert.equal(read('public/INDEX.md'), '[a](kimari/a.md#part)');
  assert.equal(read('public/kimari/a.md'), '../INDEX.md ' + blob + 'config/a.md ' + raw + 'rules/missing.md');
});

test('生成した門を Request で呼び、未設定・直アクセス・不一致・範囲外を拒否し、正しい GET/HEAD を通す', async t => {
  const { out, run, put, read } = fixture(t);
  put('rules/例.md', '例');
  run();
  const { default: gate } = await import(pathToFileURL(path.join(out, 'middleware.js')));
  const key = randomUUID();
  const request = async (pathname, method = 'GET') => {
    const response = await gate(new Request('https://example.invalid' + pathname, { method }));
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
    return response;
  };
  const previous = process.env.READER_KEY;
  try {
    delete process.env.READER_KEY;
    assert.equal((await request('/k/' + key + '/INDEX.md')).status, 404);
    process.env.READER_KEY = key;
    for (const p of ['/', '/INDEX.md', '/index.txt', '/k//INDEX.md', '/k/%/INDEX.md', '/k/' + key + 'x/INDEX.md',
      '/k/' + key + '/config/a.md', '/k/' + key + '//example.invalid']) {
      assert.equal((await request(p)).status, 404);
    }
    assert.equal((await request('/k/' + key + '/INDEX.md', 'POST')).status, 404);
    for (const file of ['INDEX.md', 'index.txt', 'kimari/a.md', 'rules/例.md']) {
      for (const method of ['GET', 'HEAD']) {
        const response = await request('/k/' + key + '/' + file + '?q=1', method);
        assert.equal(response.headers.get('x-middleware-rewrite'), encodeURI('https://example.invalid/' + file));
      }
    }
  } finally {
    if (previous === undefined) delete process.env.READER_KEY;
    else process.env.READER_KEY = previous;
  }
  assert.match(read('vercel.json'), /text\/markdown; charset=utf-8/);
});

test('CLI は同一出力を変更なしとし、本文変更・出力破損を検出する', t => {
  const { root, put, read } = fixture(t);
  const cli = (...args) => execFileSync(process.execPath,
    [fileURLToPath(new URL('./kimari-reader-build.mjs', import.meta.url)), '--out', 'site', ...args],
    { cwd: root, encoding: 'utf8' });
  const first = JSON.parse(cli('--json'));
  assert.equal(first.changed, true);
  assert.equal(first.hash, read('.build-hash').trim());
  assert.deepEqual(JSON.parse(cli('--json')), { ...first, changed: false });
  assert.match(cli(), /変更なし/);
  put('site/public/INDEX.md', '破損');
  assert.equal(JSON.parse(cli('--json')).changed, true);
  assert.equal(read('public/INDEX.md'), '目次');
  put('INDEX.md', '更新');
  assert.notEqual(JSON.parse(cli('--json')).hash, first.hash);
});
