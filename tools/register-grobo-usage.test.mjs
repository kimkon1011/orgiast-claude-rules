import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { main } from './register-grobo-usage.mjs';
test('000以外・Windows以外は登録も読戻しもしない', async () => {
  const forbidden = () => { throw Error('unexpected registration'); };
  for (const [hostname, platform] of [['004minpaku', 'win32'], ['000KIMPC', 'linux']]) assert.equal(await main({ hostname, platform, register: forbidden, getTaskInfo: forbidden }), 0);
});
test('000は登録後にtaskを読み戻す', async () => {
  const calls = [];
  assert.equal(await main({ hostname: '000KimPC', platform: 'win32', register: s => calls.push(s), getTaskInfo: async n => { calls.push(n); return {}; } }), 0);
  assert.deepEqual(calls, ['register-grobo-usage.ps1', 'OrgiastGroboUsage']);
  await assert.rejects(main({ hostname: '000KimPC', platform: 'win32', register: () => {}, getTaskInfo: async () => null }), /read-back failed/);
});
test('PS登録は000判定を先に行い、hidden・毎時・IgnoreNew・読戻しを維持', () => {
  const s = fs.readFileSync(new URL('./register-grobo-usage.ps1', import.meta.url), 'utf8');
  assert.ok(s.indexOf('$env:COMPUTERNAME') < s.indexOf('ensure-run-hidden'));
  for (const marker of ['New-HiddenScheduledTaskAction', 'New-TimeSpan -Hours 1', '-MultipleInstances IgnoreNew', 'read-back failed']) assert.ok(s.includes(marker));
});
