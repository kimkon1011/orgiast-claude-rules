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
