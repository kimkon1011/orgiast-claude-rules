param([switch]$ValidateOnly)
$ErrorActionPreference = 'Stop'
# No registration, remote connection or task mutation on other PCs.
if ($env:COMPUTERNAME -notmatch '^(000KIMPC|DESKTOP-2D0R4LI)$') { Write-Host 'SKIP: grobo usage runs on 000 only'; return }
. (Join-Path $PSScriptRoot 'ensure-run-hidden.ps1')
. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
$repo = Resolve-RegisterRepoRoot -Fallback (Split-Path -Parent $PSScriptRoot) -RequiredPaths @('tools\grobo-usage.mjs', 'config\grobo-usage.json')
$script = Join-Path $repo 'tools\grobo-usage.mjs'
$node = (Get-Command node -CommandType Application -ErrorAction Stop | Where-Object Extension -eq '.exe' | Select-Object -First 1).Source
if (-not $node) { throw 'node.exe not found' }
if ($ValidateOnly) { & $node --check $script; if ($LASTEXITCODE -ne 0) { throw 'syntax check failed' }; return }
$action = New-HiddenScheduledTaskAction -Execute $node -ChildArgument @($script, 'collect') -WorkingDirectory $repo
$next = (Get-Date).Date.AddHours((Get-Date).Hour).AddMinutes(43)
if ($next -le (Get-Date)) { $next = $next.AddHours(1) }
$trigger = New-ScheduledTaskTrigger -Once -At $next -RepetitionInterval (New-TimeSpan -Hours 1)
$settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 55)
$task = Get-ScheduledTask -TaskName 'OrgiastGroboUsage' -ErrorAction SilentlyContinue
if (-not $task -or $task.Actions.Arguments -ne $action.Arguments -or $task.Triggers[0].Repetition.Interval -ne 'PT1H' -or $task.Settings.MultipleInstances -ne 'IgnoreNew' -or $task.Settings.ExecutionTimeLimit -ne 'PT55M') {
  Register-ScheduledTask -TaskName 'OrgiastGroboUsage' -Action $action -Trigger $trigger -Settings $settings -Description 'Hourly Grok Bot wake budget; read-only Beeper, no LLM and no message sends.' -Force | Out-Null
}
$task = Get-ScheduledTask -TaskName 'OrgiastGroboUsage' -ErrorAction Stop
if ($task.Actions.Arguments -ne $action.Arguments -or $task.Triggers[0].Repetition.Interval -ne 'PT1H' -or $task.Settings.MultipleInstances -ne 'IgnoreNew' -or $task.Settings.ExecutionTimeLimit -ne 'PT55M') { throw 'read-back failed: OrgiastGroboUsage' }
Write-Host 'OK: OrgiastGroboUsage hourly'
