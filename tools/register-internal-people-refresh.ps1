# REQUESTED-BY: 金さん 2026-12-31（毎月更新）
param(
  [string]$RepoDir,
  [switch]$WhatIf
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
if (-not $RepoDir) {
  $RepoDir = Resolve-RegisterRepoRoot -Fallback (Split-Path -Parent $PSScriptRoot) -RequiredPaths @('tools\internal-people-refresh.mjs')
}
$taskName = 'OrgiastInternalPeopleRefresh'
$node = (Get-Command node.exe -ErrorAction Stop).Source
$script = Join-Path $RepoDir 'tools\internal-people-refresh.mjs'
$runner = Join-Path $env:USERPROFILE '.claude\tools\run-hidden.vbs'
$userId = "$env:USERDOMAIN\$env:USERNAME"
$arguments = "//nologo `"$runner`" `"$node`" `"$script`" --monthly"

if (-not (Test-Path -LiteralPath $script)) { throw "スクリプトがありません: $script" }
if (-not (Test-Path -LiteralPath $runner)) { throw "非表示起動スクリプトがありません: $runner" }

Write-Output "タスク名: $taskName"
Write-Output "実行方式: Interactive"
Write-Output "起動: wscript.exe / node --monthly"
Write-Output "間隔: 毎日 07:20（6日以降、当月の成功まで再試行）"
if ($WhatIf) { Write-Output 'WhatIf: 登録しません'; return }

$action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument $arguments -WorkingDirectory $RepoDir
# 毎日 07:20 に起動。スクリプト内で --monthly により今月まだ成功していなければ実行する
$trigger = New-ScheduledTaskTrigger -Daily -At '07:20'
$principal = New-ScheduledTaskPrincipal -UserId $userId -LogonType Interactive
$settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Write-Output "登録完了: $taskName"
