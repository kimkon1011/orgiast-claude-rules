#!/usr/bin/env node
// REQUESTED-BY: kim 2026-12-23（000 の C: 空き容量の監視。通知先は kim-inbox のみ）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';
import { freeBytes, GiB, LOW_DISK } from './lib/disk-space.mjs';

const HOUR = 3600000;
const DAY = 24 * HOUR;
const scriptFile = fileURLToPath(import.meta.url);
const folders = ['pr-clones', 'claude-backups', '.claude', 'gb-reports', 'wt',
  'AppData/Local/wsl', 'AppData/Local/Google/DriveFS'];

export function level(bytes) {
  return bytes < 5 * GiB ? 'critical' : bytes < LOW_DISK ? 'low' : 'ok';
}

// lstat on a descendant would already traverse a junction in its parent.
function safePath(directory) {
  if (/^d:/i.test(directory) || /^\/mnt\/d(?:\/|$)/i.test(directory)) return false;
  const full = path.resolve(directory);
  const root = path.parse(full).root;
  if (process.platform === 'win32' && root.toUpperCase() !== 'C:\\') return false;
  let current = root;
  for (const part of full.slice(root.length).split(path.sep)) {
    current = path.join(current, part);
    try {
      if (fs.lstatSync(current).isSymbolicLink()) return false;
    } catch (error) {
      if (error.code === 'ENOENT') return true;
      throw error;
    }
  }
  return true;
}

export function folderSize(directory) {
  try {
    if (!safePath(directory)) return null;
    const pending = [directory];
    let total = 0;
    while (pending.length) {
      const dir = pending.pop();
      let names;
      try {
        names = fs.readdirSync(dir);
      } catch (error) {
        if (dir !== directory && ['EACCES', 'EPERM', 'ENOENT'].includes(error.code)) continue;
        throw error;
      }
      for (const name of names) {
        const file = path.join(dir, name);
        try {
          const stat = fs.lstatSync(file);
          if (stat.isSymbolicLink()) continue;
          if (stat.isDirectory()) pending.push(file);
          else if (stat.isFile()) total += stat.size;
        } catch (error) {
          if (!['EACCES', 'EPERM', 'ENOENT'].includes(error.code)) throw error;
        }
      }
    }
    return total;
  } catch {
    return null;
  }
}

function measure(home) {
  const sizes = Object.fromEntries(folders.map(name => ['~/' + name, folderSize(path.join(home, name))]));
  sizes['%TEMP%'] = folderSize(process.env.TEMP || os.tmpdir());
  return sizes;
}

const gb = bytes => (bytes / GiB).toFixed(2) + ' GB';
const delta = (value, previous) => previous == null ? '比較データなし'
  : (value > previous ? '+' : '') + gb(value - previous);

function formatBody(row, history, previous) {
  const target = row.time - DAY;
  const yesterday = history.reduce((best, entry) =>
    Math.abs(entry.time - target) <= HOUR && (!best || Math.abs(entry.time - target) < Math.abs(best.time - target))
      ? entry : best, null);
  return [
    `【Cドライブ・${{ critical: '緊急', low: '注意', ok: '正常' }[row.level]}】空き ${gb(row.free)}（24時間前比 ${delta(row.free, yesterday?.free)}）`,
    'フォルダ容量（前回測定比、リンク・読取不可の項目を除く）',
    ...Object.entries(row.sizes).map(([name, size]) =>
      `${name}　${size == null ? '測定不可' : gb(size) + '（' + delta(size, previous?.sizes[name]) + '）'}`),
  ].join('\n');
}

function register(body, directory) {
  const file = path.join(directory, 'message.txt');
  if (!safePath(file)) throw new Error('unsafe message path');
  fs.writeFileSync(file, body, { mode: 0o600 });
  const output = execFileSync(process.execPath, [path.join(path.dirname(scriptFile), 'kim-inbox.mjs'),
    '--add', '--kind', 'info', '--body-file', file], { encoding: 'utf8', windowsHide: true, timeout: 120000 });
  return Boolean(JSON.parse(output).id);
}

export function runGuard({ home = os.homedir(), now = Date.now(), dryRun = false,
  readFree = freeBytes, scan = measure, notify = register } = {}) {
  const directory = path.join(home, '.claude', 'c-drive-guard');
  const file = path.join(directory, 'history.jsonl');
  if (!safePath(file)) throw new Error('unsafe history path');
  const lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean) : [];
  const history = lines.map(line => JSON.parse(line));
  const free = readFree(process.platform === 'win32' ? 'C:\\' : home);
  const row = { time: now, free, level: level(free) };
  const previous = history.findLast(entry => entry.sizes);
  const lastSent = history.findLast(entry => entry.sent && entry.level === row.level);
  const interval = row.level === 'critical' ? 6 * HOUR : DAY;
  // Keep an escalation pending across failed registration attempts.
  const escalation = row.level === 'critical' && history.some(entry =>
    entry.level === 'low' && (!lastSent || entry.time > lastSent.time));
  const due = row.level !== 'ok' && (escalation || !lastSent || now - lastSent.time >= interval);
  if (dryRun || due || !previous || now - previous.time >= DAY) row.sizes = scan(home);
  if (dryRun) return formatBody(row, history, previous);
  fs.mkdirSync(directory, { recursive: true });
  try {
    if (due) {
      if (!notify(formatBody(row, history, previous), directory)) throw new Error('kim-inbox registration failed');
      row.sent = true;
    }
  } finally {
    const line = JSON.stringify(row) + '\n';
    if (lines.length >= 1000) fs.writeFileSync(file, lines.slice(-999).join('\n') + '\n' + line);
    else fs.appendFileSync(file, line);
  }
  return row;
}

export function install(script = scriptFile, execute = execFileSync) {
  const wrapper = path.join(os.homedir(), '.claude', 'tools', 'run-hidden.vbs');
  const action = `wscript.exe //nologo "${wrapper}" "${process.execPath}" "${path.resolve(script)}"`;
  execute('schtasks.exe', ['/Create', '/TN', 'OrgiastCDriveGuard', '/SC', 'HOURLY',
    '/MO', '1', '/RL', 'LIMITED', '/IT', '/TR', action, '/F'], { windowsHide: true, stdio: 'inherit' });
}

if (isEntry(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.includes('--dry-run')) console.log(runGuard({ dryRun: true }));
  else if (args.includes('--install')) {
    const index = args.indexOf('--script');
    if (index >= 0 && !args[index + 1]) throw new Error('--script requires a path');
    install(index >= 0 ? args[index + 1] : undefined);
  } else console.log(JSON.stringify(runGuard()));
}
