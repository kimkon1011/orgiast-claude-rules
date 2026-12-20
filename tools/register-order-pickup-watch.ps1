param(
  [string]$RepoDir,
  [ValidateSet('Watch', 'Ack')]
  [string]$Mode = 'Watch',
  [string]$Pc,
  [switch]$WhatIf
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
if (-not $RepoDir) {
  $RepoDir = Resolve-RegisterRepoRoot -Fallback (Split-Path -Parent $PSScriptRoot) -RequiredPaths @('tools\order-pickup-watch.mjs', 'tools\order-pickup-ack.mjs')
}
$taskName = if ($Mode -eq 'Ack') { 'OrgiastOrderPickupAck' } else { 'OrgiastOrderPickupWatch' }
$node = (Get-Command node.exe -ErrorAction Stop).Source
$script = Join-Path $RepoDir $(if ($Mode -eq 'Ack') { 'tools\order-pickup-ack.mjs' } else { 'tools\order-pickup-watch.mjs' })
$runner = Join-Path $env:USERPROFILE '.claude\tools\run-hidden.vbs'
$userId = "$env:USERDOMAIN\$env:USERNAME"
if ($Mode -eq 'Ack' -and [string]::IsNullOrWhiteSpace($Pc)) { throw '-Mode Ack では -Pc が必須です' }
$arguments = if ($Mode -eq 'Ack') {
  "//nologo `"$runner`" `"$node`" `"$script`" `"--pc`" `"$Pc`" `"--act`""
} else {
  "//nologo `"$runner`" `"$node`" `"$script`" `"--act`""
}

if ($Mode -eq 'Watch') {
  $audit = Join-Path $RepoDir 'tools\ledger-claim-audit.mjs'
  if (-not (Test-Path -LiteralPath $audit)) { throw "監査スクリプトがありません: $audit" }
  $auditArguments = "//nologo `"$runner`" `"$node`" `"$audit`" --hub-only --act --json"
  Write-Output "後続の監査: wscript.exe $auditArguments"
}
if (-not (Test-Path -LiteralPath $script)) { throw "監視スクリプトがありません: $script" }
if (-not (Test-Path -LiteralPath $runner)) { throw "非表示起動スクリプトがありません: $runner" }

Write-Output "タスク名: $taskName"
Write-Output "実行ユーザー: $userId (Interactive)"
Write-Output "起動: wscript.exe $arguments"
Write-Output '間隔: 15分'
if ($WhatIf) { Write-Output 'WhatIf: 登録しません'; return }

$action = @(
  New-ScheduledTaskAction -Execute 'wscript.exe' -Argument $arguments -WorkingDirectory $RepoDir
  if ($Mode -eq 'Watch') {
    New-ScheduledTaskAction -Execute 'wscript.exe' -Argument $auditArguments -WorkingDirectory $RepoDir
  }
)
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 15)
$principal = New-ScheduledTaskPrincipal -UserId $userId -LogonType Interactive
$settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Write-Output "登録完了: $taskName"
