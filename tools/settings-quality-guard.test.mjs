import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { detectEffortDowngrade, restoreEffortLevel } from './settings-quality-guard.mjs';

const settingsPath = path.join('/tmp', 'quality-guard-home', '.claude', 'settings.json');

for (const level of ['medium', 'high']) {
  test(`${level} は各ツールで警告も拒否も出さない`, (t) => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'quality-allowed-'));
    t.after(() => fs.rmSync(home, { recursive: true, force: true }));
    const file = path.join(home, '.claude', 'settings.json');
    fs.mkdirSync(path.dirname(file));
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
}

test('Edit は settings.json の許容外 effortLevel だけ block する', () => {
  assert.equal(detectEffortDowngrade('Edit', { file_path: settingsPath, new_string: '"effortLevel": "low"' }, settingsPath).blocked, true);
  assert.equal(detectEffortDowngrade('Edit', { file_path: settingsPath, new_string: '"effortLevel": "medium"' }, settingsPath).blocked, false);
  assert.equal(detectEffortDowngrade('Edit', { file_path: settingsPath, new_string: '"effortLevel": "high"' }, settingsPath).blocked, false);
  assert.equal(detectEffortDowngrade('Edit', { file_path: '/tmp/other.json', new_string: '"effortLevel": "low"' }, settingsPath).blocked, false);
});

test('low への変更は設定ファイルだけを対象に拒否する', () => {
  const text = '"effortLevel": "low"';
  for (const [tool, input] of [['Write', { content: `{${text}}` }], ['MultiEdit', { edits: [{ new_string: text }] }]]) {
    assert.equal(detectEffortDowngrade(tool, { file_path: settingsPath, ...input }, settingsPath).blocked, true);
    assert.equal(detectEffortDowngrade(tool, { file_path: '/tmp/other.json', ...input }, settingsPath).blocked, false);
  }
});

test('変数経由の書き込みと、別ファイルへの出力や表示を区別する', () => {
  for (const level of ['low', 'medium', 'high']) {
    const text = `"effortLevel": "${level}"`;
    for (const command of [
      `sed -i 's/"effortLevel": "high"/${text}/' fixture.json`,
      `echo '{${text}}' > fixture.json`,
      `node -e 'console.log({${text}})'`,
    ]) {
      assert.equal(detectEffortDowngrade('Bash', { command }, settingsPath).blocked, false, command);
    }
    const bash = `echo '{${text}}' > "$file"`;
    const ps = `$s.effortLevel = "${level}"; $s | Set-Content $file`;
    assert.equal(detectEffortDowngrade('Bash', { command: bash }, settingsPath).blocked, level === 'low');
    assert.equal(detectEffortDowngrade('PowerShell', { command: ps }, settingsPath).blocked, level === 'low');
  }
});

test('無関係な medium/high は low の検出にも許可にも影響しない', () => {
  for (const label of ['medium', 'high']) {
    const command = `echo '{"effortLevel":"low","label":"${label}"}' > settings.json`;
    assert.equal(detectEffortDowngrade('Bash', { command }, settingsPath).blocked, true);
    assert.equal(detectEffortDowngrade('Bash', { command: `echo '{"label":"${label}"}' > settings.json` }, settingsPath).blocked, false);
  }
});

test('Bash による settings.json の low 化を block する', () => {
  const command = `sed -i 's/"effortLevel": "high"/"effortLevel": "low"/' settings.json`;
  assert.equal(detectEffortDowngrade('Bash', { command }, settingsPath).blocked, true);
});

test('sed の検索側にある旧値で medium・high への修復を拒否しない', () => {
  for (const [from, to] of [['low', 'medium'], ['low', 'high'], ['medium', 'high']]) {
    const command = `sed -i 's/"effortLevel": "${from}"/"effortLevel": "${to}"/' settings.json`;
    assert.equal(detectEffortDowngrade('Bash', { command }, settingsPath).blocked, false);
  }
  const command = '$s.effortLevel = "low"; $s | Set-Content settings.json';
  assert.equal(detectEffortDowngrade('PowerShell', { command }, settingsPath).blocked, true);
});

test('CLI は low を組織指示5番で拒否し、既存の明示的な解除を尊重する', () => {
  const input = JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: settingsPath, new_string: '"effortLevel": "low"' } });
  for (const allow of ['', '1']) {
    const result = spawnSync(process.execPath, [fileURLToPath(new URL('./settings-quality-guard.mjs', import.meta.url))], {
      input, encoding: 'utf8',
      env: { ...process.env, ORGIAST_HOME: path.dirname(path.dirname(settingsPath)), ORGIAST_ALLOW_EFFORT_DOWNGRADE: allow },
    });
    assert.equal(result.status, 0, result.stderr);
    if (allow === '1') {
      assert.equal(result.stdout, '');
    } else {
      const { hookSpecificOutput } = JSON.parse(result.stdout);
      assert.equal(hookSpecificOutput.permissionDecision, 'deny');
      assert.match(hookSpecificOutput.permissionDecisionReason, /組織指示5番.*medium.*low/);
    }
  }
});

test('restoreEffortLevel は low を退避して medium に復元する', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'quality-guard-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'settings.json');
  const backups = path.join(root, 'backups');
  const original = { effortLevel: 'low', other: true };
  fs.writeFileSync(file, JSON.stringify(original));
  const result = restoreEffortLevel(file, { now: 0, backupDir: backups });
  assert.deepEqual(result, { changed: true, from: 'low' });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { ...original, effortLevel: 'medium' });
  const backupFiles = fs.readdirSync(backups);
  assert.equal(backupFiles.length, 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(backups, backupFiles[0]), 'utf8')), original);
});

test('旧版のバックアップがあっても、由来不明の high を変更しない', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'quality-guard-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'settings.json');
  fs.writeFileSync(file, '{"effortLevel":"high"}\n');
  const backups = path.join(root, 'backups');
  fs.mkdirSync(backups);
  fs.writeFileSync(path.join(backups, 'settings.json.bak-2026-12-30T00-00-00-000Z'), '{"effortLevel":"medium"}');
  assert.deepEqual(restoreEffortLevel(file, { includeUnset: true }), { changed: false });
  assert.equal(fs.readFileSync(file, 'utf8'), '{"effortLevel":"high"}\n');
  assert.equal(fs.readdirSync(backups).length, 1);
});

for (const value of [undefined, null]) {
  test(`restoreEffortLevel は sessionstart で ${String(value)} を退避して medium にする`, (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'quality-guard-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const file = path.join(root, 'settings.json');
    const settings = { other: true };
    if (value === null) settings.effortLevel = null;
    fs.writeFileSync(file, JSON.stringify(settings));
    const result = restoreEffortLevel(file, { now: 0, backupDir: path.join(root, 'backups'), includeUnset: true });
    assert.deepEqual(result, { changed: true, from: '未設定' });
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).effortLevel, 'medium');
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

test('組織指示5番・プロジェクト設定・SessionStart の実際の既定が一致し、モデル別・用途別の high は残る', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'effort-sessionstart-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const claudeDir = path.join(home, '.claude');
  fs.mkdirSync(claudeDir);
  const file = path.join(claudeDir, 'settings.json');
  const instructions = fs.readFileSync(new URL('../docs/org-instructions.md', import.meta.url), 'utf8');
  const expected = instructions.match(/^5\.[^\r\n]*?effortLevel[ \t]*既定は?[ \t]*(\w+)/m)?.[1];
  assert.equal(expected, 'medium', '組織指示5番の effortLevel 既定値');
  const project = JSON.parse(fs.readFileSync(new URL('../.claude/settings.json', import.meta.url), 'utf8'));
  assert.equal(project.effortLevel, expected);
  const original = {
    model: 'opus', models: { opus: { effortLevel: 'high' } },
    tasks: { design: { effortLevel: 'high' } }, maxEffortLevel: 'high',
  };
  fs.writeFileSync(file, JSON.stringify(original));
  const result = spawnSync(process.execPath, [fileURLToPath(new URL('./settings-quality-guard.mjs', import.meta.url)), '--mode', 'sessionstart'], {
    encoding: 'utf8', env: { ...process.env, ORGIAST_HOME: home },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { ...original, effortLevel: expected });
  assert.match(result.stdout, /effortLevel.*未設定.*medium.*組織指示5番/);
  assert.equal(fs.readdirSync(path.join(claudeDir, 'backups')).length, 1);
});
