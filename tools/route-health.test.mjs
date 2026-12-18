#!/usr/bin/env node
// route-health の7テスト。模擬プローブは 127.0.0.1 と一時ディレクトリだけ。外部ネットワークに出ない。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { main, updateRouteState, parseLastJsonLine, getPathValue } from './route-health.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(__dirname, 'route-health.mjs');

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'route-health-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const configFile = path.join(dir, 'route-health.json');
  const stateFile = path.join(dir, 'state.json');
  const out = [];
  const run = (args, ctx = {}) => main(args, { stdout: (x) => out.push(x), hostname: 'test-pc', ...ctx });
  const writeConfig = (routes, extra = {}) => fs.writeFileSync(configFile, JSON.stringify({ version: 1, minConsecutiveOk: 2, staleMinutes: 60, routes, ...extra }, null, 2));
  const readState = () => JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  return { dir, configFile, stateFile, out, run, writeConfig, readState };
}

// 指定テキストを「最終行の JSON」として印字する小さな node スクリプト（command kind の探査先）。
function commandScript(dir) {
  const script = path.join(dir, 'probe.mjs');
  const flag = path.join(dir, 'flag.txt');
  fs.writeFileSync(script, [
    "import fs from 'node:fs';",
    "console.log('前段の出力（JSON ではない行）');",
    `console.log(fs.readFileSync(${JSON.stringify(flag)}, 'utf8').trim());`,
    '',
  ].join('\n'));
  return { script, setFlag: (text) => fs.writeFileSync(flag, text) };
}

// 閉じたポート（接続拒否になる）を 127.0.0.1 から借りる。
async function refusedPort() {
  const server = http.createServer(() => {});
  const port = await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
  await new Promise((resolve) => server.close(resolve));
  return port;
}

test('1 command kind: okJsonPath=false なら終了コード0でも down、成功2回で up に upSince を記録', async (t) => {
  const f = fixture(t);
  const probe = commandScript(f.dir);
  f.writeConfig([{ id: 'cmd-test', kind: 'command', cmd: ['node', probe.script], okJsonPath: 'success' }]);
  const args = ['--config', f.configFile, '--state', f.stateFile];
  probe.setFlag('{"success":false}');
  assert.equal(await f.run([...args, '--now', '2026-12-18T10:00:00Z']), 0);
  let s = f.readState();
  assert.equal(s.routes['cmd-test'].state, 'down', '1回の失敗で unknown→down（スクリプトは終了コード0）');
  assert.equal(s.updatedAt, '2026-12-18T10:00:00.000Z');
  assert.equal(s.staleMinutes, 60, 'route_ok 検知（lib/conditional-next.mjs）が読む staleMinutes を state に反映');
  probe.setFlag('{"success":true}');
  await f.run([...args, '--now', '2026-12-18T10:05:00Z']);
  s = f.readState();
  assert.equal(s.routes['cmd-test'].state, 'down', '1回の成功ではまだ up にしない（フラップ防止）');
  assert.equal(s.routes['cmd-test'].consecutiveOk, 1);
  await f.run([...args, '--now', '2026-12-18T10:10:00Z']);
  s = f.readState();
  assert.equal(s.routes['cmd-test'].state, 'up');
  assert.equal(s.routes['cmd-test'].upSince, '2026-12-18T10:10:00.000Z', 'down→up の時刻を upSince に記録');
  assert.equal(s.routes['cmd-test'].consecutiveOk, 2);
  assert.deepEqual(s.routes['cmd-test'].transitions.map((x) => `${x.from}→${x.to}`), ['unknown→down', 'down→up']);
  // 出力は1行 JSON
  assert.deepEqual(JSON.parse(f.out.at(-1)), { ok: true, probed: 1, skipped: 0, transitions: [{ id: 'cmd-test', from: 'down', to: 'up', at: '2026-12-18T10:10:00.000Z' }] });
  // 人間用の表が state と同じ場所に書かれる
  const md = fs.readFileSync(path.join(f.dir, 'route-health.md'), 'utf8');
  assert.match(md, /\| cmd-test \| up \| 2026-12-18T10:10:00\.000Z \| success=true \|/);
});

test('2 http kind: 127.0.0.1 サーバの 500→200 切替で down→up、up からの1回失敗で down に戻る', async (t) => {
  let status = 500;
  const server = http.createServer((req, res) => { res.writeHead(status, { 'content-type': 'text/plain' }); res.end('probe'); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const f = fixture(t);
  f.writeConfig([{ id: 'http-test', kind: 'http', url: `http://127.0.0.1:${server.address().port}/`, expectStatus: 200 }]);
  const args = ['--config', f.configFile, '--state', f.stateFile];
  await f.run([...args, '--now', '2026-12-18T11:00:00Z']);
  assert.equal(f.readState().routes['http-test'].state, 'down', 'HTTP 500 → down');
  assert.match(f.readState().routes['http-test'].lastDetail, /HTTP 500/);
  status = 200;
  await f.run([...args, '--now', '2026-12-18T11:05:00Z']);
  assert.equal(f.readState().routes['http-test'].state, 'down', '1回の 200 ではまだ up にしない');
  await f.run([...args, '--now', '2026-12-18T11:10:00Z']);
  const s = f.readState().routes['http-test'];
  assert.equal(s.state, 'up');
  assert.equal(s.upSince, '2026-12-18T11:10:00.000Z');
  status = 500;
  await f.run([...args, '--now', '2026-12-18T11:15:00Z']);
  const s2 = f.readState().routes['http-test'];
  assert.equal(s2.state, 'down', 'up からの1回の失敗で down に戻る');
  assert.equal(s2.downSince, '2026-12-18T11:15:00.000Z');
  assert.equal(s2.upSince, undefined, 'down に戻ったら upSince は残さない');
});

test('3 seat が不一致の経路はその PC では探査せず、--all-seats で回避できる', async (t) => {
  const port = await refusedPort();
  const f = fixture(t);
  f.writeConfig([{ id: 'seat-other', kind: 'http', url: `http://127.0.0.1:${port}/`, seat: 'other-pc' }]);
  const args = ['--config', f.configFile, '--state', f.stateFile];
  await f.run([...args, '--now', '2026-12-18T12:00:00Z']);
  assert.deepEqual(JSON.parse(f.out.at(-1)), { ok: true, probed: 0, skipped: 1, transitions: [] });
  assert.equal(f.readState().routes['seat-other'], undefined, 'スキップした経路に状態を作らない');
  await f.run([...args, '--all-seats', '--now', '2026-12-18T12:01:00Z']);
  assert.equal(JSON.parse(f.out.at(-1)).probed, 1);
  assert.equal(f.readState().routes['seat-other'].state, 'down', '接続拒否は失敗として記録');
  // seat が一致すれば通常どおり探査する
  const f2 = fixture(t);
  f2.writeConfig([{ id: 'seat-mine', kind: 'http', url: `http://127.0.0.1:${port}/`, seat: 'test-pc' }]);
  await f2.run(['--config', f2.configFile, '--state', f2.stateFile, '--now', '2026-12-18T12:02:00Z']);
  assert.equal(JSON.parse(f2.out.at(-1)).probed, 1);
});

test('4 --only は指定した経路だけを探査し、無いIDは理由を印字して止まる', async (t) => {
  const port = await refusedPort();
  const f = fixture(t);
  f.writeConfig([
    { id: 'a-route', kind: 'http', url: `http://127.0.0.1:${port}/` },
    { id: 'b-route', kind: 'http', url: `http://127.0.0.1:${port}/` },
  ]);
  await f.run(['--config', f.configFile, '--state', f.stateFile, '--only', 'a-route', '--now', '2026-12-18T12:30:00Z']);
  assert.equal(JSON.parse(f.out.at(-1)).probed, 1);
  assert.equal(f.readState().routes['b-route'], undefined, '選ばれていない経路は触らない');
  await assert.rejects(f.run(['--config', f.configFile, '--state', f.stateFile, '--only', '無いID']), /config にありません/);
});

test('5 config 破損・state 書込失敗は理由を印字して exit 1（黙らない）', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'route-health-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const broken = path.join(dir, 'broken.json');
  fs.writeFileSync(broken, '{ これは JSON ではない');
  const r1 = spawnSync(process.execPath, [CLI, '--config', broken, '--state', path.join(dir, 'state.json')], { encoding: 'utf8' });
  assert.equal(r1.status, 1);
  assert.match(r1.stderr, /config 読込失敗/);
  // 書込先の親が実ファイル → state 書き込み失敗も exit 1
  const okConfig = path.join(dir, 'ok.json');
  fs.writeFileSync(okConfig, JSON.stringify({ version: 1, minConsecutiveOk: 2, staleMinutes: 60, routes: [] }));
  const blocker = path.join(dir, 'blocker');
  fs.writeFileSync(blocker, 'x');
  const r2 = spawnSync(process.execPath, [CLI, '--config', okConfig, '--state', path.join(blocker, 'nested', 'state.json')], { encoding: 'utf8' });
  assert.equal(r2.status, 1);
  assert.match(r2.stderr, /state(.json)? ?(書き込み|読込)失敗/);
});

test('6 --dry-run は遷移を報告するが state も route-health.md も書かない', async (t) => {
  const port = await refusedPort();
  const f = fixture(t);
  f.writeConfig([{ id: 'dry-test', kind: 'http', url: `http://127.0.0.1:${port}/` }]);
  await f.run(['--config', f.configFile, '--state', f.stateFile, '--dry-run', '--now', '2026-12-18T13:00:00Z']);
  assert.deepEqual(JSON.parse(f.out.at(-1)).transitions, [{ id: 'dry-test', from: 'unknown', to: 'down', at: '2026-12-18T13:00:00.000Z' }]);
  assert.equal(fs.existsSync(f.stateFile), false);
  assert.equal(fs.existsSync(path.join(f.dir, 'route-health.md')), false);
});

test('7 機械判定の部品: 最終JSON行・入れ子パス・秘密値の伏字・遷移履歴の上限', () => {
  assert.deepEqual(parseLastJsonLine('前段\n{"a":1}\n更に前段\n{"b":{"c":true}}'), { b: { c: true } }, '最後の JSON 行だけを使う');
  assert.equal(parseLastJsonLine('JSON 行が無い'), null);
  assert.equal(getPathValue({ a: { b: { c: true } } }, 'a.b.c'), true);
  assert.equal(getPathValue({}, 'a.b.c'), undefined);
  const rec = {};
  updateRouteState(rec, false, 'password=hoge123', { now: new Date('2026-12-18T14:00:00Z') });
  assert.equal(rec.state, 'down');
  assert.equal(rec.lastDetail, 'password=***REDACTED***', '秘密値は lastDetail に残さない');
  for (let i = 0; i < 31; i++) updateRouteState(rec, i % 2 === 0, 'x', { now: new Date('2026-12-18T14:00:00Z'), minConsecutiveOk: 1 });
  assert.equal(rec.state, 'up', 'ループの最後は成功で up');
  assert.equal(rec.transitions.length, 20, '遷移履歴は最大20');
  assert.equal(updateRouteState(rec, true, 'y', { now: new Date('2026-12-18T14:00:00Z'), minConsecutiveOk: 1 }), null, 'up のままの成功は遷移なし');
});
