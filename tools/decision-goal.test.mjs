import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ABSOLUTE_RULES_SYSTEM, withAbsoluteRules } from './lib/absolute-rules.mjs';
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

function messages(t, category, ...args) {
  const mock = `globalThis.fetch = async (_, init) => {
    console.log(JSON.stringify(JSON.parse(init.body).messages));
    return Response.json({ choices: [{ message: { content: 'PONG' } }] });
  };`;
  const stdout = run(t, './llm-ask.mjs', ['--provider', 'groq', '--no-fallback', '--no-persist',
    '--category', category, ...args], ['--import', 'data:text/javascript,' + encodeURIComponent(mock)]);
  return JSON.parse(stdout.split('\n')[0]);
}

test('llm-ask は分類の出力指定と入力本文を維持する', t => {
  assert.deepEqual(messages(t, 'classification', '--system', 'AかBのみ返す', '分類対象'), [
    { role: 'system', content: DECISION_GOAL + '\n\n' + ABSOLUTE_RULES_SYSTEM + '\n\nAかBのみ返す' },
    { role: 'user', content: '分類対象' },
  ]);
});

test('llm-ask は system 未指定でも目標を渡し、health_probe はそのまま送る', t => {
  assert.deepEqual(messages(t, 'other', '確認')[0], { role: 'system', content: DECISION_GOAL + '\n\n' + ABSOLUTE_RULES_SYSTEM });
  assert.deepEqual(messages(t, 'health_probe', 'Reply with exactly: PONG'), [
    { role: 'system', content: ABSOLUTE_RULES_SYSTEM },
    { role: 'user', content: 'Reply with exactly: PONG' },
  ]);
});

test('キャッシュ用の system ブロックでも目標を先頭に保つ', () => {
  const block = { type: 'text', text: DECISION_GOAL, cache_control: { type: 'ephemeral' } };
  const result = withAbsoluteRules([{ role: 'system', content: [block] }]);
  assert.deepEqual(result[0].content, [{ ...block, text: DECISION_GOAL + '\n\n' + ABSOLUTE_RULES_SYSTEM }]);
  assert.deepEqual(withAbsoluteRules(result), result);
});
