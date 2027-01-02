#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { spawn } from 'node:child_process';
import { isEntry } from './is-entry.mjs';
import { readStdinWithTimeout } from './lib/hook-stdin.mjs';
import { EVENTS, defaultRepo, describeHook, readDispatchManifest, tokens, isDispatcher } from './hook-dispatch-registry.mjs';
import { acknowledgeRecovery, journalPrompt, markJournal } from './prompt-journal.mjs';
import { dedupeContext } from './lib/context-dedupe.mjs';
import { redactForShare } from './lib/share-secrets.mjs';
import { backgroundSpawnOptions } from './lib/background-spawn.mjs';
import { createReclaimDirectory, removeReclaimDirectory } from './lib/reclaim-lock.mjs';
import { isScheduledWake, recordScheduledWake } from './lib/inbox-display-policy.mjs';

process.env.ORDER_VIA_HOOK = '1';

export function matches(matcher, event, input) {
  if (!matcher || matcher === '*') return true;
  const value = ['PreToolUse', 'PostToolUse'].includes(event) ? input.tool_name
    : event === 'SessionStart' ? input.source : event === 'SessionEnd' ? input.reason
      : event === 'Notification' ? input.notification_type : '';
  try { return new RegExp(`^(?:${matcher})$`).test(String(value || '')); } catch { return false; }
}
export function parseOutput(stdout) {
  try { return JSON.parse(String(stdout).trim()); } catch {}
  for (const line of String(stdout).trim().split(/\r?\n/).reverse()) {
    try { return JSON.parse(line); } catch {}
  }
  return null;
}
const entryHook = 'claude-entry-inject.mjs';
const promptLimit = 9500;

function pruneAndCount(dir, suffix, now, ttlMs) {
  let active = 0;
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith(suffix)) continue;
    const file = path.join(dir, name);
    try {
      const age = now - fs.statSync(file).mtimeMs;
      if (age > ttlMs || age < -60000) fs.unlinkSync(file);
      else active++;
    } catch {}
  }
  return active;
}

function promptContexts(items, home = process.env.ORGIAST_HOME || os.homedir()) {
  // Move only the rules (at most 7000 characters), never reorder decisions or warnings.
  items.sort((a, b) => Number(b.name === entryHook) - Number(a.name === entryHook));
  const size = () => items.reduce((n, item) => n + 1 + item.text.length, -1);
  let total = size();
  if (total > promptLimit) {
    items = items.filter(({ text, dedupe }) => !dedupe || dedupeContext(text, { ...dedupe, record: false }));
    total = size();
  }
  if (total > promptLimit) {
    const dir = path.resolve(home, '.claude', 'state', 'hook-context');
    try {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      pruneAndCount(dir, '.txt', Date.now(), 86400000);
    } catch { /* Report write failures per hook below. */ }
    const nextFile = () => path.join(dir, randomUUID() + '.txt');
    const write = (file, value) => fs.writeFileSync(file, value, { flag: 'wx', mode: 0o600 });
    const index = nextFile();
    const pointer = '続きは Read ' + index;
    let indexed = total + 1 + pointer.length;
    for (const item of [...items].sort((a, b) => b.text.length - a.text.length)) {
      if (total <= promptLimit) break;
      if (item.name === entryHook) continue;
      const file = nextFile();
      const name = redactForShare(item.name).replace(/\s+/g, ' ').slice(0, 80);
      const safe = redactForShare(item.text);
      const lead = safe.trimStart().slice(0, 64).replace(/\s+/g, ' ').trimEnd();
      const notice = `[${name}] ${lead}… 続きは Read ${file}`;
      // A large fan-out may leave less room than the absolute paths alone need.
      if (notice.length >= item.text.length && indexed <= promptLimit) break;
      try {
        write(file, safe);
        item.notice = notice;
        item.brief = `[${name}] ${lead.slice(0, 16)}…`;
      } catch { item.brief = item.notice = `[${name}] 省略（保存失敗）`; }
      total += item.notice.length - item.text.length;
      indexed -= item.text.length + 1;
    }
    if (total > promptLimit) {
      const spilled = items.filter(item => item.notice);
      let link = pointer;
      try { write(index, spilled.map(item => item.notice).join('\n')); }
      catch { link = '省略した出力の一覧を保存できませんでした'; }
      for (const item of spilled) {
        item.notice = indexed + item.brief.length + 1 <= promptLimit ? item.brief : '';
        if (item.notice) indexed += item.notice.length + 1;
      }
      items.push({ text: link });
    }
  }
  return items.map(({ text, notice, dedupe }) => notice ?? (dedupe ? dedupeContext(text, dedupe) : text)).filter(Boolean);
}

export function mergeResults(event, results, { home, sessionId } = {}) {
  const reasons = [], contexts = [], messages = [];
  let permission, updatedInput, continueValue, stopReason, sessionTitle, legacyBlock = false;
  for (const [index, result] of results.entries()) {
    const addContext = text => {
      // Session-wide hashes survive compact, but the injected rules may no longer be visible.
      const dedupe = !['lost-prompt-context.mjs', entryHook].includes(result.name) && sessionId
        ? { home, sessionId, source: `dispatch:${result.name || index}` } : null;
      if (event === 'UserPromptSubmit') {
        contexts.push({ name: result.name || `hook-${index}`, text: String(text), dedupe });
        return;
      }
      const fresh = event === 'PostToolUse' && dedupe ? dedupeContext(text, dedupe) : text;
      if (fresh) contexts.push(fresh);
    };
    if ((result.timedOut && !(result.name === 'kim-inbox.mjs' && result.contextComplete)) || result.skipped || ![0, 2].includes(result.status)) continue;
    const out = parseOutput(result.stdout), specific = out?.hookSpecificOutput;
    const blockReason = () => [specific?.permissionDecisionReason, out?.reason, result.stderr]
      .map(value => String(value ?? '').trim()).find(Boolean) || 'Hook blocked the operation';
    if (result.status === 2) {
      reasons.push(blockReason());
      if (specific?.additionalContext) addContext(specific.additionalContext);
      legacyBlock = true;
    } else {
      if (specific?.permissionDecision === 'deny' || out?.decision === 'block') reasons.push(blockReason());
      if (specific?.additionalContext) addContext(specific.additionalContext);
      if (typeof specific?.sessionTitle === 'string' && specific.sessionTitle.trim() && ['SessionStart', 'UserPromptSubmit'].includes(event)) sessionTitle = specific.sessionTitle;
      if (!out && result.stdout?.trim() && ['SessionStart', 'UserPromptSubmit', 'PostToolUse'].includes(event)) addContext(result.stdout.trim());
      if (out?.systemMessage) messages.push(out.systemMessage);
      if (specific?.permissionDecision === 'ask') permission = 'ask';
      else if (specific?.permissionDecision === 'allow' && !permission) permission = 'allow';
      if (specific?.updatedInput) updatedInput = { ...updatedInput, ...specific.updatedInput };
      if (out?.continue === false) { continueValue = false; stopReason = out.stopReason; }
    }
  }
  const payload = {};
  if (event === 'PreToolUse') {
    const specific = { hookEventName: event };
    if (reasons.length) Object.assign(specific, { permissionDecision: 'deny', permissionDecisionReason: reasons.join('\n') });
    else if (permission) specific.permissionDecision = permission;
    if (contexts.length) specific.additionalContext = contexts.join('\n');
    if (updatedInput && !reasons.length) specific.updatedInput = updatedInput;
    if (Object.keys(specific).length > 1) payload.hookSpecificOutput = specific;
  } else {
    if (reasons.length && ['Stop', 'UserPromptSubmit', 'PostToolUse'].includes(event)) Object.assign(payload, { decision: 'block', reason: reasons.join('\n') });
    const parts = event === 'UserPromptSubmit' ? promptContexts(contexts, home) : contexts;
    if (parts.length && event !== 'Stop') payload.hookSpecificOutput = { hookEventName: event, additionalContext: parts.join('\n') };
    if (sessionTitle) payload.hookSpecificOutput = { ...payload.hookSpecificOutput, hookEventName: event, sessionTitle };
  }
  if (messages.length) payload.systemMessage = messages.join('\n');
  if (continueValue === false) Object.assign(payload, { continue: false, stopReason });
  // SessionStart/Notification/SessionEnd have no JSON blocking decision. Preserve
  // legacy code 2 there; tool/Stop blocking is represented by the merged JSON.
  const status = legacyBlock && !['PreToolUse', 'Stop', 'UserPromptSubmit', 'PostToolUse'].includes(event) ? 2 : 0;
  return { status, stdout: Object.keys(payload).length ? JSON.stringify(payload) + '\n' : '', stderr: status === 2 ? reasons.join('\n') : '', payload };
}

export function acquireLoadLease(home, { now = Date.now(), free = os.freemem(), total = os.totalmem(), maxActive = 4, ttlMs = 180000 } = {}) {
  const dir = path.join(home, '.claude', 'hook-metrics', 'active');
  let lease, active = 0;
  try {
    fs.mkdirSync(dir, { recursive: true });
    lease = path.join(dir, `${process.pid}-${randomUUID()}.lock`);
    fs.writeFileSync(lease, String(now), { flag: 'wx' });
    active = pruneAndCount(dir, '.lock', now, ttlMs);
  } catch {}
  return { overloaded: active > maxActive || free < Math.max(512 * 1024 ** 2, total * 0.06), active,
    release() { if (lease) { try { fs.unlinkSync(lease); } catch {} } } };
}
export function appendMetrics(home, record) {
  try {
    const dir = path.join(home, '.claude', 'hook-metrics');
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, `${record.at.slice(0, 10)}.jsonl`), JSON.stringify(record) + '\n');
  } catch { /* disk failure must not prevent gate execution */ }
}
// Leave time for metrics, output and isolate shutdown before the CLI timeout.
function dispatchBudgetMs(home, event, manifest) {
  let seconds = Math.max(1, ...(manifest.events[event] || []).map(h => Number(h.timeout) || 10)) + 10;
  try {
    const settings = JSON.parse(fs.readFileSync(path.join(home, '.claude/settings.json'), 'utf8'));
    for (const hook of (settings.hooks?.[event] || []).flatMap(g => g.hooks || [])) {
      if (isDispatcher(hook) && tokens(hook.command).at(-1) === event && Number(hook.timeout) > 0) {
        seconds = Math.min(seconds, Number(hook.timeout));
      }
    }
  } catch { /* isolated calls use the same default as collapseHooks */ }
  return seconds * 1000 - Math.min(1000, seconds * 100);
}
function workerSlot(options) {
  let worker, current, retired = false;
  const children = new Set();
  const retire = () => {
    retired = true;
    for (const pid of children) { try { process.kill(pid, 'SIGKILL'); } catch {} }
    children.clear();
    if (worker) { worker.unref(); void worker.terminate(); }
  };
  // kim-inbox pushes its context before persisting shown-state, so it can stall
  // after a complete delivery. A timed-out gate that already emitted an intact
  // context keeps it for mergeResults; partial output stays discarded (#1621).
  const timeoutResult = () => {
    const hook = current?.hook;
    const contextComplete = hook?.name === 'kim-inbox.mjs'
      && Boolean(hook?.node && parseOutput(current?.stdout || '')?.hookSpecificOutput?.additionalContext);
    return { status: 0, stdout: contextComplete ? current.stdout : '', stderr: '', timedOut: true, contextComplete };
  };
  return {
    get retired() { return retired; },
    close: retire,
    run(hook, raw, timeoutMs) {
      if (retired) throw new Error('worker retired');
      return new Promise(resolve => {
        const id = randomUUID();
        const finish = result => {
          if (current?.id !== id) return;
          clearTimeout(current.timer); current = null;
          resolve(result);
        };
        // Streamed task-local writes accumulate here so the timeout decision can
        // see a completed context even after the isolate is wedged.
        current = { id, hook, stdout: '', finish, timer: setTimeout(() => {
          const result = timeoutResult();
          retire();
          finish(result);
        }, timeoutMs) };
        if (!worker) {
          try {
            worker = new Worker(new URL('./hook-dispatch-worker.mjs', import.meta.url), {
              workerData: { pool: true }, stdout: true, stderr: true,
              env: options.env || process.env, execArgv: [],
            });
          } catch (error) {
            retire(); finish({ status: 1, stdout: '', stderr: error.message }); return;
          }
          options.onWorkerCreated?.();
          // Hooks use the bounded, task-local capture in the worker. Drain any
          // runtime diagnostics without mixing them with another hook's JSON.
          worker.stdout.resume(); worker.stderr.resume();
          worker.on('message', message => {
            if (message.id !== current?.id) return;
            if (message.stream) { current.stdout = (current.stdout + String(message.text)).slice(-4 * 1024 * 1024); return; }
            if (message.childSpawn) options.onWorkerSpawn?.(message.childSpawn, current.hook);
            if (message.childPid) children.add(message.childPid);
            if (message.childClosed) children.delete(message.childClosed);
            if (message.deadlineHit) {
              if (typeof message.stdout === 'string') current.stdout = message.stdout;
              const result = timeoutResult();
              retire();
              current.finish(result);
            } else if (message.result) {
              children.clear(); current.finish(message.result);
            }
          });
          worker.once('error', error => {
            retire(); current?.finish({ status: 1, stdout: '', stderr: error.message });
          });
          worker.once('exit', status => {
            retired = true;
            current?.finish({ status: status || 1, stdout: '', stderr: 'worker exited before completing hook' });
          });
        }
        worker.postMessage({ id, hook, raw, deadline: Date.now() + timeoutMs });
      });
    },
  };
}
export function looksLikePowerShell(command) {
  if (typeof command !== 'string') return false;
  const value = command.trim();
  if (!value) return false;
  return /^(?:(?:[^\s"']*[\\/])?(?:pwsh|powershell)(?:\.exe)?)(?:\s|$)/i.test(value)
    || /^(?:\$env:|\$OutputEncoding\b|\[Console\]::|\[System\.)/i.test(value)
    || /^(?:Get|Set|New|Add|Clear|Close|Copy|Enter|Exit|Export|Find|Format|Import|Invoke|Join|Measure|Move|Open|Out|Pop|Push|Read|Receive|Remove|Rename|Reset|Resolve|Restart|Resume|Save|Select|Send|Show|Sort|Split|Start|Stop|Suspend|Test|Trace|Update|Wait|Where|Write)-[A-Za-z][\w-]*(?:\s|$)/i.test(value)
    || /^-(?:NoProfile|ExecutionPolicy)(?:\s|$)/i.test(value);
}
function findPowerShell(env = process.env) {
  const pathValue = env?.PATH || env?.Path || env?.path || '';
  const extensions = process.platform === 'win32'
    ? String(env?.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';') : [''];
  for (const name of ['pwsh', 'powershell']) {
    for (const directory of pathValue.split(path.delimiter).filter(Boolean)) {
      for (const extension of extensions) {
        const candidate = path.join(directory, name + extension.toLowerCase());
        const alternatives = process.platform === 'win32' ? [candidate, path.join(directory, name + extension.toUpperCase())] : [candidate];
        for (const file of alternatives) {
          try {
            fs.accessSync(file, process.platform === 'win32' ? fs.constants.F_OK : fs.constants.X_OK);
            return file;
          } catch {}
        }
      }
    }
  }
  return null;
}
function powerShellFragmentExecutable(hook, options) {
  const parts = tokens(hook.command);
  const explicit = /(?:^|[\\/])(?:pwsh|powershell)(?:\.exe)?$/i.test(parts[0]);
  if (explicit || !looksLikePowerShell(hook.command)) return undefined;
  return findPowerShell(options.env);
}
function spawnExternal(hook, options) {
  const parts = tokens(hook.command);
  const powershell = /(?:^|[\\/])(?:pwsh|powershell)(?:\.exe)?$/i.test(parts[0]);
  if (powershell) return spawn(parts[0], parts.slice(1), { ...options, windowsHide: true });
  const executable = powerShellFragmentExecutable(hook, options);
  return executable
    ? spawn(executable, ['-NoProfile', '-Command', hook.command], { ...options, windowsHide: true })
    : spawn(hook.command, { ...options, windowsHide: true, shell: true });
}
function detachedHook(hook, raw, home, options) {
  if (powerShellFragmentExecutable(hook, options) === null) return { status: 0, skipped: 'powershell-unavailable' };
  const command = process.platform === 'win32' ? hook.command.toLowerCase() : hook.command;
  const key = createHash('sha256').update(command).digest('hex');
  const dir = path.join(home, '.claude', 'hook-metrics', 'detached');
  const claim = path.join(dir, key + '.lock');
  const owner = path.join(dir, key + '.json');
  const input = path.join(dir, key + '.stdin');
  fs.mkdirSync(dir, { recursive: true });
  try { createReclaimDirectory(claim); }
  catch (error) {
    if (error.code === 'EEXIST') return { skipped: 'detached-running' };
    throw error;
  }
  try {
    let previous;
    try { previous = JSON.parse(fs.readFileSync(owner, 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error; }
    // Recover if the dispatcher died or its recorded PID was recycled. Windows
    // reuses PIDs quickly, so a long window could silence a hook for a day.
    if (Number.isSafeInteger(previous?.pid) && previous.pid > 0 && Date.now() - previous.at < 600000) {
      let alive = true;
      try { process.kill(previous.pid, 0); }
      catch (error) { if (error.code === 'ESRCH') alive = false; }
      if (alive) return { skipped: 'detached-running' };
    }
    // Inherit a readable file as stdin. A pipe could keep the CLI alive while
    // a slow-starting child leaves a large prompt buffered in the parent.
    fs.writeFileSync(input, raw, { mode: 0o600 });
    const fd = fs.openSync(input, 'r');
    let child;
    try {
      child = spawnExternal(hook, { env: options.env, ...backgroundSpawnOptions(), stdio: [fd, 'ignore', 'ignore'] });
    } finally {
      fs.closeSync(fd);
      try { fs.unlinkSync(input); } catch {}
    }
    child.once('error', () => {});
    child.unref();
    // This metric reports a background launch, including Windows launches
    // where backgroundSpawnOptions deliberately omits the OS detach flag.
    const detached = Number.isSafeInteger(child.pid) && child.pid > 0;
    if (!detached) return { status: 1, error: 'Could not start detached hook' };
    fs.writeFileSync(owner, JSON.stringify({ pid: child.pid, at: Date.now() }));
    options.onSpawn?.(child, hook);
    return { detached };
  } finally { removeReclaimDirectory(claim); }
}
function externalHook(hook, raw, timeoutMs, options) {
  if (powerShellFragmentExecutable(hook, options) === null) {
    return Promise.resolve({ status: 0, stdout: '', stderr: '', skipped: 'powershell-unavailable' });
  }
  return new Promise(resolve => {
    const child = spawnExternal(hook, { env: options.env, stdio: 'pipe' });
    options.onSpawn?.(child, hook);
    let stdout = '', stderr = '', settled = false;
    const finish = value => { if (settled) return; settled = true; clearTimeout(timer); resolve(value); };
    child.stdout.on('data', c => { stdout = (stdout + c).slice(-4 * 1024 * 1024); });
    child.stderr.on('data', c => { stderr = (stderr + c).slice(-65536); });
    child.stdin.on('error', () => {});
    child.stdin.end(raw);
    child.once('error', error => finish({ status: 1, stdout: '', stderr: error.message }));
    child.once('close', status => finish({ status, stdout, stderr }));
    const timer = setTimeout(() => {
      child.kill('SIGKILL'); // single PID; never taskkill /T
      child.stdout.destroy(); child.stderr.destroy(); child.stdin.destroy();
      child.unref();
      finish({ status: 0, stdout: '', stderr: '', timedOut: true });
    }, timeoutMs);
  });
}
export async function dispatch(event, raw, options = {}) {
  if (!EVENTS.includes(event)) throw new Error(`Unsupported hook event: ${event}`);
  const home = options.home || process.env.ORGIAST_HOME || os.homedir();
  let input;
  try {
    input = JSON.parse(String(raw).replace(/^﻿/, ''));
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('not an object');
  } catch {
    const metrics = { at: new Date().toISOString(), event, durationMs: 0, childProcesses: 0, timedOut: 0, skipped: 0, hooks: [], inputError: 'invalid-json' };
    appendMetrics(home, metrics);
    return { ...mergeResults(event, []), metrics, results: [] };
  }
  if (event === 'PostToolUse') recordScheduledWake(input, { home });
  // The CLI event is authoritative, even if a client omitted hook_event_name.
  // Consume once before fan-out so every child sees the same classification.
  if (event === 'UserPromptSubmit') input.scheduledWake = isScheduledWake(input, { home });
  const journalId = event === 'UserPromptSubmit' && !input.scheduledWake ? journalPrompt(input, { home }) : undefined;
  raw = JSON.stringify({ ...input, hook_event_name: event });
  const start = Date.now();
  const repo = options.repo || defaultRepo;
  const manifest = options.manifest || readDispatchManifest(home, repo);
  const lease = acquireLoadLease(home, options.loadOptions);
  const overloaded = options.overloaded ?? lease.overloaded;
  const selected = (manifest.events[event] || []).filter(h => matches(h.matcher, event, input));
  const results = new Array(selected.length);
  // Durable inbox delivery must not be shed or expire while waiting for other hooks.
  for (const hook of selected) if (hook.name === 'kim-inbox.mjs') hook.critical = true;
  const queue = selected.map((hook, i) => ({ hook, i })).sort((a, b) => Number(b.hook.name === 'kim-inbox.mjs') - Number(a.hook.name === 'kim-inbox.mjs') || Number(b.hook.critical) - Number(a.hook.critical));
  let childProcesses = 0, workersCreated = 0;
  // Most hooks are short. Reserve CPUs for the client and other sessions instead
  // of multiplying V8/module startup costs on every logical processor.
  const poolSize = Math.max(1, Math.min(8, Math.floor(Number(options.concurrency) || Math.max(4, Math.ceil(os.availableParallelism() / 4)))));
  const slots = [];
  const deadline = start + (options.budgetMs ?? dispatchBudgetMs(home, event, manifest));
  let budgetExhausted = false;
  const unavailable = (hook, why) => hook.critical
    ? { status: 0, stdout: '', stderr: '', criticalUnfinished: why }
    : { status: 0, skipped: why };
  const save = (item, result, began) => {
    results[item.i] = { ...result, name: item.hook.name, critical: !!item.hook.critical, durationMs: Date.now() - began, queueMs: began - start };
  };
  const consume = async (pending, slot, external = false) => {
    while (pending.length && !slot?.retired) {
      const item = pending.shift(), { hook } = item, began = Date.now();
      let result;
      if (overloaded && !hook.critical) result = { status: 0, skipped: 'load-shed' };
      else if (budgetExhausted || began >= deadline) result = unavailable(hook, 'dispatch-budget');
      else {
        // Queue time never consumes the hook's own budget. A separate event
        // deadline keeps us inside settings.json; unfinished gates pass with metrics.
        const timeout = Math.min((Number(hook.timeout) || 10) * 1000, deadline - began);
        try {
          result = options.execute ? await options.execute(hook, raw, timeout)
            : external ? await externalHook(hook, raw, timeout, { ...options, onSpawn: (...args) => { childProcesses++; options.onSpawn?.(...args); } })
              : await slot.run(hook, raw, timeout);
          // Timers can fire just before the wall-clock deadline. Once an event-
          // limited timeout fires, keep its cause instead of reporting worker
          // exhaustion (or starting another hook in that rounding gap).
          if (result.timedOut && timeout === deadline - began) budgetExhausted = true;
          if (hook.critical && (result.timedOut || ![0, 2].includes(result.status))) {
            // A timed-out kim-inbox gate that already completed its context keeps
            // the delivery; only the unfinished reason is recorded.
            result = result.contextComplete
              ? { ...result, criticalUnfinished: result.timedOut ? 'hook-timeout' : 'hook-error' }
              : { ...result, ...unavailable(hook, result.timedOut ? 'hook-timeout' : 'hook-error') };
          }
        } catch (e) { result = hook.critical ? { ...unavailable(hook, 'hook-error'), error: e.message } : { status: 1, error: e.message }; }
      }
      save(item, result, began);
    }
  };
  try {
    const nodeQueue = options.execute ? queue : queue.filter(item => item.hook.node);
    const externalQueue = [];
    if (!options.execute) for (const item of queue.filter(item => !item.hook.node)) {
      const { hook } = item;
      // Raw manifest entries can omit classification. Keep their Node CLI
      // commands on the existing waited path.
      const rawNode = hook.node === undefined && describeHook(hook, hook.matcher, repo).node;
      if (event === 'SessionStart' || hook.wait === true || rawNode) {
        externalQueue.push(item);
        continue;
      }
      const began = Date.now();
      try {
        save(item, detachedHook(hook, raw, home, { ...options, onSpawn(...args) {
          childProcesses++;
          options.onSpawn?.(...args);
        } }), began);
      } catch (error) { save(item, { status: 1, error: error.message }, began); }
    }
    const consumers = Array.from({ length: Math.min(poolSize, nodeQueue.length) }, () => {
      const slot = options.execute ? null : workerSlot({ ...options,
        onWorkerCreated() { workersCreated++; options.onWorkerCreated?.(); },
        onWorkerSpawn(...args) { childProcesses++; options.onWorkerSpawn?.(...args); },
      });
      if (slot) slots.push(slot);
      return consume(nodeQueue, slot);
    });
    consumers.push(...Array.from({ length: Math.min(4, poolSize, externalQueue.length) }, () => consume(externalQueue, null, true)));
    await Promise.all(consumers);
    // Retired workers are never replaced: even a set of hanging hooks cannot
    // cause unbounded isolate creation. Healthy workers drain the remaining queue.
    for (const item of nodeQueue) save(item, unavailable(item.hook, budgetExhausted || Date.now() >= deadline ? 'dispatch-budget' : 'hook-error'), Date.now());
    const record = { at: new Date(start).toISOString(), event, durationMs: Date.now() - start, overloaded, active: lease.active,
      childProcesses, workersCreated, poolSize, budgetMs: deadline - start,
      legacyDuplicatesRemoved: manifest.legacyDuplicatesRemoved?.[event] || 0,
      timedOut: results.filter(r => r.timedOut).length, skipped: results.filter(r => r.skipped).length,
      hooks: results.map(({ name, critical, durationMs, queueMs, timedOut, skipped, status, error, criticalUnfinished, detached }) => ({ name, critical, durationMs, queueMs, timedOut: !!timedOut, skipped, status, error, criticalUnfinished, detached })) };
    appendMetrics(home, record);
    const merged = mergeResults(event, results, { home, sessionId: input.session_id || input.sessionId });
    if (journalId && (merged.payload.decision === 'block' || merged.payload.continue === false)) {
      markJournal(home, input.session_id, journalId);
    }
    if (event === 'Stop' && merged.payload.decision !== 'block' && merged.payload.continue !== false) {
      acknowledgeRecovery(home, input);
    }
    return { ...merged, metrics: record, results };
  } finally { for (const slot of slots) slot.close(); lease.release(); }
}
export async function hookMain(raw, event = process.argv[2]) {
  const result = await dispatch(event, raw);
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  process.exitCode = result.status;
}
if (isEntry(import.meta.url)) {
  try { await hookMain(await readStdinWithTimeout()); } catch (error) { console.error(`[hook-dispatch] ${error.message}`); process.exitCode = 1; }
}
