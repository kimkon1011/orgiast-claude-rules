<#
register-auth-precheck.ps1
OrgiastAuthPrecheck を登録する。Claude は使わない。既存の OrgiastLoginHealth は消さない。
実行時刻: 02:20 / 05:20 / 08:20 / 11:20 / 14:20 / 17:20 / 20:20 / 23:20（Asia/Tokyo）
※ 9時・15時・21時の見回りの前に必ず動く。
#>
param([switch]$Unregister)
$ErrorActionPreference = 'Stop'
$taskName = 'OrgiastAuthPrecheck'
if ($Unregister) {
  $existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  if ($existing) { Unregister-ScheduledTask -TaskName $taskName -Confirm:$false; Write-Output "OK: unregistered $taskName" }
  else { Write-Output "OK: $taskName was not registered" }
  exit 0
}

$tools = Join-Path $env:USERPROFILE 'gb-tools'
if (-not (Test-Path -LiteralPath $tools)) { New-Item -ItemType Directory -Path $tools -Force | Out-Null }
$script = Join-Path $tools 'auth-precheck.ps1'
if (-not (Test-Path -LiteralPath $script)) { throw "missing $script" }
$script = (Resolve-Path -LiteralPath $script).Path

$ps = (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe')
if (-not (Test-Path -LiteralPath $ps)) { $ps = (Get-Command powershell.exe).Source }

$hiddenVbs = Join-Path $env:USERPROFILE '.claude\tools\run-hidden.vbs'
$arg = '-NoProfile -ExecutionPolicy Bypass -File "{0}"' -f $script
if (Test-Path -LiteralPath $hiddenVbs) {
  $exe = (Join-Path $env:SystemRoot 'System32\wscript.exe')
  $argument = '//nologo "{0}" "{1}" {2}' -f $hiddenVbs, $ps, $arg
  $action = New-ScheduledTaskAction -Execute $exe -Argument $argument -WorkingDirectory $tools
} else {
  $action = New-ScheduledTaskAction -Execute $ps -Argument $arg -WorkingDirectory $tools
}

# 8 times a day, starting at 02:20, every 3 hours
$start = [datetime]::Today.AddHours(2).AddMinutes(20)
$trigger = New-ScheduledTaskTrigger -Once -At $start -RepetitionInterval (New-TimeSpan -Hours 3) -RepetitionDuration (New-TimeSpan -Days 3650)
$settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 20) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
$desc = 'ログイン切れをClaudeなしで事前点検し、切れていれば自動再ログイン。結果はgb-reportsへ。グロボの使用量は使わない。OrgiastLoginHealthは残す。'
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description $desc -Force | Out-Null
$info = Get-ScheduledTask -TaskName $taskName | Get-ScheduledTaskInfo
Write-Output ("OK: registered $taskName next=" + $info.NextRunTime)
