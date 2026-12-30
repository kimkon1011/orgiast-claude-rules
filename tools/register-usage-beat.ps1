param([switch]$Ensure)
$ErrorActionPreference = 'Stop'

. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
$repo = Resolve-RegisterRepoRoot -Fallback (Split-Path -Parent $PSScriptRoot) -RequiredPaths @('tools\usage-beat.mjs', 'tools\lib\usage-beat-core.mjs')
$node = (Get-Command node -CommandType Application -ErrorAction Stop | Where-Object Extension -eq '.exe' | Select-Object -First 1).Source
if (-not $node) { throw 'node.exe not found' }
$script = Join-Path $repo 'tools\usage-beat.mjs'
& $node --check $script
if ($LASTEXITCODE -ne 0) { throw "node --check failed: $script" }

# Resolve PC label (hostname first 3 digits or fleet label)
$hostname = $env:COMPUTERNAME
$pc = if ($hostname -match '^(\d{3})') { $Matches[1] } else { '011' }

$taskName = "OrgiastUsageBeat$pc"
$existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($existing -and -not $Ensure) {
  Write-Output "already-registered: $taskName"
  exit 0
}
if ($existing -and $Ensure) {
  # Verify and re-register if needed
  $ok = $true
  if ($existing.State -ne 'Ready' -and $existing.State -ne 'Running') { $ok = $false }
  if (@($existing.Actions).Count -ne 1) { $ok = $false }
  $existingAction = @($existing.Actions)[0]
  if ([IO.Path]::GetFileName([string]$existingAction.Execute) -ine 'wscript.exe') { $ok = $false }
  $actionArg = [string]$existingAction.Arguments
  if (-not ($actionArg -match [regex]::Escape("$script"))) { $ok = $false }
  # Check triggers exist with ~10 min interval
  $found = $false
  foreach ($trigger in $existing.Triggers) {
    if ($trigger.Repetition.Interval -eq 'PT10M') { $found = $true; break }
  }
  if (-not $found) { $ok = $false }
  if ($ok) {
    Write-Output "already-registered: $taskName"
    exit 0
  }
}

. (Join-Path $PSScriptRoot 'ensure-run-hidden.ps1')

$act = New-HiddenScheduledTaskAction -Execute $node -ChildArgument @($script, '--once') -WorkingDirectory $repo
$nextTen = (Get-Date).Date.AddMinutes([Math]::Ceiling((Get-Date).TimeOfDay.TotalMinutes / 10) * 10)
if ($nextTen -le (Get-Date)) { $nextTen = $nextTen.AddMinutes(10) }
$trg = New-ScheduledTaskTrigger -Once -At $nextTen -RepetitionInterval (New-TimeSpan -Minutes 10)
$settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
Register-ScheduledTask -TaskName $taskName -Action $act -Trigger $trg -Settings $settings -Force | Out-Null

# Verify
$task = Get-ScheduledTask -TaskName $taskName
$actualActions = @($task.Actions)
if ($actualActions.Count -ne 1 -or $actualActions[0].Execute -ne $act.Execute -or $actualActions[0].Arguments -notmatch [regex]::Escape($script)) { throw "usage-beat action verification failed: $taskName" }
$verified = $false
foreach ($trigger in $task.Triggers) {
  if ($trigger.Repetition.Interval -eq 'PT10M') { $verified = $true; break }
}
if (-not $verified) { throw "usage-beat trigger interval verification failed: $taskName" }
if ($task.Settings.MultipleInstances -ne 'IgnoreNew') { throw "usage-beat settings verification failed: $taskName" }
Write-Output "registered: $taskName"
