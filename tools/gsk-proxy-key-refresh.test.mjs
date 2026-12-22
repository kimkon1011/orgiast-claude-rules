import test from 'node:test';
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { extractProxyKey, refreshProxyKey } from './gsk-proxy-key-refresh.mjs';

test('extractProxyKey は入れ子の provider.options.apiKey を返す', () => {
  assert.equal(extractProxyKey({ provider: { options: { apiKey: 'gsk-nested' } } }), 'gsk-nested');
});

test('extractProxyKey は配列内の api_key を返す', () => {
  assert.equal(extractProxyKey({ providers: [{ api_key: 'gsk-array' }] }), 'gsk-array');
});

test('extractProxyKey は gsk- で始まらない値を無視する', () => {
  assert.equal(extractProxyKey({ apiKey: 'other-key', nested: { apiKey: 'gsk-valid' } }), 'gsk-valid');
});

test('extractProxyKey は見つからなければ空文字を返す', () => {
  assert.equal(extractProxyKey({ provider: { token: 'none' } }), '');
});

test('refreshProxyKey は他の env 値を残して鍵を保存し一時ファイルを削除する', async (t) => {
  const home = await fsp.mkdtemp(path.join(os.tmpdir(), 'gsk-proxy-refresh-'));
  t.after(() => fsp.rm(home, { recursive: true, force: true }));
  const envFile = path.join(home, '.claude', 'genspark-proxy.env');
  await fsp.mkdir(path.dirname(envFile), { recursive: true });
  await fsp.writeFile(envFile, 'OTHER_KEY=keep\nGSK_PROXY_KEY=gsk-old\n');
  let temporaryFile = '';
  const suffix = await refreshProxyKey({
    home,
    envFile,
    runInitOpencode: async (outputFile) => {
      temporaryFile = outputFile;
      await fsp.writeFile(outputFile, JSON.stringify({ provider: { options: { apiKey: 'gsk-new-secret' } } }));
    },
  });
  assert.equal(suffix, 'cret');
  assert.equal(await fsp.readFile(envFile, 'utf8'), 'OTHER_KEY=keep\nGSK_PROXY_KEY=gsk-new-secret\n');
  await assert.rejects(fsp.access(temporaryFile));
});

test('refreshProxyKey は鍵が無ければ throw し一時ファイルを削除する', async (t) => {
  const home = await fsp.mkdtemp(path.join(os.tmpdir(), 'gsk-proxy-refresh-empty-'));
  t.after(() => fsp.rm(home, { recursive: true, force: true }));
  let temporaryFile = '';
  await assert.rejects(refreshProxyKey({
    home,
    envFile: path.join(home, '.claude', 'genspark-proxy.env'),
    runInitOpencode: async (outputFile) => {
      temporaryFile = outputFile;
      await fsp.writeFile(outputFile, JSON.stringify({ apiKey: 'not-gsk' }));
    },
  }), /proxy 鍵が見つかりません/);
  await assert.rejects(fsp.access(temporaryFile));
});
