import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { sweepCases } from './case-limit-resume.mjs';

function fixture() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'case-limit-resume-'));
  const dir = path.join(home, 'gb-reports', '日本語案件');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'run-cc.ps1'), '');
  fs.writeFileSync(path.join(dir, 'STATUS-LAUNCH.txt'), 'usage_limit_reached');
  fs.writeFileSync(path.join(dir, 'EXIT.txt'), 'usage limit');
  return { home, dir };
}

test('accepts a process snapshot containing a Japanese command line', async t => {
  const { home, dir } = fixture();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));

  const rows = await sweepCases({
    home,
    enabled: true,
    isAlive: () => false,
    processes: [{ pid: 4242, command: `node worker.mjs --case "${dir}" --name 日本語案件` }],
  });

  assert.deepEqual(rows, [{ id: rows[0].id, action: 'running-skip' }]);
});

test('blocks with the original process inventory error in detail', async t => {
  const { home } = fixture();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));

  const rows = await sweepCases({
    home,
    enabled: true,
    processes: () => { throw new Error('日本語の在庫取得に失敗'); },
  });

  assert.deepEqual(rows, [{
    action: 'blocked',
    reason: 'process-inventory-unavailable',
    detail: '日本語の在庫取得に失敗',
  }]);
});
