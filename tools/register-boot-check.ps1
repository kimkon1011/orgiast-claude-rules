param([switch]$ValidateOnly)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'ensure-run-hidden.ps1')
. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
$repo = Resolve-RegisterRepoRoot -Fallback (Split-Path -Parent $PSScriptRoot) -RequiredPaths @('tools\boot-check.mjs')
$script = Join-Path $repo 'tools\boot-check.mjs'
$nodeExe = (Get-Command node -CommandType Application -ErrorAction Stop | Where-Object Extension -eq '.exe' | Select-Object -First 1).Source
if ($ValidateOnly) { & $nodeExe --check $script; if ($LASTEXITCODE -ne 0) { throw 'syntax check failed' }; return }
$action = New-HiddenScheduledTaskAction -Execute $nodeExe -ChildArgument @($script) -WorkingDirectory $repo
$user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$trigger.Delay = 'PT3M'
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -Priority 4 -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 4)
Register-ScheduledTask -TaskName 'OrgiastBootCheck' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'Sign-in recovery check. REQUESTED-BY: 金功勇 2026-12-23' -Force | Out-Null
$task = Get-ScheduledTask -TaskName 'OrgiastBootCheck' -ErrorAction Stop
if ($task.Triggers[0].Delay -ne 'PT3M' -or !$task.Actions.Arguments.Contains($script)) { throw 'read-back failed' }
