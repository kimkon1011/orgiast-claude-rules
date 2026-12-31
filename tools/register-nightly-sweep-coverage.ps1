# ASCII only for Windows PowerShell 5.1.
[CmdletBinding(SupportsShouldProcess = $true)]
param([switch]$DryRun)
$ErrorActionPreference = 'Stop'
$node = (Get-Command node -CommandType Application -ErrorAction Stop | Where-Object Extension -eq '.exe' | Select-Object -First 1).Source
if (-not $node) { throw 'node.exe not found' }
. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
. (Join-Path $PSScriptRoot 'ensure-run-hidden.ps1')
$repo = Resolve-RegisterRepoRoot -Fallback (Split-Path -Parent $PSScriptRoot) -RequiredPaths @('tools\nightly-sweep-coverage.mjs')
$script = Join-Path $repo 'tools\nightly-sweep-coverage.mjs'
if (-not (Test-Path -LiteralPath $script -PathType Leaf)) { throw "script not found: $script" }
& $node --check $script
if ($LASTEXITCODE -ne 0) { throw "syntax check failed: $script" }
$specs = @(
  @{ Suffix = 'Build'; At = '20:30'; Args = '--build' },
  @{ Suffix = 'Check'; At = '21:45'; Args = '--check' },
  @{ Suffix = 'Final'; At = '23:00'; Args = '--check --final' }
)
$logDir = Join-Path $env:USERPROFILE '.claude\logs'
foreach ($spec in $specs) {
  $taskName = 'OrgiastNightlySweepCoverage-' + $spec.Suffix
  $logFile = Join-Path $logDir ('nightly-sweep-coverage-' + $spec.Suffix.ToLowerInvariant() + '.log')
  if ($DryRun) { Write-Host "[DRY] $taskName daily $($spec.At) JST: $node $script $($spec.Args); log=$logFile"; continue }
  if (-not $PSCmdlet.ShouldProcess($taskName, "Register daily $($spec.At) JST; log=$logFile")) { continue }
  $quotedNode = $node.Replace("'", "''")
  $quotedScript = $script.Replace("'", "''")
  $quotedLogDir = $logDir.Replace("'", "''")
  $quotedLogFile = $logFile.Replace("'", "''")
  $command = @"
`$ErrorActionPreference = 'Continue'
New-Item -ItemType Directory -Force -Path '$quotedLogDir' | Out-Null
& '$quotedNode' '$quotedScript' $($spec.Args) >> '$quotedLogFile' 2>&1
`$result = `$LASTEXITCODE
Add-Content -LiteralPath '$quotedLogFile' -Value (('[{0}] exit={1}' -f (Get-Date -Format o), `$result))
exit `$result
"@
  $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($command))
  $action = New-HiddenScheduledTaskAction -Execute 'powershell.exe' -ChildArgument @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', $encoded) -WorkingDirectory $repo
  $trigger = New-ScheduledTaskTrigger -Daily -At $spec.At
  $trigger.StartBoundary = (Get-Date -Format 'yyyy-MM-dd') + 'T' + $spec.At + ':00+09:00'
  $settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
  $principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
  Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description 'Build and verify nightly case coverage (JST).' -Force | Out-Null
  $actual = Get-ScheduledTask -TaskName $taskName -ErrorAction Stop
  if ($actual.Actions[0].Arguments -ne $action.Arguments -or $actual.Triggers[0].StartBoundary -ne $trigger.StartBoundary) { throw "read-back failed: $taskName" }
  Write-Host "registered: $taskName daily $($spec.At) JST"
}
