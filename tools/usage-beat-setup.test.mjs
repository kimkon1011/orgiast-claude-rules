import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { convergeUsageBeat } from './setup-usage-beat.mjs';

test('setup converge ensures the usage-beat task and reports failures', () => {
  let call;
  const ok = convergeUsageBeat({ home: 'C:\\home', toolsDir: 'C:\\repo\\tools', platform: 'win32', ci: false, run: (...args) => { call = args; } });
  assert.equal(ok.status, 'OK');
  assert.equal(call[0], 'powershell.exe');
  assert.ok(call[1].includes('-Ensure'));
  assert.equal(call[1].includes(path.join('C:\\repo\\tools', 'register-usage-beat.ps1')), true);
  assert.equal(convergeUsageBeat({ platform: 'linux' }).status, 'NOTICE');
  assert.equal(convergeUsageBeat({ platform: 'win32', ci: false, run: () => { throw new Error('no access'); } }).status, 'NG');
});
