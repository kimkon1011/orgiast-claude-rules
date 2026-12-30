# ASCII only. Register the booth pipeline check at 07:30 every day. This file does not run registration by itself.
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'ensure-run-hidden.ps1')
. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
$repo = Resolve-RegisterRepoRoot -Fallback (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)) -RequiredPaths @('tools\booth-pipeline-check.mjs')
$script = Join-Path $repo 'tools\booth-pipeline-check.mjs'
if (-not (Test-Path $script)) { throw "script not found: $script" }
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { throw 'node not found. Install Node.js 20 or newer first.' }
$action = New-HiddenScheduledTaskAction -Execute $node -ChildArgument @($script, '--kim-inbox') -WorkingDirectory $repo
$trigger = New-ScheduledTaskTrigger -Daily -At '07:30'
$settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 20) -MultipleInstances IgnoreNew
$settings.Priority = 4
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName 'OrgiastBoothPipelineCheck018' -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description 'Create the daily booth and event sales pipeline report at 07:30' -Force | Out-Null
Write-Host 'OK: OrgiastBoothPipelineCheck018 registered.'
