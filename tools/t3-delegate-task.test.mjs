import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  ORGIAST_SCENARIO,
  createDelegateService,
  compareCacheCost,
  handleMcpRequest,
  mcpTools,
} from './t3-delegate-task.mjs';

test('delegate_task exposes the Orgiast provider split over MCP', () => {
  assert.deepEqual(ORGIAST_SCENARIO.map(({ taskKind, provider }) => [taskKind, provider]), [
    ['booth-planning-document', 'gemini'],
    ['event-promo-video', 'claude-code'],
    ['design-review', 'codex'],
  ]);
  assert.equal(mcpTools()[0].name, 'delegate_task');
});

test('parent screen thread reuses one native CLI backend session per provider', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't3-delegate-'));
  const service = createDelegateService({ stateFile: path.join(dir, 'sessions.json') });

  const first = service.delegateTask({
    parentThreadId: 'screen-1', taskKind: 'booth-planning-document',
    task: '展示会ブース企画文書を作る', staticTokens: 1000, taskTokens: 100,
  });
  const second = service.delegateTask({
    parentThreadId: 'screen-1', taskKind: 'booth-planning-document',
    task: '企画文書を修正する', staticTokens: 1000, taskTokens: 50,
  });
  const codex = service.delegateTask({
    parentThreadId: 'screen-1', taskKind: 'design-review',
    task: 'デザインを確認する', staticTokens: 800, taskTokens: 80,
  });

  assert.equal(first.provider, 'gemini');
  assert.equal(first.transport.kind, 'native-cli');
  assert.equal(first.backendSessionId, second.backendSessionId);
  assert.equal(second.cacheMode, 'continued-session');
  assert.notEqual(codex.backendSessionId, first.backendSessionId);
  assert.equal(codex.parentThreadId, 'screen-1');
});

test('Claude Code is represented only as a user-managed native CLI, never an API', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't3-delegate-'));
  const service = createDelegateService({ stateFile: path.join(dir, 'sessions.json') });
  const result = service.delegateTask({
    parentThreadId: 'screen-2', taskKind: 'event-promo-video',
    task: 'イベント動画を制作する', staticTokens: 1200, taskTokens: 200,
  });

  assert.equal(result.provider, 'claude-code');
  assert.equal(result.transport.kind, 'native-cli');
  assert.equal(result.transport.userManaged, true);
  assert.equal(result.transport.api, false);
  assert.doesNotMatch(JSON.stringify(result), /api\.anthropic\.com|@anthropic-ai\/sdk/);
});

test('cache comparison reports tokens and cost against full rereads', () => {
  const comparison = compareCacheCost({
    staticTokens: 1000,
    turns: [{ taskTokens: 100 }, { taskTokens: 50 }, { taskTokens: 25 }],
    inputUsdPerMillion: 2,
    cachedInputUsdPerMillion: 0.2,
  });

  assert.deepEqual(comparison.tokens, {
    fullReread: 3175,
    maintainedSession: 1175,
    cachedRead: 2000,
    saved: 2000,
  });
  assert.equal(comparison.costUsd.fullReread, 0.00635);
  assert.equal(comparison.costUsd.maintainedSession, 0.00275);
  assert.equal(comparison.costUsd.saved, 0.0036);
});

test('delegate_task rejects a provider override that conflicts with the scenario', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't3-delegate-'));
  const service = createDelegateService({ stateFile: path.join(dir, 'sessions.json') });
  assert.throws(() => service.delegateTask({
    parentThreadId: 'screen-3', taskKind: 'design-review', provider: 'gemini',
    task: 'デザイン確認', staticTokens: 10, taskTokens: 5,
  }), /taskKind design-review must use codex/);
});

test('MCP tools/call returns structured delegate_task output', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't3-delegate-'));
  const service = createDelegateService({ stateFile: path.join(dir, 'sessions.json') });
  const result = handleMcpRequest({
    method: 'tools/call',
    params: { name: 'delegate_task', arguments: {
      parentThreadId: 'screen-4', taskKind: 'design-review', task: '確認',
      staticTokens: 500, taskTokens: 20,
    } },
  }, service);
  assert.equal(result.structuredContent.provider, 'codex');
  assert.equal(JSON.parse(result.content[0].text).backendSessionId, result.structuredContent.backendSessionId);
});

test('implementation does not add an Anthropic SDK, endpoint, or API-model fallback', () => {
  const source = fs.readFileSync(new URL('./t3-delegate-task.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]@anthropic-ai\/sdk|import\s*\(['"]@anthropic-ai\/sdk/);
  assert.doesNotMatch(source, /fetch\s*\(\s*['"]https:\/\/api\.anthropic\.com/);
  assert.doesNotMatch(source, /fallback[^\n]*claude-/i);
});
