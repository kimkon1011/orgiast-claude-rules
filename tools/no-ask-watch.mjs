#!/usr/bin/env node
import fs from 'node:fs/promises';
import fss from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, execFile as execFileCallback } from 'node:child_process';
import { promisify } from 'node:util';
import { isEntry } from './is-entry.mjs';
import { backgroundSpawnOptions } from './lib/background-spawn.mjs';
import { captureFromOrderFolders, captureFromScheduledTasks, evaluate, jstTime, parseScheduledTasksCsv, renderReport, stateLabel } from './lib/no-ask-core.mjs';

const execFile = promisify(execFileCallback);
const iso = value => new Date(value).toISOString();
const safeId = id => String(id).replace(/[^\p{L}\p{N}_.-]+/gu, '_').slice(0, 180);
const ledgerDir = root => path.join(root, 'promise-ledger');
const itemFile = (root, id) => path.join(ledgerDir(root), `${safeId(id)}.json`);

function argsOf(argv) {
  const result = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) result._.push(arg);
    else {
      const key = arg.slice(2);
      if (['urgent', 'dry-run', 'no-capture', 'no-schtasks', 'kim-inbox', 'json', 'host-unowned'].includes(key)) result[key] = true;
      else { const value = argv[++i]; (result[key] ??= []).push(value); }
    }
  }
  return result;
}

const one = (args, key) => Array.isArray(args[key]) ? args[key].at(-1) : args[key];
const defaultRoot = args => path.resolve(one(args, 'gb-reports') || process.env.GB_REPORTS_DIR || path.join(os.homedir(), 'gb-reports'));
const defaultShared = (args, gbReports) => path.resolve(one(args, 'shared') || process.env.NO_ASK_SHARED_DIR || gbReports);

async function ensure(root) {
  await fs.mkdir(ledgerDir(root), { recursive: true });
  await fs.mkdir(path.join(root, 'push-outbox'), { recursive: true });
}

async function loadItems(root, { create = true } = {}) {
  if (create) await ensure(root);
  const names = await fs.readdir(ledgerDir(root)).catch(() => []);
  const items = [];
  for (const name of names.filter(name => name.endsWith('.json'))) {
    try { items.push(JSON.parse(await fs.readFile(path.join(ledgerDir(root), name), 'utf8'))); } catch { /* A partial/corrupt file is not an item. */ }
  }
  return items;
}

async function saveItem(root, item) {
  await ensure(root);
  const target = itemFile(root, item.id);
  const temporary = `${target}.${process.pid}.tmp`;
  await fs.writeFile(temporary, `${JSON.stringify(item, null, 2)}\n`, 'utf8');
  await fs.rename(temporary, target);
}

function parseExit(text) {
  const value = Number(String(text).trim());
  return Number.isFinite(value) ? value : null;
}

async function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  if (process.platform === 'win32') {
    try {
      const { stdout } = await execFile('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { windowsHide: true });
      return stdout.includes(`"${pid}"`);
    } catch { return false; }
  }
  try { process.kill(pid, 0); return true; } catch { return false; }
}

export async function listOrderFoldersDefault(root) {
  const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
  const result = [];
  for (const entry of entries.filter(entry => entry.isDirectory() && entry.name.startsWith('order-'))) {
    const directory = path.join(root, entry.name);
    const stat = await fs.stat(directory);
    const exists = async name => fs.access(path.join(directory, name)).then(() => true, () => false);
    const read = async name => fs.readFile(path.join(directory, name), 'utf8').catch(() => null);
    const exit = await read('EXIT.txt');
    const pidText = await read('PID.txt');
    result.push({ name: entry.name, hasDone: await exists('DONE.txt'), exitCode: exit == null ? null : parseExit(exit), pidAlive: pidText == null ? null : await pidAlive(Number(pidText.trim())), mtimeMs: stat.mtimeMs });
  }
  return result;
}

export async function listScheduledTasksDefault() {
  if (process.platform !== 'win32') return [];
  try {
    const { stdout } = await execFile('cmd.exe', ['/d', '/s', '/c', '"chcp 65001>nul & schtasks /query /fo csv /v"'], { windowsHide: true, maxBuffer: 20 * 1024 * 1024 });
    return parseScheduledTasksCsv(stdout);
  } catch {
    try {
      const { stdout } = await execFile('schtasks', ['/query', '/fo', 'csv', '/v'], { encoding: 'buffer', windowsHide: true, maxBuffer: 20 * 1024 * 1024 });
      return parseScheduledTasksCsv(new TextDecoder('shift_jis').decode(stdout));
    } catch { return []; }
  }
}

async function orderProbe(item, root) {
  const directory = path.isAbsolute(item.primary.ref) ? item.primary.ref : path.join(root, item.primary.ref);
  const done = await fs.access(path.join(directory, 'DONE.txt')).then(() => true, () => false);
  const summaries = (await fs.readdir(directory).catch(() => [])).filter(name => /^summary-.*\.md$/i.test(name)).map(name => path.join(directory, name));
  if (done) return { primary: 'done', primaryDetail: 'DONE.txt', evidence: summaries[0] || path.join(directory, 'DONE.txt') };
  const exitText = await fs.readFile(path.join(directory, 'EXIT.txt'), 'utf8').catch(() => null);
  if (exitText != null && parseExit(exitText) !== 0) return { primary: 'failed', primaryDetail: `EXIT=${parseExit(exitText)}`, evidence: path.join(directory, 'EXIT.txt') };
  const pidText = await fs.readFile(path.join(directory, 'PID.txt'), 'utf8').catch(() => null);
  if (pidText != null && !(await pidAlive(Number(pidText.trim())))) return { primary: 'failed', primaryDetail: 'PID停止', evidence: path.join(directory, 'PID.txt') };
  return { primary: 'running', primaryDetail: 'DONE待ち', evidence: summaries[0] };
}

export async function probeDefault(item, { gbReports, scheduledTasks = [] } = {}) {
  let primary;
  if (item.primary.kind === 'order-folder') primary = await orderProbe(item, gbReports);
  else if (item.primary.kind === 'schtask') {
    const task = scheduledTasks.find(task => task.name === item.primary.ref);
    const result = String(task?.lastResult ?? '267011').trim().toLowerCase();
    const lastRun = String(task?.lastRun ?? '').trim();
    const nextRun = String(task?.nextRun ?? '').trim();
    const validLastRun = lastRun && !['n/a', 'never', 'なし'].includes(lastRun.toLowerCase()) && !lastRun.startsWith('1999/11/30');
    const noNextRun = !nextRun || nextRun.toLowerCase() === 'n/a';
    if (task && validLastRun && ['0', '0x0'].includes(result) && noNextRun) primary = { primary: 'done', primaryDetail: `前回の実行=${lastRun} 結果=${task.lastResult}`, evidence: `前回の実行=${lastRun} 結果=${task.lastResult}` };
    else primary = { primary: !['0', '0x0', '267011', '0x41303', '未実行', ''].includes(result) ? 'failed' : 'running', primaryDetail: task ? `前回の結果=${task.lastResult}` : 'タスク未検出' };
  } else if (item.primary.kind === 'pid') primary = { primary: await pidAlive(Number(item.primary.ref)) ? 'running' : 'failed', primaryDetail: `PID ${item.primary.ref}` };
  else primary = { primary: item.state === 'done' ? 'done' : item.state === 'running' ? 'running' : item.state === 'failed' ? 'failed' : 'unknown', primaryDetail: item.primaryDetail };
  let fallback = 'not-fired';
  let fallbackDetail;
  if (item.fallback?.result === 'done' || item.fallback?.result === 'failed') fallback = item.fallback.result;
  else if (item.fallback?.firedAt) fallback = 'running';
  return { ...primary, fallback, fallbackDetail, evidence: primary.evidence || item.evidence };
}

export async function fireDefault(item) {
  if (item.fallback.kind === 'command') {
    const child = spawn(item.fallback.ref, { ...backgroundSpawnOptions(), shell: true, stdio: 'ignore' });
    child.unref();
    return { pid: child.pid };
  }
  if (item.fallback.kind === 'schtask') {
    await execFile('schtasks', ['/run', '/tn', item.fallback.ref], { windowsHide: true });
    return {};
  }
  throw new Error(`Unknown fallback kind: ${item.fallback.kind}`);
}

export function pcName() {
  const host = os.hostname();
  return process.env.ORGIAST_PC || host.match(/^\d{3}/)?.[0] || host;
}

async function writeStatus(root, items, now, pc) {
  const open = items.filter(item => item.state !== 'done');
  const lines = [`# 未完の約束（${pc}）`, '', `更新: ${jstTime(now)}`, '', '| タイトル | 状態 | 次の手 | 期限 | 最終報告時刻 |', '|---|---|---|---|---|'];
  for (const item of open) {
    const rendered = renderReport(item, 'status', now).split('\n');
    const next = rendered.find(line => line.startsWith('次の手:'))?.slice(5).trim() || '';
    lines.push(`| ${item.title} | ${stateLabel(item.state)} | ${next.replaceAll('|', '\\|')} | ${item.deadline ? jstTime(item.deadline) : '-'} | ${item.lastReportAt ? jstTime(item.lastReportAt) : '-'} |`);
  }
  await fs.writeFile(path.join(root, `no-ask-status-${pc}.md`), `${lines.join('\n')}\n`, 'utf8');
}

export const shouldDeliverKimInbox = ({ kimInbox, action }) => Boolean(kimInbox && action.reason !== 'silence');

export async function deliverDefault({ shared, gbReports, item, action, now, kimInbox = false, execFileFn = execFile }) {
  shared ||= gbReports;
  const stamp = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(now)).replace(/[-: ]/g, '').slice(0, 13);
  const out = path.join(shared, 'push-outbox', `${stamp}-${safeId(item.id)}.md`);
  try {
    await fs.mkdir(path.dirname(out), { recursive: true });
    await fs.writeFile(out, `${action.text}\n`, 'utf8');
  } catch { /* kim-inbox delivery must still be attempted. */ }
  if (shouldDeliverKimInbox({ kimInbox, action })) {
    const temporary = path.join(os.tmpdir(), `no-ask-${process.pid}-${Date.now()}.md`);
    try {
      await fs.writeFile(temporary, action.text, 'utf8');
      const hour = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false }).format(new Date(now)).replace(/[- ]/g, '');
      await execFileFn(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), 'kim-inbox.mjs'), '--add', 'info', '--body-file', temporary, '--source', 'no-ask-watch', '--dedupe-key', `${item.id}:${action.reason}:${hour}`], { windowsHide: true }).catch(() => {});
    } finally { await fs.rm(temporary, { force: true }).catch(() => {}); }
  }
}

async function importInbox(root, now, pc, hostUnowned) {
  const inbox = path.join(ledgerDir(root), 'inbox');
  const imported = path.join(inbox, 'imported');
  await fs.mkdir(imported, { recursive: true });
  const names = await fs.readdir(inbox).catch(() => []);
  const items = [];
  for (const name of names.filter(name => name.endsWith('.json'))) {
    const source = path.join(inbox, name);
    try {
      const item = JSON.parse(await fs.readFile(source, 'utf8'));
      if (item.owner !== pc && !(item.owner == null && hostUnowned)) continue;
      item.owner ||= pc;
      item.id ||= `inbox:${path.basename(name, '.json')}`;
      item.createdAt ||= iso(now); item.lastReportAt ||= iso(now); item.capturedPending = true;
      await saveItem(root, item); await fs.rename(source, path.join(imported, `${Date.now()}-${name}`)); items.push(item);
    } catch { /* Leave invalid inbox files for correction. */ }
  }
  return items;
}

export async function runTick({ gbReports, shared = gbReports, pc = pcName(), hostUnowned = false, now = new Date(), dryRun = false, noCapture = false, noSchtasks = false, kimInbox = false, listOrderFolders = listOrderFoldersDefault, listScheduledTasks = listScheduledTasksDefault, probe = probeDefault, fire = fireDefault, deliver = deliverDefault } = {}) {
  if (!dryRun) await ensure(shared);
  let items = await loadItems(shared, { create: !dryRun });
  let captured = [];
  const folders = noCapture ? [] : await listOrderFolders(gbReports);
  const tasks = noSchtasks ? [] : await listScheduledTasks();
  if (!noCapture) {
    captured.push(...captureFromOrderFolders(folders, items.map(item => item.id), now).map(item => ({ ...item, owner: pc })));
    const refs = items.flatMap(item => [item.primary?.ref, item.fallback?.ref]);
    captured.push(...captureFromScheduledTasks(tasks, refs, now).filter(candidate => !items.some(item => item.id === candidate.id)).map(item => ({ ...item, owner: pc })));
    if (!dryRun) {
      captured.push(...await importInbox(shared, now, pc, hostUnowned));
      for (const item of captured) await saveItem(shared, item);
      items = await loadItems(shared);
    } else items.push(...captured);
  }
  const summary = { captured: captured.length, fired: 0, reports: 0, open: 0, done: 0 };
  const finalItems = [];
  for (const item of items) {
    if (item.owner !== pc) { finalItems.push(item); continue; }
    if (item.state === 'done' && item.completionReportedAt) { finalItems.push(item); continue; }
    let observed;
    try { observed = await probe(item, { gbReports, scheduledTasks: tasks, now }); }
    catch (error) { observed = { primary: 'unknown', primaryDetail: error.message, fallback: item.fallback?.firedAt ? 'running' : 'not-fired' }; }
    observed.fallback ||= item.fallback?.firedAt ? 'running' : 'not-fired';
    const result = evaluate(item, observed, now);
    let next = result.next;
    for (const action of result.actions) {
      if (action.type === 'fire-fallback') {
        summary.fired += 1;
        if (!dryRun) {
          try { const fired = await fire(next, action); next.fallback = { ...next.fallback, ...fired, firedAt: iso(now) }; next.fallbackStatus = 'running'; }
          catch (error) { next.fallback = { ...next.fallback, result: 'failed', detail: error.message }; }
        }
      } else if (action.type === 'report') {
        summary.reports += 1;
        if (!dryRun) {
          action.text = renderReport(next, action.reason, now);
          try { await deliver({ shared, gbReports, item: next, action, now, kimInbox }); } catch { /* Delivery failure must not stop saving or other items. */ }
        }
      }
    }
    if (!dryRun) await saveItem(shared, next);
    finalItems.push(next);
  }
  const ownedItems = finalItems.filter(item => item.owner === pc);
  summary.open = ownedItems.filter(item => item.state !== 'done').length;
  summary.done = ownedItems.filter(item => item.state === 'done').length;
  if (!dryRun) await writeStatus(shared, finalItems.filter(item => item.owner === pc), now, pc).catch(() => {});
  return summary;
}

async function add(root, args, now, pc) {
  for (const required of ['title', 'deadline', 'deadline-source', 'primary-kind', 'primary-ref']) if (!one(args, required)) throw new Error(`--${required} is required`);
  const id = one(args, 'id') || `promise-${Date.now()}`;
  const fallback = one(args, 'fallback-cmd') ? { kind: 'command', ref: one(args, 'fallback-cmd') } : one(args, 'fallback-task') ? { kind: 'schtask', ref: one(args, 'fallback-task') } : null;
  if (fallback && one(args, 'fallback-latest')) fallback.latestStartAt = iso(one(args, 'fallback-latest'));
  const item = { id, owner: pc, title: one(args, 'title'), waiters: args.waiter || [], deadline: iso(one(args, 'deadline')), deadlineSource: one(args, 'deadline-source'), urgent: Boolean(args.urgent), state: 'running', createdAt: iso(now), lastReportAt: iso(now), primary: { kind: one(args, 'primary-kind'), ref: one(args, 'primary-ref') }, primaryStatus: 'running', fallback };
  await saveItem(root, item);
  const action = { type: 'report', reason: 'captured', text: renderReport(item, 'captured', now) };
  await deliverDefault({ shared: root, item, action, now });
  return item;
}

async function done(root, args, now, pc) {
  const id = one(args, 'id'), evidence = one(args, 'evidence');
  if (!id || !evidence) throw new Error('--id and --evidence are required');
  const items = await loadItems(root), item = items.find(candidate => candidate.id === id && candidate.owner === pc);
  if (!item) throw new Error(`Not found: ${id}`);
  Object.assign(item, { state: 'done', primaryStatus: 'done', evidence, completedAt: iso(now), completionReportedAt: iso(now), lastReportAt: iso(now) });
  const action = { type: 'report', reason: 'state-change', text: renderReport(item, 'state-change', now) };
  await deliverDefault({ shared: root, item, action, now }); await saveItem(root, item);
}

async function main(argv = process.argv.slice(2)) {
  const args = argsOf(argv), command = args._[0], gbReports = defaultRoot(args), shared = defaultShared(args, gbReports), pc = pcName(), now = one(args, 'now') ? new Date(one(args, 'now')) : new Date();
  if (command === 'add') { const item = await add(shared, args, now, pc); console.log(JSON.stringify({ added: item.id })); }
  else if (command === 'done') { await done(shared, args, now, pc); console.log(JSON.stringify({ done: one(args, 'id') })); }
  else if (command === 'tick') console.log(JSON.stringify(await runTick({ gbReports, shared, pc, hostUnowned: args['host-unowned'], now, dryRun: args['dry-run'], noCapture: args['no-capture'], noSchtasks: args['no-schtasks'], kimInbox: args['kim-inbox'] })));
  else if (command === 'status') {
    const items = (await loadItems(shared)).filter(item => item.owner === pc && item.state !== 'done');
    console.table(items.map(item => ({ id: item.id, title: item.title, state: stateLabel(item.state), deadline: item.deadline ? jstTime(item.deadline) : '-', lastReportAt: item.lastReportAt ? jstTime(item.lastReportAt) : '-' })));
  } else throw new Error('Usage: no-ask-watch.mjs add|done|tick|status');
}

if (isEntry(import.meta.url)) main().catch(error => { console.error(error.message); process.exitCode = 1; });
