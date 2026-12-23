import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { patchAll, patchWrapperText } from './order-poll-stale-patch.mjs';

const source = `import fs from 'node:fs';
import path from 'node:path';
const PC = '000';
function appendLog(line) {}
function caseDirForId(id) { return path.join('reports', id); }
function isRunning(id) { return fs.existsSync(caseDirForId(id)); }
`;

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'poll-patch-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('patch inserts each marked line once and passes node --check', t => {
  const { changed, text } = patchWrapperText(source);
  assert.equal(changed, true);
  assert.match(text, /import path from 'node:path';\nimport \{ staleGuard as __staleGuard \}/);
  const marked = text.split('\n').filter(line => line.includes('// stale-release:v1'));
  assert.equal(marked.length, 3);
  assert.deepEqual(marked.map(line => line.split(' ')[0]), ['import', 'function', 'export']);
  const again = patchWrapperText(text);
  assert.equal(again.changed, false);
  assert.equal(again.text, text);
  assert.equal(again.reason, 'already-patched');
  const file = path.join(tempDir(t), 'wrapper.mjs');
  fs.writeFileSync(file, text);
  const check = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  assert.equal(check.status, 0, check.stderr);
});

test('unknown wrapper shapes stay unchanged', () => {
  for (const [input, reason] of [
    [source + source, 'no-isRunning'], ['', 'not-a-poller'],
    ['const x = 1;', 'not-a-poller'],
    ['import fs from "fs";\n// no isRunning here', 'not-a-poller'],
    [source.replace('function caseDirForId', 'function other'), 'missing-helpers'],
  ]) {
    assert.deepEqual(patchWrapperText(input), { changed: false, text: input, reason });
  }
});

test('patchAll isolates dry-run, skips temporary copies and restores syntax failures', t => {
  const toolsDir = tempDir(t);
  const file = name => path.join(toolsDir, 'order-poll-standard-' + name + '.mjs');
  const invalid = source + 'const broken = ;';
  for (const name of ['000', '000.bak', 'e2etmp']) fs.writeFileSync(file(name), source);
  fs.writeFileSync(file('001'), invalid);
  assert.equal(patchAll({ toolsDir, dryRun: true }).length, 2);
  assert.equal(fs.readdirSync(toolsDir).length, 4);
  assert.equal(fs.readFileSync(file('000'), 'utf8'), source);
  const results = patchAll({ toolsDir });
  assert.equal(results.find(r => r.file === file('000')).changed, true);
  assert.equal(results.find(r => r.file === file('001')).status, 'NG');
  assert.equal(fs.readFileSync(file('000') + '.bak-stale-v1', 'utf8'), source);
  assert.equal(fs.readFileSync(file('000'), 'utf8'), patchWrapperText(source).text);
  assert.equal(fs.readFileSync(file('001'), 'utf8'), invalid);
});

const caseDirSource = `import fs from 'node:fs';
import path from 'node:path';
const PC = '019';
function appendLog(line) {}
function isRunning(caseDir) { return fs.existsSync(caseDir); }
`;

test('isRunning(caseDir) variant: inserts wrapper, basename, and passes node --check', t => {
  const { changed, text, reason } = patchWrapperText(caseDirSource);
  assert.equal(changed, true);
  assert.equal(reason, 'patched');
  assert.match(text, /isRunningRaw\(caseDir\)/);
  assert.match(text, /basename\(caseDir\)/);
  assert.match(text, /import path, \{ basename \} from 'node:path'/);
  const marked = text.split('\n').filter(line => line.includes('// stale-release:v1'));
  assert.equal(marked.length, 3);
  const file = path.join(tempDir(t), 'wrapper-caseDir.mjs');
  fs.writeFileSync(file, text);
  const check = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  assert.equal(check.status, 0, check.stderr);
  const again = patchWrapperText(text);
  assert.equal(again.changed, false);
  assert.equal(again.reason, 'already-patched');
});

test('isRunning(caseDir) adds basename to default import from node:path', () => {
  const { changed, text } = patchWrapperText(caseDirSource);
  assert.equal(changed, true);
  assert.match(text, /import path, \{ basename \} from 'node:path'/);
  assert.match(text, /const id = caseDir \? basename\(caseDir\)/);
});

test('patchAll returns no-poller-patched when directory has no pollers', t => {
  const dir = tempDir(t);
  fs.writeFileSync(path.join(dir, 'irrelevant.mjs'), 'export const x = 1;\n');
  const results = patchAll({ toolsDir: dir });
  const noPoller = results.find(r => r.reason === 'no-poller-patched');
  assert.ok(noPoller);
  assert.equal(noPoller.status, 'NG');
  assert.equal(noPoller.file, dir);
  assert.equal(results.length, 1);
});

test('patchAll excludes .test.mjs files', t => {
  const dir = tempDir(t);
  fs.writeFileSync(path.join(dir, 'order-poll-019.test.mjs'), caseDirSource);
  fs.writeFileSync(path.join(dir, 'order-poll-019.mjs'), caseDirSource);
  const results = patchAll({ toolsDir: dir, dryRun: true });
  const testFile = results.find(r => r.file.endsWith('order-poll-019.test.mjs'));
  assert.equal(testFile, undefined);
  const poller = results.find(r => r.file.endsWith('order-poll-019.mjs'));
  assert.ok(poller);
  assert.equal(poller.reason, 'would-patch');
});

test('patchAll patches PC wrappers once and skips the shared implementation', t => {
  const toolsDir = tempDir(t);
  const shared = path.join(toolsDir, 'order-poll-standard.mjs');
  fs.writeFileSync(shared, "import fs from 'node:fs';\n");
  fs.writeFileSync(path.join(toolsDir, 'order-poll-standard-000.test.mjs'), source);
  const wrappers = ['018', '019'].map(pc => {
    const file = path.join(toolsDir, `order-poll-${pc}.mjs`);
    fs.writeFileSync(file, caseDirSource.replace("'019'", `'${pc}'`));
    return file;
  });

  for (const reason of ['would-patch', 'patched', 'already-patched']) {
    const results = patchAll({ toolsDir, dryRun: reason === 'would-patch' });
    assert.equal(results.length, 3);
    for (const file of wrappers) {
      assert.deepEqual(results.find(r => r.file === file), {
        file, status: 'OK', changed: reason === 'patched', reason,
      });
    }
    assert.deepEqual(results.find(r => r.file === shared), {
      file: shared, status: 'SKIP', changed: false, reason: 'not-a-poller',
    });
  }
});
