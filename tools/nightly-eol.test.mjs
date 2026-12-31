import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { syncEol, installNightlySync } from './nightly-eol.mjs';
import { syncTree } from './sync-orgiast-main.mjs';
import { dirtyStatus } from './nightly-rescue.mjs';
import { createDirtyWorktreeGuard } from './dirty-worktree-guard.mjs';
import { wslInstalled } from './lib/wsl-present.mjs';

function fixture(t, autocrlf = 'false') {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'nightly-eol-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const tree = path.join(home, 'repo');
  fs.mkdirSync(tree);
  const git = (...args) => execFileSync('git', ['-C', tree, ...args], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  });
  git('init', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'core.autocrlf', 'false');
  git('config', 'core.safecrlf', 'false');
  const file = path.join(tree, 'sample file.ps1');
  fs.writeFileSync(file, 'original\r\n');
  git('add', '--', 'sample file.ps1');
  fs.writeFileSync(path.join(tree, '.gitattributes'), '*.ps1 text eol=crlf\n');
  git('add', '.gitattributes');
  git('commit', '-qm', 'CRLF in index');
  git('config', 'core.autocrlf', autocrlf);
  git('add', '--renormalize', '.');
  git('commit', '-qm', 'normalized upstream');
  git('remote', 'add', 'origin', tree);
  git('fetch', 'origin', 'main');
  git('checkout', '--detach', 'HEAD~1');
  // Force a fresh stat check even when checkout reused the same bytes.
  fs.utimesSync(file, new Date(100000), new Date(100000));
  assert.match(git('ls-files', '--eol'), /i\/crlf\s+w\/crlf\s+attr\/text eol=crlf/);
  assert.match(git('status', '--porcelain'), /^ M /);
  return { home, tree, git, file };
}

for (const value of ['false', 'true']) test('sync escapes throttled CRLF checkout, autocrlf=' + value, async t => {
  const { tree, home, git } = fixture(t, value);
  const dir = path.join(home, '.claude');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'nightly-rescue-state.json'), JSON.stringify({
    attempts: { [tree]: { [dirtyStatus(tree).hash]: Date.now() } }, notifications: {}, failures: [],
  }));
  const result = await syncTree(tree, home, { notify: async () => assert.fail() });
  assert.equal(result.clean, true, JSON.stringify(result));
  assert.equal(result.events.filter(e => e.step === 'EOL_NORMALIZED').length, 1);
  assert.equal(git('rev-parse', 'HEAD'), git('rev-parse', 'origin/main'));
  assert.equal(git('status', '--porcelain'), '');
  assert.equal(git('show', 'stash@{0}^2:sample file.ps1'), 'original\r\n');
  assert.equal(git('show', 'stash@{0}:sample file.ps1'), 'original\n');
});

for (const kind of ['content', 'staged', 'untracked']) test('EOL recovery preserves ' + kind, t => {
  const { tree, git, file } = fixture(t);
  if (kind === 'untracked') fs.writeFileSync(path.join(tree, '_precious'), 'local');
  else fs.writeFileSync(file, 'local\r\n');
  if (kind === 'staged') git('add', '.');
  const before = git('status', '--porcelain');
  assert.equal(syncEol(tree), 0);
  assert.equal(git('status', '--porcelain'), before);
  assert.equal(git('stash', 'list'), '');
  assert.equal(fs.readFileSync(kind === 'untracked' ? path.join(tree, '_precious') : file, 'utf8').trim(), 'local');
});

test('installed bootstrap can use its own helper before nightly-repo updates', t => {
  const { tree, home, git } = fixture(t);
  const dest = path.join(home, '.claude', 'tools');
  fs.mkdirSync(dest, { recursive: true });
  const ps = path.join(dest, 'nightly-bootstrap.ps1');
  fs.writeFileSync(ps, 'old');
  installNightlySync(fileURLToPath(new URL('.', import.meta.url)), home);
  assert.match(fs.readFileSync(ps, 'utf8'), /nightly-eol\.mjs/);
  git('add', '--renormalize', '.');
  assert.equal(execFileSync(process.execPath, [path.join(dest, 'nightly-eol.mjs'), tree], { encoding: 'utf8' }).trim(), '1');
  assert.equal(git('rev-parse', 'HEAD'), git('rev-parse', 'origin/main'));
  assert.equal(git('status', '--porcelain'), '');
});

test('missing Lxss does not leak reg.exe stderr to converge', () => {
  let stdio;
  assert.equal(wslInstalled({ platform: 'win32', regQuery(_cmd, _args, options) {
    stdio = options.stdio;
    throw Object.assign(new Error('missing registry key'), { status: 1 });
  } }), false);
  assert.deepEqual(stdio, ['ignore', 'pipe', 'ignore']);
});

test('shared launcher stops after EOL sync, before ordinary cleanup', t => {
  const { tree, home, git } = fixture(t);
  const logs = [];
  const guard = createDirtyWorktreeGuard({ home, syncEolOnly: syncEol, log: line => logs.push(line) });
  assert.equal(guard(tree), false);
  assert.match(logs.join('\n'), /EOL_NORMALIZED/);
  assert.equal(git('rev-parse', 'HEAD'), git('rev-parse', 'origin/main'));
  assert.equal(git('status', '--porcelain'), '');
});

test('Windows installed bootstrap logs recovery once against an older checkout', {
  skip: process.platform !== 'win32',
}, t => {
  const { tree, home, git } = fixture(t, 'true');
  const dest = path.join(home, '.claude', 'tools');
  fs.mkdirSync(dest, { recursive: true });
  fs.writeFileSync(path.join(dest, 'nightly-bootstrap.ps1'), 'old');
  installNightlySync(fileURLToPath(new URL('.', import.meta.url)), home);
  fs.writeFileSync(path.join(home, 'target.ps1'), 'exit 0\r\n');
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-Command', `Set-Variable HOME $env:USERPROFILE -Force
      & (Join-Path $HOME '.claude\\tools\\nightly-bootstrap.ps1') -Target (Join-Path $HOME 'target.ps1')`], {
    cwd: home, env: { ...process.env, HOME: home, USERPROFILE: home, ORGIAST_NIGHTLY_REPO: tree },
    stdio: 'pipe', timeout: 90000,
  });
  const logs = path.join(home, '.claude', 'logs');
  const text = fs.readdirSync(logs).map(name => fs.readFileSync(path.join(logs, name), 'utf8')).join('');
  assert.equal(text.match(/改行だけの差 1件を正規化して同期を進めた/g)?.length, 1, text);
  assert.equal(git('rev-parse', 'HEAD'), git('rev-parse', 'origin/main'));
  assert.equal(git('status', '--porcelain'), '');
  assert.match(git('stash', 'list'), /nightly-eol/);
});
