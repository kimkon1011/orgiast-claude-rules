import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { atomicJson, laneDoctorProbe } from './lane-doctor.mjs';

const now = Date.parse('2026-11-19T00:00:00Z');

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'lane-doctor-wsl-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.mkdirSync(path.join(home, '.claude'));
  fs.mkdirSync(path.join(home, '.codex'));
  const token = `x.${Buffer.from(JSON.stringify({ email: 'test@example.com' })).toString('base64url')}.x`;
  atomicJson(path.join(home, '.codex/auth.json'), { tokens: { id_token: token } });
  fs.writeFileSync(path.join(home, '.claude/deepseek.env'), 'DEEPSEEK_API_KEY=test\n');
  fs.writeFileSync(path.join(home, '.claude/openrouter.env'), 'OPENROUTER_API_KEY=test\n');
  return home;
}

async function classify(t, provider, text, listWsl = () => 'Ubuntu', nativeWriteProbe) {
  const home = fixture(t);
  return laneDoctorProbe({ home, now, platform: 'win32', providers: [provider], listWsl,
    probe: async () => ({ code: 1, text }), notify: async () => ({ delivered: 'test' }),
    ...(nativeWriteProbe ? { nativeWriteProbe } : {}) });
}

for (const text of [
  'Wsl/Service/CreateInstance failed',
  'ERROR_SERVICE_DISABLED',
  'LxssManager failed',
  'HCS failure',
  'サービスは無効です',
  'cannot be started',
  '要素が見つかりません'
]) test(`Codex の WSL サービス障害を物理操作に分類: ${text}`, async t => {
  const result = await classify(t, 'codex', text);
  assert.equal(result.lanes.codex.reason, 'dead:physical_operation');
  assert.match(result.lanes.codex.tried, /WSL/);
  assert.match(result.lanes.codex.userFix, /LxssManager.*wsl\.exe --install --no-distribution/);
});

test('Codex の空エラーかつ WSL 列挙 null を物理操作に分類', async t => {
  // null WSL → ネイティブ書き込み probe 経路へ。短いエラー文字列で物理操作に分類される。
  const result = await classify(t, 'codex', '', () => null, async () => ({ code: 1, text: '' }));
  assert.equal(result.lanes.codex.reason, 'dead:physical_operation');
});

for (const provider of ['deepseek', 'openrouter']) test(`${provider} は同じ汎用文言でも物理操作に誤分類しない`, async t => {
  const result = await classify(t, provider, 'cannot be started: LxssManager');
  assert.equal(result.lanes[provider].reason, 'probe_failed');
  assert.equal(result.lanes[provider].tried, undefined);
});

test('Codex の通常 probe タイムアウトを物理操作に分類（WSL 固着・レジストリには distro あり）', async t => {
  // レジストリに distro が存在する（listWsl=Ubuntu）が WSL は固着している状況。
  // 通常 probe 経路で text に timeout を示す文言が含まれる。
  const result = await classify(t, 'codex', 'Command timed out: WSL execution');
  assert.equal(result.lanes.codex.reason, 'dead:physical_operation');
  assert.match(result.lanes.codex.tried, /タイムアウト/);
  assert.match(result.lanes.codex.userFix, /wsl\.exe --shutdown/);
});

test('Codex 以外のプロバイダーはタイムアウト文言でも物理操作に誤分類しない', async t => {
  const result = await classify(t, 'deepseek', 'Command timed out');
  assert.equal(result.lanes.deepseek.reason, 'probe_failed');
  assert.equal(result.lanes.deepseek.tried, undefined);
});

test('ネイティブ書き込み probe のタイムアウト（WSL distro なし）は probe_failed:timeout のまま（既存動作維持）', async t => {
  // distro 不在時の nativeWriteProbe タイムアウトは WSL 固着ではなく単なる native probe の失敗。
  // 既存動作: probe_failed:timeout のまま。dead:physical_operation にしない。
  const result = await classify(t, 'codex', '', () => null, async () => ({ code: 1, text: '', timedOut: true }));
  assert.equal(result.lanes.codex.reason, 'probe_failed:timeout');
  assert.equal(result.lanes.codex.tried, undefined);
  assert.equal(result.lanes.codex.userFix, undefined);
});
