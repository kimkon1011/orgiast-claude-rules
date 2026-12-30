param([switch]$ValidateOnly)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'ensure-run-hidden.ps1')
. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
$repo = Resolve-RegisterRepoRoot -Fallback (Split-Path -Parent $PSScriptRoot) -RequiredPaths @('tools\usage-reset-resume.mjs')
$script = Join-Path $repo 'tools\usage-reset-resume.mjs'
$nodeExe = (Get-Command node -CommandType Application -ErrorAction Stop | Where-Object Extension -eq '.exe' | Select-Object -First 1).Source
if ($ValidateOnly) { & $nodeExe --check $script; if ($LASTEXITCODE -ne 0) { throw 'syntax check failed' }; return }
$action = New-HiddenScheduledTaskAction -Execute $nodeExe -ChildArgument @($script) -WorkingDirectory $repo
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1)
$settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 2)
Register-ScheduledTask -TaskName 'OrgiastUsageResetResume' -Action $action -Trigger $trigger -Settings $settings -Description 'Resume quota-limited jobs at reset; report six-hour stalls to local kim-inbox' -Force | Out-Null
$task = Get-ScheduledTask -TaskName 'OrgiastUsageResetResume' -ErrorAction Stop
if ($task.Triggers[0].Repetition.Interval -ne 'PT1M' -or -not $task.Actions.Arguments.Contains($script)) { throw 'read-back failed' }
Write-Host 'OK: OrgiastUsageResetResume / PT1M'
