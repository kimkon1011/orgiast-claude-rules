import { test } from 'node:test';
import assert from 'node:assert/strict';
import { main } from './register-grobo-direct-exec-audit.mjs';

test('linux では何も実行せず 0 を返す', async () => {
  const spawnCalls = [];
  const getTaskInfoCalls = [];
  const result = await main({
    platform: 'linux',
    spawnImpl: (...args) => {
      spawnCalls.push(args);
      return { status: 0, stdout: 'ok', stderr: '' };
    },
    getTaskInfo: (...args) => {
      getTaskInfoCalls.push(args);
      return { state: 'Ready' };
    }
  });
  assert.strictEqual(result, 0);
  assert.strictEqual(spawnCalls.length, 0);
  assert.strictEqual(getTaskInfoCalls.length, 0);
});

test('win32 で正常終了: spawn が呼ばれ、getTaskInfo が Ready を返す', async () => {
  const spawnCalls = [];
  const getTaskInfoCalls = [];
  const result = await main({
    platform: 'win32',
    spawnImpl: (...args) => {
      spawnCalls.push(args);
      return { status: 0, stdout: 'ok', stderr: '' };
    },
    getTaskInfo: (...args) => {
      getTaskInfoCalls.push(args);
      return { state: 'Ready' };
    }
  });
  assert.strictEqual(result, 0);
  assert.strictEqual(spawnCalls.length, 1);
  assert.ok(spawnCalls[0][0].includes('powershell.exe'));
  assert.ok(spawnCalls[0][1].some(arg => arg.endsWith('register-grobo-direct-exec-audit.ps1')));
  assert.strictEqual(getTaskInfoCalls.length, 1);
  assert.strictEqual(getTaskInfoCalls[0][0], 'OrgiastGroboDirectExecAudit');
});

test('win32 で getTaskInfo が null を返す場合、reject される', async () => {
  const spawnCalls = [];
  const getTaskInfoCalls = [];
  await assert.rejects(main({
    platform: 'win32',
    spawnImpl: (...args) => {
      spawnCalls.push(args);
      return { status: 0, stdout: 'ok', stderr: '' };
    },
    getTaskInfo: (...args) => {
      getTaskInfoCalls.push(args);
      return null;
    }
  }), /read-back failed: OrgiastGroboDirectExecAudit/);
  assert.strictEqual(spawnCalls.length, 1);
  assert.strictEqual(getTaskInfoCalls.length, 1);
});

test('win32 で spawnImpl が status 1 を返す場合、reject される', async () => {
  const spawnCalls = [];
  const getTaskInfoCalls = [];
  await assert.rejects(main({
    platform: 'win32',
    spawnImpl: (...args) => {
      spawnCalls.push(args);
      return { status: 1, stderr: 'boom' };
    },
    getTaskInfo: (...args) => {
      getTaskInfoCalls.push(args);
      return { state: 'Ready' };
    }
  }), /boom/);
  assert.strictEqual(spawnCalls.length, 1);
  assert.strictEqual(getTaskInfoCalls.length, 0);
});
