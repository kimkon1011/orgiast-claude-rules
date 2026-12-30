param(
  [string]$Repo,
  [string]$GbReports = $(if ($env:GB_REPORTS_DIR) { $env:GB_REPORTS_DIR } else { "$env:USERPROFILE\gb-reports" }),
  [string]$SharedDir,
  [switch]$HostUnowned,
  [switch]$WhatIf
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
if (-not $Repo) {
  $Repo = Resolve-RegisterRepoRoot -Fallback (Split-Path -Parent $PSScriptRoot) -RequiredPaths @('tools\no-ask-watch.mjs', 'tools\status-ask-count.mjs')
}
$hostName = [System.Net.Dns]::GetHostName()
$pc = if ($env:ORGIAST_PC) { $env:ORGIAST_PC } elseif ($hostName -match '^\d{3}') { $Matches[0] } else { $hostName }
$node = (Get-Command node).Source
$watchScript = Join-Path $Repo 'tools\no-ask-watch.mjs'
$countScript = Join-Path $Repo 'tools\status-ask-count.mjs'
if (-not $SharedDir) {
  $shortcutRoot = 'G:\.shortcut-targets-by-id'
  $SharedDir = Get-ChildItem -LiteralPath $shortcutRoot -Directory -ErrorAction SilentlyContinue |
    ForEach-Object { Join-Path $_.FullName 'gb-reports' } |
    Where-Object { Test-Path -LiteralPath $_ -PathType Container } |
    Select-Object -First 1
  if (-not $SharedDir) { $SharedDir = $GbReports }
}
$metrics = Join-Path $SharedDir "status-ask-metrics-$pc.jsonl"
$hostUnownedArg = if ($HostUnowned) { ' --host-unowned' } else { '' }

$watchAction = New-ScheduledTaskAction -Execute $node -Argument "`"$watchScript`" tick --kim-inbox --gb-reports `"$GbReports`" --shared `"$SharedDir`"$hostUnownedArg" -WorkingDirectory $Repo
$watchTrigger = New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Minutes 15)
$countAction = New-ScheduledTaskAction -Execute $node -Argument "`"$countScript`" --since 24h --json --append-metrics `"$metrics`"" -WorkingDirectory $Repo
$countTrigger = New-ScheduledTaskTrigger -Daily -At '07:50'
$settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 1) -Hidden

if ($WhatIf) {
  [pscustomobject]@{ Name = 'OrgiastNoAskWatch'; Execute = $node; Arguments = $watchAction.Arguments; Trigger = '15分ごと'; HiddenWindow = $true }
  [pscustomobject]@{ Name = 'OrgiastStatusAskCount'; Execute = $node; Arguments = $countAction.Arguments; Trigger = '毎日 07:50'; HiddenWindow = $true }
  return
}

Register-ScheduledTask -TaskName 'OrgiastNoAskWatch' -Action $watchAction -Trigger $watchTrigger -Settings $settings -Description '未完作業を15分ごとに先回り報告する' -Force | Out-Null
Register-ScheduledTask -TaskName 'OrgiastStatusAskCount' -Action $countAction -Trigger $countTrigger -Settings $settings -Description '進捗を聞かれた回数を毎日測定する' -Force | Out-Null
