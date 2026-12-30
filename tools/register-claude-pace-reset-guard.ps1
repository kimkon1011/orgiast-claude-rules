# All PCs: hourly claude-pace reset guard check at :40.
# Does not write to Drive; only reads Drive and checks local state.
param([switch]$ValidateOnly)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'ensure-run-hidden.ps1')
. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
$repo = Resolve-RegisterRepoRoot -Fallback (Split-Path -Parent $PSScriptRoot) -RequiredPaths @('tools\claude-pace-reset-guard.mjs')
$script = Join-Path $repo 'tools\claude-pace-reset-guard.mjs'
$node = (Get-Command node -CommandType Application -ErrorAction Stop | Where-Object Extension -eq '.exe' | Select-Object -First 1).Source
if (-not $node) { throw 'node.exe not found' }
if ($ValidateOnly) {
  & $node --check $script
  if ($LASTEXITCODE -ne 0) { throw 'syntax check failed' }
  return
}
$pc = $env:COMPUTERNAME -replace '^(\d{3}).*$', '$1'
$summary = Join-Path $env:USERPROFILE "gb-reports\summary-$pc.md"
$action = New-HiddenScheduledTaskAction -Execute $node -ChildArgument @($script, '--summary-file', $summary) -WorkingDirectory $repo
$next = (Get-Date).Date.AddHours((Get-Date).Hour).AddMinutes(40)
if ($next -le (Get-Date)) { $next = $next.AddHours(1) }
$trigger = New-ScheduledTaskTrigger -Once -At $next -RepetitionInterval (New-TimeSpan -Hours 1)
$settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
Register-ScheduledTask -TaskName 'OrgiastClaudePaceResetGuard' -Action $action -Trigger $trigger -Settings $settings -Description 'Hourly pace reset guard: checks allocation progress 30h before weekly reset, warns if stalled.' -Force | Out-Null
$task = Get-ScheduledTask -TaskName 'OrgiastClaudePaceResetGuard' -ErrorAction Stop
if (-not $task.Actions.Arguments.Contains($script) -or -not $task.Actions.Arguments.Contains($summary) -or $task.Settings.ExecutionTimeLimit -ne 'PT10M' -or $task.Settings.MultipleInstances -ne 'IgnoreNew' -or $task.Triggers[0].Repetition.Interval -ne 'PT1H') { throw 'read-back failed: OrgiastClaudePaceResetGuard' }
$startMinute = ([datetime]$task.Triggers[0].StartBoundary).Minute
if ($startMinute -ne 40) { throw "read-back failed: OrgiastClaudePaceResetGuard start minute is $startMinute, expected 40" }
Write-Host 'OK: OrgiastClaudePaceResetGuard hourly at :40'
