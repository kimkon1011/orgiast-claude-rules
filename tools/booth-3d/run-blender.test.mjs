import assert from 'node:assert/strict';
import test from 'node:test';
import { parseArgs } from './run-blender.mjs';

test('run-blender: parseArgs は必須値を検査する', () => {
  const logs = [];
  const origExit = process.exit;
  process.exit = (code) => { logs.push(`exit ${code}`); throw new Error(`exit ${code}`); };
  try {
    parseArgs(['--spec', '/tmp/spec.json', '--blend', '/tmp/lib.blend', '--out', '/tmp/out']);
  } catch (e) { /* expected */ }
  process.exit = origExit;
  assert.ok(logs.some(l => l.startsWith('exit 1')), '必須なしでexit 1になること');
});

test('run-blender: parseArgs は絶対パス化する', () => {
  const result = parseArgs(['--exe', 'blender', '--script', 'build-booth.py', '--spec', '/tmp/spec.json', '--blend', '/tmp/lib.blend', '--out', '/tmp/out']);
  assert.ok(result.spec.endsWith('spec.json'));
  assert.ok(result.blend.endsWith('lib.blend'));
  assert.ok(result.out.endsWith('out'));
  assert.equal(result.script.endsWith('build-booth.py'), true);
  assert.equal(result.exe, 'blender');
});

test('run-blender: renderOnly がない spec で正しく ERROR を出す', async () => {
  const { renderOnly } = await import('./build-booth.mjs');
  const result = await renderOnly({ spec: '/tmp/nonexistent.json', out: '/tmp/out', library: '/tmp/nonexistent-lib' });
  assert.equal(result.ok, false);
});