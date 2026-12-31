import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolvePcNumber } from './lib/pc-number.mjs';

const ownRepo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const quote = value => "'" + String(value).replace(/'/g, "''") + "'";
const sha = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 12);
const legacy = task => task.Actions.some(action => /sync-reports-to-drive\.mjs/i.test(action.Arguments || ''));

export function parseTimeLimitMinutes(value) {
  if (value == null || value === '') return null;
  const m = /^PT(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(String(value));
  if (!m) return null;
  if (m[1] === undefined && m[2] === undefined && m[3] === undefined) return null; // 'PT' alone
  return (parseFloat(m[1] || 0) * 60) + (parseFloat(m[2] || 0)) + (parseFloat(m[3] || 0) / 60);
}

export function convergeGbReportsSync({ home = process.env.ORGIAST_HOME || os.homedir(), repoRoot = ownRepo,
  dryRun = false, runner = execFileSync, platform = process.platform, hostname = os.hostname(),
  env = process.env, now = new Date() } = {}) {
  const result = { description: 'gb-reports 共通同期', checked: true, repaired: false,
    detail: { files: [], disabledTasks: [], commands: [] } };
  if (platform !== 'win32') return { ...result, status: 'NOTICE', reason: 'Windows only' };
  const ps = script => runner('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[System.Text.Encoding]::UTF8; " + script],
  { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  try {
    const mappedPc = resolvePcNumber({ env, hostname, mapPath: path.join(repoRoot, 'fleet-pc-map.json') });
    // The map may return a symbolic titleLabel (e.g. KimPC). Task suffixes need
    // numbers, so use the same resolver's hostname fallback without the map.
    const pc = /^\d{3}$/.test(mappedPc) ? mappedPc : resolvePcNumber({ env, hostname, mapPath: null });
    result.detail.pc = pc;
    // Read all sources before changing any destinations.
    const sources = ['gbreports-drive-sync.mjs', 'gcopy.ps1'].map(name => ({ name, bytes: fs.readFileSync(path.join(repoRoot, 'tools', name)) }));
    const targets = sources.map(source => ({ ...source, target: path.join(home, '.claude', 'tools', source.name) }));
    const wrapper = path.join(home, 'gb-reports', 'gcopy.ps1');
    if (fs.existsSync(wrapper)) targets.push({ ...sources[1], target: wrapper });
    for (const { target, bytes } of targets) {
      const before = fs.existsSync(target) ? fs.readFileSync(target) : null;
      const unchanged = before?.equals(bytes);
      const file = { path: target, sha256: sha(bytes), action: unchanged ? 'unchanged' : before ? 'overwrite' : 'install' };
      if (!unchanged) {
        if (before) {
          let backup = `${target}.bak-${stamp}`;
          // Never overwrite an earlier backup from the same day.
          for (let suffix = 1; fs.existsSync(backup) && !fs.readFileSync(backup).equals(before); suffix++) backup = `${target}.bak-${stamp}.${suffix}`;
          file.backup = backup;
          if (!dryRun && !fs.existsSync(backup)) fs.copyFileSync(target, backup, fs.constants.COPYFILE_EXCL);
        }
        if (!dryRun) {
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.writeFileSync(target, bytes);
          if (!fs.readFileSync(target).equals(bytes)) throw new Error(`read-back failed: ${target}`);
          result.repaired = true;
        }
      }
      result.detail.files.push(file);
    }
    const raw = ps('ConvertTo-Json -InputObject @(Get-ScheduledTask | ForEach-Object { [pscustomobject]@{ TaskName=$_.TaskName; TaskPath=$_.TaskPath; State=[string]$_.State; Enabled=$_.Settings.Enabled; ExecutionTimeLimit=[string]$_.Settings.ExecutionTimeLimit; Actions=@($_.Actions | Select-Object Execute,Arguments,WorkingDirectory) } }) -Depth 5 -Compress');
    const tasks = JSON.parse(String(raw).replace(/^\uFEFF/, '').trim());
    if (!Array.isArray(tasks)) throw new Error('Invalid scheduled task inventory');
    for (const task of tasks) {
      if (!task.TaskName || !task.TaskPath || !Array.isArray(task.Actions)) throw new Error('Invalid scheduled task record');
      if (/^OrgiastGbReportsDriveSync|^OrgiastGbReportsData.*Sync$/i.test(task.TaskName)) result.detail.commands.push(task);
    }
    const oldTasks = tasks.filter(task => legacy(task) && task.Enabled !== false && task.State !== 'Disabled');
    const common = tasks.find(task => task.TaskName.toLowerCase() === `OrgiastGbReportsDriveSync${pc}`.toLowerCase()
      && task.Enabled === true && task.State !== 'Disabled' && task.Actions.length > 0 && !legacy(task));
    if (oldTasks.length && (!pc || !common)) throw new Error(`No enabled common sync task for PC ${pc || 'unknown'}; legacy tasks retained`);
    for (const task of oldTasks) {
      const name = `${task.TaskPath}${task.TaskName}`;
      if (!dryRun) {
        const identity = `-TaskName ${quote(task.TaskName)} -TaskPath ${quote(task.TaskPath)}`;
        ps(`Disable-ScheduledTask ${identity} | Out-Null; if ((Get-ScheduledTask ${identity}).Settings.Enabled) { throw 'Task still enabled' }`);
        result.detail.disabledTasks.push(name);
        result.repaired = true;
      } else (result.detail.wouldDisableTasks ??= []).push(name);
    }
    // Time limit check: extend common task if under 30 min
    if (common) {
      const minutes = parseTimeLimitMinutes(common.ExecutionTimeLimit);
      if (minutes !== null && minutes > 0 && minutes < 30) {
        if (dryRun) {
          result.detail.wouldExtendTimeLimit = { task: common.TaskName, from: common.ExecutionTimeLimit, to: 'PT30M' };
        } else {
          const name = quote(common.TaskName);
          const tpath = quote(common.TaskPath);
          ps(`$t=Get-ScheduledTask -TaskName ${name} -TaskPath ${tpath}; $t.Settings.ExecutionTimeLimit='PT30M'; Set-ScheduledTask -TaskName ${name} -TaskPath ${tpath} -Settings $t.Settings | Out-Null; if ((Get-ScheduledTask -TaskName ${name} -TaskPath ${tpath}).Settings.ExecutionTimeLimit -ne 'PT30M') { throw 'ExecutionTimeLimit read-back failed' }`);
          result.detail.extendedTimeLimit = { task: common.TaskName, from: common.ExecutionTimeLimit, to: 'PT30M' };
          result.repaired = true;
        }
      }
    }
    // buildBeacon serializes reason (120 chars), not detail. Keep hashes and counts first.
    result.reason = `sync=${sha(sources[0].bytes)} copy=${sha(sources[1].bytes)} changed=${result.detail.files.filter(f => f.action !== 'unchanged').length} disabled=${result.detail.disabledTasks.length} limit=${result.detail.extendedTimeLimit ? 'PT30M(extended)' : (common?.ExecutionTimeLimit || 'none')}${dryRun ? ' dry-run' : ''}`;
    return { ...result, status: 'OK' };
  } catch (error) {
    return { ...result, status: 'NG', reason: error.message };
  }
}
