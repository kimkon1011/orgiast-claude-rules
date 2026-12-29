import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { install } from './install-lahaina-daily-post.mjs';

const sourceRepo = fileURLToPath(new URL('..', import.meta.url));
const runtimeModules = ['daily-beeper-approval.mjs', 'lahaina-daily-post.mjs', 'lahaina-standing-send.mjs',
  'lahaina-standing-policy.mjs', 'lahaina-daily-message.mjs', 'beeper-send.mjs'];

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lahaina-install-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, 'home');
  const dependencyRepo = path.join(root, 'dependency');
  const dir = path.join(home, '.claude', 'lahaina-daily-post');
  fs.mkdirSync(path.join(dir, 'runtime'), { recursive: true });
  fs.mkdirSync(path.join(dependencyRepo, 'tools'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'calendar.json'), '{}');
  fs.writeFileSync(path.join(dir, 'send-today.mjs'), 'OLD ENTRY');
  fs.writeFileSync(path.join(dir, 'runtime', 'lahaina-daily-post.mjs'), 'OLD');
  for (const name of runtimeModules) {
    const body = fs.readFileSync(path.join(sourceRepo, 'tools', name), 'utf8');
    for (const match of body.matchAll(/from '(\.\/[^']+)'/g)) {
      const dependency = path.join(dependencyRepo, 'tools', match[1]);
      fs.mkdirSync(path.dirname(dependency), { recursive: true });
      fs.writeFileSync(dependency, '');
    }
  }
  return { home, dependencyRepo, dir };
}

test('既存の配布コピーをすべて控えてから上書きする', t => {
  const { home, dependencyRepo, dir } = fixture(t);
  const result = install({ home, dependencyRepo, sourceRepo });
  assert.ok(path.isAbsolute(result.backupDir));
  assert.equal(fs.readFileSync(path.join(result.backupDir, 'runtime', 'lahaina-daily-post.mjs'), 'utf8'), 'OLD');
  assert.equal(fs.readFileSync(path.join(result.backupDir, 'send-today.mjs'), 'utf8'), 'OLD ENTRY');
  assert.deepEqual(result.backedUp.sort(), [
    path.join(dir, 'runtime', 'lahaina-daily-post.mjs'),
    path.join(dir, 'send-today.mjs'),
  ].sort());
  assert.equal(fs.readFileSync(path.join(dir, 'send-today.mjs.before-free-route'), 'utf8'), 'OLD ENTRY');
});

test('dry-run は控えも配布コピーも作らない', t => {
  const { home, dependencyRepo, dir } = fixture(t);
  const before = fs.readdirSync(dir).sort();
  const result = install({ home, dependencyRepo, sourceRepo, dryRun: true });
  assert.equal(result.backupDir, null);
  assert.deepEqual(result.backedUp, []);
  assert.deepEqual(fs.readdirSync(dir).sort(), before);
});

test('同じ時刻の連続 install でも別の控えディレクトリを作る', t => {
  const { home, dependencyRepo } = fixture(t);
  const first = install({ home, dependencyRepo, sourceRepo });
  const second = install({ home, dependencyRepo, sourceRepo });
  assert.notEqual(first.backupDir, second.backupDir);
  assert.ok(fs.existsSync(first.backupDir));
  assert.ok(fs.existsSync(second.backupDir));
});
