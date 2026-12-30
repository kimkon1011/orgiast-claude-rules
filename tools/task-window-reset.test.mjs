import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { detectWindowTasks, resetWindowTasks, registerAsScheduledTask } from './task-window-reset.mjs';

const visible = { TaskName: 'Visible', Actions: [{ Execute: 'node.exe' }] };

function listTasks(tasks, exclude = []) {
  return (exe, args) => {
    assert.equal(exe, 'powershell.exe');
    assert.ok(args.includes('-EncodedCommand'));
    const script = Buffer.from(args.at(-1), 'base64').toString('utf16le');
    assert.match(script, /Get-ScheduledTask/);
    assert.doesNotMatch(script, /Register-ScheduledTask|Set-ScheduledTask|task-hide-guard\.ps1/i);
    return { status: 0, stdout: JSON.stringify({ tasks, exclude }) };
  };
}

test('detectWindowTasks: empty tasks => no names', () => {
  const result = detectWindowTasks(listTasks([]));
  assert.deepEqual(result, { names: [], tasks: [] });
});

test('resetWindowTasks: dryRun does not apply fix', () => {
  const result = resetWindowTasks({ dryRun: true, spawnImpl: listTasks([visible]) });
  assert.deepEqual(result.detected, ['Visible']);
  assert.equal(result.wrapped, 0);
  assert.equal(result.skipped, 0);
});

test('registerAsScheduledTask: non-Windows skips', () => {
  const result = registerAsScheduledTask({ platform: 'linux', dryRun: true });
  assert.deepEqual(result, { skipped: 'Windows 以外はスキップ' });
});

test('registerAsScheduledTask: dryRun returns plan', () => {
  const result = registerAsScheduledTask({ dryRun: true, platform: 'win32', spawnImpl: assert.fail });
  assert.ok(result.plan);
  assert.match(result.plan, /OrgiastTaskWindowReset/);
});

test('detectWindowTasks: reuses classifyTaskActions logic', () => {
  const excluded = { ...visible, TaskName: 'Excluded' };
  const result = detectWindowTasks(listTasks([visible, excluded], ['Excluded']));
  assert.deepEqual(result, { names: ['Visible'], tasks: [visible] });
});

test('resetWindowTasks: repair runs once and verifies the result', () => {
  const calls = [listTasks([visible]), (exe, args) => {
    assert.equal(exe, 'powershell.exe');
    assert.ok(args.includes('-File'));
    assert.match(args.at(-1), /task-hide-guard\.ps1$/);
    return { status: 0, stdout: 'done wrapped=1 skipped=0' };
  }, listTasks([])];
  const result = resetWindowTasks({ spawnImpl: (...args) => calls.shift()(...args) });
  assert.deepEqual(result, { detected: ['Visible'], wrapped: 1, skipped: 0, remaining: [] });
  assert.equal(calls.length, 0);
});

test('main entry: --dry-run does not modify', async () => {
  const { main } = await import('./task-window-reset.mjs');
  const exitCode = main(['--dry-run', '--json'], { spawnImpl: listTasks([visible]) });
  assert.equal(exitCode, 0);
});

test('main entry: --register dry-run returns plan', async () => {
  const { main } = await import('./task-window-reset.mjs');
  const exitCode = main(['--register', '--dry-run'], { platform: 'win32', spawnImpl: assert.fail });
  assert.equal(exitCode, 0);
});

test('Windows: query scheduled tasks without modifying them', { skip: process.platform !== 'win32' }, () => {
  const result = detectWindowTasks();
  assert.ok(Array.isArray(result.names));
  assert.ok(Array.isArray(result.tasks));
});

test('PS1 guard contract: Windows E2E with isolated home', { skip: process.platform !== 'win32' }, async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'task-window-reset-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const output = spawnSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File',
    fileURLToPath(new URL('./fixtures/task-hide-guard-contract.ps1', import.meta.url)),
    '-TestHome', home,
  ], { windowsHide: true, encoding: 'utf8', timeout: 30000 });
  assert.equal(output.status, 0, `PS1 exit ${output.status}: ${output.stderr || output.stdout}`);
  assert.match(output.stdout, /PASS/);
});