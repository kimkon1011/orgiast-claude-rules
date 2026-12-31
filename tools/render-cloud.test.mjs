import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { renderCloud, printResult } from './render-cloud.mjs';

const cli = fileURLToPath(new URL('./render-cloud.mjs', import.meta.url));
const input = ['--blend', cli, '--output', '.'];

function run(args, overrides = {}) {
  // 親の認証情報・設定を引き継がず、実際の Blender も起動しない。
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^(CLOUD_RENDER_PROVIDER|RUNPOD_API_KEY|RUNPOD_ENDPOINT_ID|VAST_API_KEY|RENDER_CLOUD_.*)$/i.test(key)) delete env[key];
  }
  const result = spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8', env: { ...env, BOOTH3D_BLENDER: process.execPath, ...overrides },
  });
  assert.ifError(result.error);
  return result;
}

test('CLI help exits 0', () => {
  const result = run(['--help']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /--mode.*local.*cloud.*auto/);
});

test('render-cloud モジュールが読み込める', () => {
  assert.equal(typeof renderCloud, 'function');
  assert.equal(typeof printResult, 'function');
});

test('local モードは必須引数の不足を検出する', () => {
  for (const [args, missing] of [[[], '--blend'], [['--blend', cli], '--output']]) {
    const result = run(['--mode', 'local', ...args]);
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes(missing + ' は必須です'), result.stderr);
  }
});

test('CYCLES 120フレームの料金と SSD 書き込み削減量を見積もる', () => {
  const result = run([...input, '--mode', 'cloud', '--engine', 'CYCLES', '--frames', '1..120']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /runpod の API キーが未設定/);
  assert.match(result.stderr, /\$3\.600 for 120 frames/);
  assert.match(result.stderr, /SSD write avoided: ~6000 MB/);
});

test('既定の runpod で接続先未設定なら local に移る', () => {
  const result = run([...input, '--mode', 'cloud'], { RUNPOD_API_KEY: 'dummy' });
  assert.match(result.stderr, /RunPod endpoint not configured/);
  assert.match(result.stderr, /local blender:/);
});

test('abort 指定時はクラウド失敗後に local を起動しない', () => {
  const result = run([...input, '--mode', 'cloud'], {
    RUNPOD_API_KEY: 'dummy', RENDER_CLOUD_FALLBACK: 'abort',
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /FATAL: cloud render failed: RunPod endpoint not configured/);
  assert.doesNotMatch(result.stderr, /local blender:/);
});
