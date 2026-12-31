import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { main, detectWindowTasks, resetWindowTasks, registerAsScheduledTask } from './task-window-reset.mjs';

const visible = { TaskName: 'Visible', State: 'Ready', Actions: [{ Execute: 'node.exe' }] };

function inspection(tasks, exclude = []) {
  return (exe, args) => {
    assert.equal(exe, 'powershell.exe');
    assert.ok(args.includes('-EncodedCommand'));
    assert.match(Buffer.from(args.at(-1), 'base64').toString('utf16le'), /Get-ScheduledTask/);
    return { status: 0, stdout: JSON.stringify({ tasks, exclude }) };
  };
}

test('detectWindowTasks: empty tasks => no names', () => {
  const result = detectWindowTasks(inspection([]));
  assert.deepEqual(result, { names: [], tasks: [] });
  assert.ok(Array.isArray(result.names));
  assert.ok(Array.isArray(result.tasks));
});

test('resetWindowTasks: dryRun does not apply fix', () => {
  const result = resetWindowTasks({ dryRun: true, spawnImpl: inspection([visible]) });
  assert.deepEqual(result.detected, ['Visible']);
  assert.ok(Array.isArray(result.detected));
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
  const result = detectWindowTasks(inspection([
    visible,
    { ...visible, TaskName: 'Excluded' },
    { ...visible, TaskName: 'Disabled', State: 'Disabled' },
    { TaskName: 'Hidden', Actions: [{ Execute: 'node.exe', Arguments: 'run-hidden.vbs' }] },
  ], ['excluded']));
  assert.deepEqual(result, { names: ['Visible'], tasks: [visible] });
});

test('resetWindowTasks: apply the guard once and recheck', () => {
  const steps = [
    inspection([visible]),
    (exe, args) => {
      assert.equal(exe, 'powershell.exe');
      assert.equal(args.at(-2), '-File');
      assert.equal(path.basename(args.at(-1)), 'task-hide-guard.ps1');
      return { status: 0, stdout: 'done wrapped=1 skipped=2' };
    },
    inspection([]),
  ];
  const result = resetWindowTasks({ spawnImpl: (...args) => steps.shift()(...args) });
  assert.deepEqual(result, { detected: ['Visible'], wrapped: 1, skipped: 2, remaining: [] });
  assert.equal(steps.length, 0);
});

test('resetWindowTasks: inspection failure is not a clean result', () => {
  assert.throws(() => resetWindowTasks({ spawnImpl: () => ({ status: 1, stderr: 'inspection failed' }) }), /inspection failed/);
});

test('registerAsScheduledTask: hidden action runs this module with Node', () => {
  const result = registerAsScheduledTask({ platform: 'win32', spawnImpl(exe, args) {
    assert.equal(exe, 'powershell.exe');
    const script = Buffer.from(args.at(-1), 'base64').toString('utf16le');
    assert.match(script, /New-ScheduledTaskSettingsSet -Priority 4\b/);
    const modulePath = fileURLToPath(new URL('./task-window-reset.mjs', import.meta.url));
    assert.ok(script.includes(`New-HiddenScheduledTaskAction -Execute '${process.execPath.replaceAll("'", "''")}' -ChildArgument @('${modulePath.replaceAll("'", "''")}')`));
    return { status: 0, stdout: 'OK' };
  } });
  assert.equal(result.registered, true);
});

test('main entry: --dry-run does not modify', t => {
  const log = t.mock.method(console, 'log', () => {});
  const exitCode = main(['--dry-run', '--json'], { spawnImpl: inspection([visible]) });
  assert.equal(exitCode, 0);
  assert.deepEqual(JSON.parse(log.mock.calls[0].arguments[0]), { detected: ['Visible'], status: 'dry-run' });
});

test('main entry: --register dry-run returns plan', t => {
  const log = t.mock.method(console, 'log', () => {});
  const exitCode = main(['--register', '--dry-run'], { platform: 'win32', spawnImpl: assert.fail });
  assert.equal(exitCode, 0);
  assert.match(JSON.parse(log.mock.calls[0].arguments[0]).plan, /OrgiastTaskWindowReset/);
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
