#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { parseArgs, promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { isEntry } from './is-entry.mjs';
import { writeJsonDurableSync } from './lib/durable-write.mjs';
import { acquireLock } from './lib/progress-file-lock.mjs';

const limit = 1000;
const hash = text => createHash('sha256').update(text).digest('hex');
const day = date => new Date(new Date(date).getTime() + 9 * 3600000).toISOString().slice(0, 10);
const exec = promisify(execFile);

async function cli(args) {
  let command = 'vercel';
  // Windows の npm shim は shell を介さず Node で起動する。
  if (process.platform === 'win32') {
    const { stdout } = await exec('where.exe', ['vercel.cmd'], { windowsHide: true });
    const dir = path.dirname(stdout.split(/\r?\n/)[0]);
    args = [path.join(dir, 'node_modules/vercel/dist/vc.js'), ...args];
    command = process.execPath;
  }
  return (await exec(command, [...args, '--non-interactive'], {
    timeout: 120000, maxBuffer: 64 * 1024 * 1024, windowsHide: true,
    env: { ...process.env, VERCEL_TELEMETRY_DISABLED: '1' },
  })).stdout;
}

function redact(text) {
  return text.replace(/Bearer\s+[^\s"',;]+/gi, 'Bearer [REDACTED]')
    .replace(/((?:key|token)["']?\s*[:=]\s*["']?)[^\s"'&,;]+/gi, '$1[REDACTED]')
    .replace(/[\w.+%-]+@[\w.-]+\.[a-z]{2,}/gi, '[REDACTED]');
}

function clean(row) {
  return JSON.parse(JSON.stringify(row, (key, value) => {
    if (/(?:key|token)$/i.test(key)) return '[REDACTED]';
    return typeof value === 'string' ? redact(value) : value;
  }));
}

function failure(error) {
  const message = String(error.stderr || error.message);
  if (/403|not authorized|no existing credentials|scope-not-accessible|access to the specified account/i.test(message)) return '認証・権限エラー';
  return error.code === 'ENOENT' ? 'CLI またはファイルなし' : '取得・保存失敗';
}

async function listProjects(scope, vercel) {
  const names = new Set(), cursors = new Set();
  const query = new URLSearchParams({ limit: '100' });
  if (scope.startsWith('team_')) query.set('teamId', scope);
  for (;;) {
    const page = JSON.parse(await vercel(['api', '/v9/projects?' + query, '--scope', scope]));
    for (const { name } of page.projects) {
      if (!/^[a-z0-9_-][a-z0-9._-]*$/i.test(name)) throw new Error('invalid project');
      names.add(name);
    }
    const next = page.pagination?.next;
    if (next == null) return [...names];
    if (cursors.has(next)) throw new Error('pagination loop');
    cursors.add(next);
    query.set('until', next);
  }
}

const identity = row => row.id || hash(JSON.stringify(row));
function append(root, name, rows, dry) {
  const files = new Map();
  for (const row of rows) {
    const file = path.join(root, day(row.timestamp), name + '.jsonl');
    if (!files.has(file)) files.set(file, []);
    files.get(file).push(row);
  }
  let added = 0;
  for (const [file, batch] of files) {
    const previous = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    const seen = new Set(previous.split('\n').filter(Boolean).map(line => identity(JSON.parse(line))));
    const fresh = batch.filter(row => !seen.has(identity(row)));
    added += fresh.length;
    if (!dry && fresh.length) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.appendFileSync(file, fresh.map(row => JSON.stringify(row) + '\n').join(''), { mode: 0o600, flush: true });
    }
  }
  return added;
}

async function inbox(home, item) {
  const { addItem } = await import('./kim-inbox.mjs');
  await addItem(home, item);
}

export async function collect({ scope, dry = false, threshold = 50, home = process.env.ORGIAST_HOME || os.homedir(),
  now = new Date(), vercel = cli, notify = inbox } = {}) {
  if (!scope || !/^[a-z0-9_][\w.-]*$/i.test(scope)) throw new Error('--scope は必須です');
  if (!Number.isSafeInteger(threshold) || threshold < 0) throw new Error('--threshold は0以上の整数です');
  const root = path.join(home, '.claude', 'vercel-log-cover');
  const release = dry ? null : acquireLock(path.join(root, '.lock'));
  if (!dry && !release) throw new Error('収集中です');
  const result = { scope, dry, projectCount: null, fetched: 0, added: 0, projects: [], failures: [] };
  async function alert(name, issues) {
    if (dry || !issues.length) return;
    const text = 'Vercel ' + scope + '/' + name + ' ' + issues.join('、');
    try {
      await notify(home, { kind: 'info', forceKind: true, source: 'vercel-log-cover', text,
        dedupeKey: 'vercel-log-cover:' + hash(text) });
    } catch { result.failures.push(name + ' 通知失敗'); }
  }
  try {
    let names;
    try { names = await listProjects(scope, vercel); }
    catch (error) {
      result.failures.push('プロジェクト一覧 ' + failure(error));
      await alert('一覧', result.failures);
      return result;
    }
    result.projectCount = names.length;
    const until = now.toISOString();
    for (const name of names) {
      const issues = [], rows = new Map();
      const report = { name, fetched: 0, added: 0, issues };
      result.projects.push(report);
      const state = path.join(root, '.state', scope, name + '.json');
      try {
        const since = fs.existsSync(state) ? JSON.parse(fs.readFileSync(state, 'utf8')).until
          : new Date(now.getTime() - 86400000).toISOString();
        for (const [flag, value] of [['--level', 'error'], ['--level', 'fatal'], ['--status-code', '5xx']]) {
          try {
            const output = await vercel(['logs', '--scope', scope, '--project', name, '--environment', 'production',
              '--no-follow', '--since', since, '--until', until, flag, value, '--json', '--limit', String(limit), '--no-branch']);
            const lines = output.split(/\r?\n/).filter(line => line.trim());
            if (lines.length >= limit) issues.push(value + ' 上限1000件、取りこぼしの可能性あり');
            for (const line of lines) {
              const row = clean(JSON.parse(line));
              const id = identity(row);
              if (!rows.has(id)) rows.set(id, row);
            }
          } catch (error) { issues.push(value + ' ' + failure(error)); report.failed = true; }
        }
        report.fetched = rows.size;
        result.fetched += rows.size;
        if (rows.size > threshold) issues.push('エラー ' + rows.size + '件（閾値 ' + threshold + '件）');
        report.added = append(root, name, rows.values(), dry);
        result.added += report.added;
        if (!dry && !report.failed) {
          fs.mkdirSync(path.dirname(state), { recursive: true });
          writeJsonDurableSync(state, { until }, { mode: 0o600 });
        }
      } catch (error) { issues.push(failure(error)); report.failed = true; }
      if (report.failed) result.failures.push(name + ' ' + issues.join('、'));
      await alert(name, issues);
    }
    return result;
  } finally { release?.(); }
}

if (isEntry(import.meta.url)) {
  try {
    const { values } = parseArgs({ options: { scope: { type: 'string' }, threshold: { type: 'string', default: '50' },
      dry: { type: 'boolean' }, json: { type: 'boolean' } } });
    const result = await collect({ ...values, threshold: Number(values.threshold) });
    if (values.json) console.log(JSON.stringify(result));
    else {
      console.log('プロジェクト ' + (result.projectCount ?? '不明') + '、取得 ' + result.fetched + '件');
      for (const p of result.projects) console.log(p.name, p.fetched, ...p.issues);
      for (const message of result.failures) console.error(message);
    }
    if (result.failures.length) process.exitCode = 1;
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
