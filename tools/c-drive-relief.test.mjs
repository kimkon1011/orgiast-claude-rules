import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { runRelief, runScanOnly, treeInfo } from './c-drive-relief.mjs';
import { GiB, RELIEF_DISK, LOW_DISK } from './lib/disk-space.mjs';

function tmpHome(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'relief-test-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return home;
}

function setOld(p, ageDays) {
  const t = (Date.now() - ageDays * 86400000) / 1000; // utimes は秒単位
  fs.utimesSync(p, t, t);
}

function oldClone(home, num, ageDays) {
  const dir = path.join(home, 'pr-clones', 'owner--repo', String(num));
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, 'code.js');
  fs.writeFileSync(f, 'x');
  setOld(f, ageDays);
  return dir;
}

function makeRelief(home, t, overrides = {}) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'relief-temp-'));
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));
  let free = 10 * GiB;
  const compacted = [];
  const removed = [];
  const ghCalls = [];
  const notifications = [];
  const deps = {
    readFree: () => free,
    tempDir: () => tempDir,
    gh: args => { ghCalls.push(args); throw new Error('no gh by default'); },
    git: () => '0'.repeat(40),
    compact: async files => { compacted.push(...files); return true; },
    notify: body => { notifications.push(body); return true; },
    remove: dir => { removed.push(dir); fs.rmSync(dir, { recursive: true, force: true }); },
    ...overrides.deps,
  };
  const run = (opts = {}) => runRelief({ home, dryRun: opts.dryRun, deps: { ...deps, now: opts.now ?? Date.now(), ...opts.deps } });
  const setFree = v => { free = v; };
  return { home, tempDir, deps, run, setFree, compacted, removed, ghCalls, notifications };
}

test('compression runs at 39 GiB on old clones and is skipped below 5 GiB', async t => {
  const home = tmpHome(t);
  const dir = path.join(home, 'pr-clones', 'owner--repo', '123');
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, 'big.txt');
  fs.writeFileSync(f, Buffer.alloc(10240));
  setOld(f, 8);

  // 39 GiB → compact is called
  {
    const r = makeRelief(home, t);
    r.setFree(39 * GiB);
    await r.run();
    assert.ok(r.compacted.length > 0, 'compact should have been called');
    assert.ok(r.compacted.some(x => x.endsWith('big.txt')));
  }

  // 4 GiB → compact is not called
  {
    const r2 = makeRelief(home, t);
    r2.setFree(4 * GiB);
    await r2.run();
    assert.equal(r2.compacted.length, 0, 'compact must be skipped below 5 GiB');
  }
});

test('permission off variants (missing/corrupt/string-true/false) delete nothing', async t => {
  const home = tmpHome(t);
  const dir = oldClone(home, 123, 8);
  const cfgDir = path.join(home, '.claude', 'c-drive-guard');

  const cases = [undefined, 'not-json', JSON.stringify({ enabled: 'true' }), JSON.stringify({ enabled: false })];
  for (const c of cases) {
    fs.rmSync(path.join(cfgDir, 'standing-delete.json'), { force: true });
    if (c !== undefined) {
      fs.mkdirSync(cfgDir, { recursive: true });
      fs.writeFileSync(path.join(cfgDir, 'standing-delete.json'), c);
    }
    const r = makeRelief(home, t, {
      deps: { gh: () => JSON.stringify({ state: 'MERGED', headRefOid: '0'.repeat(40) }) },
    });
    await r.run();
    assert.equal(r.removed.length, 0, `case ${c} must delete nothing`);
  }
});

test('permission on deletes only merged/closed, pushed, ≥24h clones', async t => {
  const home = tmpHome(t);
  const head = 'a'.repeat(40), unpushed = 'b'.repeat(40), older = 'c'.repeat(40);
  oldClone(home, 123, 8); // MERGED + match -> delete
  oldClone(home, 124, 8); // OPEN -> keep
  oldClone(home, 125, 8); // MERGED + local commit missing on GitHub -> keep
  oldClone(home, 128, 8); // CLOSED + older commit that exists on GitHub -> delete
  oldClone(home, 126, 0.3); // MERGED + match + recent -> keep
  oldClone(home, 127, 8); // gh throws -> keep

  const cfgDir = path.join(home, '.claude', 'c-drive-guard');
  fs.mkdirSync(cfgDir, { recursive: true });
  fs.writeFileSync(path.join(cfgDir, 'standing-delete.json'), JSON.stringify({ enabled: true }));

  const r = makeRelief(home, t, {
    deps: {
      gh: args => {
        if (args[0] === 'api') {
          const sha = args[1].split('/').at(-1);
          if (sha === unpushed) throw new Error('HTTP 422: No commit found');
          return JSON.stringify({ sha });
        }
        const num = String(args[2]);
        if (num === '124') return JSON.stringify({ state: 'OPEN', headRefOid: head });
        if (num === '127') throw new Error('fetch failed');
        return JSON.stringify({ state: num === '128' ? 'CLOSED' : 'MERGED', headRefOid: head });
      },
      git: (args, opts) => (opts.cwd.endsWith('125') ? unpushed : opts.cwd.endsWith('128') ? older : head),
    },
  });
  r.setFree(10 * GiB);
  await r.run();

  const deletedNames = r.removed.map(d => path.basename(d));
  assert.deepEqual(deletedNames.sort(), ['123', '128']);
  assert.ok(fs.existsSync(path.join(home, 'pr-clones', 'owner--repo', '124')));
  assert.ok(fs.existsSync(path.join(home, 'pr-clones', 'owner--repo', '125')));
});

test('temp candidates exclude .git and recent entries, junction contents stay', async t => {
  const home = tmpHome(t);
  const cfgDir = path.join(home, '.claude', 'c-drive-guard');
  fs.mkdirSync(cfgDir, { recursive: true });
  fs.writeFileSync(path.join(cfgDir, 'standing-delete.json'), JSON.stringify({ enabled: true }));

  const r = makeRelief(home, t);
  // old dir with .git -> excluded
  const gitDir = path.join(r.tempDir, 'git-worktree');
  fs.mkdirSync(path.join(gitDir, '.git'), { recursive: true });
  fs.writeFileSync(path.join(gitDir, 'f'), 'x');
  setOld(gitDir, 10);
  setOld(path.join(gitDir, 'f'), 10);

  // old dir without .git -> candidate (delete)
  const oldDir = path.join(r.tempDir, 'old-cache');
  fs.mkdirSync(oldDir);
  fs.writeFileSync(path.join(oldDir, 'cache.dat'), 'old');
  setOld(path.join(oldDir, 'cache.dat'), 10);

  // recent file -> excluded
  const recent = path.join(r.tempDir, 'recent.txt');
  fs.writeFileSync(recent, 'r');

  // junction to outside -> target contents survive
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'outside-'));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  fs.writeFileSync(path.join(outside, 'keep.txt'), 'keep');
  const junction = path.join(r.tempDir, 'link');
  try {
    fs.symlinkSync(outside, junction, 'junction');
  } catch {
    t.skip('no junction support');
    return;
  }

  r.setFree(10 * GiB);
  await r.run();

  assert.ok(r.removed.some(d => path.basename(d) === 'old-cache'));
  assert.ok(!r.removed.some(d => path.basename(d) === 'git-worktree'));
  assert.ok(!r.removed.some(d => path.basename(d) === 'recent.txt'));
  assert.ok(!r.removed.some(d => path.basename(d) === 'link'));
  assert.ok(fs.existsSync(path.join(outside, 'keep.txt')));
});

test('standing-delete.json is created as disabled when missing', async t => {
  const home = tmpHome(t);
  const r = makeRelief(home, t);
  await r.run();
  const f = path.join(home, '.claude', 'c-drive-guard', 'standing-delete.json');
  assert.ok(fs.existsSync(f));
  assert.deepEqual(JSON.parse(fs.readFileSync(f, 'utf8')), { enabled: false });
});

test('treeInfo reports newest, size, hasGit and complete', t => {
  const home = tmpHome(t);
  const dir = path.join(home, 'd');
  fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'a.txt'), 'hello');
  const info = treeInfo(dir);
  assert.equal(info.hasGit, true);
  assert.equal(info.size, 5);
  assert.equal(info.complete, true);
  assert.ok(info.newest > 0);
});

test('cache reuses candidates for permission-off within 6h', async t => {
  const home = tmpHome(t);
  oldClone(home, 123, 8);
  let ghCount = 0;
  const gh = () => { ghCount++; return JSON.stringify({ state: 'MERGED', headRefOid: '0'.repeat(40) }); };
  const r = makeRelief(home, t, { deps: { gh } });
  const base = Date.UTC(2026, 11, 24);
  await r.run({ now: base });
  const callsAfterFirst = ghCount;
  assert.ok(callsAfterFirst > 0);
  // Second run within 6h uses cache (no new gh calls)
  await r.run({ now: base + 3600000 });
  assert.equal(ghCount, callsAfterFirst);
});

test('idle guard skips when a recent done freed < 0.5 GiB', async t => {
  const home = tmpHome(t);
  const cfgDir = path.join(home, '.claude', 'c-drive-guard');
  fs.mkdirSync(cfgDir, { recursive: true });
  const now = Date.now();
  fs.writeFileSync(path.join(cfgDir, 'relief.jsonl'),
    JSON.stringify({ time: now - 1800000, status: 'done', freeBefore: 9 * GiB, freeAfter: 9.1 * GiB }) + '\n');
  // standing-delete は done より古い（更新されていない）
  const sd = path.join(cfgDir, 'standing-delete.json');
  fs.writeFileSync(sd, JSON.stringify({ enabled: false }));
  fs.utimesSync(sd, (now - 2 * 3600000) / 1000, (now - 2 * 3600000) / 1000);
  const r = makeRelief(home, t);
  r.setFree(10 * GiB);
  const res = await r.run({ now });
  assert.equal(res.skipped, 'recent-done');
});

test('notify body includes before/after and permission-off wording', async t => {
  const home = tmpHome(t);
  const r = makeRelief(home, t, { deps: { gh: () => { throw new Error('n/a'); } } });
  r.setFree(8 * GiB);
  await r.run();
  const notif = r.notifications.find(b => b.includes('Cドライブ'));
  assert.ok(notif, 'should notify under LOW_DISK');
  assert.ok(notif.includes('対処前'));
  assert.ok(notif.includes('許可がオフのため消していません'));
});

test('runScanOnly writes sizes.jsonl without a lock', t => {
  const home = tmpHome(t);
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-temp-'));
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));
  const sizes = runScanOnly({ home, deps: { tempDir: () => tempDir } });
  assert.ok(sizes && typeof sizes === 'object');
  assert.ok(fs.existsSync(path.join(home, '.claude', 'c-drive-guard', 'sizes.jsonl')));
});

test('runScanOnly skips when scan.lock is held by a live owner', t => {
  const home = tmpHome(t);
  const dir = path.join(home, '.claude', 'c-drive-guard');
  fs.mkdirSync(dir, { recursive: true });
  const lockFile = path.join(dir, 'scan.lock');
  fs.writeFileSync(lockFile, `${process.pid}\n${Date.now()}`);
  t.after(() => fs.rmSync(lockFile, { force: true }));
  const sizes = runScanOnly({ home, deps: { tempDir: () => os.tmpdir() } });
  assert.deepEqual(sizes, { skipped: 'locked' });
});

test('relief logs a running entry with freeBefore at start', async t => {
  const home = tmpHome(t);
  const r = makeRelief(home, t);
  r.setFree(39 * GiB);
  await r.run();
  const rows = fs.readFileSync(path.join(home, '.claude', 'c-drive-guard', 'relief.jsonl'), 'utf8')
    .split('\n').filter(Boolean).map(JSON.parse);
  const running = rows.find(x => x.status === 'running');
  assert.ok(running, 'running entry should be logged first');
  assert.equal(typeof running.freeBefore, 'number');
});

test('permission off compresses before the slow candidate listing', async t => {
  const home = tmpHome(t);
  const big = path.join(oldClone(home, 123, 8), 'big.txt');
  fs.writeFileSync(big, 'x'.repeat(20000));
  setOld(big, 8);
  setOld(path.dirname(big), 8);
  const order = [];
  const r = makeRelief(home, t, { deps: {
    gh: () => { order.push('list'); return JSON.stringify({ state: 'MERGED', headRefOid: '0'.repeat(40) }); },
    compact: async () => { order.push('compact'); return true; },
  } });
  r.setFree(20 * GiB);
  await r.run();
  assert.equal(order[0], 'compact');
  assert.ok(order.includes('list'));
});
