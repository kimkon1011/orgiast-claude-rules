param(
  [string]$RepoDir,
  [switch]$WhatIf
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
if (-not $RepoDir) {
  $RepoDir = Resolve-RegisterRepoRoot -Fallback (Split-Path -Parent $PSScriptRoot) -RequiredPaths @('tools\order-backlog-watch.mjs', 'config\order-backlog-watch.json')
}
$taskName = 'OrgiastOrderBacklogWatch000'
$node = (Get-Command node.exe -ErrorAction Stop).Source
$script = Join-Path $RepoDir 'tools\order-backlog-watch.mjs'
$runner = Join-Path $env:USERPROFILE '.claude\tools\run-hidden.vbs'
$userId = "$env:USERDOMAIN\$env:USERNAME"
$arguments = "//nologo `"$runner`" `"$node`" `"$script`""

if (-not (Test-Path -LiteralPath $script)) { throw "監視スクリプトがありません: $script" }
if (-not (Test-Path -LiteralPath $runner)) { throw "非表示起動スクリプトがありません: $runner" }

Write-Output "タスク名: $taskName"
Write-Output "実行ユーザー: $userId (Interactive)"
Write-Output "起動: wscript.exe $arguments"
Write-Output '間隔: 15分'
if ($WhatIf) { Write-Output 'WhatIf: 登録しません'; return }

$action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument $arguments -WorkingDirectory $RepoDir
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 15)
$principal = New-ScheduledTaskPrincipal -UserId $userId -LogonType Interactive
$settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Write-Output "登録完了: $taskName"
