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
  const file = path.join(tempDir(t), 'wrapper.mjs');
  fs.writeFileSync(file, text);
  const check = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  assert.equal(check.status, 0, check.stderr);
});

test('unknown wrapper shapes stay unchanged', () => {
  for (const input of [
    source + source, '',
    source.replace('function caseDirForId', 'function other'),
  ]) {
    assert.deepEqual(patchWrapperText(input), { changed: false, text: input, reason: 'not-a-wrapper' });
  }
});

const caseDirSource = `import fs from 'node:fs';
import path from 'node:path';
const PC = '018';
function appendLog(line) {}
function isRunning(caseDir) { return fs.existsSync(caseDir); }
`;

test('caseDir form wrapper gets patched and passes node --check', t => {
  const { changed, text } = patchWrapperText(caseDirSource);
  assert.equal(changed, true);
  assert.equal(patchWrapperText(text).changed, false);
  assert.match(text, /function isRunningRaw\(caseDir\)/);
  assert.match(text, /\/\/ stale-release:v1/);
  const marked = text.split('\n').filter(line => line.includes('// stale-release:v1'));
  assert.equal(marked.length, 3);
  const file = path.join(tempDir(t), 'wrapper-caseDir.mjs');
  fs.writeFileSync(file, text);
  const check = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  assert.equal(check.status, 0, check.stderr);
});

test('not-a-wrapper returns unchanged for text without isRunning', () => {
  for (const input of ['', 'const x = 1;', 'import fs from "fs";\n// no isRunning here']) {
    assert.deepEqual(patchWrapperText(input), { changed: false, text: input, reason: 'not-a-wrapper' });
  }
});

test('already-patched returns unchanged for both forms', () => {
  const idPatched = patchWrapperText(source).text;
  assert.equal(patchWrapperText(idPatched).reason, 'already-patched');
  const caseDirPatched = patchWrapperText(caseDirSource).text;
  assert.equal(patchWrapperText(caseDirPatched).reason, 'already-patched');
});

test('patchAll matches order-poll-<pc>.mjs pattern and skips .test.mjs', t => {
  const toolsDir = tempDir(t);
  fs.writeFileSync(path.join(toolsDir, 'order-poll-018.mjs'), caseDirSource);
  fs.writeFileSync(path.join(toolsDir, 'order-poll-019.mjs'), caseDirSource);
  fs.writeFileSync(path.join(toolsDir, 'order-poll-standard-000.test.mjs'), source);
  const results = patchAll({ toolsDir, dryRun: true });
  assert.equal(results.length, 2);
  assert(results.some(r => r.file.endsWith('order-poll-018.mjs')));
  assert(results.some(r => r.file.endsWith('order-poll-019.mjs')));
  assert(!results.some(r => r.file.includes('.test.')));
});

test('patchAll treats non-wrapper matches as OK', t => {
  const toolsDir = tempDir(t);
  const file = path.join(toolsDir, 'order-poll-standard.mjs');
  fs.writeFileSync(file, `import fs from 'node:fs';\n`);
  assert.deepEqual(patchAll({ toolsDir, dryRun: true }), [{
    file,
    status: 'OK',
    changed: false,
    reason: 'not-a-wrapper',
  }]);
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
