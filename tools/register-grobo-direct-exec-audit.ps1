param([switch]$ValidateOnly)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'ensure-run-hidden.ps1')
. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
$repo = Resolve-RegisterRepoRoot -Fallback (Split-Path -Parent $PSScriptRoot) -RequiredPaths @('tools\grobo-direct-exec-audit.mjs')
$script = Join-Path $repo 'tools\grobo-direct-exec-audit.mjs'
$node = (Get-Command node -CommandType Application -ErrorAction Stop | Where-Object Extension -eq '.exe' | Select-Object -First 1).Source
if (-not $node) { throw 'node.exe not found' }
if ($ValidateOnly) {
  & $node --check $script
  if ($LASTEXITCODE -ne 0) { throw 'syntax check failed' }
  return
}
$action = New-HiddenScheduledTaskAction -Execute $node -ChildArgument @($script, 'record', '--upload') -WorkingDirectory $repo
$next = (Get-Date).Date.AddHours((Get-Date).Hour).AddMinutes(47)
if ($next -le (Get-Date)) { $next = $next.AddHours(1) }
$trigger = New-ScheduledTaskTrigger -Once -At $next -RepetitionInterval (New-TimeSpan -Hours 1)
$settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 55)
Register-ScheduledTask -TaskName 'OrgiastGroboDirectExecAudit' -Action $action -Trigger $trigger -Settings $settings -Description 'Hourly audit of Grok Bot (grobo) remote direct shell runs from the PowerShell event log; uploads per-PC record to Drive claude-pace (gb230).' -Force | Out-Null
$task = Get-ScheduledTask -TaskName 'OrgiastGroboDirectExecAudit' -ErrorAction Stop
if (-not $task.Actions.Arguments.Contains($script) -or $task.Actions.Arguments -notmatch '"record"' -or $task.Settings.ExecutionTimeLimit -ne 'PT55M' -or $task.Settings.MultipleInstances -ne 'IgnoreNew' -or $task.Triggers[0].Repetition.Interval -ne 'PT1H') { throw 'read-back failed: OrgiastGroboDirectExecAudit' }
$startMinute = ([datetime]$task.Triggers[0].StartBoundary).Minute
if ($startMinute -ne 47) { throw "read-back failed: OrgiastGroboDirectExecAudit start minute is $startMinute, expected 47" }
Write-Host 'OK: OrgiastGroboDirectExecAudit hourly at :47'

