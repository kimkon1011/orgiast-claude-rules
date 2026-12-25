import test from 'node:test';
import assert from 'node:assert/strict';
import { main, taskArgs } from './install-lahaina-receipt-intake.mjs';
test('default prints hourly task without registration', () => {
  const result = main({ run: () => { throw new Error('must not execute'); } });
  assert.equal(result.mode, 'print'); assert.ok(result.args.includes('HOURLY'));
});
test('apply explicitly invokes schtasks', () => {
  let called = false;
  const result = main({ apply: true, run: (cmd, args) => { called = true; assert.equal(cmd, 'schtasks.exe'); assert.deepEqual(args, taskArgs()); return { status: 0, stdout: 'ok' }; } });
  assert.ok(called); assert.equal(result.mode, 'apply');
});
