import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { updateRepositoryFiles } from './onboarding-sync.mjs';

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-recovery-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const source = path.join(home, 'source');
  const repo = path.join(home, 'repo');
  const zip = path.join(home, 'zip');
  const env = { ...process.env, HOME: home, USERPROFILE: home, GIT_CONFIG_NOSYSTEM: '1', GIT_ALLOW_PROTOCOL: 'file' };
  const exec = (args, opts) => execFileSync('git', args, { encoding: 'utf8', stdio: 'pipe', ...opts, env });
  const git = (...args) => exec(['-C', repo, ...args]).trim();
  const upstream = (...args) => exec(['-C', source, ...args]);
  const write = (root, name, body) => fs.writeFileSync(path.join(root, 'tools', name), body);
  for (const root of [source, zip]) fs.mkdirSync(path.join(root, 'tools'), { recursive: true });
  upstream('init', '-b', 'main');
  upstream('config', 'user.name', 'Test');
  upstream('config', 'user.email', 'test@example.com');
  fs.writeFileSync(path.join(source, '.gitattributes'), '* text=auto\n');
  for (const file of ['partial', 'other', 'same', 'local']) write(source, file, 'old\n');
  upstream('add', '.');
  upstream('commit', '-m', 'base');
  exec(['clone', '-c', 'core.autocrlf=true', source, repo]);
  for (const file of ['partial', 'other', 'new file']) write(source, file, 'new\n');
  upstream('add', '.');
  upstream('commit', '-m', 'update');
  const calls = [];
  const messages = [];
  const sync = () => updateRepositoryFiles(repo, {
    git(args, opts) {
      calls.push({ args, opts });
      if (args.some(arg => arg.startsWith('https://'))) throw new Error('offline');
      return exec(args, opts);
    },
    getZipRoot: async () => ({ root: zip, cleanup() {} }),
    fallbackStatePath: path.join(home, 'state.json'),
    emit: msg => messages.push(msg),
  });
  return { git, sync, calls, messages, edit: (file, body) => write(repo, file, body),
    read: file => fs.readFileSync(path.join(repo, 'tools', file)), archive: (file, body) => write(zip, file, body) };
}

test('partial pull repairs tracked and untracked main blobs in one batch', async t => {
  const f = fixture(t);
  f.edit('partial', 'new\n');
  f.edit('new file', 'new\r\n');
  const result = await f.sync();
  assert.equal(result.method, 'pull', f.messages.join('\n'));
  assert.equal(result.behind, 0);
  assert.equal(f.git('rev-parse', 'HEAD'), f.git('rev-parse', 'origin/main'));
  assert.equal(f.git('status', '--porcelain'), '');
  assert.equal(f.calls.filter(c => c.args.includes('--stdin-paths')).length, 1);
  assert.deepEqual(f.calls.filter(c => c.args.includes('merge')).map(c => c.opts.timeout), [120000]);
  assert.match(f.messages.join('\n'), /2件を復旧/);
});

test('LF-only changes with empty diff no longer block fast-forward', async t => {
  const f = fixture(t);
  assert.equal(f.read('partial').toString(), 'old\r\n');
  f.edit('partial', 'old\n');
  assert.match(f.git('status', '--porcelain'), /M tools\/partial/);
  assert.equal(f.git('diff'), '');
  assert.equal((await f.sync()).method, 'pull');
  assert.equal(f.git('status', '--porcelain'), '');
  assert.equal(f.git('rev-parse', 'HEAD'), f.git('rev-parse', 'origin/main'));
});

test('human edits survive successful recovery byte for byte and unstaged', async t => {
  const f = fixture(t);
  f.edit('partial', 'new\n');
  const bytes = Buffer.from('local\r\nwork\n');
  for (const name of ['local', 'mine']) f.edit(name, bytes);
  assert.equal((await f.sync()).method, 'pull');
  for (const name of ['local', 'mine']) assert.deepEqual(f.read(name), bytes);
  assert.equal(f.git('diff', '--cached', '--name-only'), '');
});

test('staged work prevents recovery and zip refreshes only index-equivalent files', async t => {
  const f = fixture(t);
  f.edit('local', 'staged\n');
  f.git('add', 'tools/local');
  f.edit('partial', 'new\n');
  f.archive('same', 'old\n');
  f.archive('other', 'new\n');
  const before = f.git('write-tree');
  assert.equal((await f.sync()).method, 'zip');
  assert.equal(f.calls.some(c => c.args.includes('merge')), false);
  assert.equal(f.git('write-tree'), before);
  assert.equal(f.git('status', '--porcelain', '--', 'tools/same'), '');
  assert.equal(f.read('same').toString(), 'old\n');
  assert.equal(f.read('other').toString(), 'new\n');
});

test('conflicting human edit survives failed merge without leaving recovery staged', async t => {
  const f = fixture(t);
  f.edit('partial', 'new\n');
  f.edit('other', 'human\r\n');
  f.archive('other', 'new\n');
  assert.equal((await f.sync()).method, 'zip');
  assert.equal(f.calls.filter(c => c.args.includes('merge')).length, 1);
  assert.equal(f.read('other').toString(), 'human\r\n');
  assert.equal(f.git('diff', '--cached', '--name-only'), '');
});

test('feature branch never stages distribution files or merges main', async t => {
  const f = fixture(t);
  f.git('switch', '-c', 'feature');
  const head = f.git('rev-parse', 'HEAD');
  f.edit('partial', 'new\n');
  assert.equal((await f.sync()).method, 'zip');
  assert.equal(f.calls.some(c => c.args.includes('merge') || c.args.includes('add')), false);
  assert.equal(f.git('rev-parse', 'HEAD'), head);
  assert.equal(f.git('diff', '--cached', '--name-only'), '');
});
