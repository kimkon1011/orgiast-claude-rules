param(
  [string]$Repo,
  [string]$LedgerDir,
  [ValidateRange(1, 1440)][int]$IntervalMinutes = 15,
  [switch]$WhatIf
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
$taskName = 'OrgiastAccountLedgerSweep'
$repoPath = if ($Repo) { [IO.Path]::GetFullPath($Repo) } else { Resolve-RegisterRepoRoot -Fallback (Split-Path -Parent $PSScriptRoot) -RequiredPaths @('tools\ai-account-ledger.mjs', 'tools\run-hidden.vbs') }
$runner = Join-Path $repoPath 'tools\run-hidden.vbs'
$script = Join-Path $repoPath 'tools\ai-account-ledger.mjs'
if (-not (Test-Path -LiteralPath $runner -PathType Leaf)) { throw "run-hidden.vbs not found: $runner" }
if (-not (Test-Path -LiteralPath $script -PathType Leaf)) { throw "ai-account-ledger.mjs not found: $script" }
$node = (Get-Command node -ErrorAction Stop).Source
$wscript = Join-Path $env:WINDIR 'System32\wscript.exe'
$arguments = @($runner, $node, $script, 'sweep')
if ($LedgerDir) { $arguments += '--dir'; $arguments += $LedgerDir }
$quoted = $arguments | ForEach-Object { '"' + ($_ -replace '"', '""') + '"' }
$argumentsLine = '//nologo ' + ($quoted -join ' ')
$userId = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$startAt = [DateTime]::Now.AddMinutes(1)

Write-Host "TaskName: $taskName"
Write-Host "User: $userId (Interactive)"
Write-Host "Start: $startAt; repeat every $IntervalMinutes minutes"
Write-Host "Execute: $wscript"
Write-Host "Arguments: $argumentsLine"
Write-Host 'StartWhenAvailable: True; ExecutionTimeLimit: 00:05:00'
if ($WhatIf) { return }

$action = New-ScheduledTaskAction -Execute $wscript -Argument $argumentsLine -WorkingDirectory $repoPath
$trigger = New-ScheduledTaskTrigger -Once -At $startAt -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes)
$principal = New-ScheduledTaskPrincipal -UserId $userId -LogonType Interactive
$settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Get-ScheduledTask -TaskName $taskName | Select-Object TaskName, State