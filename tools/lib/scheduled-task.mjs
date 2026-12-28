import { spawnSync } from 'node:child_process';
import { assertStableTaskPath } from './task-path-guard.mjs';

export const TASK_RESULTS = Object.freeze({ SUCCESS: 0, RUNNING: 267009, NOT_RUN: 267011,
  LEGACY_RESIDENT_REFUSAL: 2147942656, START_REFUSED: 0x800710e0 });
// START_REFUSED is 2147946720, not 2147942656. A refusal is benign only
// with independent evidence that the resident instance is still running.
export function taskResultIsNonFailure(status, { running = false, state } = {}) {
  if (status == null || status === '') return false;
  // PowerShell may surface HRESULT values as either signed Int32 or unsigned
  // numbers, so compare their shared 32-bit representation.
  const code = Number(status) >>> 0;
  return [TASK_RESULTS.SUCCESS, TASK_RESULTS.RUNNING, TASK_RESULTS.NOT_RUN].includes(code)
    || ([TASK_RESULTS.LEGACY_RESIDENT_REFUSAL, TASK_RESULTS.START_REFUSED].includes(code)
      && (running || state === 'Running'));
}

function run(command, spawnImpl = spawnSync) {
  const result = spawnImpl('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8;$ErrorActionPreference='Stop';${command}`], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
  if (result.error || result.status !== 0) throw result.error || new Error(result.stderr || `powershell exit ${result.status}`);
  const text = String(result.stdout || '').trim();
  return text ? JSON.parse(text) : null;
}

export function getScheduledTaskInfo(taskName, { spawnImpl = spawnSync } = {}) {
  const name = String(taskName).replaceAll("'", "''");
  const command = `try{$t=Get-ScheduledTask -TaskName '${name}' -ErrorAction Stop;$i=Get-ScheduledTaskInfo -TaskName '${name}' -ErrorAction Stop;[pscustomobject]@{taskName=$t.TaskName;state=[string]$t.State;lastRunTime=$i.LastRunTime.ToString('o');nextRunTime=$i.NextRunTime.ToString('o');lastTaskResult=$i.LastTaskResult;neverRun=($i.LastRunTime.Year -le 1999)}|ConvertTo-Json -Compress}catch{if($_.FullyQualifiedErrorId -match 'NoMatchingMSFT_ScheduledTaskFound|CmdletizationQuery_NotFound_TaskName'){Write-Output 'null'}else{throw}}`;
  return Promise.resolve(run(command, spawnImpl));
}

export function startScheduledTask(taskName, { spawnImpl = spawnSync } = {}) {
  run(`Start-ScheduledTask ${taskSelector(taskName)} -ErrorAction Stop`, spawnImpl);
}

export function stopScheduledTask(taskName, { spawnImpl = spawnSync } = {}) {
  const name = String(taskName).replaceAll("'", "''");
  run(`Stop-ScheduledTask -TaskName '${name}' -ErrorAction Stop`, spawnImpl);
}

export function enableScheduledTask(taskName, { spawnImpl = spawnSync } = {}) {
  run(`Enable-ScheduledTask ${taskSelector(taskName)} -ErrorAction Stop | Out-Null`, spawnImpl);
}

// System ログ Power-Troubleshooter EventID 1（スリープ復帰）で起動するイベントトリガー。
const WAKE_TRIGGER_PS = `$q='<QueryList><Query Id="0" Path="System"><Select Path="System">*[System[Provider[@Name=''Microsoft-Windows-Power-Troubleshooter''] and EventID=1]]</Select></Query></QueryList>';$c=Get-CimClass -ClassName MSFT_TaskEventTrigger -Namespace Root/Microsoft/Windows/TaskScheduler;$w=New-CimInstance -CimClass $c -ClientOnly;$w.Subscription=$q;$w.Delay='PT1M';$w.Enabled=$true;`;

export function registerHourlyTask(taskName, script, { spawnImpl = spawnSync, home = process.env.USERPROFILE, dryRun = false, wakeTrigger = false, intervalMinutes = 60, executionTimeLimitMinutes = 10, scriptArgs = ['--kill'], interactive = false, initialDelayMinutes = 2, description = 'hook/batch stale process and orphan console cleanup (hourly)' } = {}) {
  if (!Number.isFinite(executionTimeLimitMinutes) || executionTimeLimitMinutes <= 0) throw new Error('Invalid executionTimeLimitMinutes');
  const quote = (value) => `'${String(value).replaceAll("'", "''")}'`;
  const hidden = pathForPowerShell(home, '.claude\\tools\\run-hidden.vbs');
  const workingDirectory = String(script).replace(/[\\/][^\\/]+$/, '');
  assertStableTaskPath(hidden, { label: 'run-hidden' });
  assertStableTaskPath(script, { label: 'script' });
  assertStableTaskPath(workingDirectory, { label: 'workingDirectory' });
  for (const [index, arg] of scriptArgs.entries()) {
    assertStableTaskPath(arg, { label: `scriptArgs[${index}]` });
  }
  const argumentsText = `//nologo "${hidden}" "${process.execPath}" "${script}" ${scriptArgs.map(arg => `"${arg}"`).join(' ')}`;
  const command = `$a=New-ScheduledTaskAction -Execute "$env:SystemRoot\\System32\\wscript.exe" -Argument ${quote(argumentsText)} -WorkingDirectory ${quote(workingDirectory)};$t=New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(${initialDelayMinutes});$r=New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(${initialDelayMinutes}) -RepetitionInterval (New-TimeSpan ${intervalMinutes === 60 ? '-Hours 1' : `-Minutes ${intervalMinutes}`});$t.Repetition=$r.Repetition;${wakeTrigger ? WAKE_TRIGGER_PS : ''}$s=New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes ${executionTimeLimitMinutes});${interactive ? "$p=New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited;" : ''}Register-ScheduledTask -TaskName ${quote(taskName)} -Action $a -Trigger ${wakeTrigger ? '@($t,$w)' : '$t'} -Settings $s ${interactive ? '-Principal $p' : ''} -Description ${quote(description)} -Force|Out-Null`;
  if (dryRun) return { taskName, execute: 'wscript.exe', arguments: argumentsText, interval: intervalMinutes === 60 ? 'PT1H' : `PT${intervalMinutes}M`, wakeTrigger, executionTimeLimitMinutes };
  return run(command, spawnImpl);
}

function pathForPowerShell(home, suffix) {
  return `${String(home ?? '').replace(/[\\/]+$/, '')}\\${suffix}`;
}

// One PowerShell invocation to get just the task names matching Orgiast/Claude patterns.
// Used by collectConvergence to check required tasks are registered without per-task PS overhead.
export function listScheduledTaskNames({ spawnImpl = spawnSync } = {}) {
  let result;
  try {
    result = run(`@(Get-ScheduledTask | Where-Object { $_.TaskName -like 'Orgiast*' -or $_.TaskName -like 'Claude*' } | ForEach-Object { $_.TaskName })|ConvertTo-Json -Compress`, spawnImpl);
  } catch { return null; }
  // run() returns null on empty stdout (should not happen with ConvertTo-Json), null on failure, parsed JSON otherwise.
  if (result === null) return [];
  return Array.isArray(result) ? result : [result];
}

export function listScheduledTasks({ spawnImpl = spawnSync } = {}) {
  const result = run(`@(Get-ScheduledTask | Where-Object { $_.TaskName -like 'Orgiast*' -or $_.TaskName -like 'Claude*' } | ForEach-Object {
    $t=$_;$i=$t|Get-ScheduledTaskInfo
    $last=if($i.LastRunTime){$i.LastRunTime.ToUniversalTime().ToString('o')}else{$null}
    $next=if($i.NextRunTime){$i.NextRunTime.ToUniversalTime().ToString('o')}else{$null}
    $cycles=@($t.Triggers | ForEach-Object { if ($_.Repetition.Interval) { [Xml.XmlConvert]::ToTimeSpan($_.Repetition.Interval).TotalMinutes } elseif ($_.DaysInterval) { $_.DaysInterval * 1440 } elseif ($_.WeeksInterval) { $_.WeeksInterval * 10080 } })
    $windows=@($t.Triggers | ForEach-Object { if ($_.Repetition.Duration) { try{[Xml.XmlConvert]::ToTimeSpan($_.Repetition.Duration).TotalMinutes}catch{$null} } })
    [pscustomobject]@{taskName=($t.TaskPath+$t.TaskName);status=$i.LastTaskResult;t=$last;nextRunTime=$next;neverRun=(!$i.LastRunTime -or $i.LastRunTime.Year -le 1999);running=($t.State -eq 'Running');state=[string]$t.State;cycleMinutes=($cycles|Measure-Object -Minimum).Minimum;windowMinutes=($windows|Measure-Object -Minimum).Minimum;location=('taskschd.msc: '+$t.TaskName)}
  })|ConvertTo-Json -Compress`, spawnImpl);
  return result ? (Array.isArray(result) ? result : [result]) : [];
}

// One PowerShell invocation preserves trigger metadata for automatic cadence auditing.
export function listScheduledTaskDetails({ spawnImpl = spawnSync } = {}) {
  const result = run(`@(Get-ScheduledTask | Where-Object { $_.TaskName -match 'Orgiast|Claude' } | ForEach-Object {
    $t=$_;$i=$t|Get-ScheduledTaskInfo
    $last=if($i.LastRunTime){$i.LastRunTime.ToUniversalTime().ToString('o')}else{$null}
    $next=if($i.NextRunTime){$i.NextRunTime.ToUniversalTime().ToString('o')}else{$null}
    [pscustomobject]@{taskName=($t.TaskPath+$t.TaskName);state=[string]$t.State;lastRunTime=$last;lastTaskResult=$i.LastTaskResult;nextRunTime=$next;settings=@{startWhenAvailable=$t.Settings.StartWhenAvailable};triggers=@($t.Triggers|ForEach-Object{[pscustomobject]@{type=$_.CimClass.CimClassName;enabled=$_.Enabled;daysInterval=$_.DaysInterval;weeksInterval=$_.WeeksInterval;repetition=@{interval=$_.Repetition.Interval;duration=$_.Repetition.Duration}}})}
  })|ConvertTo-Json -Depth 6 -Compress`, spawnImpl);
  return result ? (Array.isArray(result) ? result : [result]) : [];
}

function taskSelector(taskName) {
  const value = String(taskName), at = value.lastIndexOf('\\');
  const quote = s => "'" + s.replaceAll("'", "''") + "'";
  return `-TaskName ${quote(value.slice(at + 1))}` + (at >= 0 ? ` -TaskPath ${quote(value.slice(0, at + 1))}` : '');
}
