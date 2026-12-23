import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { askClaude } from './deadline-visit-selftest.mjs';

const originalClaudeCli = process.env.CLAUDE_CLI;
process.env.CLAUDE_CLI = 'fake-claude';

test.after(() => {
  if (originalClaudeCli === undefined) {
    delete process.env.CLAUDE_CLI;
  } else {
    process.env.CLAUDE_CLI = originalClaudeCli;
  }
});

// テスト用の偽child_process.Spawn実装
class FakeChildProcess extends EventEmitter {
  constructor(stdoutData, stderrData, exitCode, shouldError = false) {
    super();
    this.stdout = new EventEmitter();
    this.stderr = new EventEmitter();
    this.stdin = { end: () => {} };
    this.kill = () => {};

    // データと終了イベントを非同期に発火
    setImmediate(() => {
      if (shouldError) {
        this.emit('error', new Error('ENOENT fake'));
      } else {
        if (stdoutData) this.stdout.emit('data', stdoutData);
        if (stderrData) this.stderr.emit('data', stderrData);
        this.emit('close', exitCode);
      }
    });
  }
}

test('再試行成功: 1回目exit 1、2回目exit 0', async () => {
  let callCount = 0;

  const spawnImpl = () => {
    callCount++;
    if (callCount === 1) {
      return new FakeChildProcess('', '', 1);
    } else {
      return new FakeChildProcess('ok-output', '', 0);
    }
  };

  const result = await askClaude('test prompt', { model: 'test', spawnImpl, retryDelayMs: 0 });
  assert.equal(result, 'ok-output');
  assert.equal(callCount, 2);
});

test('再試行失敗（stderr空）: 2回ともexit 1', async () => {
  let callCount = 0;

  const spawnImpl = () => {
    callCount++;
    return new FakeChildProcess('boom', '', 1);
  };

  await assert.rejects(
    async () => {
      await askClaude('test prompt', { model: 'test', spawnImpl, retryDelayMs: 0 });
    },
    (err) => {
      assert.match(err.message, /stdout tail/);
      assert.match(err.message, /boom/);
      assert.match(err.message, /after 1 retry/);
      return true;
    }
  );

  assert.equal(callCount, 2);
});

test('再試行失敗（stderr有）: 2回ともexit 1', async () => {
  let callCount = 0;

  const spawnImpl = () => {
    callCount++;
    return new FakeChildProcess('', 'bad-stderr', 1);
  };

  await assert.rejects(
    async () => {
      await askClaude('test prompt', { model: 'test', spawnImpl, retryDelayMs: 0 });
    },
    (err) => {
      assert.match(err.message, /bad-stderr/);
      assert.match(err.message, /after 1 retry/);
      return true;
    }
  );

  assert.equal(callCount, 2);
});

test('spawnエラーは再試行しない', async () => {
  let callCount = 0;

  const spawnImpl = () => {
    callCount++;
    return new FakeChildProcess('', '', 0, true); // shouldError = true
  };

  await assert.rejects(
    async () => {
      await askClaude('test prompt', { model: 'test', spawnImpl, retryDelayMs: 0 });
    },
    (err) => {
      assert.match(err.message, /ENOENT fake/);
      return true;
    }
  );

  assert.equal(callCount, 1);
});

test('環境変数からのretryDelayMs読み取り', async () => {
  const originalEnvValue = process.env.DEADLINE_SELFTEST_RETRY_DELAY_MS;
  process.env.DEADLINE_SELFTEST_RETRY_DELAY_MS = '0';
  try {
    let callCount = 0;
    const spawnImpl = () => {
      callCount++;
      return callCount === 1
        ? new FakeChildProcess('', '', 1)
        : new FakeChildProcess('ok-output', '', 0);
    };

    const result = await askClaude('test prompt', { model: 'test', spawnImpl });
    assert.equal(result, 'ok-output');
    assert.equal(callCount, 2);
  } finally {
    if (originalEnvValue === undefined) {
      delete process.env.DEADLINE_SELFTEST_RETRY_DELAY_MS;
    } else {
      process.env.DEADLINE_SELFTEST_RETRY_DELAY_MS = originalEnvValue;
    }
  }
});
