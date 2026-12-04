param([string]$ToolsDir=$PSScriptRoot, [int]$Port=8787)
# 署名承認の受け口（tools/approval-signer-server.mjs serve）を常駐させる。管理者権限は不要。
# 既存の OrgiastFunnelProbe と同じ方式（ログオン時＋5分ごと、wscript の run-hidden.vbs 経由、MultipleInstances=IgnoreNew）。
# Tailscale への公開は別手順: tailscale serve --bg --set-path /approval-signer http://127.0.0.1:8787 （funnel は使わない）。
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
$ToolsDir = Resolve-RegisterToolsDir -Fallback $ToolsDir -RequiredLeaves @('approval-signer-server.mjs','is-entry.mjs')
$server = Join-Path $ToolsDir 'approval-signer-server.mjs'
$hidden = Join-Path $env:USERPROFILE '.claude\tools\run-hidden.vbs'
foreach ($required in @($server,$hidden)) { if (!(Test-Path -LiteralPath $required)) { throw "Missing dependency: $required" } }
$taskName = 'OrgiastApprovalSigner'
$node = Join-Path $env:ProgramFiles 'nodejs\node.exe'
$action = New-ScheduledTaskAction -Execute (Join-Path $env:WINDIR 'System32\wscript.exe') -Argument ('//nologo "{0}" "{1}" "{2}" serve --port {3}' -f $hidden,$node,$server,$Port) -WorkingDirectory $ToolsDir
$logon = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$periodic = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5)
$settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero)
$settings.RunOnlyIfIdle = $false
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger @($logon,$periodic) -Settings $settings -Principal $principal -Description 'Approval signer receiver (127.0.0.1 only; Tailscale serve /approval-signer)' -Force | Out-Null
Start-ScheduledTask -TaskName $taskName
$ok = $false
for ($i = 0; $i -lt 15 -and -not $ok; $i++) {
  Start-Sleep -Seconds 2
  try { $ok = (Invoke-WebRequest -Uri "http://127.0.0.1:$Port/approval-signer/register" -UseBasicParsing -TimeoutSec 5).StatusCode -eq 200 } catch { $ok = $false }
}
if (-not $ok) { throw "approval-signer did not answer 200 on 127.0.0.1:$Port" }
[pscustomobject]@{ TaskName=$taskName; Port=$Port; RegisterPage200=$ok } | ConvertTo-Json
