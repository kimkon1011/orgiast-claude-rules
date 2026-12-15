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

function savedFailure(t, reason, native, age = 60_000) {
  const home = fixture(t);
  const file = path.join(home, '.claude/lane-health.json');
  const old = { alive: false, reason, probeReason: reason, error: 'ERROR_SERVICE_DISABLED',
    probedAt: new Date(now - age).toISOString(), lastProbeOkAt: new Date(now - 48 * 3600_000).toISOString(),
    tried: '旧判定', userFix: '管理者 PowerShell で LxssManager サービスを開始するか、wsl.exe --install --no-distribution を実行して Windows を再起動する。' };
  atomicJson(file, { lanes: { codex: old } });
  if (native) {
    const bin = path.join(home, 'npm/node_modules/@openai/codex/bin');
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(path.join(bin, 'codex.js'), '');
  }
  const watch = process.env.ORGIAST_LANE_WATCH;
  process.env.ORGIAST_LANE_WATCH = '1';
  t.after(() => {
    if (watch === undefined) delete process.env.ORGIAST_LANE_WATCH;
    else process.env.ORGIAST_LANE_WATCH = watch;
  });
  const calls = [];
  const options = { home, now, platform: 'win32', providers: ['codex'], nativeEnv: { APPDATA: home },
    spawnImpl: () => ({ status: 1 }), runWsl: () => ({ status: 1 }), listWsl: () => 'Ubuntu',
    probe: async (_, opts) => { calls.push(opts.dryRun === true); return { code: 0, text: 'PONG' }; },
    nativeWriteProbe: async () => assert.fail('unexpected native write'), notify: async () => ({ delivered: 'test' }) };
  return { options, calls, old, file };
}

test('直近の physical_operation でも native 利用可能なら dry と本番を実行する', async t => {
  const { options, calls } = savedFailure(t, 'dead:physical_operation', true);
  await laneDoctorProbe(options);
  assert.deepEqual(calls, [true, false]);
});

test('26時間前の physical_operation を今回の判定で更新し旧手順を残さない', async t => {
  const { options, file } = savedFailure(t, 'dead:physical_operation', true, 26 * 3600_000);
  const { lanes: { codex } } = await laneDoctorProbe(options);
  assert.equal(codex.reason, 'auth_ok:probe_ok');
  assert.equal(codex.probeReason, codex.reason);
  assert.equal(codex.probedAt, new Date(now).toISOString());
  assert.equal(codex.tried, undefined);
  assert.equal(codex.userFix, undefined);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).lanes.codex, codex);
});

test('native 不可なら監視時の physical_operation と userFix を維持する', async t => {
  const { options, calls, old } = savedFailure(t, 'dead:physical_operation', false);
  const { lanes: { codex } } = await laneDoctorProbe(options);
  assert.equal(calls.length, 0);
  assert.equal(codex.reason, old.reason);
  assert.equal(codex.userFix, old.userFix);
});

test('probe_failed:timeout の再測定で失敗しても前回成功日時を保持する', async t => {
  const { options, old } = savedFailure(t, 'probe_failed:timeout', true);
  const result = await laneDoctorProbe({ ...options, probe: async () => ({ code: 1, text: 'HTTP 401 unauthorized' }) });
  assert.equal(result.lanes.codex.probeReason, 'dead:oauth_consent');
  assert.equal(result.lanes.codex.lastProbeOkAt, old.lastProbeOkAt);
});

async function classify(t, provider, text, listWsl = () => 'Ubuntu', nativeWriteProbe) {
  const home = fixture(t);
  return laneDoctorProbe({ home, now, platform: 'win32', nativeEnv: {}, runWsl: () => ({ status: 1 }), providers: [provider], listWsl,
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
  assert.equal(result.lanes.codex.userFix, '管理者 PowerShell で LxssManager サービスを開始するか、wsl.exe --install --no-distribution を実行して Windows を再起動する。');
  assert.equal(result.lanes.codex.tried, 'Codex probe と wsl.exe --list --verbose（10秒上限）で WSL サービス状態を確認');
});

test('Codex の空エラーかつ WSL 列挙 null を物理操作に分類', async t => {
  // null WSL → ネイティブ書き込み probe 経路へ。短いエラー文字列で物理操作に分類される。
  const result = await classify(t, 'codex', '', () => null, async () => ({ code: 1, text: '' }));
  assert.equal(result.lanes.codex.reason, 'dead:physical_operation');
});

test('WSL 列挙で distro が返っても Codex probe のタイムアウトは物理操作に分類', async t => {
  const home = fixture(t);
  const result = await laneDoctorProbe({ home, now, platform: 'win32', nativeEnv: {}, runWsl: () => ({ status: 1 }), providers: ['codex'], listWsl: () => 'Ubuntu',
    probe: async () => ({ code: 1, text: '', timedOut: true }), notify: async () => ({ delivered: 'test' }) });
  assert.equal(result.lanes.codex.reason, 'dead:physical_operation');
  assert.match(result.lanes.codex.tried, /タイムアウト.*WSL.*無応答|固着/);
  assert.match(result.lanes.codex.userFix, /管理者権限.*WSL サービス.*再起動/);
});

for (const provider of ['deepseek', 'openrouter']) test(`${provider} は同じ汎用文言でも物理操作に誤分類しない`, async t => {
  const result = await classify(t, provider, 'cannot be started: LxssManager');
  assert.equal(result.lanes[provider].reason, 'probe_failed');
  assert.equal(result.lanes[provider].tried, undefined);
});

for (const [name, failure] of [
  ['WSL サービス停止', { text: 'ERROR_SERVICE_DISABLED' }],
  ['WSL 無応答', { text: '', timedOut: true }],
  ['verbose 列挙失敗', { text: '' }],
]) test(name + 'でもネイティブ書き込み成功なら native_ok', async t => {
  const home = fixture(t);
  const bin = path.join(home, 'npm/node_modules/@openai/codex/bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'codex.js'), '');
  let calls = 0;
  const result = await laneDoctorProbe({
    home, now, platform: 'win32', providers: ['codex'], nativeEnv: { APPDATA: home },
    listWsl: () => 'Ubuntu', runWsl: () => ({ status: 1 }),
    probe: async () => ({ code: 1, ...failure }),
    nativeWriteProbe: async () => { calls++; return { code: 0, text: 'ok' }; },
    notify: async () => ({ delivered: 'test' }),
  });
  assert.equal(calls, 1);
  assert.equal(result.lanes.codex.reason, 'native_ok');
  assert.equal(result.lanes.codex.alive, true);
  assert.equal(result.lanes.codex.userFix, undefined);
  assert.match(result.lanes.codex.tried, /ネイティブ codex.*実行ファイル.*auth.json/);
});

async function retryWithoutCallback(t, second) {
  const { options, old } = savedFailure(t, 'probe_failed:stale', true);
  const calls = [];
  const health = await laneDoctorProbe({
    ...options, listWsl: () => '', probeRetries: 0, nativeTimeoutMs: 12345,
    nativeWriteProbe: async args => {
      calls.push(args);
      return calls.length === 1 ? { code: 1, text: '' } : { ...second };
    }
  });
  return { lane: health.lanes.codex, calls, old, home: options.home };
}

test('WSL 一覧が空で probeNative がない場合も同じ引数で一度だけ再実行する', async t => {
  const { calls, home } = await retryWithoutCallback(t, { code: 0, text: 'ok' });
  const args = { home, timeoutMs: 12345 };
  assert.deepEqual(calls, [args, args]);
});

test('probeNative がなくても再実行成功で native_ok と今回の probedAt を記録する', async t => {
  const { lane, old } = await retryWithoutCallback(t, { code: 0, text: 'ok' });
  assert.equal(lane.alive, true);
  assert.equal(lane.reason, 'native_ok');
  assert.notEqual(lane.probedAt, old.probedAt);
  assert.equal(lane.probedAt, new Date(now).toISOString());
});

test('probeNative がなく再実行も失敗したら元の WSL 復旧案内を維持する', async t => {
  const { lane, calls, old } = await retryWithoutCallback(t, { code: 1, text: '' });
  assert.equal(calls.length, 2);
  assert.equal(lane.alive, false);
  assert.equal(lane.reason, 'dead:physical_operation');
  assert.equal(lane.userFix, old.userFix);
  assert.equal(lane.tried, 'Codex probe と wsl.exe --list --verbose（10秒上限）で WSL サービス状態を確認。ネイティブ codex の可用性（実行ファイル・auth.json）を確認');
});
