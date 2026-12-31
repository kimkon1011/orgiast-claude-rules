import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DECISION_GOAL } from './lib/decision-goal.mjs';

function run(t, script, args, preload = []) {
  const home = mkdtempSync(path.join(os.tmpdir(), 'decision-goal-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  return execFileSync(process.execPath, [...preload, fileURLToPath(new URL(script, import.meta.url)), ...args], {
    cwd: home, encoding: 'utf8',
    env: { ...process.env, HOME: home, USERPROFILE: home, ORGIAST_HOME: home, ORGIAST_LLM_CATEGORY: '', ORGIAST_ABSOLUTE_RULES: '1', GROQ_API_KEY: 'fixture' },
  });
}

function dryRun(t, ...args) {
  return run(t, './codex-do.mjs', ['--dry-run', '--lane', 'sol', ...args])
    .replace(/^(?:\[codex-do\].*\r?\n)+/, '').trim();
}

test('codex-do の実装・レビューは判断の目標から始まる', t => {
  for (const flags of [[], ['--review']]) {
    const prompt = dryRun(t, ...flags, '変更を確認');
    assert.ok(prompt.startsWith(`${DECISION_GOAL}\n\n## 全プロジェクト共通の禁止事項`));
    assert.ok(prompt.endsWith('## 実装指示\n変更を確認'));
  }
});

test('codex-do の生存確認には目標を追加しない', t => {
  assert.ok(!dryRun(t, 'Reply with exactly: PONG').includes(DECISION_GOAL));
});

