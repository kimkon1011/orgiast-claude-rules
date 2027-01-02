#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { parseArgs, promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { appendOrder, knownIds } from './order-append.mjs';
import { isEntry } from './is-entry.mjs';
import { resolveReports } from './lib/route-registry.mjs';
import { appendMobilePush, readMobilePushQueue } from './lib/mobile-push-queue.mjs';
import { acquireLock } from './lib/progress-file-lock.mjs';
import {
  hash, ledgerId, validId, safeText, requireValid, LedgerError, parseProbe, register,
  measure, orderProposal, readiness, isDone, planPush, summaryLine,
} from './lib/reality-ledger-core.mjs';

const execute = promisify(execFile);
const config = JSON.parse(fs.readFileSync(new URL('../config/order-pickup-watch.json', import.meta.url)));
const options = {
  ...Object.fromEntries(['owner', 'title', 'probe-kind', 'probe', 'done', 'deadline', 'next', 'auth-env',
    'now', 'evidence', 'grobo-request', 'place', 'prepared-at', 'verify-probe', 'reports-dir']
    .map(key => [key, { type: 'string' }])),
  step: { type: 'string', multiple: true },
  ...Object.fromEntries(['open', 'json', 'dry-run', 'human-step', 'prompted'].map(key => [key, { type: 'boolean' }])),
};

function load(file) {
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

function save(file, row) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + randomUUID() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(row, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  fs.renameSync(tmp, file);
}

function getReadiness(row, reports, now) {
  let request;
  if (validId(row.groboRequestId)) {
    try { request = load(path.join(reports, 'grobo-requests', row.groboRequestId + '.json')); }
    catch { /* A partially synchronized file cannot establish readiness. */ }
  }
  return readiness(row, request, now);
}

function routing(reports, owner, now) {
  const stale = seat => {
    const stat = fs.statSync(path.join(reports, 'latest-order-poll-' + seat + '.md'), { throwIfNoEntry: false });
    return stat && now - stat.mtimeMs > config.staleMinutes * 60000;
  };
  const candidates = [config.fallback[owner], ...config.hubOrder, ...config.pcs].filter(s => s && s !== owner);
  const alternate = candidates.find(s => stale(s) === false) ?? candidates.find(s => !stale(s));
  return { stopped: !!stale(owner), alternate };
}

// A shared JSON edit must not grant permission to run code or send a local cookie.
// Only the exact probe registered on this machine by warn can use those privileges.
function localBinding(home, row) {
  return path.join(home, '.claude', 'reality-ledger', row.id + '.json');
}
const privileged = probe => probe.kind === 'command' || probe.authEnv;
const digest = row => hash(JSON.stringify([row.owner, row.probe]));

export async function probeValue(row, { reports, home, seat, env, run = execute, fetchImpl = fetch }) {
  const p = row.probe;
  if (privileged(p)) {
    requireValid(load(localBinding(home, row))?.digest === digest(row), 'この席で warn による probe 登録が必要です');
  }
  switch (p.kind) {
    case 'manual-evidence': return row.evidence || null;
    case 'command': {
      const [file, ...args] = p.argv;
      const { stdout } = await run(file, args, { timeout: 60000, windowsHide: true, shell: false, maxBuffer: 65536 });
      return safeText(stdout.trim());
    }
    case 'url-contains': {
      const headers = {};
      if (p.authEnv) {
        requireValid(row.owner === seat && env[p.authEnv], '認証は担当席の環境変数が必要です');
        headers.Cookie = env[p.authEnv];
      }
      const response = await fetchImpl(p.url, { headers, redirect: 'error', signal: AbortSignal.timeout(60000) });
      requireValid(response.ok, 'URL の取得失敗');
      return (await response.text()).includes(p.contains);
    }
    case 'file-regex': {
      const root = fs.realpathSync(reports);
      const file = path.resolve(root, p.file);
      const inside = candidate => {
        const rel = path.relative(root, candidate);
        return rel && !rel.startsWith('..') && !path.isAbsolute(rel);
      };
      requireValid(inside(file), 'gb-reports の外は測れません');
      if (!fs.existsSync(file)) return false;
      requireValid(inside(fs.realpathSync(file)), 'gb-reports の外は測れません');
      return new RegExp(p.regex, 'u').test(fs.readFileSync(file, 'utf8'));
    }
    default: throw new LedgerError('probe-kind が不正です');
  }
}

function fieldsForWarn(args) {
  const owner = safeText(args.owner);
  requireValid(/^\d{3}$/.test(owner), 'owner は3桁の席番号');
  const title = safeText(args.title), done = safeText(args.done);
  const probe = parseProbe(args['probe-kind'], args.probe, done, args['auth-env']);
  const fields = { owner, title, probe, done, next: safeText(args.next), prompted: !!args.prompted };
  if (args.deadline) {
    requireValid(Number.isFinite(Date.parse(args.deadline)), 'deadline は ISO 日時');
    fields.deadline = safeText(args.deadline);
  }
  if (args['human-step']) fields.humanStep = true;
  if (args.step) fields.steps = args.step.map(safeText);
  for (const [key, name] of Object.entries({ 'grobo-request': 'groboRequestId', place: 'place',
    'prepared-at': 'preparedAt', 'verify-probe': 'verifyProbe' })) {
    if (args[key]) fields[name] = safeText(args[key]);
  }
  return fields;
}

async function readAwaiting() {
  const file = fileURLToPath(new URL('./kim-awaiting.mjs', import.meta.url));
  try {
    const { stdout } = await execute(process.execPath, [file, '--json'], { timeout: 30000, windowsHide: true });
    return JSON.parse(stdout);
  } catch { return null; }
}

async function tickOne(row, ctx) {
  const { reports, now, dry, write } = ctx;
  let value;
  try { value = await probeValue(row, ctx); }
  catch (error) {
    const event = { type: 'probe-error', at: new Date(now).toISOString(), stage: 'error',
      reason: error instanceof LedgerError ? error.message : '実測失敗（出力は非記録）' };
    if (!dry) write({ ...row, history: [...row.history, event] });
    return { id: 'RL-' + row.id, ...event, next: row.next };
  }
  const ready = getReadiness(row, reports, now);
  const { next, result } = measure(row, value, { now, ready, ...routing(reports, row.owner, now) });
  if (result.target) {
    const prior = next.routesTried.find(r => r.cycle === next.cycle && r.target === result.target);
    if (prior) result.existingOrder = prior.id;
    else {
      const proposal = orderProposal(next, result.target, now);
      result.order = proposal;
      if (!dry) {
        const file = path.join(reports, 'order-' + result.target + '.md');
        const exists = fs.existsSync(file) && knownIds(fs.readFileSync(file, 'utf8')).includes(proposal.id);
        if (!exists) requireValid(!appendOrder(file, proposal.body).problems.length, '指示の読み戻し失敗');
        next.routesTried.push({ cycle: next.cycle, id: proposal.id, target: result.target, at: result.at, result: 'appended' });
      }
    }
  }
  if (!dry) write(next);
  return result;
}

export async function main(argv, deps = {}) {
  const { values: args, positionals: [action, ref] } = parseArgs({ args: argv, options, allowPositionals: true });
  const env = deps.env ?? process.env;
  const home = deps.home ?? env.ORGIAST_HOME ?? os.homedir();
  const reports = args['reports-dir'] ?? deps.reports ?? env.GB_REPORTS_DIR ?? resolveReports({ env, home });
  const dir = path.join(reports, 'reality-ledger');
  const seat = deps.seat ?? os.hostname().match(/^\d{3}/)?.[0];
  const now = args.now ? Date.parse(args.now) : deps.now ?? Date.now();
  const dry = !!args['dry-run'];
  requireValid(Number.isFinite(now) && (!args.now || ['tick', 'summary-line'].includes(action)), '--now は tick / summary-line 用の ISO 日時');
  requireValid(!dry || ['tick', 'push'].includes(action), '--dry-run は tick / push 専用');
  const at = new Date(now).toISOString();
  const out = deps.out ?? console.log;
  const json = data => out(JSON.stringify(data));
  const fileFor = id => {
    requireValid(validId(id), 'RL-id が不正です');
    return path.join(dir, id + '.json');
  };
  const write = row => save(fileFor(row.id), row);
  const read = id => {
    const row = load(fileFor(id));
    requireValid(row?.id === id, '台帳の識別子が一致しません');
    return row;
  };
  const ids = () => fs.existsSync(dir) ? fs.readdirSync(dir).filter(n => n.endsWith('.json')).map(n => n.slice(0, -5)) : [];
  async function withRow(id, fn) {
    if (dry) return fn();
    const release = acquireLock(fileFor(id) + '.lock');
    requireValid(release, '同じ台帳を更新中です');
    try { return await fn(); } finally { release(); }
  }

  if (action === 'warn') {
    const fields = fieldsForWarn(args);
    const id = ledgerId(fields.title, fields.owner);
    return withRow(id, () => {
      const row = register(load(fileFor(id)), fields, at);
      if (privileged(row.probe)) save(localBinding(home, row), { digest: digest(row) });
      write(row);
      out('RL-' + id);
      return 0;
    });
  }
  if (action === 'list' || action === 'summary-line') {
    const rows = ids().map(read).filter(r => !args.open || r.status === 'open');
    if (action === 'summary-line') out(summaryLine(rows, await (deps.awaiting ?? readAwaiting)(), now));
    else if (args.json) json(rows);
    else for (const r of rows) out(['RL-' + r.id, r.owner, r.status, r.title, r.next].join(' '));
    return 0;
  }
  if (action === 'tick') {
    const owner = args.owner ?? seat;
    requireValid(/^\d{3}$/.test(owner), '--owner で担当席を指定してください');
    const results = [];
    for (const id of ids()) {
      try {
        const row = read(id);
        if (row.owner !== owner || row.status !== 'open') continue;
        await withRow(id, async () => {
          const current = read(id);
          if (current.owner === owner && current.status === 'open') {
            results.push(await tickOne(current, { ...deps, now, reports, home, env, dry, seat, write }));
          }
        });
      } catch (error) {
        results.push({ id: 'RL-' + id, stage: 'error', reason: error instanceof LedgerError ? error.message : '台帳または指示の処理失敗' });
      }
    }
    json(results);
    return results.some(r => r.stage === 'error') ? 1 : 0;
  }

  const id = ref?.replace(/^RL-/, '');
  requireValid(['ready-check', 'close', 'push'].includes(action) && validId(id), 'warn | tick | list | summary-line | ready-check/close/push <RL-id>');
  if (action === 'ready-check') {
    const check = getReadiness(read(id), reports, now);
    json(check);
    return check.ready ? 0 : 1;
  }
  return withRow(id, () => {
    const row = read(id);
    if (action === 'close') {
      requireValid(row.probe.kind === 'manual-evidence' && row.status === 'open', '未完了の manual-evidence 専用');
      const evidence = safeText(args.evidence);
      requireValid(isDone(row, evidence), '実物の証拠が必要です');
      const { next, result } = measure({ ...row, evidence }, evidence, { now });
      write(next);
      json(result);
      return 0;
    }
    const check = getReadiness(row, reports, now);
    if (!check.ready) { json(check); return 1; }
    const plan = planPush(row);
    if (dry || plan.skipped) { json(plan); return 0; }
    const { method, bodyHash, body } = plan;
    const status = method === 'mobile-push' ? 'queued' : 'draft';
    if (status === 'queued') {
      const queueId = 'RL-' + id + '-' + bodyHash.slice(0, 16);
      if (!readMobilePushQueue(home).some(r => r.id === queueId)) {
        appendMobilePush(home, { owner: row.owner, title: row.title, body }, { now, id: queueId });
      }
    }
    row.pushes.push({ method, bodyHash, at, status });
    write(row);
    json({ ...plan, status });
    return 0;
  });
}

if (isEntry(import.meta.url)) {
  try { process.exitCode = await main(process.argv.slice(2)); }
  catch (error) {
    console.error(error instanceof LedgerError ? error.message : '引数・台帳・実行環境を確認してください（秘密保護のため詳細省略）');
    process.exitCode = 1;
  }
}
