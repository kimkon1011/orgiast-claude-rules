import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { convergeGbReportsSync, parseTimeLimitMinutes } from './setup-gbreports-sync.mjs';
import { buildBeacon } from './fleet-beacon.mjs';

const common = { TaskName: 'OrgiastGbReportsDriveSync011', TaskPath: '\\', Enabled: true, State: 'Ready', Actions: [{ Execute: 'powershell.exe', Arguments: '-File C:\\reports\\gcopy.ps1 -Pc 011' }] };
const old = { TaskName: "Old'Writer", TaskPath: '\\reports\\', Enabled: true, State: 'Ready', Actions: [{ Execute: 'node.exe', Arguments: 'C:\\reports\\sync-reports-to-drive.mjs' }] };
function fixture(t, tasks = [common, old]) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'setup-gbr-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, 'home'), repoRoot = path.join(root, 'repo');
  fs.mkdirSync(path.join(repoRoot, 'tools'), { recursive: true });
  fs.writeFileSync(path.join(repoRoot, 'tools', 'gbreports-drive-sync.mjs'), 'new-sync');
  fs.writeFileSync(path.join(repoRoot, 'tools', 'gcopy.ps1'), 'new-copy');
  const calls = [];
  const options = { home, repoRoot, platform: 'win32', env: {}, hostname: '011NEXT', now: new Date(2026, 11, 13), runner: (exe, args, opts) => {
    assert.equal(exe, 'powershell.exe'); assert.equal(opts.windowsHide, true);
    const script = args.at(-1); calls.push(script);
    assert.doesNotMatch(script, /Unregister-ScheduledTask|schtasks.*\/delete/i);
    return script.includes('Disable-ScheduledTask') ? '' : JSON.stringify(tasks);
  } };
  return { root, home, repoRoot, calls, options };
}

test('異なる中身はバックアップ、共通版を配置、同じならファイルを触らない', t => {
  const f = fixture(t, [common]);
  const installed = path.join(f.home, '.claude', 'tools', 'gbreports-drive-sync.mjs');
  const wrapper = path.join(f.home, 'gb-reports', 'gcopy.ps1');
  fs.mkdirSync(path.dirname(installed), { recursive: true });
  fs.mkdirSync(path.dirname(wrapper), { recursive: true });
  fs.writeFileSync(installed, 'old-sync'); fs.writeFileSync(wrapper, 'old-copy');
  const result = convergeGbReportsSync(f.options);
  assert.equal(result.status, 'OK'); assert.equal(result.repaired, true);
  assert.equal(fs.readFileSync(installed + '.bak-20261213', 'utf8'), 'old-sync');
  assert.equal(fs.readFileSync(wrapper + '.bak-20261213', 'utf8'), 'old-copy');
  assert.equal(fs.readFileSync(installed, 'utf8'), 'new-sync');
  assert.equal(fs.readFileSync(wrapper, 'utf8'), 'new-copy');
  fs.utimesSync(installed, 1000, 1000);
  const again = convergeGbReportsSync(f.options);
  assert.equal(again.repaired, false);
  assert.equal(fs.statSync(installed).mtimeMs, 1000000);
  assert.ok(again.detail.files.every(file => file.action === 'unchanged' && /^[a-f0-9]{12}$/.test(file.sha256)));
});

test('同日の異なるバックアップを上書きしない', t => {
  const f = fixture(t, []);
  convergeGbReportsSync(f.options);
  const file = path.join(f.home, '.claude', 'tools', 'gcopy.ps1');
  fs.writeFileSync(file + '.bak-20261213', 'first'); fs.writeFileSync(file, 'second');
  convergeGbReportsSync(f.options);
  assert.equal(fs.readFileSync(file + '.bak-20261213', 'utf8'), 'first');
  assert.equal(fs.readFileSync(file + '.bak-20261213.1', 'utf8'), 'second');
});

test('旧 writer を削除せず無効化し、実行コマンドと短い beacon detail を保持', t => {
  const data = { ...common, TaskName: 'OrgiastGbReportsData011Sync' };
  const f = fixture(t, [common, data, old]);
  const result = convergeGbReportsSync(f.options);
  assert.equal(result.status, 'OK');
  assert.deepEqual(result.detail.disabledTasks, ["\\reports\\Old'Writer"]);
  assert.deepEqual(result.detail.commands, [common, data]);
  assert.match(f.calls[1], /-TaskName 'Old''Writer' -TaskPath '\\reports\\'/);
  assert.match(f.calls[1], /Get-ScheduledTask/);
  const beacon = buildBeacon({ home: f.home, label: 'test', results: [{ id: 'gbreports-sync', ...result }], planUsage: null });
  const step = beacon.steps.find(step => step.id === 'gbreports-sync');
  assert.equal(step.status, 'ok'); assert.equal(step.reason, result.reason);
});

for (const replacement of [null, { ...common, Enabled: false, State: 'Disabled' }, { ...common, TaskName: 'OrgiastGbReportsDriveSync999' }, { ...common, Actions: old.Actions }]) {
  test(`共通 writer が使えなければ旧 writer を止めない (${replacement?.TaskName || 'missing'}/${replacement?.Enabled})`, t => {
    const f = fixture(t, [old, ...(replacement ? [replacement] : [])]);
    const result = convergeGbReportsSync(f.options);
    assert.equal(result.status, 'NG'); assert.equal(f.calls.length, 1);
    assert.deepEqual(result.detail.disabledTasks, []);
  });
}

test('dry-run はファイルもタスクも変更しない', t => {
  const f = fixture(t);
  const result = convergeGbReportsSync({ ...f.options, dryRun: true });
  assert.equal(result.status, 'OK'); assert.equal(result.repaired, false);
  assert.equal(fs.existsSync(f.home), false); assert.equal(f.calls.length, 1);
  assert.equal(result.detail.wouldDisableTasks.length, 1);
});

test('Windows 以外はファイル・runner に触れず skip', () => {
  const result = convergeGbReportsSync({ platform: 'linux', home: 'does-not-exist', repoRoot: 'does-not-exist', runner: () => assert.fail('runner called') });
  assert.equal(result.status, 'NOTICE'); assert.equal(result.repaired, false);
});

test('PowerShell 失敗を fail として報告', t => {
  const f = fixture(t);
  const result = convergeGbReportsSync({ ...f.options, runner: () => { throw new Error('access denied'); } });
  assert.equal(result.status, 'NG'); assert.match(result.reason, /access denied/);
});

test('既存 PC map の別名解決を使用', t => {
  const f = fixture(t);
  fs.writeFileSync(path.join(f.repoRoot, 'fleet-pc-map.json'), JSON.stringify({ seat: { hostname: 'old-host', remoteName: '作業用011' } }));
  assert.equal(convergeGbReportsSync({ ...f.options, hostname: 'old-host' }).detail.pc, '011');
});

test('000 の titleLabel は既存 resolver のホスト名フォールバックで番号に戻す', t => {
  const f = fixture(t, [{ ...common, TaskName: 'OrgiastGbReportsDriveSync000' }, old]);
  fs.writeFileSync(path.join(f.repoRoot, 'fleet-pc-map.json'), JSON.stringify({ 'kim-PC': { hostname: '000KIMPC', titleLabel: 'KimPC' } }));
  const result = convergeGbReportsSync({ ...f.options, hostname: '000KIMPC' });
  assert.equal(result.detail.pc, '000'); assert.equal(result.status, 'OK');
  assert.equal(result.detail.disabledTasks.length, 1);
});

test('parseTimeLimitMinutes の単体表', () => {
  assert.equal(parseTimeLimitMinutes('PT30M'), 30);
  assert.equal(parseTimeLimitMinutes('PT10M'), 10);
  assert.equal(parseTimeLimitMinutes('PT1H'), 60);
  assert.equal(parseTimeLimitMinutes('PT1H30M'), 90);
  assert.equal(parseTimeLimitMinutes('PT90S'), 1.5);
  assert.equal(parseTimeLimitMinutes('PT0S'), 0);
  assert.equal(parseTimeLimitMinutes(''), null);
  assert.equal(parseTimeLimitMinutes(null), null);
  assert.equal(parseTimeLimitMinutes(undefined), null);
  assert.equal(parseTimeLimitMinutes('bogus'), null);
});

test('common タスクが PT10M のとき Set-ScheduledTask で延長する', t => {
  const commonWithLimit = { ...common, ExecutionTimeLimit: 'PT10M' };
  const f = fixture(t, [commonWithLimit]);
  const result = convergeGbReportsSync(f.options);
  assert.equal(result.status, 'OK');
  assert.equal(result.repaired, true);
  assert.equal(result.detail.extendedTimeLimit.from, 'PT10M');
  assert.equal(result.detail.extendedTimeLimit.to, 'PT30M');
  assert.ok(f.calls.some(c => c.includes('Set-ScheduledTask') && c.includes('PT30M')));
});

test('common タスクが PT30M のとき延長しない', t => {
  const commonWithLimit = { ...common, ExecutionTimeLimit: 'PT30M' };
  const f = fixture(t, [commonWithLimit]);
  const result = convergeGbReportsSync(f.options);
  assert.equal(result.status, 'OK');
  assert.equal(result.detail.extendedTimeLimit, undefined);
  assert.ok(!f.calls.some(c => c.includes('Set-ScheduledTask')));
});

test('common タスクが PT0S（無制限）のとき延長しない', t => {
  const commonWithLimit = { ...common, ExecutionTimeLimit: 'PT0S' };
  const f = fixture(t, [commonWithLimit]);
  const result = convergeGbReportsSync(f.options);
  assert.equal(result.status, 'OK');
  assert.equal(result.detail.extendedTimeLimit, undefined);
  assert.ok(!f.calls.some(c => c.includes('Set-ScheduledTask')));
});

test('dryRun のときは wouldExtendTimeLimit を設定し Set-ScheduledTask を呼ばない', t => {
  const commonWithLimit = { ...common, ExecutionTimeLimit: 'PT10M' };
  const f = fixture(t, [commonWithLimit]);
  const result = convergeGbReportsSync({ ...f.options, dryRun: true });
  assert.equal(result.status, 'OK');
  assert.equal(result.repaired, false);
  assert.deepEqual(result.detail.wouldExtendTimeLimit, { task: commonWithLimit.TaskName, from: 'PT10M', to: 'PT30M' });
  assert.ok(!f.calls.some(c => c.includes('Set-ScheduledTask')));
});
