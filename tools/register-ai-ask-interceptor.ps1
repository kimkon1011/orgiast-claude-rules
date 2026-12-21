param(
  [string]$Repo,
  [string]$GbReports,
  [ValidateRange(1, 1440)][int]$IntervalMinutes = 1,
  [ValidateSet('shadow', 'enforce')][string]$Mode = 'enforce',
  [switch]$WhatIf
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
$taskName = 'OrgiastAiAskInterceptor'
$repoPath = if ($Repo) { [IO.Path]::GetFullPath($Repo) } else { Resolve-RegisterRepoRoot -Fallback (Split-Path -Parent $PSScriptRoot) -RequiredPaths @('tools\ai-ask-interceptor.mjs', 'tools\run-hidden.vbs') }
$sharedReports = 'G:\.shortcut-targets-by-id\1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi\gb-reports'
if (-not $GbReports) {
  $GbReports = if (Test-Path -LiteralPath $sharedReports -PathType Container) {
    $sharedReports
  } else {
    Join-Path $env:USERPROFILE 'gb-reports'
  }
}
$reportsPath = [IO.Path]::GetFullPath($GbReports)
$runner = Join-Path $repoPath 'tools\run-hidden.vbs'
$audit = Join-Path $repoPath 'tools\ai-ask-interceptor.mjs'
if (-not (Test-Path -LiteralPath $runner -PathType Leaf)) { throw "run-hidden.vbs not found: $runner" }
if (-not (Test-Path -LiteralPath $audit -PathType Leaf)) { throw "ai-ask-interceptor.mjs not found: $audit" }
$node = (Get-Command node -ErrorAction Stop).Source
$wscript = Join-Path $env:WINDIR 'System32\wscript.exe'
$quoted = @($runner, $node, $audit, 'run', '--mode', $Mode, '--reports', $reportsPath) |
  ForEach-Object { '"' + ($_ -replace '"', '""') + '"' }
$arguments = '//nologo ' + ($quoted -join ' ')
$userId = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$startAt = [DateTime]::Now.AddMinutes(1)

Write-Host "TaskName: $taskName"
Write-Host "User: $userId (Interactive)"
Write-Host "Start: $startAt; repeat every $IntervalMinutes minutes"
Write-Host "Execute: $wscript"
Write-Host "Arguments: $arguments"
Write-Host 'StartWhenAvailable: True; ExecutionTimeLimit: 00:10:00'
if ($WhatIf) { return }

$action = New-ScheduledTaskAction -Execute $wscript -Argument $arguments -WorkingDirectory $repoPath
$trigger = New-ScheduledTaskTrigger -Once -At $startAt -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes)
$principal = New-ScheduledTaskPrincipal -UserId $userId -LogonType Interactive
$settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Get-ScheduledTask -TaskName $taskName | Select-Object TaskName, State
