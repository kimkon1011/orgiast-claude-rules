param(
  [string]$RepoDir,
  [Parameter(Mandatory = $true)]
  [ValidateSet('011', '018')]
  [string]$Pc,
  [switch]$WhatIf
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
if (-not $RepoDir) {
  $RepoDir = Resolve-RegisterRepoRoot -Fallback (Split-Path -Parent $PSScriptRoot) -RequiredPaths @('tools\order-format-guard.mjs', 'config\order-format-guard.json')
}
$taskName = 'OrgiastOrderFormatGuard'
$node = (Get-Command node.exe -ErrorAction Stop).Source
$script = Join-Path $RepoDir 'tools\order-format-guard.mjs'
$runner = Join-Path $env:USERPROFILE '.claude\tools\run-hidden.vbs'
$userId = "$env:USERDOMAIN\$env:USERNAME"
foreach ($file in @($script, $runner, (Join-Path $RepoDir 'config\order-format-guard.json'))) {
  if (-not (Test-Path -LiteralPath $file)) { throw "ファイルがありません: $file" }
}
$arguments = "//nologo `"$runner`" `"$node`" `"$script`" --pc `"$Pc`""
Write-Output "タスク名: $taskName / PC: $Pc / 間隔: 5分"
Write-Output "起動: wscript.exe $arguments"
if ($WhatIf) { Write-Output 'WhatIf: 登録しません'; return }

$action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument $arguments -WorkingDirectory $RepoDir
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5)
$principal = New-ScheduledTaskPrincipal -UserId $userId -LogonType Interactive
$settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Write-Output "登録完了: $taskName"
