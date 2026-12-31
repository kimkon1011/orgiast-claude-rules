import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { detectEffortDowngrade, restoreEffortLevel } from './settings-quality-guard.mjs';

const settingsPath = path.join('/tmp', 'quality-guard-home', '.claude', 'settings.json');

test('high は各ツールで警告も拒否も出さない', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'quality-allowed-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const file = path.join(home, '.claude', 'settings.json');
  fs.mkdirSync(path.dirname(file));
  const level = 'high';
  fs.writeFileSync(file, JSON.stringify({ effortLevel: level }));
  assert.deepEqual(restoreEffortLevel(file), { changed: false });
  for (const tool_name of ['Edit', 'Write', 'MultiEdit', 'Bash', 'PowerShell']) {
    const text = `"effortLevel": "${level}"`;
    const tool_input = { file_path: file, new_string: text, content: `{${text}}`, edits: [{ new_string: text }], command: `node -e 'settings.json; ${text}'` };
    const result = spawnSync(process.execPath, [fileURLToPath(new URL('./settings-quality-guard.mjs', import.meta.url))], {
      input: JSON.stringify({ tool_name, tool_input }), encoding: 'utf8', env: { ...process.env, ORGIAST_HOME: home, ORGIAST_ALLOW_EFFORT_DOWNGRADE: '' },
    });
    assert.equal(result.status, 0);
    assert.equal(result.stdout, '', `${tool_name}: ${level}`);
  }
});

test('Edit は settings.json の許容外 effortLevel だけ block する', () => {
  assert.equal(detectEffortDowngrade('Edit', { file_path: settingsPath, new_string: '"effortLevel": "low"' }, settingsPath).blocked, true);
  assert.equal(detectEffortDowngrade('Edit', { file_path: settingsPath, new_string: '"effortLevel": "medium"' }, settingsPath).blocked, true);
  assert.equal(detectEffortDowngrade('Edit', { file_path: settingsPath, new_string: '"effortLevel": "high"' }, settingsPath).blocked, false);
  assert.equal(detectEffortDowngrade('Edit', { file_path: '/tmp/other.json', new_string: '"effortLevel": "low"' }, settingsPath).blocked, false);
});

test('medium への変更は設定ファイルだけを対象に拒否する', () => {
  const text = '"effortLevel": "medium"';
  for (const [tool, input] of [['Write', { content: `{${text}}` }], ['MultiEdit', { edits: [{ new_string: text }] }]]) {
    assert.equal(detectEffortDowngrade(tool, { file_path: settingsPath, ...input }, settingsPath).blocked, true);
    assert.equal(detectEffortDowngrade(tool, { file_path: '/tmp/other.json', ...input }, settingsPath).blocked, false);
  }
  assert.equal(detectEffortDowngrade('Bash', { command: `sed -i 's/"effortLevel": "high"/${text}/' settings.json` }, settingsPath).blocked, true);
  assert.equal(detectEffortDowngrade('PowerShell', { command: '$s.effortLevel = "medium"; $s | Set-Content settings.json' }, settingsPath).blocked, true);
});

test('シェルでの設定変更と、別ファイルへの出力や表示を区別する', () => {
  const text = '"effortLevel": "medium"';
  for (const command of [
    `sed -i 's/"effortLevel": "high"/${text}/' fixture.json`,
    `echo '{${text}}' > fixture.json`,
    `node -e 'console.log({${text}})'`,
  ]) {
    assert.equal(detectEffortDowngrade('Bash', { command }, settingsPath).blocked, false, command);
  }
  assert.equal(detectEffortDowngrade('Bash', { command: `echo '{${text}}' > "$file"` }, settingsPath).blocked, true);
  assert.equal(detectEffortDowngrade('Bash', { command: `echo '{"effortLevel":"low"}' > "$file"` }, settingsPath).blocked, true);
});

test('Bash による settings.json の low 化を block する', () => {
  const command = `sed -i 's/"effortLevel": "high"/"effortLevel": "low"/' settings.json`;
  assert.equal(detectEffortDowngrade('Bash', { command }, settingsPath).blocked, true);
});

test('low/mediumからhighへの修復はシェル経由でも拒否しない', () => {
  for (const from of ['low', 'medium']) {
    const command = `sed -i 's/"effortLevel": "${from}"/"effortLevel": "high"/' settings.json`;
    assert.equal(detectEffortDowngrade('Bash', { command }, settingsPath).blocked, false);
  }
  const command = '$s.effortLevel = "low"; $s | Set-Content settings.json';
  assert.equal(detectEffortDowngrade('PowerShell', { command }, settingsPath).blocked, true);
});

test('ORGIAST_ALLOW_EFFORT_DOWNGRADE=1 なら CLI は block しない', () => {
  const input = JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: settingsPath, new_string: '"effortLevel": "low"' } });
  const result = spawnSync(process.execPath, [fileURLToPath(new URL('./settings-quality-guard.mjs', import.meta.url))], {
    input,
    encoding: 'utf8',
    env: { ...process.env, ORGIAST_ALLOW_EFFORT_DOWNGRADE: '1' },
  });
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '');
});

for (const level of ['low', 'medium']) {
  test(`restoreEffortLevel は ${level} を退避して high に復元する`, (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'quality-guard-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const file = path.join(root, 'settings.json');
    const backups = path.join(root, 'backups');
    const original = { effortLevel: level, other: true };
    fs.writeFileSync(file, JSON.stringify(original));
    const result = restoreEffortLevel(file, { now: 0, backupDir: backups });
    assert.deepEqual(result, { changed: true, from: level });
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { ...original, effortLevel: 'high' });
    const backupFiles = fs.readdirSync(backups);
    assert.equal(backupFiles.length, 1);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(backups, backupFiles[0]), 'utf8')), original);
  });
}

test('restoreEffortLevel は high を変更しない', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'quality-guard-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'settings.json');
  fs.writeFileSync(file, '{"effortLevel":"high"}\n');
  assert.deepEqual(restoreEffortLevel(file, { now: 0, backupDir: path.join(root, 'backups') }), { changed: false });
});

for (const value of [undefined, null]) {
  test(`restoreEffortLevel は sessionstart で ${String(value)} を退避して high にする`, (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'quality-guard-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const file = path.join(root, 'settings.json');
    const settings = { other: true };
    if (value === null) settings.effortLevel = null;
    fs.writeFileSync(file, JSON.stringify(settings));
    const result = restoreEffortLevel(file, { now: 0, backupDir: path.join(root, 'backups'), includeUnset: true });
    assert.deepEqual(result, { changed: true, from: '未設定' });
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).effortLevel, 'high');
    assert.equal(fs.readdirSync(path.join(root, 'backups')).length, 1);
  });
}

for (const [label, model, allow, expected] of [
  ['fable', 'FaBlE-5', '', 'opus'], ['1m', 'opus[1m]', '', 'opus[1m]'],
  ['unset', undefined, '', 'opus'], ['opus', 'opus', '', 'opus'], ['sonnet', 'sonnet', '', 'sonnet'],
  ['haiku', 'haiku', '', 'haiku'],
  ['allow', 'fable', '1', 'fable'], ['allow unset', undefined, '1', undefined],
]) {
  test(`sessionstart model: ${label}`, (t) => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'model-guard-'));
    t.after(() => fs.rmSync(home, { recursive: true, force: true }));
    fs.mkdirSync(path.join(home, '.claude'));
    const file = path.join(home, '.claude', 'settings.json');
    fs.writeFileSync(file, JSON.stringify({ model, effortLevel: 'high', other: true }));
    const result = spawnSync(process.execPath, [fileURLToPath(new URL('./settings-quality-guard.mjs', import.meta.url)), '--mode', 'sessionstart'], {
      encoding: 'utf8', env: { ...process.env, ORGIAST_HOME: home, CLAUDE_MODEL_GUARD_ALLOW: allow },
    });
    assert.equal(result.status, 0, result.stderr);
    const settings = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(settings.model, expected);
    assert.equal(settings.effortLevel, 'high');
    assert.equal(settings.other, true);
    assert.equal(result.stdout, model === expected ? '' : `[settings-guard] model: ${model ?? '未設定'} → opus\n`);
    const again = spawnSync(process.execPath, [fileURLToPath(new URL('./settings-quality-guard.mjs', import.meta.url)), '--mode', 'sessionstart'], {
      encoding: 'utf8', env: { ...process.env, ORGIAST_HOME: home, CLAUDE_MODEL_GUARD_ALLOW: allow },
    });
    assert.equal(again.stdout, '');
  });
}

test('sessionstart は effortLevel 未設定も high にしてバックアップする', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'effort-sessionstart-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const claudeDir = path.join(home, '.claude');
  fs.mkdirSync(claudeDir);
  const file = path.join(claudeDir, 'settings.json');
  fs.writeFileSync(file, JSON.stringify({ model: 'opus', other: true }));
  const result = spawnSync(process.execPath, [fileURLToPath(new URL('./settings-quality-guard.mjs', import.meta.url)), '--mode', 'sessionstart'], {
    encoding: 'utf8', env: { ...process.env, ORGIAST_HOME: home },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).effortLevel, 'high');
  assert.match(result.stdout, /effortLevel.*未設定.*high/);
  assert.equal(fs.readdirSync(path.join(claudeDir, 'backups')).length, 1);
});
