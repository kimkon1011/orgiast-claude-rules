# REQUESTED-BY: 金さん 2026-12-31（毎月更新）
param(
  [string]$RepoDir,
  [switch]$SnapshotOnly,
  [switch]$WhatIf
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
if (-not $RepoDir) {
  $RepoDir = Resolve-RegisterRepoRoot -Fallback (Split-Path -Parent $PSScriptRoot) -RequiredPaths @('tools\internal-people-refresh.mjs')
}
$node = (Get-Command node.exe -ErrorAction Stop).Source
$script = Join-Path $RepoDir 'tools\internal-people-refresh.mjs'
$runner = Join-Path $env:USERPROFILE '.claude\tools\run-hidden.vbs'
$userId = "$env:USERDOMAIN\$env:USERNAME"

if (-not (Test-Path -LiteralPath $script)) { throw "スクリプトがありません: $script" }
if (-not (Test-Path -LiteralPath $runner)) { throw "非表示起動スクリプトがありません: $runner" }

# -SnapshotOnly は月次更新を担当しない PC 用。既存の月次タスクは変更しない。
$tasks = @(
  if (-not $SnapshotOnly) {
    @{ Name = 'OrgiastInternalPeopleRefresh'; Option = '--monthly'; Time = '07:20' }
  }
  @{ Name = 'OrgiastInternalPeopleSnapshot'; Option = '--snapshot-only'; Time = '08:20' }
)
foreach ($task in $tasks) {
  $arguments = "//nologo `"$runner`" `"$node`" `"$script`" $($task.Option)"
  Write-Output "タスク名: $($task.Name)"
  Write-Output "実行方式: Interactive"
  Write-Output "起動: wscript.exe / node $($task.Option)"
  Write-Output "間隔: 毎日 $($task.Time)"
  if ($WhatIf) { Write-Output 'WhatIf: 登録しません'; continue }

  $action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument $arguments -WorkingDirectory $RepoDir
  $trigger = New-ScheduledTaskTrigger -Daily -At $task.Time
  $principal = New-ScheduledTaskPrincipal -UserId $userId -LogonType Interactive
  $settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -MultipleInstances IgnoreNew
  Register-ScheduledTask -TaskName $task.Name -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
  Write-Output "登録完了: $($task.Name)"
}
