import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { decideTask, loadConfig } from './lib/route-attempt.mjs';

const toolsDir = path.dirname(fileURLToPath(import.meta.url));
const fixtureDir = path.join(toolsDir, 'fixtures', 'route-attempt');
const config = loadConfig();
const read = name => JSON.parse(fs.readFileSync(path.join(fixtureDir, name), 'utf8'));
const decide = (name, now) => decideTask(read(name), { now, config });
const entry = (decision, route) => decision.log.find(item => item.route === route);

test('incident-28: 20:02 はカード待ち経路を止め、mailへ移す', () => {
  const result = decide('incident-28.json', '2026-12-12T11:02:00Z');
  assert.deepEqual(entry(result, 'cloud-browser-2'), { attemptId: 'a2', route: 'cloud-browser-2', state: 'failed', reason: 'waiting-non-human-kind:password-card' });
  assert.equal(entry(result, 'pc-004').state, 'running');
  assert.ok(result.stop.includes('a2'));
  assert.deepEqual(result.start, ['mail-support']);
});

test('incident-28: 20:21 は進展なし30分の pc-004 を止める', () => {
  const result = decide('incident-28.json', '2026-12-12T11:21:00Z');
  assert.equal(entry(result, 'pc-004').reason, 'no-progress:30m');
  assert.ok(result.stop.includes('a3'));
});

test('incident-28: instruct は進展ではない', () => {
  const result = decide('incident-28.json', '2026-12-12T12:05:00Z');
  assert.equal(entry(result, 'cloud-browser-2').state, 'failed');
  assert.match(entry(result, 'cloud-browser-2').reason, /password-card/);
});

test('incident-28: 21:15 は証拠つき完了', () => {
  const result = decide('incident-28.json', '2026-12-12T12:15:00Z');
  assert.equal(result.status, 'done');
  assert.equal(entry(result, 'device-browser-form').state, 'succeeded');
});

test('incident-28: 判定による切替は実際より60分以上早い', () => {
  const replay = ['2026-12-12T11:00:00Z', '2026-12-12T11:01:00Z', '2026-12-12T12:07:00Z']
    .map(now => ({ now, result: decide('incident-28.json', now) }));
  const detected = replay.find(item => item.result.start.includes('mail-support')).now;
  assert.ok((Date.parse('2026-12-12T12:07:00Z') - Date.parse(detected)) / 60_000 >= 60);
});

for (const scenario of [
  ['incident-22.json', '2026-11-08T03:01:00Z', 'codex-device-login', 'waiting-before-routes-exhausted:irreversible-approval', 'existing-browser-session'],
  ['incident-30.json', '2026-12-12T21:35:00Z', 'vault-card', 'waiting-non-human-kind:password-card', 'takeover-form'],
  ['incident-21.json', '2026-12-12T10:41:00Z', 'gmail-connector', 'waiting-non-human-kind:scheduled-time', 'cloud-browser'],
  ['incident-12.json', '2026-12-08T01:20:00Z', 'oauth-paste', 'waiting-non-human-kind:paste-url', 'local-listener'],
]) {
  test(`${scenario[0]}: 待ちは即失敗し次経路へ移す`, () => {
    const result = decide(scenario[0], scenario[1]);
    assert.equal(entry(result, scenario[2]).reason, scenario[3]);
    assert.ok(result.stop.length > 0);
    assert.deepEqual(result.start, [scenario[4]]);
  });
}

test('対照3件', () => {
  assert.equal(decide('control-progressing.json', '2026-12-01T00:31:00Z').status, 'running');
  assert.equal(decide('control-human-last.json', '2026-12-01T00:05:00Z').status, 'need-human');
  assert.notEqual(decide('control-done-no-evidence.json', '2026-12-01T00:01:00Z').status, 'done');
  assert.match(entry(decide('control-done-no-evidence.json', '2026-12-01T00:01:00Z'), 'a').reason, /done-without-evidence/);
});

test('全fixture・複数時刻: 戻り値のキー固定、試行済みrouteを再起動しない', () => {
  for (const file of fs.readdirSync(fixtureDir).filter(name => name.endsWith('.json'))) {
    const task = read(file);
    const instants = task.attempts.flatMap(attempt => [attempt.startedAt, ...attempt.events.map(event => event.at)]);
    for (const now of instants) {
      const result = decideTask(task, { now, config });
      assert.deepEqual(Object.keys(result).sort(), ['humanAsk', 'log', 'start', 'status', 'stop']);
      const attempted = new Set(task.attempts.filter(attempt => Date.parse(attempt.startedAt) <= Date.parse(now)).map(attempt => attempt.route));
      assert.equal(result.start.some(route => attempted.has(route)), false, `${file} ${now}`);
      for (const forbidden of ['instruct', 'push', 'resend', 'remind']) assert.equal(Object.hasOwn(result, forbidden), false);
    }
  }
});

test('CLI decide/replay はJSONを返し、不正kindはexit 2', () => {
  const cli = path.join(toolsDir, 'route-attempt.mjs');
  const fixture = path.join(fixtureDir, 'incident-12.json');
  const one = spawnSync(process.execPath, [cli, 'decide', '--task', fixture, '--now', '2026-12-08T01:20:00Z', '--json'], { encoding: 'utf8' });
  assert.equal(one.status, 0, one.stderr);
  assert.equal(JSON.parse(one.stdout).status, 'running');
  const replay = spawnSync(process.execPath, [cli, 'replay', '--task', fixture, '--at', '2026-12-08T01:00:00Z,2026-12-08T01:20:00Z', '--json'], { encoding: 'utf8' });
  assert.equal(replay.status, 0, replay.stderr);
  assert.equal(JSON.parse(replay.stdout).length, 2);
  const invalid = structuredClone(read('incident-12.json'));
  invalid.attempts[0].events[0].kind = 'mystery';
  const invalidFile = path.join(toolsDir, '.route-attempt-invalid.json');
  try {
    fs.writeFileSync(invalidFile, JSON.stringify(invalid));
    const bad = spawnSync(process.execPath, [cli, 'decide', '--task', invalidFile, '--now', '2026-12-08T01:20:00Z', '--json'], { encoding: 'utf8' });
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /入力エラー/);
  } finally { fs.rmSync(invalidFile, { force: true }); }
});

test('config は4つの humanKinds と default laneを持つ', () => {
  assert.equal(config.humanKinds.length, 4);
  assert.ok(config.lanes.default);
});
