$ErrorActionPreference = 'Stop'
$taskName = 'OrgiastUnregisteredRequests'
$node = (Get-Command node.exe -ErrorAction Stop).Source
& $node (Join-Path $PSScriptRoot 'register-unregistered-requests.mjs') --is-controller
if ($LASTEXITCODE -eq 2) { exit 0 }
if ($LASTEXITCODE -ne 0) { throw 'fleet label check failed' }
. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
$toolsDir = Resolve-RegisterToolsDir -Fallback $PSScriptRoot -RequiredLeaves @('unregistered-requests.mjs')
$repo = Split-Path -Parent $toolsDir
$script = Join-Path $toolsDir 'unregistered-requests.mjs'
if (-not (Test-Path -LiteralPath $script -PathType Leaf)) { throw 'unregistered-requests.mjs not found' }
. (Join-Path $PSScriptRoot 'ensure-run-hidden.ps1')
$action = New-HiddenScheduledTaskAction -Execute $node -ChildArgument @($script, '--hours', '48') -WorkingDirectory $repo
$trigger = New-ScheduledTaskTrigger -Daily -At '00:20'
$repeat = New-ScheduledTaskTrigger -Once -At '00:20' -RepetitionInterval (New-TimeSpan -Hours 4) -RepetitionDuration (New-TimeSpan -Hours 24)
$trigger.Repetition = $repeat.Repetition
$settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description 'kim-PC: check unregistered requests every 4 hours' -Force | Out-Null
Get-ScheduledTask -TaskName $taskName -ErrorAction Stop | Out-Null
