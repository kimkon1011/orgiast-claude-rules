$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
$repo = Resolve-RegisterRepoRoot -Fallback (Split-Path -Parent $PSScriptRoot) -RequiredPaths @('tools\case-limit-resume.mjs')
$node = (Get-Command node -CommandType Application -ErrorAction Stop | Where-Object Extension -eq '.exe' | Select-Object -First 1).Source
if (-not $node) { throw 'node.exe not found' }
. (Join-Path $PSScriptRoot 'ensure-run-hidden.ps1')
$action = New-HiddenScheduledTaskAction -Execute $node -ChildArgument @((Join-Path $repo 'tools\case-limit-resume.mjs'), '--apply') -WorkingDirectory $repo
$trigger = New-ScheduledTaskTrigger -Once -At ((Get-Date).AddMinutes(1)) -RepetitionInterval (New-TimeSpan -Minutes 1)
$settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
Register-ScheduledTask -TaskName 'OrgiastCaseLimitResume' -Action $action -Trigger $trigger -Settings $settings -Description 'Resume quota-limited CaseDir at reset; no LLM polling' -Force | Out-Null
$task = Get-ScheduledTask -TaskName 'OrgiastCaseLimitResume'
if ($task.Actions.Arguments -ne $action.Arguments -or $task.Triggers[0].Repetition.Interval -ne 'PT1M') { throw 'Case limit resume task verification failed' }
