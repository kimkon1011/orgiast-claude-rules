import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  isStandby, summarize, listRemoteSessions, planOpenCommand, replenishStandby,
  localBridgeIds, checkStandby, defaultGoal, defaultFreshHours, main,
  defaultFindStuckOpenUrl,
} from './mobile-standby-status.mjs';

const HOUR = 3_600_000;
const NOW = Date.parse('2026-11-03T12:58:00Z');
const standby = (title, extra = {}) => ({ id: `cse_${title}`, status: 'active', connection_status: 'connected', title, created_at: new Date(Date.now() - 1000).toISOString(), ...extra });
const response = (data, next_cursor) => ({ ok: true, json: async () => ({ data, ...(next_cursor ? { next_cursor } : {}) }) });

function tempHome({ local = [] } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'orgiast-mobile-standby-'));
  fs.mkdirSync(path.join(home, '.claude', 'sessions'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'token' } }));
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ oauthAccount: { organizationUuid: 'org' } }));
  for (const [name, body] of local) fs.writeFileSync(path.join(home, '.claude', 'sessions', name), JSON.stringify(body));
  return home;
}

test('counts only active, connected, unused auto-named sessions', () => {
  assert.equal(isStandby(standby('remote-control-rosy-cookie')), true);
  assert.equal(isStandby(standby('remote-control-rosy-cookie\nsecond line')), true);
  assert.equal(isStandby(standby('011-prancy-dusk')), true);
  assert.equal(isStandby(standby('desktop-n429m3v-snug-peacock')), true);
  assert.equal(isStandby(standby('011-prancy-dusk', { status: 'archived' })), false);
  assert.equal(isStandby(standby('011-prancy-dusk', { connection_status: 'disconnected' })), false);
  assert.equal(isStandby(standby('ソウルシンク停止')), false);
  assert.equal(isStandby(standby('Claude Code')), false);
  assert.equal(isStandby(null), false);
});

test('counts Japanese placeholder titles but not Japanese conversation titles', () => {
  assert.equal(isStandby(standby('999｜待機中')), true);
  assert.equal(isStandby(standby('999｜スマホの件')), false);
});

test('treats a session that has already been used as not standby', () => {
  const used = standby('011-imperative-stearns', { external_metadata: { context_usage: { used_tokens: 200625 } } });
  assert.equal(isStandby(used), false);
  assert.equal(isStandby(standby('011-prancy-dusk', { external_metadata: { context_usage: { used_tokens: 0 } } })), true);
  assert.equal(isStandby(standby('011-prancy-dusk', { external_metadata: {} })), true);
});

test('keeps only the sessions of this PC when local ids are given', () => {
  const localIds = new Set(['011-prancy-dusk']);
  assert.equal(isStandby(standby('011-prancy-dusk'), { localIds }), true);
  assert.equal(isStandby(standby('desktop-n429m3v-snug-peacock'), { localIds }), false);
  assert.equal(isStandby(standby('remote-control-a-b'), { localIds }), false);
  // localIds を渡さなければアカウント全体で数える（従来どおり）。
  assert.equal(isStandby(standby('desktop-n429m3v-snug-peacock')), true);
  // サーバー側は cse_、ローカル帳簿は session_ 接頭辞。どちらでも同じ id として突き合わせる。
  assert.equal(isStandby(standby('011-prancy-dusk', { id: 'cse_abc' }), { localIds: new Set(['abc']) }), true);
});

test('summarize reports the shortfall and titles', () => {
  const localIds = new Set(['remote-control-a-b', '011-calm-otter']);
  const sessions = [
    standby('remote-control-a-b'),
    standby('remote-control-c-d', { connection_status: 'disconnected' }),
    standby('会話タイトル'),
    standby('011-calm-otter'),
    standby('desktop-2d0r4li-happy-otter'),
  ];
  assert.deepEqual(
    summarize(sessions, 2, { localIds }),
    { goal: 2, standby: 2, shortfall: 0, titles: ['remote-control-a-b', '011-calm-otter'] },
  );
  assert.equal(summarize(sessions, 3, { localIds }).shortfall, 1);
});

test('localBridgeIds keeps only living sessions holding a bridgeSessionId', () => {
  const home = tempHome({
    local: [
      ['111.json', { bridgeSessionId: 'session_a' }],
      ['222.json', { bridgeSessionId: 'session_b' }],
      ['333.json', { sessionId: 'not-bridged' }],
      ['444.json', { bridgeSessionId: 'session_c' }],
      ['555.json.bak', { bridgeSessionId: 'session_dead' }],
    ],
  });
  const ids = localBridgeIds(home, { isAlive: (pid) => pid !== 222 && pid !== 555 });
  fs.rmSync(home, { recursive: true, force: true });
  assert.deepEqual([...ids].sort(), ['a', 'c']);
});

test('localBridgeIds returns an empty set when the ledger is missing', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'orgiast-mobile-standby-empty-'));
  const ids = localBridgeIds(home);
  fs.rmSync(home, { recursive: true, force: true });
  assert.equal(ids.size, 0);
});

test('checkStandby counts only sessions whose pid is alive on this PC', async () => {
  const home = tempHome({ local: [[`${process.pid}.json`, { bridgeSessionId: 'session_abc' }]] });
  const result = await checkStandby({
    home,
    goal: 2,
    fetchImpl: async () => response([
      { ...standby('011-prancy-dusk'), id: 'cse_abc' },
      { ...standby('desktop-n429m3v-snug-peacock'), id: 'cse_xyz' },
    ]),
  });
  fs.rmSync(home, { recursive: true, force: true });
  assert.equal(result.standby, 1);
  assert.deepEqual(result.titles, ['011-prancy-dusk']);
  assert.equal(result.listed, 2);
});

test('listRemoteSessions follows next_cursor', async () => {
  const pages = [response([standby('remote-control-a-b')], 'p2'), response([standby('remote-control-c-d')])];
  const seen = [];
  const fetchImpl = async (url) => { seen.push(String(url)); return pages.shift(); };
  const result = await listRemoteSessions({ headers: { Authorization: 'x' }, fetchImpl });
  assert.equal(result.sessions.length, 2);
  assert.match(seen[1], /cursor=p2/);
});

test('listRemoteSessions reports the HTTP failure without throwing', async () => {
  const result = await listRemoteSessions({ headers: {}, fetchImpl: async () => ({ ok: false, status: 401 }) });
  assert.deepEqual(result, { sessions: [], error: 'list 401' });
});

test('planOpenCommand is null without the VSCode CLI', () => {
  assert.equal(planOpenCommand({ codeCli: '' }), null);
  const plan = planOpenCommand({ codeCli: 'C:/code.cmd' });
  assert.equal(plan.command, 'cmd.exe');
  assert.match(plan.args[1], /code\.cmd" --open-url "vscode:\/\/Anthropic\.claude-code\/open"/);
});

test('defaultGoal reads the count from mobile-sessions.json', () => {
  const home = tempHome();
  fs.writeFileSync(path.join(home, '.claude', 'mobile-sessions.json'), JSON.stringify({ count: 3, refreshMinutes: 0 }));
  assert.equal(defaultGoal(home), 3);
  fs.writeFileSync(path.join(home, '.claude', 'mobile-sessions.json'), JSON.stringify({ count: 0 }));
  assert.equal(defaultGoal(home), 2);
  fs.writeFileSync(path.join(home, '.claude', 'mobile-sessions.json'), JSON.stringify({ count: 2.5 }));
  assert.equal(defaultGoal(home), 2);
  fs.writeFileSync(path.join(home, '.claude', 'mobile-sessions.json'), JSON.stringify({ count: '3' }));
  assert.equal(defaultGoal(home), 3);
  fs.rmSync(path.join(home, '.claude', 'mobile-sessions.json'));
  assert.equal(defaultGoal(home), 2);
  fs.rmSync(home, { recursive: true, force: true });
});

test('main uses the configured goal when --goal is omitted', async () => {
  // 資格情報を置かないので API には出ず、目標本数だけを確かめられる。
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'orgiast-mobile-standby-goal-'));
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'mobile-sessions.json'), JSON.stringify({ count: 3 }));
  let logged = '';
  const code = await main(['--status'], { homedir: home, log: (text) => { logged = text; } });
  fs.rmSync(home, { recursive: true, force: true });
  assert.equal(JSON.parse(logged).goal, 3);
  assert.equal(JSON.parse(logged).error, 'no-credentials');
  assert.equal(code, 1);
});

test('skips without credentials instead of opening tabs', async () => {
  let opened = 0;
  let slept = false;
  const result = await replenishStandby({
    home: path.join(os.tmpdir(), 'orgiast-mobile-standby-missing-home'),
    fetchImpl: async () => response([]),
    codeCli: 'C:/code.cmd',
    open: async () => { opened += 1; return 1; },
    sleep: async () => { slept = true; },
    notify: async () => ({ delivered: 'dm' }),
  });
  assert.equal(result.action, 'skipped');
  assert.equal(result.reason, 'no-credentials');
  assert.equal(opened, 0);
  assert.equal(slept, false);
});

test('opens only the missing tabs and verifies by re-querying the API', async () => {
  const home = tempHome();
  const localIds = new Set(['remote-control-a-b', 'remote-control-c-d']);
  const pages = [response([standby('remote-control-a-b')]), response([standby('remote-control-a-b'), standby('remote-control-c-d')])];
  const opened = [];
  let slept = null;
  const result = await replenishStandby({
    home,
    localIds,
    fetchImpl: async () => pages.shift(),
    codeCli: 'C:/code.cmd',
    open: async ({ count, codeCli }) => { opened.push({ count, codeCli }); return count; },
    sleep: async (ms) => { slept = ms; },
    notify: async () => ({ delivered: 'dm' }),
  });
  fs.rmSync(home, { recursive: true, force: true });
  assert.equal(result.action, 'replenished');
  assert.equal(result.opened, 1);
  assert.deepEqual(opened, [{ count: 1, codeCli: 'C:/code.cmd' }]);
  assert.equal(slept, 30_000);
  assert.equal(result.after.standby, 2);
});

test('notifies when the count does not recover after opening', async () => {
  const home = tempHome();
  const stateFile = path.join(home, '.claude', 'mobile-standby-status-state.json');
  const ts = Date.parse('2026-10-18T00:00:00Z');
  let message = '';
  const result = await replenishStandby({
    home,
    localIds: new Set(),
    fetchImpl: async () => response([]),
    codeCli: 'C:/code.cmd',
    open: async () => 2,
    sleep: async () => {},
    notify: async (text) => { message = text; return { delivered: 'dm' }; },
    now: () => ts,
    stateFile,
  });
  const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  fs.rmSync(home, { recursive: true, force: true });
  assert.equal(result.action, 'notified');
  assert.equal(result.opened, 2);
  assert.match(message, /目標 2 本 \/ 現在 0 本/);
  assert.equal(state.notifiedAt, ts);
});

test('suppresses the DM when the same shortfall was notified within 6 hours', async () => {
  const home = tempHome();
  const stateFile = path.join(home, '.claude', 'mobile-standby-status-state.json');
  const notifiedAt = Date.parse('2026-10-18T00:00:00Z');
  fs.writeFileSync(stateFile, JSON.stringify({ at: notifiedAt, notifiedAt }));
  let notified = 0;
  const result = await replenishStandby({
    home,
    localIds: new Set(),
    fetchImpl: async () => response([]),
    codeCli: 'C:/code.cmd',
    open: async () => 2,
    sleep: async () => {},
    notify: async () => { notified += 1; return { delivered: 'dm' }; },
    now: () => notifiedAt + HOUR,
    stateFile,
  });
  const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  fs.rmSync(home, { recursive: true, force: true });
  assert.equal(result.action, 'shortfall');
  assert.equal(result.suppressed, true);
  assert.equal(notified, 0);
  assert.equal(state.notifiedAt, notifiedAt);
  assert.equal(state.at, notifiedAt + HOUR);
});

test('notifies again after the 6 hour notify cooldown', async () => {
  const home = tempHome();
  const stateFile = path.join(home, '.claude', 'mobile-standby-status-state.json');
  const notifiedAt = Date.parse('2026-10-18T00:00:00Z');
  fs.writeFileSync(stateFile, JSON.stringify({ at: notifiedAt, notifiedAt }));
  let notified = 0;
  const ts = notifiedAt + 6 * HOUR;
  const result = await replenishStandby({
    home,
    localIds: new Set(),
    fetchImpl: async () => response([]),
    codeCli: 'C:/code.cmd',
    open: async () => 1,
    sleep: async () => {},
    notify: async () => { notified += 1; return { delivered: 'dm' }; },
    now: () => ts,
    stateFile,
  });
  const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  fs.rmSync(home, { recursive: true, force: true });
  assert.equal(result.action, 'notified');
  assert.equal(notified, 1);
  assert.equal(state.notifiedAt, ts);
});

test('replenish does nothing when the goal is already met, but records the cooldown', async () => {
  const home = tempHome();
  let opened = 0;
  const stateFile = path.join(home, '.claude', 'mobile-standby-status-state.json');
  const result = await replenishStandby({
    home,
    localIds: new Set(['remote-control-a-b', 'remote-control-c-d']),
    fetchImpl: async () => response(['remote-control-a-b', 'remote-control-c-d'].map(title => standby(title, { created_at: new Date(NOW).toISOString() }))),
    codeCli: 'C:/code.cmd',
    open: async () => { opened += 1; return 1; },
    sleep: async () => {},
    notify: async () => ({ delivered: 'dm' }),
    now: () => NOW,
    stateFile,
  });
  const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  fs.rmSync(home, { recursive: true, force: true });
  assert.equal(result.action, 'none');
  assert.equal(opened, 0);
  assert.deepEqual(state, { at: NOW, standby: 2, goal: 2 });
});

test('disabled PC never opens standby tabs or fetches remote status for replenishment', async () => {
  const { openStandbyTabs } = await import('./mobile-standby-status.mjs');
  const home = tempHome();
  fs.writeFileSync(path.join(home, '.claude', 'mobile-sessions.json'), '{"enabled":false}');
  assert.equal(await openStandbyTabs({ home, count: 3, codeCli: 'code.cmd', spawnProcess() { assert.fail(); } }), 0);
  assert.deepEqual(await replenishStandby({ home, fetchImpl() { assert.fail(); }, open() { assert.fail(); } }), { action: 'skipped', reason: 'disabled' });
});


test('freshness excludes stale, missing, invalid and future creation times; boundary is inclusive', () => {
  const row = created_at => standby('remote-control-a-b', { created_at });
  const atAge = age => row(new Date(NOW - age).toISOString());
  assert.equal(isStandby(atAge(6 * HOUR), { now: NOW }), true);
  assert.equal(isStandby(atAge(6 * HOUR + 1), { now: NOW }), false);
  assert.equal(isStandby(atAge(7 * HOUR), { now: NOW, freshHours: 8 }), true);
  for (const value of [undefined, null, '', 'invalid', 0, new Date(NOW + 1).toISOString()]) {
    assert.equal(isStandby(row(value), { now: NOW }), false);
  }
  const old = ['remote-control-rippling-sparkle', 'remote-control-jolly-bee'].map(title =>
    standby(title, { created_at: '2026-10-26T10:07:00Z' }));
  assert.deepEqual(summarize(old, 2, { now: NOW }), { goal: 2, standby: 0, shortfall: 2, titles: [] });
});

test('freshHours config accepts positive hours and falls back to six for invalid settings', t => {
  const home = tempHome();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const file = path.join(home, '.claude', 'mobile-sessions.json');
  assert.equal(defaultFreshHours(home), 6);
  for (const value of [0, -1, null, true, [], {}, 'invalid', 'Infinity', '']) {
    fs.writeFileSync(file, JSON.stringify({ freshHours: value }));
    assert.equal(defaultFreshHours(home), 6);
  }
  for (const value of [0.5, 12, '8']) {
    fs.writeFileSync(file, JSON.stringify({ freshHours: value }));
    assert.equal(defaultFreshHours(home), Number(value));
  }
  fs.writeFileSync(file, '{broken');
  assert.equal(defaultFreshHours(home), 6);
});

test('checkStandby honors home freshness configuration', async t => {
  const home = tempHome();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const options = { home, now: NOW, localIds: new Set(['remote-control-a-b']),
    fetchImpl: async () => response([standby('remote-control-a-b', { created_at: new Date(NOW - 7 * HOUR).toISOString() })]) };
  assert.equal((await checkStandby(options)).standby, 0);
  fs.writeFileSync(path.join(home, '.claude', 'mobile-sessions.json'), '{"freshHours":8}');
  const result = await checkStandby(options);
  assert.equal(result.standby, 1);
  assert.equal(result.freshHours, 8);
});

test('replenishes stale standbys without mutating old, used, renamed or other-PC sessions', async t => {
  const home = tempHome();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const stale = { created_at: '2026-10-26T10:07:00Z', last_event_at: '2026-10-26T10:08:00Z',
    external_metadata: { context_usage: { used_tokens: 0 } } };
  const sessions = [
    standby('remote-control-rippling-sparkle', stale),
    standby('remote-control-jolly-bee', stale),
    standby('日本語の会話', stale),
    standby('remote-control-used-tokens', { ...stale, external_metadata: { context_usage: { used_tokens: 42 } } }),
    standby('remote-control-used-events', { ...stale, last_event_at: '2026-11-03T12:00:00Z' }),
    standby('remote-control-other-pc', stale),
  ];
  const snapshot = structuredClone(sessions);
  const localIds = new Set(sessions.slice(0, -1).map(s => s.id.slice(4)));
  let calls = 0;
  const result = await replenishStandby({ home, localIds, now: () => NOW, codeCli: 'C:/code.cmd',
    fetchImpl: async (url, options) => {
      assert.match(url, /\/v1\/code\/sessions\?/);
      assert.equal(options.method ?? 'GET', 'GET'); // No archive/delete requests, even for stale sessions.
      calls++;
      return response(sessions);
    },
    open: async ({ count }) => {
      assert.equal(count, 2);
      for (const title of ['remote-control-new-one', 'remote-control-new-two']) {
        const s = standby(title, { created_at: new Date(NOW).toISOString() });
        localIds.add(s.id.slice(4)); sessions.push(s);
      }
      return count;
    },
    sleep: async () => {}, spawnProcess: () => assert.fail('must not terminate processes'),
    notify: async () => assert.fail('replenishment succeeds'),
  });
  assert.equal(calls, 2);
  assert.equal(result.before.standby, 0);
  assert.equal(result.after.standby, 2);
  assert.equal(result.action, 'replenished');
  assert.deepEqual(sessions.slice(0, snapshot.length), snapshot);
});

function replenishFixture(t, { localState, state = {}, remoteCount = 0 } = {}) {
  const home = tempHome();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const localFile = path.join(home, '.claude', 'mobile-sessions-state.json');
  if (localState !== undefined) fs.writeFileSync(localFile, JSON.stringify(localState));
  const stateFile = path.join(home, '.claude', 'mobile-standby-status-state.json');
  fs.writeFileSync(stateFile, JSON.stringify(state));
  const titles = ['remote-control-one-tab', 'remote-control-two-tab', 'remote-control-three-tab'];
  const opened = [], messages = [], sleeps = [];
  let time = NOW;
  const options = {
    home, stateFile, goal: 3, now: () => time, codeCli: 'C:/code.cmd',
    localIds: new Set(titles),
    fetchImpl: async () => response(titles.slice(0, remoteCount).map(title =>
      standby(title, { created_at: new Date(time).toISOString() }))),
    open: async ({ count }) => { opened.push(count); return count; },
    notify: async message => { messages.push(message); return { delivered: 'dm' }; },
    sleep: async ms => { sleeps.push(ms); time += ms; },
  };
  return {
    options, opened, messages, sleeps, localFile,
    readState: () => JSON.parse(fs.readFileSync(stateFile, 'utf8')),
    advance: ms => { time += ms; },
  };
}

test('local waiting tabs prevent opening and notify once per six hours', async t => {
  const f = replenishFixture(t, { localState: { waiting: 7, updatedAt: NOW } });
  const result = await replenishStandby(f.options);
  assert.equal(result.action, 'skipped');
  assert.equal(result.reason, 'local-tabs-present');
  assert.equal(result.localWaiting, 7);
  assert.equal(result.before.standby, 0);
  await replenishStandby(f.options);
  assert.deepEqual(f.opened, []);
  assert.deepEqual(f.sleeps, []);
  assert.deepEqual(f.messages, ['[mobile-standby] VS Code に待機タブが 7 本ありますが、スマホから見える待機セッションは 0 本です（remote control 未接続）。新しいタブは開いていません。']);
  assert.deepEqual(f.readState(), { at: NOW, standby: 0, goal: 3, notifiedAt: NOW });
  f.advance(6 * HOUR);
  fs.writeFileSync(path.join(f.options.home, '.claude', 'mobile-sessions-state.json'),
    JSON.stringify({ waiting: 7, updatedAt: NOW + 6 * HOUR }));
  await replenishStandby(f.options);
  assert.equal(f.messages.length, 2);
  assert.deepEqual(f.opened, []);
});

for (const [name, localState, expected] of [
  ['stale at sixteen minutes', { waiting: 7, updatedAt: NOW - 16 * 60_000 }, 3],
  ['fresh at fifteen minutes', { waiting: 7, updatedAt: NOW - 15 * 60_000 }, 0],
  ['one local tab', { waiting: 1, updatedAt: NOW }, 0],
  ['no local tabs yet', { waiting: 0, updatedAt: NOW }, 0],
  ['missing local file', undefined, 3],
  ['invalid waiting type', { waiting: '7', updatedAt: NOW }, 3],
  ['invalid timestamp type', { waiting: 7, updatedAt: String(NOW) }, 3],
  ['future timestamp', { waiting: 7, updatedAt: NOW + 1 }, 3],
  ['null local state', null, 3],
]) {
  test(`local tab count: ${name}`, async t => {
    const f = replenishFixture(t, { localState });
    await replenishStandby(f.options);
    assert.deepEqual(f.opened, expected ? [expected] : []);
  });
}

test('leaves a shortfall to the local extension without notifying', async t => {
  const f = replenishFixture(t, { localState: { waiting: 1, updatedAt: NOW }, remoteCount: 2 });
  const result = await replenishStandby(f.options);
  assert.equal(result.reason, 'local-extension-managed');
  assert.equal(result.localWaiting, 1);
  assert.equal(result.before.standby, 2);
  assert.deepEqual(f.opened, []);
  assert.deepEqual(f.messages, []);
});

test('recognizes a local update during the API request', async t => {
  const f = replenishFixture(t);
  const result = await replenishStandby({ ...f.options, fetchImpl: async () => {
    f.advance(12_000);
    fs.writeFileSync(f.localFile, JSON.stringify({ waiting: 3, updatedAt: NOW + 10_000 }));
    return response([]);
  } });
  assert.deepEqual(f.opened, []);
  assert.equal(result.reason, 'local-tabs-present');
  assert.equal(f.messages.length, 1);
});

test('skips unreadable JSON after three retries', async t => {
  const f = replenishFixture(t);
  fs.writeFileSync(f.localFile, '{');
  const result = await replenishStandby(f.options);
  assert.equal(result.reason, 'local-state-unreadable');
  assert.deepEqual(f.sleeps, [50, 50, 50]);
  assert.deepEqual(f.opened, []);
  assert.deepEqual(f.messages, []);
});

test('uses local state restored during retry', async t => {
  const f = replenishFixture(t);
  fs.writeFileSync(f.localFile, '{');
  const result = await replenishStandby({ ...f.options, sleep: async ms => {
    await f.options.sleep(ms);
    fs.writeFileSync(f.localFile, JSON.stringify({ waiting: 3, updatedAt: f.options.now() }));
  } });
  assert.deepEqual(f.sleeps, [50]);
  assert.equal(result.reason, 'local-tabs-present');
  assert.deepEqual(f.opened, []);
  assert.equal(f.messages.length, 1);
});

test('a failure one hour ago backs off while recording the check', async t => {
  const f = replenishFixture(t, { state: { failedOpenAt: NOW - HOUR } });
  assert.deepEqual(await replenishStandby(f.options), { action: 'skipped', reason: 'backoff' });
  assert.deepEqual(f.opened, []);
  assert.deepEqual(f.sleeps, []);
  assert.deepEqual(f.messages, []);
  assert.deepEqual(f.readState(), { failedOpenAt: NOW - HOUR, at: NOW, standby: 0, goal: 3 });
});

test('failed verification persists backoff even when notification is suppressed', async t => {
  const f = replenishFixture(t, { state: { notifiedAt: NOW - HOUR } });
  assert.equal((await replenishStandby(f.options)).action, 'shortfall');
  assert.equal(f.readState().failedOpenAt, NOW + 30_000);
  f.advance(HOUR);
  assert.equal((await replenishStandby(f.options)).reason, 'backoff');
  assert.deepEqual(f.opened, [3]);
  assert.deepEqual(f.messages, []);
});

test('failed verification persists backoff when it notifies', async t => {
  const f = replenishFixture(t);
  assert.equal((await replenishStandby(f.options)).action, 'notified');
  assert.equal(f.readState().failedOpenAt, NOW + 30_000);
  assert.equal(f.messages.length, 1);
});

test('healthy remote status clears a recent failure', async t => {
  const f = replenishFixture(t, { state: { failedOpenAt: NOW - HOUR }, remoteCount: 3 });
  assert.equal((await replenishStandby(f.options)).action, 'none');
  assert.equal(Object.hasOwn(f.readState(), 'failedOpenAt'), false);
  assert.deepEqual(f.opened, []);
});

test('defaultFindStuckOpenUrl returns false on PowerShell failure', async () => {
  assert.equal(await defaultFindStuckOpenUrl({ spawnImpl: () => ({ status: 1, stdout: '', error: null }) }), false);
  assert.equal(await defaultFindStuckOpenUrl({ spawnImpl: () => ({ status: 0, stdout: 'none', error: null }) }), false);
});

test('replenish detects stuck Code.exe --open-url and backs off', async t => {
  const home = tempHome();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const stateFile = path.join(home, '.claude', 'mobile-standby-status-state.json');
  const localIds = new Set(['remote-control-a-b']);
  const ts = Date.now();
  const created = new Date(ts - 60_000).toISOString();
  let findStuckCalled = false;
  const result = await replenishStandby({
    home, stateFile, localIds,
    fetchImpl: async () => response([standby('remote-control-a-b', { created_at: created })]),
    codeCli: 'C:/code.cmd',
    open: async () => { assert.fail('must not open'); },
    sleep: async () => {},
    notify: async () => ({ delivered: 'dm' }),
    now: () => ts,
    findStuckOpenUrl: async () => { findStuckCalled = true; return true; },
  });
  const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  assert.equal(result.action, 'skipped');
  assert.equal(result.reason, 'vscode-unresponsive');
  assert.equal(findStuckCalled, true);
  assert.equal(state.failedOpenAt, ts);
});

test('replenish proceeds normally when no stuck Code.exe --open-url', async t => {
  const home = tempHome();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const stateFile = path.join(home, '.claude', 'mobile-standby-status-state.json');
  const localIds = new Set(['remote-control-a-b', 'remote-control-c-d']);
  const ts = Date.now();
  const created = () => new Date(ts - 60_000).toISOString();
  const pages = [response([standby('remote-control-a-b', { created_at: created() })]),
    response([standby('remote-control-a-b', { created_at: created() }), standby('remote-control-c-d', { created_at: created() })])];
  let findStuckCalled = false;
  const result = await replenishStandby({
    home, stateFile, localIds,
    fetchImpl: async () => pages.shift(),
    codeCli: 'C:/code.cmd',
    open: async ({ count }) => count,
    sleep: async () => {},
    notify: async () => ({ delivered: 'dm' }),
    now: () => ts,
    findStuckOpenUrl: () => defaultFindStuckOpenUrl({
      // PowerShell reports none for a main process with a NodeService child.
      spawnImpl: () => { findStuckCalled = true; return { status: 0, stdout: 'none\r\n' }; },
    }),
  });
  assert.deepEqual(result.action, 'replenished');
  assert.equal(findStuckCalled, true);
  assert.equal(Object.hasOwn(JSON.parse(fs.readFileSync(stateFile, 'utf8')), 'failedOpenAt'), false);
});

test('defaultFindStuckOpenUrl queries direct Code children and reports any orphan', () => {
  let invocation;
  const run = stdout => defaultFindStuckOpenUrl({
    spawnImpl: (...args) => { invocation = args; return { status: 0, stdout }; },
  });
  assert.equal(run('none\r\n'), false);
  const [command, args, options] = invocation;
  assert.equal(command, 'powershell');
  const script = args.at(-1);
  assert.match(script, /Get-CimInstance Win32_Process/);
  assert.match(script, /\$_.Name -eq 'Code.exe'/);
  assert.match(script, /\$_.CommandLine.Contains\('--open-url'\)/);
  assert.match(script, /\$_.CommandLine -notlike '\*--type=\*'/);
  assert.match(script, /\$_.CreationDate -lt \$cutoff/);
  assert.match(script, /\$_.ParentProcessId -eq \$c.ProcessId/);
  assert.match(script, /\$_.CommandLine.Contains\('node.mojom.NodeService'\)/);
  assert.match(script, /\$stuck = \$false/);
  assert.match(script, /if \(\$nodeServiceChildren.Count -eq 0\) { \$stuck = \$true; break }/);
  assert.doesNotMatch(script, /\$pid\s*=/i);
  assert.equal(options.timeout, 15_000);
  assert.equal(run('stuck\r\n'), true);
});
