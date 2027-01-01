import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const hook = fileURLToPath(new URL('./vercel-deploy-target-guard.mjs', import.meta.url));

function run(command, cwd, tool = 'Bash') {
  const result = spawnSync(process.execPath, [hook], {
    input: JSON.stringify({ tool_name: tool, tool_input: { command }, cwd }), encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

function fixture(name, linkedProject) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'vercel-target-guard-'));
  fs.writeFileSync(path.join(directory, 'package.json'), JSON.stringify({ name }));
  if (linkedProject) {
    fs.mkdirSync(path.join(directory, '.vercel'));
    fs.writeFileSync(path.join(directory, '.vercel', 'project.json'), JSON.stringify({ projectName: linkedProject }));
  }
  return directory;
}

test('denies a production deploy linked to another project', () => {
  const directory = fixture('aujust-gakkai-automation', 'assign-app');
  try {
    const output = JSON.parse(run('vercel --prod', directory)).hookSpecificOutput;
    assert.equal(output.permissionDecision, 'deny');
    assert.match(output.permissionDecisionReason, /assign-app/);
    assert.match(output.permissionDecisionReason, /aujust-gakkai-automation/);
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});

test('finds a production deploy after a shell operator', () => {
  const directory = fixture('aujust-gakkai-automation', 'assign-app');
  try { assert.equal(JSON.parse(run('echo ready && vercel --prod', directory)).hookSpecificOutput.permissionDecision, 'deny'); }
  finally { fs.rmSync(directory, { recursive: true, force: true }); }
});

for (const [name, command] of [
  ['ignores a deployment description in a heredoc body', "cat <<'EOF' > report.md\nvercel promote を実行\nEOF\nnode tools/foo.mjs"],
  ['ignores a production deployment description in a quoted argument', 'node tools/foo.mjs --title "vercel --prod の説明"'],
  ['ignores rollback text quoted for echo', 'echo "vercel rollback"'],
  ['ignores production deployment text quoted for grep', 'grep -r "vercel --prod" .'],
  ['ignores a quoted command name', "'vercel' --prod"],
]) {
  test(name, () => assert.equal(run(command, os.tmpdir()), ''));
}

for (const command of [
  'vercel --prod',
  'npx vercel --prod',
  'env VERCEL_ORG_ID=team vercel --prod',
  'pnpm exec vercel --prod',
  'yarn vercel --prod',
  'echo ready && vercel --prod',
]) {
  test(`recognizes an executable production deployment: ${command}`, () => {
    const directory = fixture('assign-app');
    try { assert.equal(JSON.parse(run(command, directory)).hookSpecificOutput.permissionDecision, 'deny'); }
    finally { fs.rmSync(directory, { recursive: true, force: true }); }
  });
}

test('allows a production deploy linked to the expected project', () => {
  const directory = fixture('assign-app', 'assign-app');
  try { assert.equal(run('vercel --prod', directory), ''); }
  finally { fs.rmSync(directory, { recursive: true, force: true }); }
});

for (const command of ['vercel ls', 'vercel inspect example.vercel.app', 'vercel alias ls --scope team']) {
  test(`allows read-only command: ${command}`, () => assert.equal(run(command, os.tmpdir()), ''));
}

test('denies production deploy when project.json is absent', () => {
  const directory = fixture('assign-app');
  try { assert.match(JSON.parse(run('vercel --prod', directory)).hookSpecificOutput.permissionDecisionReason, /project\.json/); }
  finally { fs.rmSync(directory, { recursive: true, force: true }); }
});

test('allows scoped promote with an explicit target when project.json is absent', () => {
  const directory = fixture('assign-app');
  try { assert.equal(run('vercel promote https://example.vercel.app --scope team', directory), ''); }
  finally { fs.rmSync(directory, { recursive: true, force: true }); }
});

test('--cwd uses the selected directory project link and package name', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'vercel-target-base-'));
  const selected = path.join(base, 'selected');
  fs.mkdirSync(path.join(selected, '.vercel'), { recursive: true });
  fs.writeFileSync(path.join(selected, 'package.json'), JSON.stringify({ name: 'aujust-gakkai-automation' }));
  fs.writeFileSync(path.join(selected, '.vercel', 'project.json'), JSON.stringify({ projectName: 'assign-app' }));
  try {
    const reason = JSON.parse(run('vercel --prod --cwd selected', base)).hookSpecificOutput.permissionDecisionReason;
    assert.match(reason, /assign-app/);
    assert.match(reason, /aujust-gakkai-automation/);
    assert.match(reason, new RegExp(selected.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')));
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('denies an explicit project that differs from the expected project', () => {
  const directory = fixture('assign-app', 'assign-app');
  try { assert.match(JSON.parse(run('vercel --prod --project other-app', directory)).hookSpecificOutput.permissionDecisionReason, /other-app/); }
  finally { fs.rmSync(directory, { recursive: true, force: true }); }
});

test('ignores non-Bash events', () => assert.equal(run('vercel --prod', os.tmpdir(), 'PowerShell'), ''));
