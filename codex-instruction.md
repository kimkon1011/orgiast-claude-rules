# Codex 指示: instagram-check-token に --env フラグ追加

## 変更1: tools/instagram-check-token.mjs
`if (isEntry(import.meta.url)) {` 以降のCLIエントリポイントを以下のように置き換える:

```js
if (isEntry(import.meta.url)) {
  let envFile;
  const envIdx = process.argv.indexOf('--env');
  if (envIdx !== -1 && process.argv[envIdx + 1]) {
    envFile = process.argv[envIdx + 1];
  } else {
    const envArg = process.argv.find((arg) => arg.startsWith('--env='));
    if (envArg) {
      envFile = envArg.slice(6);
    }
  }
  const options = envFile ? { envFile } : {};
  const result = await checkToken(options);
  console.log(result.message);
  process.exitCode = result.status === 'unconfirmed' ? 1 : 0;
}
```

## 変更2: tools/instagram-check-token.test.mjs を作成

以下の内容で新規ファイルを作成:

```js
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkToken } from './instagram-check-token.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const scriptPath = path.join(__dirname, 'instagram-check-token.mjs');

test('checkToken: returns token_missing when envFile does not exist', async () => {
  const nonExistentPath = path.join(os.tmpdir(), `non_existent_env_${Date.now()}.env`);
  const result = await checkToken({ envFile: nonExistentPath });
  assert.deepEqual(result, { status: 'pending', message: 'token_missing' });
});

test('checkToken: returns token_missing when INSTAGRAM_ACCESS_TOKEN is empty', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ig-test-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const envFile = path.join(tmpDir, '.env');
  fs.writeFileSync(envFile, 'INSTAGRAM_ACCESS_TOKEN=\n', 'utf8');

  const result = await checkToken({ envFile });
  assert.deepEqual(result, { status: 'pending', message: 'token_missing' });
});

test('checkToken: returns lahaina_ushimado when fetch succeeds with username lahaina_ushimado', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ig-test-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const envFile = path.join(tmpDir, '.env');
  fs.writeFileSync(envFile, 'INSTAGRAM_ACCESS_TOKEN=test_token_123\n', 'utf8');

  const mockFetch = async (url, opts) => {
    assert.equal(url, 'https://graph.instagram.com/v21.0/me?fields=username');
    assert.equal(opts.headers.Authorization, 'Bearer test_token_123');
    return {
      ok: true,
      json: async () => ({ username: 'lahaina_ushimado' }),
    };
  };

  const result = await checkToken({ envFile, fetchImpl: mockFetch });
  assert.deepEqual(result, { status: 'done', message: 'lahaina_ushimado' });
});

test('CLI: --env option correctly reads specified env file path (regression test)', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ig-cli-test-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const envFile = path.join(tmpDir, 'custom.env');

  // Case 1: missing env file specified via --env flag
  const output = execFileSync(process.execPath, [scriptPath, '--env', envFile], {
    encoding: 'utf8',
  });
  assert.equal(output.trim(), 'token_missing');
});
```

## ルール
- git add は変更したファイルだけパス指定で行う（git add -A 禁止）
- commit はしない
- テストが通ることを確認する: node --test tools/instagram-check-token.test.mjs