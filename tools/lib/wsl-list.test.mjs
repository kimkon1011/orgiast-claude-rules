import test from 'node:test';
import assert from 'node:assert/strict';
import { registryDistros, wslListQuiet } from './wsl-list.mjs';

const REG = 'HKEY_CURRENT_USER\\...\\Lxss\\{abc}\r\n    DistributionName    REG_SZ    Ubuntu\r\n';

test('registryDistros: DistributionName 行から名前を返す', () => {
  assert.deepEqual(registryDistros({ platform: 'win32', regQuery: () => REG }), ['Ubuntu']);
});
test('registryDistros: Lxss キー無し(status 1)は空配列', () => {
  assert.deepEqual(registryDistros({ platform: 'win32', regQuery: () => { throw Object.assign(new Error('x'), { status: 1 }); } }), []);
});
test('registryDistros: 他のエラーは null', () => {
  assert.equal(registryDistros({ platform: 'win32', regQuery: () => { throw Object.assign(new Error('x'), { status: 5 }); } }), null);
});
test('wslListQuiet: 偽 spawnImpl は wsl -l -q で呼ばれる', () => {
  const calls = [];
  const r = wslListQuiet((cmd, args) => { calls.push([cmd, args]); return { status: 0, stdout: 'Ubuntu' }; });
  assert.deepEqual(calls, [['wsl', ['-l', '-q']]]);
  assert.equal(r.status, 0);
});
