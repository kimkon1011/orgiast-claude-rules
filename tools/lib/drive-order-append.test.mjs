import test from 'node:test';
import assert from 'node:assert/strict';
import { appendDriveOrder } from './drive-order-append.mjs';

const oldId = '20261212-old';
const orderId = '20261212-new';
const block = `指示ID: ${orderId}\n新規`;
const oldBody = `指示ID: ${oldId}\n既存\n`;

function mockDrive({ files = [{ id: 'latest' }], lost, initial = oldBody } = {}) {
  let body = initial;
  const calls = [];
  const deps = {
    getDriveToken: async options => {
      assert.deepEqual(options, { impersonate: 'seisaku-team@orgiast.jp', scope: 'https://www.googleapis.com/auth/drive' });
      return 'token';
    },
    driveApi: async (token, raw, init = {}) => {
      assert.equal(token, 'token');
      const url = new URL(raw);
      calls.push({ url, ...init });
      if (url.searchParams.has('q')) {
        assert.match(url.searchParams.get('q'), /'1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi' in parents and name='order-011.md' and trashed=false/);
        assert.equal(url.searchParams.get('orderBy'), 'modifiedTime desc');
        return Response.json({ files });
      }
      if (init.method === 'PATCH') {
        body = lost === 'old' ? block : lost === 'new' ? oldBody : init.body;
        return Response.json({});
      }
      if (init.method === 'POST') {
        body = block;
        return Response.json({ id: 'created' });
      }
      assert.equal(url.searchParams.get('alt'), 'media');
      return new Response(body, { headers: { etag: '"before"' } });
    },
  };
  return { deps, calls, body: () => body };
}

test('最大出力の語があるブロックは effort 検査で拒否する', async () => {
  const mock = mockDrive();
  await assert.rejects(appendDriveOrder({ pc: '011', block: `指示ID: ${orderId}\n最大出力で実行`, deps: mock.deps }), /effort 未指定/);
});

test('最大出力の語があっても effort: max があれば通る', async () => {
  const mock = mockDrive();
  const result = await appendDriveOrder({ pc: '011', block: `指示ID: ${orderId}\n最大出力で実行\neffort: max`, deps: mock.deps });
  assert.equal(result.orderId, orderId);
});

test('drive effort-check-off で上書きできる（理由10文字以上）', async () => {
  const mock = mockDrive();
  const result = await appendDriveOrder({ pc: '011', block: `指示ID: ${orderId}\n最大出力で実行`, deps: mock.deps, effortCheckOff: 'この指示だけは上書きが必要な理由' });
  assert.equal(result.orderId, orderId);
});

test('drive effort-check-off の理由が10文字未満は拒否', async () => {
  const mock = mockDrive();
  await assert.rejects(appendDriveOrder({ pc: '011', block: `指示ID: ${orderId}\n最大出力で実行`, deps: mock.deps, effortCheckOff: '短い' }), /10文字以上/);
});

test('同名ファイルの最新に追記し、既存と新規の指示を読み戻す', async () => {
  const mock = mockDrive({ files: [{ id: 'latest', modifiedTime: '2026-12-12' }, { id: 'older', modifiedTime: '2026-12-11' }] });
  const result = await appendDriveOrder({ pc: '011', block, deps: mock.deps });
  assert.deepEqual(result, { fileId: 'latest', orderId, pc: '011' });
  assert.equal(mock.body(), `${oldBody}---\n${block}\n`);
  assert.deepEqual(mock.calls.slice(1).map(c => c.url.pathname), ['/drive/v3/files/latest', '/upload/drive/v3/files/latest', '/drive/v3/files/latest']);
  assert.equal(mock.calls[2].url.searchParams.get('uploadType'), 'media');
  assert.equal(mock.calls[2].headers['If-Match'], '"before"');
});

test('同一IDが既にある場合は書き込まない', async () => {
  const mock = mockDrive({ initial: block });
  await assert.rejects(appendDriveOrder({ pc: '011', block, deps: mock.deps }), /既に存在/);
  assert.equal(mock.calls.length, 2);
});

for (const lost of ['old', 'new']) {
  test(`読み戻しで ${lost} のIDが欠落したら失敗する`, async () => {
    const mock = mockDrive({ lost });
    await assert.rejects(appendDriveOrder({ pc: '011', block, deps: mock.deps }), /欠落|読み戻しに無い/);
  });
}

test('既存ファイルがなければフォルダに multipart で作成し読み戻す', async () => {
  const mock = mockDrive({ files: [] });
  const result = await appendDriveOrder({ pc: '011', block, deps: mock.deps });
  assert.equal(result.fileId, 'created');
  const upload = mock.calls[1];
  assert.equal(upload.method, 'POST');
  assert.equal(upload.url.searchParams.get('uploadType'), 'multipart');
  assert.match(upload.headers['Content-Type'], /^multipart\/related/);
  assert.ok(upload.body.includes(JSON.stringify({ name: 'order-011.md', parents: ['1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi'], mimeType: 'text/markdown' })));
  assert.ok(upload.body.includes(block));
  assert.equal(mock.calls[2].url.pathname, '/drive/v3/files/created');
});

test('見出しだけなら標準化し、ID不一致・複数指示はDriveを呼ぶ前に拒否する', async () => {
  const mock = mockDrive();
  const heading = '## 指示 ' + orderId;
  for (const invalid of [heading + '\n指示ID: ' + oldId, block + '\n## 指示 ' + oldId]) {
    await assert.rejects(appendDriveOrder({ pc: '011', block: invalid, deps: mock.deps }), /ちょうど1つ/);
  }
  assert.equal(mock.calls.length, 0);
  await appendDriveOrder({ pc: '011', block: heading, deps: mock.deps });
  assert.equal(mock.body(), oldBody + '---\n' + heading + '\n指示ID: ' + orderId + '\n');
});
