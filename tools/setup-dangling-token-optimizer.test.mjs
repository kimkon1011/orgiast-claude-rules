import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { inspectDanglingTokenOptimizer } from './setup-dangling-token-optimizer.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'setup-token-optimizer-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, 'home');
  const npmRoot = path.join(root, 'npm');
  const write = (relative, content, base = home) => {
    const file = path.join(base, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
    return file;
  };
  return { home, npmRoot, write, inspect: () => inspectDanglingTokenOptimizer({ home, npmRoot }) };
}

test('installed package makes references OK', t => {
  const { npmRoot, write, inspect } = fixture(t);
  write('.codex/config.toml', 'token-optimizer');
  write('@ooples/token-optimizer-mcp/package.json', '{}', npmRoot);
  assert.deepEqual(inspect(), { status: 'ok', reason: 'package-present' });
});

test('Windows resolves npm root from APPDATA', t => {
  const { home, npmRoot, write } = fixture(t);
  const appDataRoot = path.join(npmRoot, 'npm', 'node_modules');
  write('@ooples/token-optimizer-mcp/package.json', '{}', appDataRoot);
  assert.deepEqual(inspectDanglingTokenOptimizer({ home, platform: 'win32', env: { APPDATA: npmRoot } }),
    { status: 'ok', reason: 'package-present' });
});

test('Windows prefers npm_config_prefix over APPDATA', t => {
  const { home, npmRoot, write } = fixture(t);
  const prefix = path.join(npmRoot, 'prefix');
  const appDataRoot = path.join(npmRoot, 'npm', 'node_modules');
  write('other-package/package.json', '{}', appDataRoot);
  write('@ooples/token-optimizer-mcp/package.json', '{}', path.join(prefix, 'node_modules'));
  assert.deepEqual(inspectDanglingTokenOptimizer({ home, platform: 'win32', env: { APPDATA: npmRoot, npm_config_prefix: prefix } }),
    { status: 'ok', reason: 'package-present' });
});

test('explicit npmRoot takes precedence over environment paths', t => {
  const { home, npmRoot, write } = fixture(t);
  write('@ooples/token-optimizer-mcp/package.json', '{}', npmRoot);
  assert.deepEqual(inspectDanglingTokenOptimizer({ home, npmRoot, platform: 'win32', env: { APPDATA: home, npm_config_prefix: home } }),
    { status: 'ok', reason: 'package-present' });
});

test('non-Windows npm_config_prefix uses lib/node_modules', t => {
  const { home, npmRoot, write } = fixture(t);
  write('@ooples/token-optimizer-mcp/package.json', '{}', path.join(npmRoot, 'lib', 'node_modules'));
  assert.deepEqual(inspectDanglingTokenOptimizer({ home, platform: 'linux', env: { npm_config_prefix: npmRoot } }),
    { status: 'ok', reason: 'package-present' });
});

test('Windows invokes npm-cli.js using the Node executable', t => {
  const { home, npmRoot, write } = fixture(t);
  // Map the CLI beside the actual Node executable to a temporary script via a symlink.
  const bin = path.join(npmRoot, 'bin');
  const execPath = path.join(bin, process.platform === 'win32' ? 'node.exe' : 'node');
  const cliRoot = path.join(npmRoot, 'global');
  write('node_modules/npm/bin/npm-cli.js', `if (process.argv.slice(2).join(' ') !== 'root -g') process.exit(1); process.stdout.write(${JSON.stringify(cliRoot)});`, bin);
  write('@ooples/token-optimizer-mcp/package.json', '{}', cliRoot);
  try {
    fs.symlinkSync(process.execPath, execPath, 'file');
  } catch (error) {
    if (error.code === 'EPERM' || error.code === 'EACCES') return t.skip('Node executable symlink not permitted');
    throw error;
  }
  assert.deepEqual(inspectDanglingTokenOptimizer({ home, platform: 'win32', env: {}, execPath }),
    { status: 'ok', reason: 'package-present' });
});

test('Windows returns notice when no npm root can be resolved', t => {
  const { home, npmRoot } = fixture(t);
  assert.deepEqual(inspectDanglingTokenOptimizer({ home, platform: 'win32', env: { APPDATA: npmRoot }, execPath: path.join(npmRoot, 'node.exe') }),
    { status: 'notice', reason: 'npm-root-unavailable' });
});

test('missing package reports both references with one-based line numbers', t => {
  const { write, inspect } = fixture(t);
  const config = write('.codex/config.toml', '# config\r\ncommand = "token-optimizer"\r\n');
  const settings = write('.claude/settings.json', '{\n  "hooks": [],\n  "command": "token-optimizer"\n}\n');
  assert.deepEqual(inspect(), { status: 'ng', findings: [
    { path: config, line: 2, text: 'command = "token-optimizer"' },
    { path: settings, line: 3, text: '  "command": "token-optimizer"' },
  ] });
});

test('absent files and configs without references are OK', t => {
  const { write, inspect } = fixture(t);
  assert.equal(inspect().status, 'ok');
  write('.codex/hooks.json', '{}');
  write('.claude.json', '{}');
  assert.equal(inspect().status, 'ok');
});

test('redacts secret values before truncating findings to 200 characters', t => {
  const { write, inspect } = fixture(t);
  write('.codex/hooks.json', `token-optimizer key=key-value token=token-value secret=secret-value ${'x'.repeat(250)}`);
  const result = inspect();
  assert.equal(result.status, 'ng');
  const [{ text }] = result.findings;
  assert.match(text, /key=\[REDACTED\] token=\[REDACTED\] secret=\[REDACTED\]/);
  assert.doesNotMatch(text, /key-value|token-value|secret-value/);
  assert.equal(text.length, 200);
});

test('all four config files remain unchanged in content and mtime', t => {
  const { write, inspect } = fixture(t);
  const files = ['.codex/config.toml', '.codex/hooks.json', '.claude/settings.json', '.claude.json']
    .map(relative => write(relative, 'token-optimizer\n'));
  for (const file of files) fs.utimesSync(file, new Date('2020-01-01'), new Date('2020-01-01'));
  const snapshot = file => ({ content: fs.readFileSync(file), mtime: fs.statSync(file).mtimeMs });
  const before = files.map(snapshot);
  assert.equal(inspect().findings.length, 4);
  assert.deepEqual(files.map(snapshot), before);
});

test('unreadable config produces notice without exposing error details', t => {
  const { home, npmRoot, write } = fixture(t);
  write('.claude.json', '{}');
  assert.deepEqual(inspectDanglingTokenOptimizer({ home, npmRoot, readFile() { throw new Error('unreadable'); } }),
    { status: 'notice', reason: 'config-read-failed' });
});
