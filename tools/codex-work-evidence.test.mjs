import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { verifyExternalWork } from './codex-work-evidence.mjs';
import { snapshotWorkingTree } from './codex-do.mjs';

const url = 'https://github.com/example/repo/pull/12';
const sha = 'a'.repeat(40);
test('new PR is read back; old, malformed and unavailable PRs are not success evidence', () => {
  const started = Date.now();
  const input = { output: `修正済み: ${url}`, started, status: 0 };
  for (const [createdAt, expected] of [[new Date(started).toISOString(), true], ['2020-01-01T00:00:00Z', false], ['bad', false]]) {
    const found = verifyExternalWork(input, { spawnImpl(command, args) {
      assert.equal(command, 'gh');
      assert.deepEqual(args.slice(0, 3), ['pr', 'view', url]);
      return { status: 0, stdout: JSON.stringify({ url, createdAt, headRefOid: sha, commits: [{ oid: sha }] }) };
    } });
    assert.equal(Boolean(found), expected);
  }
  assert.equal(verifyExternalWork(input, { spawnImpl: () => ({ status: 1 }) }), null);
  assert.equal(verifyExternalWork(input, { spawnImpl: () => ({ status: 0, stdout: '{}' }) }), null);
});

test('failure or timeout stays failed even when output mentions a PR', () => {
  for (const input of [{ status: 1 }, { status: 0, timedOut: true }]) {
    assert.equal(verifyExternalWork({ output: url, started: Date.now(), ...input }, { spawnImpl() { assert.fail('must not probe'); } }), null);
  }
  assert.equal(verifyExternalWork({ output: '修正しました。PR を作成する予定です', started: Date.now(), status: 0 }), null);
});

test('Windows PR verification tolerates the observed 23s lookup without using the dirty cwd', () => {
  const started = Date.now();
  let clock = started;
  const found = verifyExternalWork({ output: `修正済み ${url}`, cwd: 'C:/dirty/repo', started, status: 0 }, {
    platform: 'win32', now: () => clock,
    spawnImpl(command, args, options) {
      assert.equal(command, 'gh');
      assert.deepEqual(args, ['pr', 'view', url, '--json', 'url,createdAt']);
      assert.equal(options.cwd, os.tmpdir());
      assert.equal(options.shell, undefined);
      clock += 23000;
      if (options.timeout < 23000) return { status: null, error: { code: 'ETIMEDOUT' } };
      return { status: 0, stdout: JSON.stringify({ url, createdAt: new Date(started).toISOString() }) };
    },
  });
  assert.deepEqual(found, { kind: 'pull-request', url });
});

test('PR verification reaches a new PR after a slow stale reference', () => {
  const started = Date.now();
  let clock = started;
  const oldUrl = url.replace('/12', '/11');
  const calls = [];
  const found = verifyExternalWork({ output: `${oldUrl}\n${url}`, started, status: 0 }, {
    now: () => clock,
    spawnImpl(command, args, options) {
      calls.push(args[2]);
      assert.equal(options.timeout, 30000);
      clock += 23000;
      return { status: 0, stdout: JSON.stringify({ url: args[2], createdAt: new Date(args[2] === url ? started : started - 60000).toISOString() }) };
    },
  });
  assert.deepEqual(calls, [oldUrl, url]);
  assert.equal(found?.url, url);
});

test('PR network probes stay bounded and reject timeouts, mismatched URLs and future dates', () => {
  const started = Date.now();
  let clock = started;
  let calls = 0;
  assert.equal(verifyExternalWork({ output: [12, 13, 14, 15].map(n => url.replace('/12', `/${n}`)).join('\n'), started, status: 0 }, {
    now: () => clock,
    spawnImpl(command, args, options) {
      calls++;
      assert.equal(options.timeout, 30000);
      clock += options.timeout;
      return { status: null, error: { code: 'ETIMEDOUT' } };
    },
  }), null);
  assert.equal(calls, 2, 'network deadline is 60s total');
  for (const pr of [
    { url: `${url}3`, createdAt: new Date(started).toISOString() },
    { url, createdAt: new Date(started + 60000).toISOString() },
  ]) {
    assert.equal(verifyExternalWork({ output: url, started, status: 0 }, {
      now: () => started, spawnImpl: () => ({ status: 0, stdout: JSON.stringify(pr) }),
    }), null);
  }
});

test('real committed work in another clone is detected; unchanged cwd, old and missing commits are rejected', t => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-evidence-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const git = args => {
    const r = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  git(['init']);
  git(['config', 'user.name', 'Test']);
  git(['config', 'user.email', 'test@example.invalid']);
  fs.writeFileSync(path.join(repo, 'a.txt'), 'first');
  git(['add', '.']); git(['commit', '-m', 'initial']);
  const before = snapshotWorkingTree(repo);
  const started = Date.now();
  fs.writeFileSync(path.join(repo, 'a.txt'), 'second');
  git(['add', '.']); git(['commit', '-m', 'fix']);
  const hash = git(['rev-parse', 'HEAD']);
  assert.notEqual(snapshotWorkingTree(repo), before, 'clean commit in cwd also changes snapshot');
  const input = { output: `独立 clone: ${repo}\ncommit: ${hash}\n修正済み`, started, status: 0 };
  assert.equal(verifyExternalWork(input)?.sha, hash);
  assert.equal(verifyExternalWork({ ...input, started: started + 5000 }), null);
  assert.equal(verifyExternalWork({ ...input, output: `${repo}\ncommit: deadbee` }), null);
});

test('Windows reads a WSL clone using argv, without shell interpolation', () => {
  const started = Date.now();
  const calls = [];
  const found = verifyExternalWork({ output: `/tmp/isolated\n[fix/work ${sha.slice(0, 7)}] 修正`, started, status: 0 }, {
    platform: 'win32', wslPresent: () => true, spawnImpl(command, args, options) {
      calls.push([command, args]);
      assert.equal(options.shell, undefined);
      return { status: 0, stdout: args.includes('show') ? `${sha}\n${Math.floor(started / 1000)}` : '' };
    },
  });
  assert.equal(found?.kind, 'commit');
  assert.deepEqual(calls[0][1].slice(0, 4), ['--exec', 'git', '-C', '/tmp/isolated']);
  assert.equal(calls[0][0], 'wsl');
});
