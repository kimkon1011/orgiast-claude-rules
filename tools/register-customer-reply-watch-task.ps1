# Register customer reply watch every two hours from 08:05 through 22:05.
# This file must remain ASCII-only for Windows PowerShell 5.1 compatibility.
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'ensure-run-hidden.ps1')
. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
$repo = Resolve-RegisterRepoRoot -Fallback (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)) -RequiredPaths @('tools\customer-reply-watch.mjs')
$target = 'tools\customer-reply-watch.mjs'
$script = Join-Path $repo $target
if (-not (Test-Path -LiteralPath $script -PathType Leaf)) { throw "script not found: $script" }
$powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$bootstrap = Join-Path $env:USERPROFILE '.claude\tools\nightly-bootstrap.ps1'
if (-not (Test-Path -LiteralPath $bootstrap -PathType Leaf)) { throw "nightly bootstrap not found: $bootstrap" }
$action = New-HiddenScheduledTaskAction -Execute $powershell -ChildArgument @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', $bootstrap, '-Target', $target, '--ledger', '--notify-kim', '--since', '14d') -WorkingDirectory $repo
$trigger = New-ScheduledTaskTrigger -Daily -At '08:05'
$repetition = New-ScheduledTaskTrigger -Once -At '08:05' -RepetitionInterval (New-TimeSpan -Hours 2) -RepetitionDuration (New-TimeSpan -Hours 16)
$trigger.Repetition = $repetition.Repetition
$settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -MultipleInstances IgnoreNew
$taskName = 'OrgiastCustomerReplyWatch'
if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction Stop
}
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Description 'Run customer reply watch every two hours from 08:05 through 22:05' -Force -ErrorAction Stop | Out-Null
$registered = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if (-not $registered) { throw "register failed: task '$taskName' does not exist after Register-ScheduledTask" }
Write-Host 'OK: task OrgiastCustomerReplyWatch registered (08:05 through 22:05 every two hours)'
$registered | Select-Object TaskName, State
