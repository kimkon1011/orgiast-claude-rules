param(
  [string]$Repo,
  [ValidateRange(1, 1440)][int]$IntervalMinutes = 360,
  [switch]$WhatIf
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
$taskName = 'OrgiastRecurringDeliveryWatch'
$repoPath = if ($Repo) { [IO.Path]::GetFullPath($Repo) } else { Resolve-RegisterRepoRoot -Fallback (Split-Path -Parent $PSScriptRoot) -RequiredPaths @('tools\recurring-delivery-watch.mjs', 'tools\run-hidden.vbs') }
$runner = Join-Path $repoPath 'tools\run-hidden.vbs'
$tool = Join-Path $repoPath 'tools\recurring-delivery-watch.mjs'
if (-not (Test-Path -LiteralPath $runner -PathType Leaf)) { throw "run-hidden.vbs not found: $runner" }
if (-not (Test-Path -LiteralPath $tool -PathType Leaf)) { throw "recurring-delivery-watch.mjs not found: $tool" }
$node = (Get-Command node -ErrorAction Stop).Source
$wscript = Join-Path $env:WINDIR 'System32\wscript.exe'
$quoted = @($runner, $node, $tool) | ForEach-Object { '"' + ($_ -replace '"', '""') + '"' }
$arguments = '//nologo ' + ($quoted -join ' ')
$userId = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$startAt = [DateTime]::Now.AddMinutes(1)
Write-Host "TaskName: $taskName"
Write-Host "Start: $startAt; repeat every $IntervalMinutes minutes"
Write-Host "Arguments: $arguments"
if ($WhatIf) { return }
$action = New-ScheduledTaskAction -Execute $wscript -Argument $arguments -WorkingDirectory $repoPath
$trigger = New-ScheduledTaskTrigger -Once -At $startAt -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes)
$principal = New-ScheduledTaskPrincipal -UserId $userId -LogonType Interactive
$settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Get-ScheduledTask -TaskName $taskName | Select-Object TaskName, State
