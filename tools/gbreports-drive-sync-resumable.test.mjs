import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { uploadResumable, createFile, updateFile, sizeReport, syncData011Tree } from './gbreports-drive-sync.mjs';
import { gwsFetch, GWS_MARKER } from './lib/gws-proxy.mjs';

const location = 'https://www.googleapis.com/upload/drive/v3/files?upload_id=abc';
const init = () => new Response(null, { headers: { location } });
const params = { name: 'summary.md', parentId: 'folder', mime: 'text/markdown', content: Buffer.alloc(5_000_000, 42) };

test('POST metadata, follow Location through two 308s and return final id', async () => {
  const ranges = [];
  const parts = [];
  const result = await uploadResumable('token', params, async (token, url, opts) => {
    assert.equal(token, 'token');
    if (opts.method === 'POST') {
      assert.equal(url, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id,name,modifiedTime');
      assert.deepEqual(JSON.parse(opts.body), { name: params.name, parents: ['folder'] });
      assert.equal(opts.headers['Content-Type'], 'application/json');
      return init();
    }
    assert.equal(url, location);
    assert.equal(opts.method, 'PUT');
    ranges.push(opts.headers['Content-Range']);
    parts.push(opts.body);
    return ranges.length < 3 ? new Response(null, { status: 308 }) : Response.json({ id: 'done' });
  });
  assert.deepEqual(ranges, ['bytes 0-1999999/5000000', 'bytes 2000000-3999999/5000000', 'bytes 4000000-4999999/5000000']);
  assert.deepEqual(Buffer.concat(parts), params.content);
  assert.equal(result.id, 'done');
});

test('large PATCH and POST use Drive-aligned chunks and honor partial Range', async () => {
  for (const method of ['PATCH', 'POST']) {
    const ranges = [];
    const api = async (_, url, opts) => {
      if (opts.method === method) {
        assert.equal(new URL(url).pathname, '/upload/drive/v3/files' + (method === 'PATCH' ? '/abc' : ''));
        assert.equal(new URL(url).searchParams.get('uploadType'), 'resumable');
        return init();
      }
      assert.equal(opts.method, 'PUT');
      ranges.push(opts.headers['Content-Range']);
      if (ranges.length === 3) return Response.json({ id: 'abc' }, { status: 201 });
      assert.equal(opts.body.length % 262144, 0);
      return new Response(null, { status: 308, headers: { range: ranges.length === 1 ? 'bytes=0-1572863' : 'bytes=0-3407871' } });
    };
    const result = method === 'PATCH' ? await updateFile('t', 'abc', params.content, api)
      : await createFile('t', params.name, params.content, params.mime, 'folder', api);
    assert.equal(result.id, 'abc');
    assert.deepEqual(ranges, ['bytes 0-1835007/5000000', 'bytes 1572864-3407871/5000000', 'bytes 3407872-4999999/5000000']);
  }
});

test('default transport preserves 308 and rejects an unrelated session host before PUT', async t => {
  const calls = [];
  let session = location;
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    calls.push(opts.method);
    assert.equal(opts.headers.Authorization, 'Bearer mock-token');
    if (opts.method === 'PATCH') return new Response(null, { headers: { location: session } });
    assert.equal(url, location);
    if (calls.length === 2) return new Response(null, { status: 308, headers: { range: 'bytes=0-1835007' } });
    assert.equal(opts.headers['Content-Range'], 'bytes 1835008-2800000/2800001');
    return Response.json({ id: 'abc' });
  });
  const buf = Buffer.alloc(2800001);
  assert.equal((await updateFile('mock-token', 'abc', buf)).id, 'abc');
  session = 'https://example.org/upload/drive/v3/files';
  await assert.rejects(updateFile('mock-token', 'abc', buf), /セッションURLが不正/);
  assert.deepEqual(calls, ['PATCH', 'PUT', 'PUT', 'PATCH']);
});

test('notification failure leaves the sync report available', t => {
  const stderr = t.mock.method(console, 'error', () => {});
  const logs = [];
  const report = sizeReport({ spawn() { throw Error('spawn failed'); }, log: line => logs.push(line) });
  report.recordSize('summary.md', 2800001, Error('413'));
  const output = report.finish();
  assert.equal(stderr.mock.callCount(), 1);
  assert.equal(output.alerts.length, 1);
  assert.deepEqual(JSON.parse(logs[0]), output);
});

test('old relay and stalled Range fail explicitly', async () => {
  await assert.rejects(uploadResumable('t', params, async () => new Response()), /中継が resumable に未対応（location ヘッダーなし）/);
  await assert.rejects(uploadResumable('t', params, async (_, url, opts) =>
    opts.method === 'POST' ? init() : new Response(null, { status: 308, headers: { range: 'bytes=0-100' } })), /進捗なし/);
});

test('at or below the limit keep single media PATCH and multipart POST', async () => {
  for (const bytes of [10, 2_800_000]) {
    const calls = [];
    const api = async (_, url, opts) => {
      calls.push([opts.method, new URL(url).searchParams.get('uploadType')]);
      return Response.json({ id: 'a' });
    };
    const buf = Buffer.alloc(bytes);
    await updateFile('t', 'a', buf, api);
    await createFile('t', 'a', buf, 'text/plain', 'dir', api);
    assert.deepEqual(calls, [['PATCH', 'media'], ['POST', 'multipart']]);
  }
});

test('proxy passes contentRange and response headers while preserving contentType', async () => {
  const res = await gwsFetch(location, { method: 'PUT', headers: {
    Authorization: 'Bearer ' + GWS_MARKER, 'content-range': 'bytes 0-1/3',
  }, body: Buffer.from('ab') }, { request: async (_, { body }) => {
    assert.equal(body.contentRange, 'bytes 0-1/3');
    assert.equal(body.body, 'YWI=');
    return { status: 308, body: '', contentType: 'text/plain', headers: { location, range: 'bytes=0-1', 'Content-Type': 'other' } };
  } });
  assert.equal(res.headers.get('location'), location);
  assert.equal(res.headers.get('range'), 'bytes=0-1');
  assert.equal(res.headers.get('content-type'), 'text/plain');
});

test('413 and request_too_large from actual file loop produce one inbox call', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'gbreports-size-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'a.txt'), 'あ');
  writeFileSync(join(dir, 'b.txt'), 'hello');
  const calls = [];
  const report = sizeReport({ log() {}, spawn(cmd, args) {
    calls.push({ cmd, args, body: readFileSync(args.at(-1), 'utf8') });
    return { status: 0 };
  } });
  const failures = [];
  await syncData011Tree('t', 'folder', dir, '', {}, failures, [], 'data-018', '', {
    recordSize: report.recordSize,
    driveApiFn: async (_, url, opts) => {
      if (opts.method === 'GET') return Response.json({ files: [] });
      if (opts.body.includes('a.txt')) return new Response('x'.repeat(220), { status: 413 });
      throw new Error('request_too_large');
    },
  });
  const output = report.finish();
  assert.equal(failures.length, 2);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, process.execPath);
  assert.deepEqual(calls[0].args.slice(1, -1), ['--add', '--kind', 'info', '--force-kind', '--dedupe-key',
    'gbreports-drive-sync-413', '--source', 'gbreports-drive-sync', '--body-file']);
  assert.equal(calls[0].body, output.alerts.join('\n'));
  assert.match(calls[0].body, /a.txt \(3 bytes\).*Drive の内容が古いままになっている.*413 x{196}(?!x)/);
  assert.match(calls[0].body, /b.txt \(5 bytes\).*request_too_large/);
});

test('85% inclusive, JSON and one-line log agree, no alerts below threshold', () => {
  const logs = [];
  const bodies = [];
  const options = { log: line => logs.push(line), spawn: (_, args) => bodies.push(readFileSync(args.at(-1), 'utf8')) };
  const small = sizeReport(options);
  small.recordSize('small', 2379999);
  small.finish();
  assert.equal(bodies.length, 0, '閾値未満で失敗も無ければ通知しない');
  const failed = sizeReport({ log: () => {}, spawn: (_, args) => bodies.push(readFileSync(args.at(-1), 'utf8')) });
  failed.recordSize('failed', 100, new Error('403 operation_not_allowed'));
  failed.finish();
  assert.equal(bodies.length, 1, '413 以外の失敗も通知する');
  assert.match(bodies[0], /同期失敗。/);
  bodies.length = 0;
  const report = sizeReport(options);
  report.recordSize('summary.md', 2380000);
  report.recordSize('latest.md', 2520000);
  const output = JSON.parse(JSON.stringify(report.finish()));
  assert.deepEqual(output.oversize, [
    { remoteName: 'summary.md', bytes: 2380000, pctOfLimit: 85 },
    { remoteName: 'latest.md', bytes: 2520000, pctOfLimit: 90 },
  ]);
  assert.deepEqual(JSON.parse(logs.at(-1)), output);
  assert.equal(bodies.length, 1);
  assert.match(bodies[0], /残り 420000 bytes/);
});
