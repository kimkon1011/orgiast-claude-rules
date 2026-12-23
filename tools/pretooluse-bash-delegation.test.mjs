import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'pretooluse-bash-delegation.mjs');
test('900文字境界と標準出力のみの調査を区別する', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bash-deleg-boundary-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  for (const writer of ['> out', '>> out', '| tee out', 'Set-Content out', 'Out-File out', 'fs.writeFileSync()']) {
    const prefix = `node -e "${writer};`;
    for (const size of [899, 900]) {
      const command = prefix + 'x'.repeat(size - prefix.length - 1) + '"';
      const output = run({ tool_name: 'Bash', tool_input: { command } }, home).stdout;
      if (size === 899) assert.equal(output, '');
      else assert.match(output, /permissionDecision/, writer);
    }
  }
  for (const tool_name of ['Bash', 'PowerShell']) {
    assert.equal(run({ tool_name, tool_input: { command: `node -e "console.log('${'x'.repeat(9000)}')"` } }, home).stdout, '');
  }
});
function run(input, home) { return spawnSync(process.execPath, [script], { input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8', env: { ...process.env, ORGIAST_HOME: home } }); }
test('long node eval denies', () => { const r = run({ tool_name: 'Bash', tool_input: { command: `node -e "fs.writeFileSync('out', 'data');${'x'.repeat(2100)}"` } }); assert.equal(r.status, 0); assert.match(r.stdout, /permissionDecision/); });
test('plain, short and delegated commands do not warn', () => { for (const command of ['git log --oneline', 'node -e "1+1"', `node tools/llm-ask.mjs "${'x'.repeat(2100)}"`]) assert.equal(run({ tool_name: 'Bash', tool_input: { command } }).stdout, ''); });
test('block denies over 900 chars, override cannot disable deny', () => { const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bash-deleg-')); fs.mkdirSync(path.join(home, '.claude')); fs.writeFileSync(path.join(home, '.claude', 'cost-enforce.json'), '{"mode":"block"}'); const input = { tool_name: 'Bash', tool_input: { command: `node -e "fs.writeFileSync('out', 'data');${'x'.repeat(2100)}"` } }; assert.match(run(input, home).stdout, /permissionDecision.*deny/); fs.writeFileSync(path.join(home, '.claude', 'cost-enforce-override'), '1'); const output = run(input, home).stdout; assert.match(output, /permissionDecision.*deny/); assert.match(output, /permissionDecision/); });
test('mode=block で Codex クールダウン中でも Gemini があれば deny を維持する', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bash-deleg-cooldown-'));
  fs.mkdirSync(path.join(home, '.claude'));
  fs.writeFileSync(path.join(home, '.claude', 'cost-enforce.json'), '{"mode":"block"}');
  fs.writeFileSync(path.join(home, '.claude', 'provider-cooldown.json'), JSON.stringify({ codex: { until: Date.now() + 60 * 60_000, reason: 'usage_limit', at: Date.now() } }));
  const bin = path.join(home, 'bin'); fs.mkdirSync(bin);
  const gemini = path.join(bin, process.platform === 'win32' ? 'gemini.cmd' : 'gemini');
  fs.writeFileSync(gemini, process.platform === 'win32' ? '@exit /b 0\r\n' : '#!/bin/sh\nexit 0\n'); fs.chmodSync(gemini, 0o755);
  const input = { tool_name: 'Bash', tool_input: { command: `node -e "fs.writeFileSync('out', 'data');${'x'.repeat(2100)}"` } };
  const output = spawnSync(process.execPath, [script], { input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, ORGIAST_HOME: home } }).stdout;
  assert.match(output, /permissionDecision.*deny/);
  assert.match(output, /内蔵フォールバック/);
});
test('mode=block で Codex とフォールバックが使えなくても deny する', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bash-deleg-no-fallback-'));
  fs.mkdirSync(path.join(home, '.claude'));
  fs.writeFileSync(path.join(home, '.claude', 'cost-enforce.json'), '{"mode":"block"}');
  fs.writeFileSync(path.join(home, '.claude', 'provider-cooldown.json'), JSON.stringify({ codex: { until: Date.now() + 60 * 60_000, reason: 'usage_limit_no_fallback', at: Date.now() } }));
  const input = { tool_name: 'Bash', tool_input: { command: `node -e "fs.writeFileSync('out', 'data');${'x'.repeat(2100)}"` } };
  const output = run(input, home).stdout;
  assert.match(output, /permissionDecision.*deny/);
  assert.match(output, /全滅なら実装を止め/);
});
test('large spec authoring passes but large interpreter heredoc is denied in block mode', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bash-deleg-kinds-')); fs.mkdirSync(path.join(home, '.claude')); fs.writeFileSync(path.join(home, '.claude', 'cost-enforce.json'), '{"mode":"block"}');
  assert.equal(run({ tool_name: 'Bash', tool_input: { command: `cat > spec.md <<'SPEC_EOF'\n${'x'.repeat(2100)}\nSPEC_EOF` } }, home).stdout, '');
  assert.match(run({ tool_name: 'Bash', tool_input: { command: `python - > out <<'PY'\n${'x'.repeat(2100)}\nPY` } }, home).stdout, /permissionDecision.*deny/);
});
test('broken stdin exits zero', () => { const r = run('{nope'); assert.equal(r.status, 0); assert.equal(r.stdout, ''); });
test('session approval (LANE-OK) is permanent: no expiry, no session binding (2026-12-05 kim決定)', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bash-approval-')); t.after(() => fs.rmSync(home, { recursive: true, force: true })); fs.mkdirSync(path.join(home, '.claude'));
  const input = { session_id: 's', tool_name: 'Bash', tool_input: { command: `node -e "fs.writeFileSync('x','${'x'.repeat(2100)}')"` } };
  for (const delta of [3500000, -1]) {
    fs.writeFileSync(path.join(home, '.claude/claude-impl-allow.json'), JSON.stringify({ sessionId: 's', marker: '[LANE-OK]', until: new Date(Date.now() + delta).toISOString() }));
    assert.match(run(input, home).stdout, /additionalContext/);
  }
  assert.equal(run({ ...input, session_id: 'other' }, home).stdout.includes('additionalContext'), true);
});
