import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { recover, withRescueLock } from './nightly-tree-recover.mjs';
import { syncEol } from './nightly-eol.mjs';
import { main as alert } from './repo-sync-stuck-alert.mjs';

const journal = 'outputs/sample/comparison-log.jsonl';
const runner = 'telegram-desk-runner/.desk-runner/cmds.jsonl';
const ignore = fs.readFileSync(new URL('../.gitignore', import.meta.url));
function fixture(t, upstream = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'recover-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const tree = path.join(home, '.claude', 'nightly-repo');
  fs.mkdirSync(tree, { recursive: true });
  const env = { ...process.env, HOME: home, USERPROFILE: home, ORGIAST_NIGHTLY_REPO: tree };
  const run = (cmd, args) => execFileSync(cmd, args, { cwd: tree, env, encoding: 'utf8', stdio: 'pipe', windowsHide: true });
  const git = (...args) => run('git', args).trimEnd();
  const write = (name, data) => {
    const file = path.join(tree, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
  };
  git('init', '-b', 'main');
  git('config', 'user.name', 'test');
  git('config', 'user.email', 'test');
  git('config', 'core.autocrlf', 'false');
  write('sample', 'before\r\n');
  write('work', 'before');
  write('landed', 'before');
  write('lines', 'first\nmiddle\nlast\n');
  write('binary', Buffer.from([0, 1]));
  git('add', '.');
  write('.gitattributes', 'sample text eol=crlf\n');
  git('add', '.gitattributes');
  git('commit', '-m', 'base');
  git('add', '--renormalize', '.');
  write('.gitignore', ignore);
  write('landed', 'after');
  for (const [name, bytes] of Object.entries(upstream)) write(name, bytes);
  git('add', '.');
  git('commit', '-m', 'upstream');
  git('init', '--bare', path.join(home, 'remote'));
  git('remote', 'add', 'origin', path.join(home, 'remote'));
  git('push', 'origin', 'main');
  git('switch', '-c', 'rescue/local', 'HEAD~1');
  git('branch', '-f', 'main', 'HEAD');
  git('config', 'core.autocrlf', 'true');
  git('config', 'core.safecrlf', 'true');
  write('sample', 'before\n');
  const apply = () => recover(tree, home, { apply: true });
  const reset = (push = false) => recover(tree, home, { apply: true, reset: true, push });
  const read = name => fs.readFileSync(path.join(tree, name), 'utf8');
  const hook = (name, body) => {
    const hooks = path.join(home, 'hooks');
    fs.mkdirSync(hooks, { recursive: true });
    git('config', 'core.hooksPath', hooks);
    fs.writeFileSync(path.join(hooks, name), '#!/bin/sh\n' + body + '\n', { mode: 0o700 });
  };
  const sync = () => JSON.parse(run(process.execPath, [fileURLToPath(new URL('./nightly-rescue.mjs', import.meta.url)), tree, home, '--sync-main']));
  const cli = (...args) => run(process.execPath, [fileURLToPath(new URL('./nightly-tree-recover.mjs', import.meta.url)), ...args]);
  return { tree, home, git, write, run, apply, reset, read, hook, sync, cli };
}

test('runtime journals are ignored while ordinary work remains visible', t => {
  const { git, write } = fixture(t);
  write('.gitignore', ignore);
  for (const name of [runner, journal, 'outputs/sample/discrepancies.jsonl']) {
    write(name, 'entry');
    assert.equal(git('check-ignore', name), name);
  }
  write('outputs/sample/source', 'new');
  assert.match(git('status', '--porcelain', '-uall'), /outputs\/sample\/source/);
});

test('dead and expired rescue locks clear, a live owner retains its lock', async t => {
  const { home } = fixture(t);
  const file = path.join(home, 'state');
  const lock = file + '.lock';
  const events = [];
  const run = () => withRescueLock(file, step => events.push(step), () => true);
  for (const [pid, time] of [[2147483647, Date.now()], [process.pid, Date.now() - 3600000]]) {
    fs.writeFileSync(lock, JSON.stringify({ pid, time }));
    assert.equal(await run(), true);
    assert.equal(events.at(-1), 'RESCUE_LOCK_STALE_CLEARED');
  }
  await withRescueLock(file, assert.fail, async () => {
    assert.equal(JSON.parse(fs.readFileSync(lock)).pid, process.pid);
    assert.equal((await run()).clean, false);
    assert.ok(fs.existsSync(lock));
  });
});

test('safecrlf accepts LF worktree under CRLF checkout policy', t => {
  const { tree, git } = fixture(t);
  assert.match(git('ls-files', '--eol'), /i\/crlf\s+w\/lf/);
  assert.equal(syncEol(tree), 1);
  assert.equal(git('config', 'core.safecrlf'), 'true');
});

test('dry-run classifies five groups without writing even the index', t => {
  const { tree, write, run } = fixture(t);
  write('work', 'local');
  write('landed', 'after');
  write('new', 'new');
  write(journal, 'journal');
  const snapshot = () => fs.readdirSync(tree, { recursive: true }).map(p => [p, fs.statSync(path.join(tree, p)).mtimeMs]);
  const before = snapshot();
  const cli = fileURLToPath(new URL('./nightly-tree-recover.mjs', import.meta.url));
  for (const args of [[], ['--dry-run']]) {
    const { carry, ...legacy } = JSON.parse(run(process.execPath, [cli, ...args]));
    assert.deepEqual(carry.local_keep, { count: 2, paths: ['work', 'new'] });
    assert.deepEqual(Object.values(legacy),
      [['sample'], [journal], ['landed'], ['work'], ['new'], []]);
    assert.deepEqual(snapshot(), before);
  }
});

test('nested rescue preserves both layers and journals before fast-forward', t => {
  const { git, tree, write, reset } = fixture(t);
  write('work', 'staged');
  git('add', 'work');
  write('work', 'working');
  write('new', 'new');
  write(runner, 'local');
  write(journal, 'local');
  const result = reset(true);
  assert.equal(result.clean, true);
  assert.equal(git('branch', '--show-current'), 'main');
  assert.equal(git('rev-parse', 'HEAD'), git('rev-parse', 'origin/main'));
  assert.equal(git('show', result.branch + '^:work'), 'staged');
  assert.equal(git('show', result.branch + ':work'), 'working');
  assert.equal(git('show', result.branch + ':new'), 'new');
  assert.match(fs.readFileSync(result.patch, 'utf8'), /working/);
  for (const name of [runner, journal]) assert.equal(fs.readFileSync(path.join(tree, name), 'utf8'), 'local');
  assert.equal(git('status', '--porcelain'), '');
});

for (const failure of ['push', 'patch', 'changed', 'secret']) test('preserve original tree on ' + failure, t => {
  const { git, tree, home, write, reset, hook } = fixture(t);
  const apply = () => reset(true);
  write('work', 'staged');
  git('add', 'work');
  write('work', 'work');
  write('new', 'new');
  if (failure === 'secret') write('.env', 'local');
  if (failure === 'patch') fs.writeFileSync(path.join(home, '.claude', 'rescue-patches'), 'occupied');
  if (failure === 'push') git('remote', 'set-url', '--push', 'origin', path.join(home, 'missing'));
  if (failure === 'changed') {
    hook('pre-push', 'printf concurrent > work');
  }
  const before = fs.readFileSync(path.join(tree, '.git/index'));
  if (failure === 'secret') assert.deepEqual(apply().excluded, ['.env']);
  else assert.throws(apply);
  assert.deepEqual(fs.readFileSync(path.join(tree, '.git/index')), before);
  assert.equal(git('branch', '--show-current'), 'rescue/local');
  assert.equal(fs.readFileSync(path.join(tree, 'work'), 'utf8'), failure === 'changed' ? 'concurrent' : 'work');
  assert.equal(fs.readFileSync(path.join(tree, 'new'), 'utf8'), 'new');
});

test('two hours of lag sends one info until verified sync', async t => {
  const { home, tree } = fixture(t);
  const items = [];
  const send = async (_, item) => { items.push(item.kind); return { delivered: 'session-inbox' }; };
  const run = (minute, event = '--lagging') => alert([event, tree, home, path.join(home, 'state'), 'preserved'],
    { now: Date.now() + minute * 60000, notifyKim: send });
  await run(0);
  await run(119);
  assert.deepEqual(items, []);
  await run(120);
  await run(600);
  assert.deepEqual(items, ['info']);
  await run(601, '--synced');
  await run(602);
  await run(722);
  assert.deepEqual(items, ['info', 'info']);
});

test('bootstrap helper protects previously tracked journals during upstream removal', t => {
  const { home, tree, git, write, run, hook } = fixture(t);
  write(journal, 'initial');
  git('add', journal);
  git('commit', '-m', 'old journal');
  write(journal, 'local append');
  write('work', 'saved');
  hook('reference-transaction', 'if test "$1" = prepared && grep -q "refs/heads/main$"; then printf more >> ' + journal + '; fi');
  const cli = fileURLToPath(new URL('./nightly-rescue.mjs', import.meta.url));
  const result = JSON.parse(run(process.execPath, [cli, tree, home, '--sync-main']));
  assert.equal(result.clean, true, JSON.stringify(result.events));
  assert.equal(git('branch', '--show-current'), 'main');
  assert.equal(fs.readFileSync(path.join(tree, journal), 'utf8'), 'local appendmore');
  assert.equal(git('status', '--porcelain'), ' M work');
});

function occupiedMain(t) {
  const f = fixture(t);
  const { home, git, write } = f;
  const other = path.join(home, 'other');
  git('worktree', 'add', other, 'main');
  const elsewhere = (...args) => git('-C', other, ...args);
  const work = path.join(other, 'work');
  fs.writeFileSync(work, 'only on main');
  elsewhere('commit', '-am', 'local main work');
  fs.writeFileSync(work, 'staged elsewhere');
  elsewhere('add', 'work');
  fs.writeFileSync(work, 'unstaged elsewhere');
  const dir = elsewhere('rev-parse', '--absolute-git-dir');
  const snapshot = () => ({
    main: git('rev-parse', 'refs/heads/main'),
    head: fs.readFileSync(path.join(dir, 'HEAD')),
    index: fs.readFileSync(path.join(dir, 'index')),
    files: fs.readdirSync(other).map(name => [name, fs.readFileSync(path.join(other, name))]),
    remote: git('ls-remote', 'origin'),
  });
  const before = snapshot();
  write('work', 'keep here');
  return { ...f, unchanged() {
    assert.deepEqual(snapshot(), before);
    assert.equal(git('for-each-ref', '--format=%(refname)', 'refs/heads/rescue/local-main-*'), '');
  } };
}

test('apply detaches once when another worktree owns divergent main', t => {
  const { git, cli, read, unchanged } = occupiedMain(t);
  const output = cli('--apply').trimEnd().split(/\r?\n/);
  const result = JSON.parse(output.pop());
  assert.equal(result.clean, true);
  assert.equal(result.detached, true);
  assert.ok(output.includes('RESCUE_CARRIED 1'));
  assert.deepEqual(result.groups.local_keep, ['work']);
  assert.equal(git('branch', '--show-current'), '');
  assert.equal(git('rev-parse', 'HEAD'), git('rev-parse', 'origin/main'));
  assert.equal(read('work'), 'keep here');
  assert.equal(read('landed'), 'after');
  unchanged();
  const again = JSON.parse(cli('--apply').trimEnd().split('\n').at(-1));
  assert.equal(again.clean, true);
  assert.equal(again.patch, undefined);
  assert.equal(again.detached, undefined);
  assert.equal(read('work'), 'keep here');
  unchanged();
});

test('reset detaches without moving occupied main and skips an already clean detached HEAD', t => {
  const { git, reset, unchanged } = occupiedMain(t);
  assert.equal(reset().detached, true);
  assert.equal(git('branch', '--show-current'), '');
  assert.equal(git('rev-parse', 'HEAD'), git('rev-parse', 'origin/main'));
  const again = reset();
  assert.equal(again.clean, true);
  assert.equal(again.detached, undefined);
  unchanged();
});

for (const detached of [false, true]) {
  test('index change before read-tree restores ' + (detached ? 'detached HEAD' : 'original branch'), t => {
    const { git, hook, apply, read, unchanged } = occupiedMain(t);
    if (detached) git('switch', '--detach');
    const head = git('rev-parse', 'HEAD');
    const before = ['work', 'landed', 'sample'].map(read);
    // Stage a concurrent edit after detaching, before the final index check.
    hook('reference-transaction', 'if test "$1" = committed && grep -q " HEAD$"; then git add work; fi');
    assert.throws(apply, /index changed during recovery/);
    assert.equal(git('branch', '--show-current'), detached ? '' : 'rescue/local');
    assert.equal(git('rev-parse', 'HEAD'), head);
    assert.deepEqual(['work', 'landed', 'sample'].map(read), before);
    assert.equal(git('show', ':work'), 'keep here');
    unchanged();
  });
}

test('late ref lock failure restores the branch, index and working bytes', t => {
  const { tree, write, apply, git, hook } = fixture(t, { 'fresh/dir/new': 'added' });
  write('work', 'staged');
  git('add', 'work');
  write('work', 'different');
  write('new', 'untracked');
  hook('reference-transaction', 'test "$1" != prepared');
  const read = p => fs.readFileSync(path.join(tree, p));
  const names = ['.git/index', '.git/HEAD', 'work', 'sample', 'new', 'landed'];
  const before = names.map(read);
  assert.throws(apply, /update-ref/);
  assert.deepEqual(names.map(read), before);
  assert.equal(fs.existsSync(path.join(tree, '.gitignore')), false);
  assert.equal(fs.existsSync(path.join(tree, 'fresh')), false);
});

test('EOL alone advances without creating another rescue branch', t => {
  const { apply, git } = fixture(t);
  assert.equal(apply().branch, undefined);
  assert.equal(git('branch', '--show-current'), 'main');
  assert.equal(git('ls-remote', 'origin', 'refs/heads/rescue/*'), '');
});

test('carry keeps local edits unstaged and saves a distinct staged version', t => {
  const { git, write, read, apply } = fixture(t);
  write('work', 'staged');
  git('add', 'work');
  write('work', 'local\r\n');
  const { clean, patch } = apply();
  assert.ok(clean);
  assert.equal(read('work'), 'local\r\n');
  assert.equal(git('rev-parse', 'HEAD'), git('rev-parse', 'origin/main'));
  assert.equal(git('diff', '--cached', '--name-only'), '');
  assert.match(fs.readFileSync(patch.replace(/\.patch$/, '-staged.patch'), 'utf8'), /\+staged/);
});

test('carry takes upstream over a CRLF-only change', t => {
  const { write, read, apply } = fixture(t, { lines: 'upstream\n' });
  write('lines', 'first\r\nmiddle\r\nlast\r\n');
  assert.ok(apply().groups.upstream_take.includes('lines'));
  assert.equal(read('lines'), 'upstream\n');
});

test('carry merges separate lines after normalizing CRLF', t => {
  const { write, read, apply, git } = fixture(t, { lines: 'first\nmiddle\nremote\n' });
  write('lines', 'local\r\nmiddle\r\nlast\r\n');
  const result = apply();
  assert.deepEqual(result.groups.three_way_merge, ['lines']);
  assert.equal(read('lines'), 'local\nmiddle\nremote\n');
  git('apply', '--cached', '--check', result.patch);
});

test('conflicts preserve files, index, refs and backups and log only five paths', t => {
  const changes = Object.fromEntries(Array.from({ length: 6 }, (_, i) => ['file' + i, 'remote']));
  const { git, write, tree, home, apply, sync } = fixture(t, changes);
  for (const name of Object.keys(changes)) write(name, 'local');
  write('work', 'staged');
  git('add', 'work');
  write('landed', 'different');
  const snapshot = () => [
    git('show-ref'), git('symbolic-ref', 'HEAD'), fs.readFileSync(path.join(tree, '.git/index')),
    fs.readdirSync(tree, { recursive: true }).filter(p => !p.startsWith('.git/') && fs.statSync(path.join(tree, p)).isFile())
      .map(p => [p, fs.readFileSync(path.join(tree, p))]),
    fs.readdirSync(path.join(home, '.claude')),
  ];
  const before = snapshot();
  const result = apply();
  assert.equal(result.clean, false);
  assert.equal(result.held.length, 7);
  assert.deepEqual(sync().events, [{ step: 'RESCUE_HELD_CONFLICT', message: '7 ' + result.held.slice(0, 5).join(' ') }]);
  assert.deepEqual(snapshot(), before);
});

test('untracked additions conflict only when upstream bytes differ', t => {
  const { apply, write, git } = fixture(t, { added: 'remote\n' });
  write('added', 'different');
  assert.deepEqual(apply().held, ['added']);
  write('added', 'remote\r\n');
  assert.ok(apply().groups.upstream_take.includes('added'));
  assert.equal(git('status', '--porcelain', '--', 'added'), '');
});

test('carry preserves untracked binary files and local deletions in the patch', t => {
  const { tree, write, git, apply } = fixture(t);
  write('new', Buffer.from([0, 13, 10]));
  fs.unlinkSync(path.join(tree, 'work'));
  const result = apply();
  assert.deepEqual(fs.readFileSync(path.join(tree, 'new')), Buffer.from([0, 13, 10]));
  assert.equal(git('status', '--porcelain'), ' D work\n?? new');
  git('-c', 'core.safecrlf=false', 'apply', '--cached', result.patch);
  assert.equal(git('rev-parse', ':new'), git('hash-object', '--no-filters', 'new'));
  assert.equal(git('ls-files', 'work'), '');
});

test('hourly and manual carry never push', t => {
  const { git, write, sync, cli, hook } = fixture(t);
  const before = git('ls-remote', 'origin');
  hook('pre-push', 'touch attempted; exit 1');
  write('work', 'local');
  assert.ok(sync().clean);
  cli('--apply');
  assert.equal(git('ls-remote', 'origin'), before);
  assert.equal(git('status', '--porcelain'), ' M work');
});

test('take-upstream resolves named conflicts and backs up both originals', t => {
  const { write, read, cli, home } = fixture(t, { added: 'remote' });
  write('added', 'new-local');
  write('landed', 'edited-local');
  cli('--apply', '--take-upstream', 'added', '--take-upstream', 'landed');
  assert.equal(read('added'), 'remote');
  assert.equal(read('landed'), 'after');
  const folder = path.join(home, '.claude', 'rescue-patches');
  const patch = fs.readFileSync(path.join(folder, fs.readdirSync(folder).find(p => p.endsWith('-carry.patch'))), 'utf8');
  assert.match(patch, /\+new-local/);
  assert.match(patch, /\+edited-local/);
});

test('two hourly runs at target create no extra backups', t => {
  const { home, write, apply, sync } = fixture(t);
  write('work', 'local');
  apply();
  const files = () => fs.readdirSync(path.join(home, '.claude', 'rescue-patches'));
  const before = files();
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(sync(), { clean: true, events: [{ step: 'RESCUE_CARRIED', message: '1' }] });
    assert.deepEqual(files(), before);
  }
});

test('carry never rewrites runtime journals', t => {
  const { write, tree, apply } = fixture(t);
  const names = [runner, journal, 'outputs/sample/discrepancies.jsonl'];
  for (const name of names) write(name, 'runtime');
  const snapshot = () => names.map(name => {
    const file = path.join(tree, name);
    return [name, fs.statSync(file).mtimeMs, fs.readFileSync(file)];
  });
  const before = snapshot();
  assert.ok(apply().clean);
  assert.deepEqual(snapshot(), before);
});

test('reset saves locally without push by default', t => {
  const { git, write, cli, read } = fixture(t);
  write('work', 'local');
  const result = JSON.parse(cli('--reset'));
  assert.equal(read('work'), 'before');
  assert.equal(git('show', result.branch + ':work'), 'local');
  assert.match(fs.readFileSync(result.patch, 'utf8'), /\+local/);
  assert.equal(git('ls-remote', 'origin', 'refs/heads/rescue/*'), '');
});

test('secret candidates carry locally and prevent explicit reset push', t => {
  const { git, write, apply, reset, read } = fixture(t);
  write('credentials.json', 'private-content');
  write('work', 'other');
  const result = apply();
  assert.ok(result.clean);
  assert.equal(read('credentials.json'), 'private-content');
  assert.match(fs.readFileSync(result.patch, 'utf8'), /private-content/);
  assert.doesNotMatch(fs.readFileSync(result.patch.replace(/patch$/, 'json'), 'utf8'), /private-content/);
  assert.equal(reset(true).clean, false);
  assert.equal(git('ls-remote', 'origin', 'refs/heads/rescue/*'), '');
});

test('binary edits, deletion versus change and out-of-scope collisions are held', t => {
  const { tree, apply, write } = fixture(t, { binary: Buffer.from([0, 2]), '_temp': 'up' });
  write('binary', Buffer.from([0, 3]));
  write('_temp', 'local');
  fs.unlinkSync(path.join(tree, 'landed'));
  assert.deepEqual(apply().held.sort(), ['_temp', 'binary', 'landed']);
});

test('out-of-scope additions remain untouched while ordinary updates proceed', t => {
  const { write, apply, read } = fixture(t);
  write('_temp', 'local');
  assert.ok(apply().clean);
  assert.equal(read('_temp'), 'local');
  assert.equal(read('landed'), 'after');
});

test('unrelated histories hold every ordinary path without a backup', t => {
  const { home, git, apply, write } = fixture(t);
  const unrelated = git('commit-tree', 'HEAD^{tree}', '-m', 'unrelated');
  git('update-ref', 'refs/remotes/origin/main', unrelated);
  write('extra', 'new');
  write(journal, 'entry');
  const result = apply();
  assert.equal(result.clean, false);
  assert.deepEqual(result.held.sort(), [...git('ls-files').split('\n'), 'extra'].sort());
  assert.ok(!fs.existsSync(path.join(home, '.claude', 'rescue-patches')));
});

test('local commits on main survive carry as unstaged work with local history', t => {
  const { git, write, read, apply } = fixture(t);
  git('switch', 'main');
  write('work', 'local-commit');
  git('add', 'work');
  git('commit', '-m', 'local change');
  const old = git('rev-parse', 'HEAD');
  assert.ok(apply().clean);
  assert.equal(git('rev-parse', 'HEAD'), git('rev-parse', 'origin/main'));
  assert.equal(read('work'), 'local-commit');
  assert.equal(git('for-each-ref', '--format=%(objectname)', 'refs/heads/rescue/local-main-*'), old);
  assert.equal(git('ls-remote', 'origin', 'refs/heads/rescue/*'), '');
});

test('failed carry backup leaves local edits and refs unchanged', t => {
  const { git, write, read, apply, home } = fixture(t);
  write('work', 'local');
  fs.writeFileSync(path.join(home, '.claude', 'rescue-patches'), 'occupied');
  const before = git('show-ref');
  assert.throws(apply);
  assert.equal(git('show-ref'), before);
  assert.equal(read('work'), 'local');
  assert.equal(read('landed'), 'before');
});
