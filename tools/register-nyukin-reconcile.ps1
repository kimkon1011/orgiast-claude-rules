# REQUESTED-BY: 金さん 2026-12-24（指示ID 20261224-1320-018-booth-profit-freee-nyukin-to000）
# 金さんの承認後に登録。毎日 08:00 に入金突合を実行。
param([switch]$Remove)
$ErrorActionPreference = 'Stop'
$name = 'OrgiastNyukinReconcile'
if ($Remove) { Unregister-ScheduledTask -TaskName $name -Confirm:$false; exit }
. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
$toolsDir = Resolve-RegisterToolsDir -Fallback $PSScriptRoot -RequiredLeaves @('nyukin-reconcile.mjs', 'kim-inbox.mjs', 'is-entry.mjs', 'freee-query.mjs', 'lib/inquiry-sheet.mjs', 'lib/freee-auth.mjs')
$script = Join-Path $toolsDir 'nyukin-reconcile.mjs'
$node = (Get-Command node.exe -ErrorAction Stop).Source
$hidden = Join-Path $env:USERPROFILE '.claude\tools\run-hidden.vbs'
if (!(Test-Path $script) -or !(Test-Path $hidden)) { throw 'Reconcile script or run-hidden.vbs missing' }
$arguments = '"{0}" "{1}" "{2}"' -f $hidden,$node,$script
$action = New-ScheduledTaskAction -Execute (Join-Path $env:WINDIR 'System32\wscript.exe') -Argument $arguments -WorkingDirectory (Split-Path $toolsDir)
$trigger = New-ScheduledTaskTrigger -Daily -At 08:00
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -Priority 4 -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description '案件一覧と freee の入金突合（毎日 08:00）' -Force | Out-Null
Get-ScheduledTask -TaskName $name | Select-Object TaskName,State,Actions,Triggers | Format-List
