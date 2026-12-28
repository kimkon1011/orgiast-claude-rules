$ErrorActionPreference = 'Stop'
$node = (Get-Command node.exe).Source
$recover = (Get-Item -LiteralPath (Join-Path $PSScriptRoot 'claude-code-recover.mjs')).FullName
$pc = & $node --input-type=module -e "import {pathToFileURL} from 'node:url';console.log((await import(pathToFileURL(process.argv[1]))).pcNumber())" $recover
if ($LASTEXITCODE -ne 0) { throw 'PC lookup failed' }
if ($pc -ne '000') { exit 0 }

. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
. (Join-Path $PSScriptRoot 'ensure-run-hidden.ps1')
$toolsDir = Resolve-RegisterToolsDir -Fallback $PSScriptRoot -RequiredLeaves @('rc-stall-relay.mjs')
$script = Join-Path $toolsDir 'rc-stall-relay.mjs'
$action = New-HiddenScheduledTaskAction -Execute $node -ChildArgument @($script,'--json') -WorkingDirectory $toolsDir
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5)
$settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 2) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName 'OrgiastRcStallRelay' -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
