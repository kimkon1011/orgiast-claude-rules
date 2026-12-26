import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  clearStaleIndexLock, directiveBranchName, directiveId, main as sendMain, pruneDirectives, resolvePushRepo, STALE_INDEX_LOCK_MS,
  sweepDirectivePrs,
} from './fleet-directive-send.mjs';

// Existing local-git fixtures must never discover or modify real GitHub PRs.
async function main(argv, options = {}) {
  return sendMain(argv, { listOpenPrs: () => [], ...options });
}

function tempRepo() {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-send-'));
  fs.writeFileSync(path.join(repo, 'fleet-directives.json'), JSON.stringify({ version: 1, directives: [] }));
  return repo;
}

test('--why 無しは失敗し、ファイルを書き換えない', async () => {
  const repo = tempRepo();
  const before = fs.readFileSync(path.join(repo, 'fleet-directives.json'), 'utf8');
  await assert.rejects(() => main(['--kind', 'status'], { repo }), /--why は必須/);
  assert.equal(fs.readFileSync(path.join(repo, 'fleet-directives.json'), 'utf8'), before);
});

test('run の sync-now を指示ファイルに保存する', async () => {
  const repo = tempRepo();
  await main(['--kind', 'run', '--task', 'sync-now', '--targets', '008', '--why', '当日中に同期'], { repo });
  const [saved] = JSON.parse(fs.readFileSync(path.join(repo, 'fleet-directives.json'), 'utf8')).directives;
  assert.equal(saved.kind, 'run');
  assert.equal(saved.task, 'sync-now');
});

test('run の未知の task は許可一覧を示して拒否し、指示を書き込まない', async () => {
  const repo = tempRepo();
  await assert.rejects(() => main(['--kind', 'run', '--task', 'unknown', '--why', '確認'], { repo }),
    /fleet-sheet-report \/ cost-self-heal \/ sync-now/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(repo, 'fleet-directives.json'), 'utf8')).directives, []);
});

test('id は同時刻・同 kind でも乱数で毎回ユニーク', () => {
  const date = new Date('2026-09-02T12:34:56Z');
  assert.notEqual(directiveId('status', date, () => 1), directiveId('status', date, () => 2));
  assert.match(directiveId('prompt', date, () => 42), /^prompt-20260902-123456-0042$/);
});

test('prompt 本文は --body-file からそのまま読み期限を付ける', async () => {
  const repo = tempRepo();
  const body = path.join(repo, 'prompt.md');
  fs.writeFileSync(body, 'run `literal`\n');
  const directive = await main(['--kind', 'prompt', '--targets', 'PC', '--why', '点検', '--body-file', body, '--expires-hours', '24'], { repo, randomInt: () => 7 });
  const saved = JSON.parse(fs.readFileSync(path.join(repo, 'fleet-directives.json'), 'utf8')).directives[0];
  assert.equal(saved.body, 'run `literal`\n');
  assert.equal(saved.id, directive.id);
  assert.ok(saved.expiresAt);
});

test('--prune は期限切れと処理済みだけを除く', () => {
  const remaining = pruneDirectives([
    { id: 'expired', expiresAt: '2000-01-01T00:00:00Z' },
    { id: 'processed', processedAt: '2026-09-01T00:00:00Z' },
    { id: 'active', expiresAt: '2999-01-01T00:00:00Z' },
  ], Date.parse('2026-09-02T00:00:00Z'));
  assert.deepEqual(remaining.map((item) => item.id), ['active']);
});

function git(dir, ...args) {
  return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-push-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const bare = path.join(root, 'origin.git');
  const seed = path.join(root, 'seed');
  const execTree = path.join(root, 'execTree');
  const home = path.join(root, 'home');
  git(root, 'init', '--bare', '-b', 'main', bare);
  git(root, 'clone', bare, seed);
  git(seed, 'config', 'user.name', 'Test');
  git(seed, 'config', 'user.email', 'test@localhost');
  fs.writeFileSync(path.join(seed, 'fleet-directives.json'), JSON.stringify({ version: 1, directives: [] }));
  git(seed, 'add', '.');
  git(seed, 'commit', '-m', 'seed');
  git(seed, 'push', 'origin', 'main');
  git(root, 'clone', bare, execTree);
  git(execTree, 'config', 'user.name', 'Test');
  git(execTree, 'config', 'user.email', 'test@localhost');
  git(execTree, 'checkout', '--detach', 'origin/main');
  const dedicated = path.join(home, '.claude', 'fleet-directives-repo');
  return { root, bare, seed, execTree, home, dedicated };
}

const legacySendArgs = ['--kind', 'status', '--why', '点検', '--push', '--legacy-github'];
const ids = (bare, ref = 'main') => JSON.parse(git(bare, 'show', `${ref}:fleet-directives.json`)).directives.map(d => d.id);

function publishOptions(f, beforePush) {
  f.published = [];
  return { hostname: 'TEST-PC', publishPr: args => {
    f.published.push(args);
    beforePush?.(args);
    git(args.cwd, 'push', 'origin', `HEAD:refs/heads/${args.branch}`);
    return { number: 1, url: 'https://github.com/x/y/pull/1', route: 'automerge' };
  } };
}

function checkedSpawn(command, args, options) {
  assert.equal(command, 'git');
  assert.equal(options.shell, false);
  assert.equal(options.windowsHide, true);
  assert.equal(options.encoding, 'utf8');
  assert.ok(options.timeout > 0);
  assert.ok(!args.includes('&&'));
  return spawnSync(command, args, options);
}

test('指令は fleet-directives/<host>-<時刻> へ push し main を変更せず publishSeatPr を呼ぶ', async t => {
  const f = fixture(t), calls = [];
  const d = await main(legacySendArgs, { ...publishOptions(f), repo: f.execTree, home: f.home, hostname: 'PC 011/テスト',
    spawnSync: (command, args, options) => { calls.push(args); return checkedSpawn(command, args, options); },
  });
  assert.match(d.branch, /^fleet-directives\/[A-Za-z0-9._-]+-\d{14}$/);
  assert.equal(d.branch, directiveBranchName('PC 011/テスト', new Date(d.createdAt)));
  assert.deepEqual(ids(f.bare, d.branch), [d.id]);
  assert.deepEqual(ids(f.bare), []);
  assert.equal(f.published.length, 1);
  const published = f.published[0];
  assert.equal(published.branch, d.branch); assert.equal(published.base, 'main');
  assert.equal(published.cwd, f.dedicated); assert.equal(published.home, f.home);
  assert.equal(published.title, `fleet: add directive ${d.id}`);
  for (const value of [d.id, d.kind, d.targets, d.why]) assert.ok(published.body.includes(value));
  assert.equal(d.pr, 'https://github.com/x/y/pull/1');
  assert.equal(published.run, undefined);
  const pushes = calls.filter(args => args[0] === 'push');
  assert.deepEqual(pushes, []);
  assert.equal(git(f.dedicated, 'symbolic-ref', '--short', 'HEAD'), 'main');
  assert.equal(git(f.dedicated, 'status', '--porcelain'), '');
  assert.equal(git(f.dedicated, 'branch', '--list', d.branch), '');
});

test('publishSeatPr が null を返したら protected-branch を含む例外で止まり main を変更しない', async t => {
  const f = fixture(t);
  await assert.rejects(() => main(legacySendArgs, { repo: f.execTree, home: f.home, hostname: 'TEST-PC',
    spawnSync: checkedSpawn, publishPr: () => null,
  }), /push failed: protected-branch/);
  assert.deepEqual(ids(f.bare), []);
  assert.equal(git(f.dedicated, 'symbolic-ref', '--short', 'HEAD'), 'main');
  assert.equal(git(f.dedicated, 'status', '--porcelain'), '');
  assert.equal(git(f.dedicated, 'branch', '--list', 'fleet-directives/*'), '');
});

test('publishSeatPr が失敗したら protected-branch と理由を含む例外にする', async t => {
  const f = fixture(t);
  for (const reason of ['base の push 権限なし', 'base の push 権限なし\n詳細']) {
    await assert.rejects(() => main(legacySendArgs, { repo: f.execTree, home: f.home, hostname: `TEST-PC-${reason.length}`,
      spawnSync: checkedSpawn, publishPr: () => { throw new Error(reason); },
    }), error => {
      assert.match(error.message, /push failed: protected-branch: PR 着地に失敗: base の push 権限なし/);
      assert.match(error.message, /fleet-directive-send: push failed: [^\n]+$/);
      return true;
    });
    assert.deepEqual(ids(f.bare), []);
    assert.equal(git(f.dedicated, 'status', '--porcelain'), '');
  }
});

test('directiveBranchName はホスト名を ref 安全にし UTC 14桁時刻を付ける', () => {
  assert.equal(directiveBranchName('PC 011/テスト', new Date('2026-12-01T12:34:56+09:00')), 'fleet-directives/PC-011-----20261201033456');
  assert.equal(directiveBranchName('PC_011.example-1', new Date('2026-12-01T03:04:05.999Z')), 'fleet-directives/PC_011.example-1-20261201030405');
});

test('--prune --push も専用ブランチと PR で配信し main の指令を保持する', async t => {
  const f = fixture(t);
  fs.writeFileSync(path.join(f.seed, 'fleet-directives.json'), JSON.stringify({ version: 1, directives: [{ id: 'processed', processed: true }, { id: 'active' }] }));
  git(f.seed, 'commit', '-am', 'prune fixture');
  git(f.seed, 'push', 'origin', 'main');
  const d = await main(['--prune', '--push', '--legacy-github'], { ...publishOptions(f), repo: f.seed, home: f.home, spawnSync: checkedSpawn });
  assert.deepEqual(d, { pruned: true, branch: f.published[0].branch, pr: 'https://github.com/x/y/pull/1' });
  assert.equal(f.published[0].base, 'main'); assert.equal(f.published[0].title, 'fleet: prune directives');
  assert.deepEqual(ids(f.bare, d.branch), ['active']);
  assert.deepEqual(ids(f.bare), ['processed', 'active']);
  assert.equal(git(f.dedicated, 'symbolic-ref', '--short', 'HEAD'), 'main');
  assert.equal(git(f.dedicated, 'status', '--porcelain'), '');
});

test('detached HEAD は専用 main クローン経由で配信し実行ツリーを汚さない', async t => {
  const f = fixture(t);
  const before = git(f.execTree, 'rev-parse', 'HEAD');
  const d = await main(legacySendArgs, { ...publishOptions(f), repo: f.execTree, home: f.home, randomInt: () => 1, spawnSync: checkedSpawn });
  assert.deepEqual(ids(f.bare, d.branch), [d.id]);
  assert.deepEqual(ids(f.bare), []);
  assert.equal(git(f.execTree, 'status', '--porcelain'), '');
  assert.equal(git(f.execTree, 'rev-parse', 'HEAD'), before);
  assert.equal(git(f.dedicated, 'symbolic-ref', '--short', 'HEAD'), 'main');
  assert.equal(git(f.bare, 'show', '-s', '--format=%an <%ae>', d.branch), 'Fleet Directive <fleet-directive@localhost>');
});

test('push 直前の競合は一度だけ再試行し両方の指令を保持する', async t => {
  const f = fixture(t);
  resolvePushRepo({ repo: f.execTree, home: f.home });
  let pushes = 0;
  const publish = publishOptions(f, () => {
    if (++pushes === 1) {
      fs.writeFileSync(path.join(f.seed, 'fleet-directives.json'), JSON.stringify({ version: 1, directives: [{ id: 'concurrent' }] }));
      git(f.seed, 'commit', '-am', 'concurrent directive');
      git(f.seed, 'push', 'origin', 'main');
    }
  });
  const d = await main(legacySendArgs, { ...publish, repo: f.execTree, home: f.home, spawnSync: checkedSpawn });
  assert.equal(pushes, 1);
  assert.deepEqual(ids(f.bare, d.branch), [d.id]);
  assert.deepEqual(ids(f.bare), ['concurrent']);
  assert.equal(git(f.dedicated, 'status', '--porcelain'), '');
});

test('既存専用クローンの origin が不通でも残骸を消して例外を返す', async t => {
  const f = fixture(t);
  resolvePushRepo({ repo: f.execTree, home: f.home });
  fs.writeFileSync(path.join(f.dedicated, 'fleet-directives.json'), 'abandoned');
  fs.writeFileSync(path.join(f.dedicated, 'leftover'), 'abandoned');
  git(f.dedicated, 'remote', 'set-url', 'origin', path.join(f.root, 'missing.git'));
  await assert.rejects(() => main(legacySendArgs, { ...publishOptions(f), repo: f.execTree, home: f.home }), /fleet-directive-send: push failed:/);
  assert.equal(git(f.dedicated, 'status', '--porcelain'), '');
  assert.deepEqual(ids(f.bare), []);
});

test('専用クローンの tracked 変更と origin/main の更新が競合しても配信して clean に戻る', async t => {
  const f = fixture(t);
  fs.writeFileSync(path.join(f.seed, 'X'), 'initial');
  git(f.seed, 'add', 'X');
  git(f.seed, 'commit', '-m', 'add tracked fixture');
  git(f.seed, 'push', 'origin', 'main');
  resolvePushRepo({ repo: f.execTree, home: f.home });
  fs.writeFileSync(path.join(f.seed, 'X'), 'upstream');
  git(f.seed, 'commit', '-am', 'update tracked file upstream');
  git(f.seed, 'push', 'origin', 'main');
  fs.writeFileSync(path.join(f.dedicated, 'X'), 'local tracked change');

  const d = await main(legacySendArgs, { ...publishOptions(f), repo: f.execTree, home: f.home, spawnSync: checkedSpawn });

  assert.deepEqual(ids(f.bare, d.branch), [d.id]);
  assert.equal(git(f.dedicated, 'status', '--porcelain'), '');
  assert.equal(git(f.dedicated, 'rev-parse', 'HEAD'), git(f.bare, 'rev-parse', 'main'));
});

test('resolvePushRepo の fetch 失敗時も tracked 変更を捨てて clean に戻る', t => {
  const f = fixture(t);
  resolvePushRepo({ repo: f.execTree, home: f.home });
  fs.writeFileSync(path.join(f.dedicated, 'fleet-directives.json'), 'local tracked change');
  git(f.dedicated, 'remote', 'set-url', 'origin', path.join(f.root, 'missing.git'));

  assert.throws(() => resolvePushRepo({ repo: f.execTree, home: f.home }), /fleet-directive-send: push failed:/);
  assert.equal(git(f.dedicated, 'status', '--porcelain'), '');
  assert.equal(git(f.dedicated, 'rev-parse', 'HEAD'), git(f.bare, 'rev-parse', 'main'));
});

test('main 上でも専用クローン経由で push し他の staged/unstaged 差分を保存する', async t => {
  const f = fixture(t);
  fs.writeFileSync(path.join(f.seed, 'other'), 'staged');
  git(f.seed, 'add', 'other');
  fs.writeFileSync(path.join(f.seed, 'other'), 'unstaged');
  const before = git(f.seed, 'status', '--porcelain');
  assert.deepEqual(resolvePushRepo({ repo: f.seed, home: f.home }), { dir: f.seed, dedicated: false });
  const d = await main(legacySendArgs, { ...publishOptions(f), repo: f.seed, home: f.home });
  assert.deepEqual(ids(f.bare, d.branch), [d.id]);
  assert.deepEqual(ids(f.bare), []);
  assert.equal(git(f.seed, 'status', '--porcelain'), before);
  assert.equal(git(f.seed, 'show', ':other'), 'staged');
  assert.equal(fs.readFileSync(path.join(f.seed, 'other'), 'utf8'), 'unstaged');
  assert.equal(fs.existsSync(f.dedicated), true);
});

for (const phase of ['add', 'commit', 'push', 'retry']) {
  test(`${phase} 失敗でも専用クローンは clean に戻る`, async t => {
    const f = fixture(t);
    let pushes = 0;
    const injected = (command, args, options) => {
      if (args[0] === 'push') pushes++;
      if ((phase === 'add' && args[0] === 'add') || (phase === 'commit' && args.includes('commit')) ||
          ((phase === 'push' || phase === 'retry') && args[0] === 'push')) {
        return { status: 1, stderr: phase === 'retry' ? 'rejected (non-fast-forward)\nextra' : 'forced failure\nextra' };
      }
      return checkedSpawn(command, args, options);
    };
    const publish = (phase === 'push' || phase === 'retry')
      ? { publishPr: () => { pushes++; throw new Error(phase === 'retry' ? 'rejected (non-fast-forward)' : 'forced failure'); } }
      : publishOptions(f);
    await assert.rejects(() => main(legacySendArgs, { ...publish, repo: f.execTree, home: f.home, spawnSync: injected }), /fleet-directive-send: push failed: [^\n]+$/);
    assert.equal(git(f.dedicated, 'status', '--porcelain'), '');
    assert.equal(git(f.dedicated, 'rev-parse', 'HEAD'), git(f.bare, 'rev-parse', 'main'));
    assert.equal(pushes, phase === 'retry' || phase === 'push' ? 1 : 0);
  });
}

for (const phase of ['commit', 'push']) {
  test(`main で ${phase} 失敗時も他の変更を保存し指令ファイルの差分を消す`, async t => {
    const f = fixture(t);
    fs.writeFileSync(path.join(f.seed, 'other'), 'staged');
    git(f.seed, 'add', 'other');
    fs.writeFileSync(path.join(f.seed, 'other'), 'unstaged');
    const before = git(f.seed, 'status', '--porcelain');
    const publish = phase === 'push'
      ? { publishPr: () => { throw new Error('forced failure'); } }
      : publishOptions(f);
    await assert.rejects(() => main(legacySendArgs, {
      ...publish, repo: f.seed, home: f.home,
      spawnSync: (command, args, options) => args.includes(phase)
        ? { status: 1, stderr: 'forced failure' } : checkedSpawn(command, args, options),
    }), /push failed/);
    assert.equal(git(f.seed, 'status', '--porcelain'), before);
    assert.equal(git(f.seed, 'show', ':other'), 'staged');
    assert.equal(fs.readFileSync(path.join(f.seed, 'other'), 'utf8'), 'unstaged');
  });
}

test('main の競合再試行でも両指令と無関係な作業を保持する', async t => {
  const f = fixture(t);
  git(f.execTree, 'checkout', 'main');
  fs.writeFileSync(path.join(f.execTree, 'other'), 'staged');
  git(f.execTree, 'add', 'other');
  fs.writeFileSync(path.join(f.execTree, 'other'), 'unstaged');
  const before = git(f.execTree, 'status', '--porcelain');
  let pushes = 0;
  const publish = publishOptions(f, () => {
    if (++pushes === 1) {
      fs.writeFileSync(path.join(f.seed, 'fleet-directives.json'), JSON.stringify({ version: 1, directives: [{ id: 'concurrent' }] }));
      git(f.seed, 'commit', '-am', 'concurrent directive');
      git(f.seed, 'push', 'origin', 'main');
    }
  });
  const d = await main(legacySendArgs, {
    ...publish, repo: f.execTree, home: f.home, spawnSync: checkedSpawn,
  });
  assert.equal(pushes, 1);
  assert.deepEqual(ids(f.bare, d.branch), [d.id]);
  assert.deepEqual(ids(f.bare), ['concurrent']);
  assert.equal(git(f.execTree, 'status', '--porcelain'), before);
  assert.equal(git(f.execTree, 'show', ':other'), 'staged');
  assert.equal(fs.readFileSync(path.join(f.execTree, 'other'), 'utf8'), 'unstaged');
  assert.equal(git(f.execTree, 'stash', 'list'), '');
});

test('10分超の index.lock は .stale-<epoch> にリネームし削除しない', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-lock-'));
  const gitDir = path.join(root, '.git');
  fs.mkdirSync(gitDir);
  const lock = path.join(gitDir, 'index.lock');
  fs.writeFileSync(lock, '');
  const now = 1_700_000_000_000;
  const logs = [];
  const renamed = clearStaleIndexLock(root, {
    now: () => now,
    maxAgeMs: STALE_INDEX_LOCK_MS,
    hasGitProcess: () => false,
    log: (msg) => logs.push(msg),
    statSync: () => ({ mtimeMs: now - STALE_INDEX_LOCK_MS - 1 }),
  });
  assert.equal(renamed, true);
  assert.equal(fs.existsSync(lock), false);
  const stale = path.join(gitDir, `index.lock.stale-${now}`);
  assert.equal(fs.existsSync(stale), true);
  assert.match(logs[0], /fleet-directive-send: renamed stale index.lock/);
  fs.rmSync(root, { recursive: true, force: true });
});

test('若い index.lock や稼働中 git があるときはリネームしない', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-lock-young-'));
  const gitDir = path.join(root, '.git');
  fs.mkdirSync(gitDir);
  const lock = path.join(gitDir, 'index.lock');
  fs.writeFileSync(lock, 'active');
  const now = 1_700_000_000_000;
  assert.equal(clearStaleIndexLock(root, {
    now: () => now,
    hasGitProcess: () => false,
    statSync: () => ({ mtimeMs: now - 60_000 }),
  }), false);
  assert.equal(fs.existsSync(lock), true);
  assert.equal(clearStaleIndexLock(root, {
    now: () => now,
    hasGitProcess: () => true,
    statSync: () => ({ mtimeMs: now - STALE_INDEX_LOCK_MS - 1 }),
  }), false);
  assert.equal(fs.existsSync(lock), true);
  assert.equal(fs.readFileSync(lock, 'utf8'), 'active');
  fs.rmSync(root, { recursive: true, force: true });
});

test('専用クローンの残留 index.lock があっても push 前に rename して配信できる', async t => {
  const f = fixture(t);
  resolvePushRepo({ repo: f.execTree, home: f.home });
  const lock = path.join(f.dedicated, '.git', 'index.lock');
  fs.writeFileSync(lock, '');
  const old = new Date(Date.now() - STALE_INDEX_LOCK_MS - 60_000);
  fs.utimesSync(lock, old, old);
  const logs = [];
  const d = await main(legacySendArgs, {
    ...publishOptions(f), repo: f.execTree, home: f.home, randomInt: () => 9,
    spawnSync: checkedSpawn,
    hasGitProcess: () => false,
    log: (msg) => logs.push(msg),
  });
  assert.deepEqual(ids(f.bare, d.branch), [d.id]);
  assert.deepEqual(ids(f.bare), []);
  assert.equal(fs.existsSync(lock), false);
  assert.ok([...fs.readdirSync(path.join(f.dedicated, '.git'))].some((name) => name.startsWith('index.lock.stale-')));
  assert.ok(logs.some((msg) => /renamed stale index.lock/.test(msg)));
});

test('resolve 後に残った index.lock も fetch 前に rename して配信できる', async t => {
  const f = fixture(t);
  resolvePushRepo({ repo: f.execTree, home: f.home });
  const events = [];
  const clearStaleLock = (dir, options) => {
    events.push(['clearStaleLock']);
    return clearStaleIndexLock(dir, options);
  };
  const recordedSpawn = (command, args, options) => {
    events.push(['spawnSync', ...args]);
    return checkedSpawn(command, args, options);
  };
  const d = await main(legacySendArgs, {
    repo: f.execTree,
    home: f.home,
    hostname: 'TEST-PC',
    clearStaleLock,
    spawnSync: recordedSpawn,
    publishPr: args => {
      git(args.cwd, 'push', 'origin', `HEAD:refs/heads/${args.branch}`);
      return { number: 1, url: 'https://github.com/x/y/pull/1', route: 'automerge' };
    },
  });
  const clearEvents = events.map((event, index) => event[0] === 'clearStaleLock' ? index : -1).filter(index => index >= 0);
  const fetchEvents = events.map((event, index) => event[0] === 'spawnSync' && event[1] === 'fetch' ? index : -1).filter(index => index >= 0);
  assert.equal(clearEvents.length, 2);
  assert.equal(fetchEvents.length, 2);
  assert.deepEqual(events.slice(clearEvents[1], clearEvents[1] + 2).map(event => event.slice(0, 2)), [
    ['clearStaleLock'],
    ['spawnSync', 'fetch'],
  ]);
  assert.ok(clearEvents[1] < fetchEvents[1]);
  assert.deepEqual(ids(f.bare, d.branch), [d.id]);
});

const sweepNow = Date.parse('2026-12-13T00:00:00Z');
const activeDirective = id => ({ id, kind: 'status', expiresAt: '2026-12-14T00:00:00Z' });
const expiredDirective = id => ({ id, expiresAt: '2026-12-12T00:00:00Z' });
const dirtyPr = number => ({ number, headRefName: `fleet-directives/pc-${number}`, mergeStateStatus: 'DIRTY' });

function sweepFixture(prs, contents, mainDirectives = []) {
  const closed = [];
  return {
    closed,
    options: {
      repo: 'mock-repo', now: sweepNow,
      listOpenPrs: () => prs,
      readPrDirectives: pr => pr ? contents[pr.number] : mainDirectives,
      closePr: (pr, comment) => closed.push({ number: pr.number, comment }),
    },
  };
}

test('sweep は main にない期限切れ指令と取り込み済みPRだけを閉じる', () => {
  const f = sweepFixture([dirtyPr(1), dirtyPr(2), { ...dirtyPr(3), headRefName: 'feature/other' },
    { ...dirtyPr(4), baseRefName: 'release' }], {
    1: [activeDirective('already'), expiredDirective('old')], 2: [activeDirective('already')],
  }, [activeDirective('already')]);
  const result = sweepDirectivePrs(f.options);
  assert.deepEqual(result.closedExpired, [1]);
  assert.deepEqual(result.closedMerged, [2]);
  assert.deepEqual(result.carryOver, []);
  assert.match(f.closed[0].comment, /期限切れ/);
  assert.match(f.closed[1].comment, /main に取り込み済み/);
  assert.deepEqual(result.warnings, []);
});

test('DIRTY の有効な指令だけを重複除去し、成功した新PRへの取り込み後に閉じる', () => {
  const active = activeDirective('carry');
  const f = sweepFixture([dirtyPr(1), dirtyPr(2), { ...dirtyPr(3), mergeStateStatus: 'CLEAN' },
    { ...dirtyPr(4), mergeStateStatus: 'UNKNOWN' }], {
    1: [active, expiredDirective('old'), { id: 'processed', processed: true }],
    2: [active, { id: 'no-expiry' }], 3: [activeDirective('clean')], 4: [activeDirective('unknown')],
  });
  const result = sweepDirectivePrs(f.options);
  assert.deepEqual(result.carryOver, [active, { id: 'no-expiry' }]);
  assert.deepEqual(f.closed, []);
  result.finalizeCarried(null);
  result.finalizeCarried({});
  assert.deepEqual(f.closed, []);
  result.finalizeCarried({ number: 99 });
  result.finalizeCarried({ number: 99 });
  assert.deepEqual(result.closedCarried, [1, 2]);
  assert.ok(f.closed.every(item => item.comment.includes('#99 に取り込み')));
});

test('有効期限の境界は pruneDirectives と同じで、壊れた指令は閉じず警告する', () => {
  const exact = { id: 'exact', expiresAt: new Date(sweepNow).toISOString() };
  const f = sweepFixture([dirtyPr(1), dirtyPr(2), dirtyPr(3)], {
    1: [exact], 2: { notDirectives: [] }, 3: [expiredDirective('old')],
  });
  const result = sweepDirectivePrs(f.options);
  assert.deepEqual(result.carryOver, [exact]);
  assert.deepEqual(result.closedExpired, [3]);
  assert.match(result.warnings[0], /PR #2/);
});

test('一覧・main読込の失敗は警告として返しPRを閉じない', () => {
  for (const failAt of ['listOpenPrs', 'readPrDirectives']) {
    const f = sweepFixture([dirtyPr(1)], { 1: [expiredDirective('old')] });
    const result = sweepDirectivePrs({ ...f.options, [failAt]: () => { throw new Error('gh unavailable'); } });
    assert.deepEqual(f.closed, []);
    assert.deepEqual(result.carryOver, []);
    assert.match(result.warnings[0], /warn: sweep: gh unavailable/);
  }
});

test('PRの読込・クローズ失敗でも残りのPRを処理する', () => {
  const f = sweepFixture([dirtyPr(1), dirtyPr(2), dirtyPr(3)], {
    1: [], 2: [expiredDirective('old')], 3: [activeDirective('carry')],
  });
  const result = sweepDirectivePrs({ ...f.options,
    readPrDirectives: pr => { if (pr?.number === 1) throw new Error('read failed'); return f.options.readPrDirectives(pr); },
    closePr: () => { throw new Error('close failed'); },
  });
  result.finalizeCarried({ number: 99 });
  assert.deepEqual(result.closedExpired, []);
  assert.deepEqual(result.closedCarried, []);
  assert.deepEqual(result.carryOver.map(item => item.id), ['carry']);
  assert.equal(result.warnings.length, 3);
});

function mockedSweepPush(t, overrides = {}) {
  const repo = tempRepo();
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const home = path.join(repo, 'home');
  const dir = path.join(home, '.claude', 'fleet-directives-repo');
  const events = [], closed = [], publications = [], logs = [];
  const base = overrides.mainDirectives || [];
  const options = {
    repo, home, now: () => sweepNow, hostname: 'MOCK', randomInt: () => 42,
    listOpenPrs: () => [dirtyPr(1), dirtyPr(2)],
    readPrDirectives: () => [activeDirective('carry'), activeDirective('carry'), expiredDirective('expired')],
    closePr: (pr, comment) => { events.push('close'); closed.push({ number: pr.number, comment }); },
    log: message => logs.push(message),
    spawnSync: (command, args, opts) => {
      assert.equal(command, 'git');
      assert.equal(opts.shell, false);
      assert.equal(opts.windowsHide, true);
      events.push(args);
      if (args[0] === 'clone') {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'fleet-directives.json'), JSON.stringify({ version: 1, directives: base }));
      }
      const stdout = args[0] === 'show' ? JSON.stringify({ directives: base }) : '';
      return { status: 0, stdout };
    },
    publishPr: args => {
      assert.deepEqual(closed, []);
      events.push('publish');
      publications.push({ ...args, directives: JSON.parse(fs.readFileSync(path.join(dir, 'fleet-directives.json'), 'utf8')).directives });
      return { number: 99, url: 'https://github.com/x/y/pull/99' };
    },
    ...overrides,
  };
  return { repo, home, dir, events, closed, publications, logs, options };
}

test('--push は新規指令と carryOver を同じPRへ書き、成功後だけ旧PRを閉じる', async t => {
  const f = mockedSweepPush(t, { mainDirectives: [activeDirective('main'), activeDirective('main')] });
  const result = await main(legacySendArgs, f.options);
  assert.deepEqual(f.publications[0].directives.map(item => item.id), ['main', 'carry', result.id]);
  assert.match(f.publications[0].body, /取り込んだ指令ID:\n- carry/);
  assert.deepEqual(result.sweep.closedCarried, [1, 2]);
  assert.ok(f.events.indexOf('publish') < f.events.indexOf('close'));
  assert.ok(f.closed.every(item => item.comment.includes('#99 に取り込み')));
});

for (const fail of ['throw', 'null', 'commit']) {
  test(`新PR作成失敗(${fail})では carryOver の旧PRを閉じず後片付けする`, async t => {
    const f = mockedSweepPush(t);
    if (fail === 'commit') {
      const run = f.options.spawnSync;
      f.options.spawnSync = (cmd, args, opts) => args.includes('commit') ? { status: 1, stderr: 'commit failed' } : run(cmd, args, opts);
    } else {
      f.options.publishPr = () => { if (fail === 'throw') throw new Error('publish failed'); return null; };
    }
    await assert.rejects(() => main(legacySendArgs, f.options), /push failed/);
    assert.deepEqual(f.closed, []);
    assert.deepEqual(f.events.slice(-4).map(args => args.slice(0, 2)), [
      ['checkout', '-f'], ['reset', '--hard'], ['clean', '-fd'], ['branch', '-D'],
    ]);
    assert.equal(fs.existsSync(path.join(f.home, '.claude', 'fleet-directives.lock')), false);
  });
}

test('--sweep は新規指令なしで複数の競合PRを1本にまとめる', async t => {
  const f = mockedSweepPush(t);
  const result = await main(['--sweep', '--legacy-github'], f.options);
  assert.equal(f.publications.length, 1);
  assert.deepEqual(f.publications[0].directives, [activeDirective('carry')]);
  assert.deepEqual(result.closedCarried, [1, 2]);
  assert.equal(result.pr, 'https://github.com/x/y/pull/99');
});

test('--sweep は期限切れだけならPRを作成しない', async t => {
  const f = mockedSweepPush(t, { readPrDirectives: () => [expiredDirective('old')] });
  const result = await main(['--sweep', '--legacy-github'], f.options);
  assert.deepEqual(result.closedExpired, [1, 2]);
  assert.equal(f.publications.length, 0);
  assert.equal(f.events.some(args => Array.isArray(args) && args.includes('commit')), false);
});

test('--sweep --dry-run は計画のみ返しファイル・git・クローズ・ロックを変更しない', async t => {
  const f = mockedSweepPush(t, {
    listOpenPrs: () => [dirtyPr(1), dirtyPr(2), dirtyPr(3)],
    readPrDirectives: pr => !pr ? [{ id: 'main' }] : pr.number === 1 ? [expiredDirective('old')]
      : pr.number === 2 ? [activeDirective('carry')] : [{ id: 'main' }],
  });
  const before = fs.readFileSync(path.join(f.repo, 'fleet-directives.json'), 'utf8');
  const result = await main(['--sweep', '--dry-run', '--legacy-github'], { ...f.options,
    acquireLock: () => assert.fail('dry-run acquired a lock'),
  });
  result.finalizeCarried({ number: 99 });
  assert.deepEqual(result.plan.map(item => item.action), ['closedExpired', 'carry', 'closedMerged']);
  assert.deepEqual(result.carryOver.map(item => item.id), ['carry']);
  assert.deepEqual(result.closedExpired, []);
  assert.deepEqual(result.closedMerged, []);
  assert.deepEqual(f.events, []);
  assert.deepEqual(f.closed, []);
  assert.equal(fs.existsSync(f.home), false);
  assert.equal(fs.readFileSync(path.join(f.repo, 'fleet-directives.json'), 'utf8'), before);
});

test('sweep の gh 失敗は warn で返し新規指令の配信を止めない', async t => {
  const f = mockedSweepPush(t, { listOpenPrs: () => { throw new Error('gh unavailable'); } });
  const result = await main(legacySendArgs, f.options);
  assert.deepEqual(f.publications[0].directives.map(item => item.id), [result.id]);
  assert.match(result.sweep.warnings[0], /gh unavailable/);
  assert.match(f.logs[0], /warn/);
});

test('取り込み後のクローズ失敗は新PRの成功と警告を返す', async t => {
  const f = mockedSweepPush(t, { closePr: () => { throw new Error('close failed'); } });
  const result = await main(legacySendArgs, f.options);
  assert.equal(result.pr, 'https://github.com/x/y/pull/99');
  assert.equal(result.sweep.warnings.length, 2);
  assert.deepEqual(result.sweep.closedCarried, []);
});

test('gh adapter は全ページを読み、固定HEADから取得し、ブランチを削除せずコメント付きで閉じる', () => {
  const calls = [];
  const result = sweepDirectivePrs({ repo: 'mock-repo', now: sweepNow,
    spawnSync: (command, args, options) => {
      assert.equal(command, 'gh');
      assert.equal(options.cwd, 'mock-repo');
      assert.equal(options.shell, false);
      assert.equal(options.windowsHide, true);
      assert.ok(options.timeout > 0);
      calls.push(args);
      let output;
      if (args[0] === 'repo') output = { nameWithOwner: 'x/y' };
      else if (args[1] === 'graphql') {
        assert.ok(args.includes('--paginate')); assert.ok(args.includes('--slurp'));
        output = [1, 2].map(number => ({ data: { repository: { pullRequests: {
          nodes: [{ ...dirtyPr(number), headRefOid: `sha${number}` }],
        } } } }));
      } else if (args[0] === 'api') {
        const directives = args.includes('ref=main') || args.includes('ref=sha2') ? [{ id: 'main' }] : [expiredDirective('old')];
        output = { encoding: 'base64', content: Buffer.from(JSON.stringify({ directives })).toString('base64') };
      } else {
        assert.deepEqual(args.slice(0, 2), ['pr', 'close']);
        assert.ok(args.includes('--comment'));
        assert.ok(!args.includes('--delete-branch'));
        return { status: 0, stdout: '' };
      }
      return { status: 0, stdout: JSON.stringify(output) };
    },
  });
  assert.deepEqual(result.closedExpired, [1]);
  assert.deepEqual(result.closedMerged, [2]);
  assert.deepEqual(result.warnings, []);
  assert.ok(calls.some(args => args.includes('ref=sha1')));
  assert.ok(calls.some(args => args.includes('ref=sha2')));
});

// ---------------------------------------------------------------------------
// Drive 書き込みの試験（ネットワークに出ないモック）
// ---------------------------------------------------------------------------

test('--push（既定・Drive）は readFromDrive と writeToDrive を呼ぶ', async t => {
  const repo = tempRepo();
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const home = path.join(repo, 'home');
  let readCalled = false, writeCalled = false;
  const result = await main(['--kind', 'status', '--why', '点検', '--push'], {
    repo, home,
    getDriveToken: async () => 'tok-drive-test',
    driveApi: async (token, url, opts) => {
      if (opts?.method === 'PATCH' || url.includes('upload')) {
        writeCalled = true;
        return { ok: true, status: 200, headers: { get: () => '"etag-drive"' }, text: async () => '{}', json: async () => ({}) };
      }
      // readFromDrive の最初の呼び出し
      if (url.includes('alt=media')) {
        readCalled = true;
        return { ok: true, status: 200, headers: { get: () => '"etag-drive"' }, text: async () => JSON.stringify({ version: 1, directives: [] }), json: async () => ({}) };
      }
      // readConfig 用のフォルダ/ファイル検索（フォールバック）
      return { ok: true, status: 200, headers: { get: () => '"etag-drive"' }, text: async () => JSON.stringify({ files: [] }), json: async () => ({ files: [] }) };
    },
    readFromDrive: async ({ home, repoDir }) => {
      readCalled = true;
      return { data: { version: 1, directives: [{ id: 'existing' }] }, etag: '"etag-old"', fileId: 'file-drive', folderId: 'folder-drive' };
    },
    writeToDrive: async (payload, opts) => {
      writeCalled = true;
      assert.ok(payload.directives.some(d => d.id === 'existing'));
      assert.ok(payload.directives.some(d => d.why === '点検'));
      return { fileId: 'file-drive', etag: '"etag-new"' };
    },
  });
  assert.equal(readCalled, true);
  assert.equal(writeCalled, true);
  assert.ok(result.fileId);
  assert.ok(result.etag);
});

test('Drive 書き込みのエラーは main から投げ直される', async t => {
  const repo = tempRepo();
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const home = path.join(repo, 'home');
  await assert.rejects(() => main(['--kind', 'status', '--why', 'etag衝突試験', '--push'], {
    repo, home,
    getDriveToken: async () => 'tok-etag',
    readFromDrive: async () => {
      return { data: { version: 1, directives: [{ id: 'base' }] }, etag: '"etag-stale"', fileId: 'file-1', folderId: 'folder-1' };
    },
    writeToDrive: async () => {
      throw Object.assign(new Error('Drive 書き込み失敗 (412): conflict'), { status: 412 });
    },
    driveMaxRetries: 1,
  }), /Drive 書き込み失敗/);
});

test('--legacy-github を付けない --sweep は Drive へ書き込む', async t => {
  const repo = tempRepo();
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const home = path.join(repo, 'home');
  // --sweep without --legacy-github goes to Drive path
  const result = await main(['--sweep', '--push'], {
    repo, home,
    getDriveToken: async () => 'tok-sweep-drive',
    readFromDrive: async () => ({ data: { version: 1, directives: [] }, etag: '"e1"', fileId: 'f1', folderId: 'g1' }),
    writeToDrive: async (payload) => ({ fileId: 'f1', etag: '"e2"' }),
  });
  assert.ok(result.fileId);
});