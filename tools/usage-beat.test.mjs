import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runUsageBeat } from './usage-beat.mjs';

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-beat-'));
  fs.mkdirSync(path.join(home, 'gb-reports'), { recursive: true });
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return home;
}

test('usage beat writes local, Drive B, and fleet C with route results', async t => {
  const home = fixture(t), drive = path.join(home, 'drive'), now = Date.UTC(2026, 11, 19, 1);
  fs.mkdirSync(drive);
  const driveFiles = ['heartbeat-011.json', 'usage-011.md'].map(name => path.join(drive, name));
  for (const file of driveFiles) fs.writeFileSync(file, 'old');
  const fileIds = () => driveFiles.map(file => fs.statSync(file, { bigint: true }).ino);
  const before = fileIds();
  fs.writeFileSync(path.join(home, 'gb-reports', 'usage-011.md'), '- 取得結果: 成功\n- 値の取得時刻: 2026-12-19 09:55:00 JST\n- 5時間枠: 12%（リセット 2026-12-19 11:00:00 JST）\n- 週間全体: 9%（リセット 2026-12-25 10:00:00 JST）\n');
  let published;
  const result = await runUsageBeat({ home, pc: '011', now, io: {
    hostname: () => '011KimPC', getAccount: () => 'seat@example.com', findDesktopDir: () => drive,
    publishRows: options => { published = options; return { pushed: true }; },
  } });
  assert.deepEqual(result.routes, { B: 'ok', C: 'ok' });
  assert.equal(result.usage.weekPct, 9);
  assert.deepEqual(fs.readdirSync(drive).filter(name => name.includes('tmp')), []);
  assert.deepEqual(fileIds(), before);
  assert.equal(fs.readFileSync(path.join(drive, 'usage-011.md'), 'utf8'),
    fs.readFileSync(path.join(home, 'gb-reports', 'usage-011.md'), 'utf8'));
  assert.equal(JSON.parse(published.rows[0]).routes.C, 'ok');
  assert.equal(JSON.parse(fs.readFileSync(path.join(drive, 'heartbeat-011.json'), 'utf8')).routes.B, 'ok');
  assert.equal(fs.readFileSync(path.join(home, 'gb-reports', 'usage-beat', '011.jsonl'), 'utf8').trim(), result.beatLine);
});

test('route C skips under nine minutes and local durability still exits successfully', async t => {
  const home = fixture(t), now = Date.UTC(2026, 11, 19, 1);
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'usage-beat-state.json'), JSON.stringify({ lastPushAt: new Date(now - 8 * 60_000).toISOString(), lastFetchAt: new Date(now).toISOString() }));
  const result = await runUsageBeat({ home, pc: '011', now, io: { hostname: () => '011PC', getAccount: () => '', findDesktopDir: () => null, publishRows: () => assert.fail() } });
  assert.match(result.routes.C, /^skip:/);
  assert.equal(result.routes.B, 'skip');
  assert.equal(result.exitOk, true);
});

test('existing collector failure does not call direct API fallback', async t => {
  const home = fixture(t), collector = path.join(home, '.claude', 'tools', 'cc-usage-collect.mjs');
  fs.mkdirSync(path.dirname(collector), { recursive: true }); fs.writeFileSync(collector, '');
  let fetched = false;
  const result = await runUsageBeat({ home, pc: '011', io: { hostname: () => '011PC', getAccount: () => '', findDesktopDir: () => null,
    exec: () => { throw new Error('collector unavailable'); }, fetchUsage: async () => { fetched = true; return { available: true }; }, skipRouteC: true,
  } });
  assert.equal(fetched, false);
  assert.equal(result.usage.result, 'failed');
});
