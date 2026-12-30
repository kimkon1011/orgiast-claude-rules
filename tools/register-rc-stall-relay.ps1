$ErrorActionPreference = 'Stop'
$node = (Get-Command node.exe).Source
# PC number (000 only) is checked by register-rc-stall-relay.mjs before this script runs.
# Do not import claude-code-recover.mjs here: under node -e its entry guard runs the whole recovery.

. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
. (Join-Path $PSScriptRoot 'ensure-run-hidden.ps1')
$toolsDir = Resolve-RegisterToolsDir -Fallback $PSScriptRoot -RequiredLeaves @('rc-stall-relay.mjs')
$script = Join-Path $toolsDir 'rc-stall-relay.mjs'
$action = New-HiddenScheduledTaskAction -Execute $node -ChildArgument @($script,'--json') -WorkingDirectory $toolsDir
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5)
$settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 2) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName 'OrgiastRcStallRelay' -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
