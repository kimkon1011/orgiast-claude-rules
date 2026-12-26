#!/usr/bin/env node
/**
 * X-0097 — T3 parent-thread delegation with provider-native CLI sessions.
 *
 * This MCP server never calls an LLM API. In particular, Claude Code is a
 * user-managed native CLI session, not @anthropic-ai/sdk or api.anthropic.com.
 * The caller executes the returned plan in the provider's official environment.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { isEntry } from './is-entry.mjs';

export const ORGIAST_SCENARIO = Object.freeze([
  { taskKind: 'booth-planning-document', provider: 'gemini', label: '展示会ブース企画文書' },
  { taskKind: 'event-promo-video', provider: 'claude-code', label: 'イベントプロモ動画' },
  { taskKind: 'design-review', provider: 'codex', label: 'デザイン確認' },
]);

const PROVIDERS = Object.freeze({
  gemini: { executable: 'gemini', resumeArgs: ['--resume', '{sessionId}'] },
  'claude-code': { executable: 'claude', resumeArgs: ['--resume', '{sessionId}', '-p'] },
  codex: { executable: 'codex', resumeArgs: ['exec', 'resume', '{sessionId}', '-'] },
});

const round = value => Math.round(value * 1e8) / 1e8;
const nonNegative = (value, name) => {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw new Error(`${name} must be a non-negative number`);
  return number;
};

export function compareCacheCost({ staticTokens, turns, inputUsdPerMillion, cachedInputUsdPerMillion }) {
  const fixed = nonNegative(staticTokens, 'staticTokens');
  if (!Array.isArray(turns) || turns.length === 0) throw new Error('turns must not be empty');
  const dynamic = turns.reduce((sum, turn) => sum + nonNegative(turn.taskTokens, 'taskTokens'), 0);
  const repeatedFixed = fixed * turns.length;
  const cachedRead = fixed * Math.max(0, turns.length - 1);
  const fullReread = repeatedFixed + dynamic;
  const maintainedSession = fixed + dynamic;
  const inputRate = nonNegative(inputUsdPerMillion, 'inputUsdPerMillion');
  const cacheRate = nonNegative(cachedInputUsdPerMillion, 'cachedInputUsdPerMillion');
  const fullCost = fullReread * inputRate / 1e6;
  const maintainedCost = maintainedSession * inputRate / 1e6 + cachedRead * cacheRate / 1e6;
  return {
    tokens: { fullReread, maintainedSession, cachedRead, saved: fullReread - maintainedSession },
    costUsd: { fullReread: round(fullCost), maintainedSession: round(maintainedCost), saved: round(fullCost - maintainedCost) },
  };
}

function readState(stateFile) {
  try { return JSON.parse(fs.readFileSync(stateFile, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return { version: 1, threads: {} }; throw error; }
}

function writeState(stateFile, state) {
  fs.mkdirSync(path.dirname(stateFile), { recursive: true });
  const temporary = `${stateFile}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(temporary, stateFile);
}

function scenarioFor(taskKind) {
  const scenario = ORGIAST_SCENARIO.find(row => row.taskKind === taskKind);
  if (!scenario) throw new Error(`unknown taskKind: ${taskKind}`);
  return scenario;
}

export function createDelegateService({ stateFile = path.join(os.homedir(), '.claude', 't3-delegate-sessions.json'), now = () => new Date().toISOString() } = {}) {
  return {
    delegateTask(input) {
      if (!input?.parentThreadId || !input?.task) throw new Error('parentThreadId and task are required');
      const scenario = scenarioFor(input.taskKind);
      if (input.provider && input.provider !== scenario.provider) {
        throw new Error(`taskKind ${input.taskKind} must use ${scenario.provider}`);
      }
      nonNegative(input.staticTokens, 'staticTokens');
      nonNegative(input.taskTokens, 'taskTokens');
      const state = readState(stateFile);
      const thread = state.threads[input.parentThreadId] ||= { providers: {} };
      const existing = thread.providers[scenario.provider];
      const session = existing || {
        sessionId: crypto.randomUUID(),
        createdAt: now(),
        turns: [],
      };
      session.turns.push({ taskKind: input.taskKind, staticTokens: Number(input.staticTokens), taskTokens: Number(input.taskTokens), delegatedAt: now() });
      session.updatedAt = now();
      thread.providers[scenario.provider] = session;
      writeState(stateFile, state);
      const native = PROVIDERS[scenario.provider];
      return {
        parentThreadId: input.parentThreadId,
        backendSessionId: session.sessionId,
        provider: scenario.provider,
        taskKind: input.taskKind,
        cacheMode: existing ? 'continued-session' : 'new-session',
        transport: {
          kind: 'native-cli', userManaged: true, api: false,
          executable: native.executable,
          args: native.resumeArgs.map(value => value.replace('{sessionId}', session.sessionId)),
          taskVia: 'stdin',
        },
        task: input.task,
      };
    },
  };
}

export function mcpTools() {
  return [{
    name: 'delegate_task',
    description: 'Delegate one Orgiast task to a persistent provider-native CLI session without calling an LLM API.',
    inputSchema: {
      type: 'object', additionalProperties: false,
      required: ['parentThreadId', 'taskKind', 'task', 'staticTokens', 'taskTokens'],
      properties: {
        parentThreadId: { type: 'string' },
        taskKind: { type: 'string', enum: ORGIAST_SCENARIO.map(row => row.taskKind) },
        provider: { type: 'string', enum: Object.keys(PROVIDERS) },
        task: { type: 'string' },
        staticTokens: { type: 'number', minimum: 0 },
        taskTokens: { type: 'number', minimum: 0 },
      },
    },
  }];
}

export function handleMcpRequest(request, service = createDelegateService()) {
  if (request.method === 'initialize') return { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'orgiast-t3-delegate', version: '1.0.0' } };
  if (request.method === 'tools/list') return { tools: mcpTools() };
  if (request.method === 'tools/call') {
    if (request.params?.name !== 'delegate_task') throw new Error(`unknown tool: ${request.params?.name}`);
    const result = service.delegateTask(request.params.arguments);
    return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result };
  }
  if (request.method === 'notifications/initialized') return undefined;
  throw new Error(`unsupported method: ${request.method}`);
}

async function runStdio() {
  const service = createDelegateService();
  const lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line.trim()) continue;
    let request;
    try {
      request = JSON.parse(line);
      const result = handleMcpRequest(request, service);
      if (request.id != null && result !== undefined) process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: request.id, result })}\n`);
    } catch (error) {
      if (request?.id != null) process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: request.id, error: { code: -32603, message: error.message } })}\n`);
    }
  }
}

if (isEntry(import.meta.url)) await runStdio();
