import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { RULES_NOTICE, convergeRuleNotices } from './rules-canon.mjs';
import { createHash } from 'node:crypto';
import { runHook } from './gate-hook-runner.mjs';
import { validateMigration } from './followup-ledger.mjs';
import { guardedExec, validUrgency, hookDecision } from './grobo-exec-gate.mjs';
import { enqueueLimit, tick, queueDir } from './usage-reset-resume.mjs';
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rules-governance-'));
const tool = name => new URL(name, import.meta.url);

test('real Write/Edit hook refuses normative additions and writes a proposal; exact notice passes', () => {
  const home = temp();
  for (const target of ['.claude/CLAUDE.md', '.codex/AGENTS.md', '.gemini/GEMINI.md', '.claude/projects/a/memory/feedback.md', '.claude/skills/a/SKILL.md']) {
    const run = text => spawnSync(process.execPath, [tool('./rules-write-gate.mjs').pathname.replace(/^\/(\w:)/, '$1')], {
      input: JSON.stringify({ tool_name: 'Write', tool_input: { file_path: path.join(home, target), content: text } }),
      encoding: 'utf8', env: { ...process.env, ORGIAST_HOME: home }, windowsHide: true,
    });
    const denied = run('今後は必ず別のメモリーにルールを書く。');
    assert.equal(denied.status, 0); assert.equal(JSON.parse(denied.stdout).hookSpecificOutput.permissionDecision, 'deny');
    assert.deepEqual(JSON.parse(run(RULES_NOTICE).stdout), {});
    assert.deepEqual(JSON.parse(run(RULES_NOTICE.replaceAll('\n', '\r\n')).stdout), {});
  }
  assert.equal(fs.readdirSync(path.join(home, '.claude/rule-proposals')).length, 5);
});

test('registered gate runner preserves denial for Edit and MultiEdit', async () => {
  const home = temp();
  for (const name of ['Edit', 'MultiEdit']) {
    const change = { new_string: '必ず他のメモリーへルールを書く。' };
    const raw = JSON.stringify({ tool_name: name, tool_input: { file_path: path.join(home, '.codex/AGENTS.md'), ...(name === 'Edit' ? change : { edits: [change] }) } });
    const result = await runHook(tool('./rules-write-gate.mjs').pathname.replace(/^\/(\w:)/, '$1'), raw, { env: { ...process.env, ORGIAST_HOME: home }, policyOptions: { home, notify: async () => ({ delivered: 'fixture' }) } });
    assert.equal(JSON.parse(result.stdout).hookSpecificOutput.permissionDecision, 'deny');
  }
});

test('convergence archives captured content and preserves unknown local rules', () => {
  const home = temp(), repo = temp(), original = '必ず正本で確認する。\n';
  fs.mkdirSync(path.join(repo, 'config'));
  fs.mkdirSync(path.join(home, '.claude/rules'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'RULES-MASTER.md'), original);
  fs.writeFileSync(path.join(repo, 'config/rules-source-map.json'), JSON.stringify({ sources: [{ sha256: createHash('sha256').update(original).digest('hex') }] }));
  fs.writeFileSync(path.join(home, '.claude/CLAUDE.md'), original);
  fs.writeFileSync(path.join(home, '.claude/rules/unknown.md'), '別の固有ルール');
  const result = convergeRuleNotices({ home, repo });
  assert.equal(result.changed.length, 5); assert.equal(result.pending.length, 1);
  assert.equal(fs.readFileSync(path.join(home, '.claude/CLAUDE.md'), 'utf8'), RULES_NOTICE);
  assert.equal(fs.readFileSync(path.join(home, '.claude/rules/unknown.md'), 'utf8'), '別の固有ルール');
  const archived = path.join(home, '.claude/rules-source-archive', createHash('sha256').update(original).digest('hex'), 'CLAUDE.md');
  assert.equal(fs.readFileSync(archived, 'utf8'), original);
  assert.equal(convergeRuleNotices({ home, repo }).changed.length, 0);
});

test('migration rejects missing facts, completed rows, and automation; deduplicates id and objective', () => {
  const row = { id: 'fixture', to: 'ClaudeCode', task: 'fixture task', requestedAt: '2026-12-03T00:00:00Z', doneWhen: 'Kim acceptance', ownerAi: 'Codex', ownerPc: '014', dueAt: '2026-12-04T00:00:00Z', nextCheckAt: '2026-12-03T01:00:00Z', requestedBy: 'kim', note: 'fixture provenance', status: '依頼中', statusReason: 'reviewed migration', channel: 'manual', requestKind: 'ai' };
  assert.equal(validateMigration([row], []).accepted.length, 1);
  for (const change of [{ dueAt: '' }, { ownerPc: '' }, { status: '完了' }, { requestKind: 'automation' }, { channel: 'discord' }]) assert.equal(validateMigration([{ ...row, ...change }], []).errors.length, 1);
  assert.equal(validateMigration([{ ...row, id: 'different' }], [row]).skipped.length, 1);
});

test('real guarded subprocess cannot run normally; kim urgent flag allows it only during 60 minutes', () => {
  const home = temp(), marker = path.join(home, 'executed.txt'), now = Date.now();
  const args = [process.execPath, '-e', 'require("node:fs").writeFileSync(process.argv[1], "resumed")', marker];
  assert.equal(guardedExec(args, { home, now, requestId: 'test' }).status, 2);
  assert.equal(fs.existsSync(marker), false);
  fs.mkdirSync(path.join(home, '.claude/grobo-direct'), { recursive: true });
  const flag = { approvedBy: 'kim', kimQuote: '急ぎ', source: 'test fixture only', requestId: 'test', from: new Date(now).toISOString(), to: new Date(now + 3600000).toISOString() };
  fs.writeFileSync(path.join(home, '.claude/grobo-direct/urgent.json'), JSON.stringify(flag));
  assert.equal(guardedExec(args, { home, now: now + 1, requestId: 'test' }).status, 0);
  assert.equal(fs.readFileSync(marker, 'utf8'), 'resumed');
  assert.equal(guardedExec(args, { home, now: now + 3600000, requestId: 'test' }).status, 2);
  assert.equal(validUrgency(flag, 'different', now + 1), false);
  assert.equal(validUrgency({ ...flag, to: new Date(now + 3600001).toISOString() }, 'test', now), false);
  assert.equal(hookDecision({ tool_name: 'Read' }, { ORGIAST_EXEC_ACTOR: 'grobo', ORGIAST_HOME: home }).hookSpecificOutput.permissionDecision, 'deny');
});

test('quota reset runs a harmless real job once, waits before reset, and alerts only after six hours', async () => {
  const home = temp(), now = Date.now(), marker = path.join(home, 'restarted.txt');
  const job = enqueueLimit({ executable: process.execPath, prompt: 'fixture', cwd: home, error: 'usage_limit', resetAt: new Date(now + 1000).toISOString() }, { home, now });
  let calls = 0, alerts = 0;
  const execute = async () => { calls++; const result = spawnSync(process.execPath, ['-e', 'require("node:fs").writeFileSync(process.argv[1], "restarted")', marker], { windowsHide: true }); return { status: result.status === 0 ? 'success' : 'failure' }; };
  const notify = async () => alerts++;
  await tick({ home, now, execute, notify }); assert.equal(calls, 0);
  await tick({ home, now: now + 1000, execute, notify }); assert.equal(fs.readFileSync(marker, 'utf8'), 'restarted');
  await tick({ home, now: now + 2000, execute, notify }); assert.equal(calls, 1);
  assert.equal(JSON.parse(fs.readFileSync(path.join(queueDir(home), `${job.id}.json`))).state, 'resumed');
  enqueueLimit({ executable: process.execPath, prompt: 'blocked fixture', cwd: home, error: 'HTTP 429' }, { home, now });
  await tick({ home, now: now + 6 * 3600000, execute, notify, reset: async () => null });
  await tick({ home, now: now + 6 * 3600000 + 1, execute, notify, reset: async () => null });
  assert.equal(alerts, 1); assert.equal(calls, 1);
});

test('real auto-session guard queues quota holds, while a manual pause does not schedule a restart', async () => {
  const { runChild } = await import('./auto-session.mjs');
  const home = temp(), resetAt = new Date(Date.now() + 60000).toISOString();
  const result = await runChild('claude', 'fixture task', home, home, 1000, { home, log: () => {}, guardVerdict: { blocked: true, reason: 'weekly-threshold', resetsAt: resetAt } });
  assert.equal(result.skippedSeatGuard, true);
  const jobs = fs.readdirSync(queueDir(home)).filter(n => n.endsWith('.json'));
  assert.equal(jobs.length, 1); assert.equal(JSON.parse(fs.readFileSync(path.join(queueDir(home), jobs[0]))).resetAt, resetAt);
  await runChild('claude', 'manual pause fixture', home, home, 1000, { home, log: () => {}, guardVerdict: { blocked: true, reason: 'manual-pause', resetsAt: resetAt } });
  assert.equal(fs.readdirSync(queueDir(home)).filter(n => n.endsWith('.json')).length, 1);
});
