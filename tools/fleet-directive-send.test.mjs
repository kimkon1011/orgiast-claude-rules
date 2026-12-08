import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  clearStaleIndexLock, directiveBranchName, directiveId, main, pruneDirectives, resolvePushRepo, STALE_INDEX_LOCK_MS,
} from './fleet-directive-send.mjs';

function tempRepo() {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-send-'));
  fs.writeFileSync(path.join(repo, 'fleet-directives.json'), JSON.stringify({ version: 1, directives: [] }));
  return repo;
}

test('--why 無しは失敗し、ファイルを書き換えない', () => {
  const repo = tempRepo();
  const before = fs.readFileSync(path.join(repo, 'fleet-directives.json'), 'utf8');
  assert.throws(() => main(['--kind', 'status'], { repo }), /--why は必須/);
  assert.equal(fs.readFileSync(path.join(repo, 'fleet-directives.json'), 'utf8'), before);
});

test('id は同時刻・同 kind でも乱数で毎回ユニーク', () => {
  const date = new Date('2026-09-02T12:34:56Z');
  assert.notEqual(directiveId('status', date, () => 1), directiveId('status', date, () => 2));
  assert.match(directiveId('prompt', date, () => 42), /^prompt-20260902-123456-0042$/);
});

test('prompt 本文は --body-file からそのまま読み期限を付ける', () => {
  const repo = tempRepo();
  const body = path.join(repo, 'prompt.md');
  fs.writeFileSync(body, 'run `literal`\n');
  const directive = main(['--kind', 'prompt', '--targets', 'PC', '--why', '点検', '--body-file', body, '--expires-hours', '24'], { repo, randomInt: () => 7 });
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

const sendArgs = ['--kind', 'status', '--why', '点検', '--push'];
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

test('指令は fleet-directives/<host>-<時刻> へ push し main を変更せず publishSeatPr を呼ぶ', t => {
  const f = fixture(t), calls = [];
  const d = main(sendArgs, { ...publishOptions(f), repo: f.execTree, home: f.home, hostname: 'PC 011/テスト',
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

test('publishSeatPr が null を返したら protected-branch を含む例外で止まり main を変更しない', t => {
  const f = fixture(t);
  assert.throws(() => main(sendArgs, { repo: f.execTree, home: f.home, hostname: 'TEST-PC',
    spawnSync: checkedSpawn, publishPr: () => null,
  }), /push failed: protected-branch/);
  assert.deepEqual(ids(f.bare), []);
  assert.equal(git(f.dedicated, 'symbolic-ref', '--short', 'HEAD'), 'main');
  assert.equal(git(f.dedicated, 'status', '--porcelain'), '');
  assert.equal(git(f.dedicated, 'branch', '--list', 'fleet-directives/*'), '');
});

test('publishSeatPr が失敗したら protected-branch と理由を含む例外にする', t => {
  const f = fixture(t);
  for (const reason of ['base の push 権限なし', 'base の push 権限なし\n詳細']) {
    assert.throws(() => main(sendArgs, { repo: f.execTree, home: f.home, hostname: `TEST-PC-${reason.length}`,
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

test('--prune --push も専用ブランチと PR で配信し main の指令を保持する', t => {
  const f = fixture(t);
  fs.writeFileSync(path.join(f.seed, 'fleet-directives.json'), JSON.stringify({ version: 1, directives: [{ id: 'processed', processed: true }, { id: 'active' }] }));
  git(f.seed, 'commit', '-am', 'prune fixture');
  git(f.seed, 'push', 'origin', 'main');
  const d = main(['--prune', '--push'], { ...publishOptions(f), repo: f.seed, home: f.home, spawnSync: checkedSpawn });
  assert.deepEqual(d, { pruned: true, branch: f.published[0].branch, pr: 'https://github.com/x/y/pull/1' });
  assert.equal(f.published[0].base, 'main'); assert.equal(f.published[0].title, 'fleet: prune directives');
  assert.deepEqual(ids(f.bare, d.branch), ['active']);
  assert.deepEqual(ids(f.bare), ['processed', 'active']);
  assert.equal(git(f.dedicated, 'symbolic-ref', '--short', 'HEAD'), 'main');
  assert.equal(git(f.dedicated, 'status', '--porcelain'), '');
});

test('detached HEAD は専用 main クローン経由で配信し実行ツリーを汚さない', t => {
  const f = fixture(t);
  const before = git(f.execTree, 'rev-parse', 'HEAD');
  const d = main(sendArgs, { ...publishOptions(f), repo: f.execTree, home: f.home, randomInt: () => 1, spawnSync: checkedSpawn });
  assert.deepEqual(ids(f.bare, d.branch), [d.id]);
  assert.deepEqual(ids(f.bare), []);
  assert.equal(git(f.execTree, 'status', '--porcelain'), '');
  assert.equal(git(f.execTree, 'rev-parse', 'HEAD'), before);
  assert.equal(git(f.dedicated, 'symbolic-ref', '--short', 'HEAD'), 'main');
  assert.equal(git(f.bare, 'show', '-s', '--format=%an <%ae>', d.branch), 'Fleet Directive <fleet-directive@localhost>');
});

test('push 直前の競合は一度だけ再試行し両方の指令を保持する', t => {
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
  const d = main(sendArgs, { ...publish, repo: f.execTree, home: f.home, spawnSync: checkedSpawn });
  assert.equal(pushes, 1);
  assert.deepEqual(ids(f.bare, d.branch), [d.id]);
  assert.deepEqual(ids(f.bare), ['concurrent']);
  assert.equal(git(f.dedicated, 'status', '--porcelain'), '');
});

test('既存専用クローンの origin が不通でも残骸を消して例外を返す', t => {
  const f = fixture(t);
  resolvePushRepo({ repo: f.execTree, home: f.home });
  fs.writeFileSync(path.join(f.dedicated, 'fleet-directives.json'), 'abandoned');
  fs.writeFileSync(path.join(f.dedicated, 'leftover'), 'abandoned');
  git(f.dedicated, 'remote', 'set-url', 'origin', path.join(f.root, 'missing.git'));
  assert.throws(() => main(sendArgs, { ...publishOptions(f), repo: f.execTree, home: f.home }), /fleet-directive-send: push failed:/);
  assert.equal(git(f.dedicated, 'status', '--porcelain'), '');
  assert.deepEqual(ids(f.bare), []);
});

test('専用クローンの tracked 変更と origin/main の更新が競合しても配信して clean に戻る', t => {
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

  const d = main(sendArgs, { ...publishOptions(f), repo: f.execTree, home: f.home, spawnSync: checkedSpawn });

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

test('main 上でも専用クローン経由で push し他の staged/unstaged 差分を保存する', t => {
  const f = fixture(t);
  fs.writeFileSync(path.join(f.seed, 'other'), 'staged');
  git(f.seed, 'add', 'other');
  fs.writeFileSync(path.join(f.seed, 'other'), 'unstaged');
  const before = git(f.seed, 'status', '--porcelain');
  assert.deepEqual(resolvePushRepo({ repo: f.seed, home: f.home }), { dir: f.seed, dedicated: false });
  const d = main(sendArgs, { ...publishOptions(f), repo: f.seed, home: f.home });
  assert.deepEqual(ids(f.bare, d.branch), [d.id]);
  assert.deepEqual(ids(f.bare), []);
  assert.equal(git(f.seed, 'status', '--porcelain'), before);
  assert.equal(git(f.seed, 'show', ':other'), 'staged');
  assert.equal(fs.readFileSync(path.join(f.seed, 'other'), 'utf8'), 'unstaged');
  assert.equal(fs.existsSync(f.dedicated), true);
});

for (const phase of ['add', 'commit', 'push', 'retry']) {
  test(`${phase} 失敗でも専用クローンは clean に戻る`, t => {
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
    assert.throws(() => main(sendArgs, { ...publish, repo: f.execTree, home: f.home, spawnSync: injected }), /fleet-directive-send: push failed: [^\n]+$/);
    assert.equal(git(f.dedicated, 'status', '--porcelain'), '');
    assert.equal(git(f.dedicated, 'rev-parse', 'HEAD'), git(f.bare, 'rev-parse', 'main'));
    assert.equal(pushes, phase === 'retry' || phase === 'push' ? 1 : 0);
  });
}

for (const phase of ['commit', 'push']) {
  test(`main で ${phase} 失敗時も他の変更を保存し指令ファイルの差分を消す`, t => {
    const f = fixture(t);
    fs.writeFileSync(path.join(f.seed, 'other'), 'staged');
    git(f.seed, 'add', 'other');
    fs.writeFileSync(path.join(f.seed, 'other'), 'unstaged');
    const before = git(f.seed, 'status', '--porcelain');
    const publish = phase === 'push'
      ? { publishPr: () => { throw new Error('forced failure'); } }
      : publishOptions(f);
    assert.throws(() => main(sendArgs, {
      ...publish, repo: f.seed, home: f.home,
      spawnSync: (command, args, options) => args.includes(phase)
        ? { status: 1, stderr: 'forced failure' } : checkedSpawn(command, args, options),
    }), /push failed/);
    assert.equal(git(f.seed, 'status', '--porcelain'), before);
    assert.equal(git(f.seed, 'show', ':other'), 'staged');
    assert.equal(fs.readFileSync(path.join(f.seed, 'other'), 'utf8'), 'unstaged');
  });
}

test('main の競合再試行でも両指令と無関係な作業を保持する', t => {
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
  const d = main(sendArgs, {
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

test('専用クローンの残留 index.lock があっても push 前に rename して配信できる', t => {
  const f = fixture(t);
  resolvePushRepo({ repo: f.execTree, home: f.home });
  const lock = path.join(f.dedicated, '.git', 'index.lock');
  fs.writeFileSync(lock, '');
  const old = new Date(Date.now() - STALE_INDEX_LOCK_MS - 60_000);
  fs.utimesSync(lock, old, old);
  const logs = [];
  const d = main(sendArgs, {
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

test('resolve 後に残った index.lock も fetch 前に rename して配信できる', t => {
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
  const d = main(sendArgs, {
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
