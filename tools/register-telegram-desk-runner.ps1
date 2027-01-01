param([switch]$Ensure)
$ErrorActionPreference = 'Stop'

. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
$repo = Resolve-RegisterRepoRoot -Fallback (Split-Path -Parent $PSScriptRoot) -RequiredPaths @(
  'tools\telegram-desk-runner-start.mjs', 'tools\lib\pc-number.mjs', 'tools\lib\fleet-label.mjs',
  'tools\env-kv.mjs', 'config\telegram-desk-runner.json'
)
$node = (Get-Command node -CommandType Application | Where-Object Extension -eq '.exe' | Select-Object -First 1).Source
if (-not $node) { throw 'node.exe not found' }
$script = Join-Path $repo 'tools\telegram-desk-runner-start.mjs'
$target = & $node $script --target
if ($LASTEXITCODE -ne 0) { throw 'PC lookup failed' }
if ($target -eq 'unknown') { Write-Output 'excluded: unknown'; exit 0 }
if ($target -notmatch '^(included|excluded):([0-9]{3})$') { throw 'Invalid PC label' }
$pc = $Matches[2]
$taskName = "OrgiastTelegramDeskRunner$pc"
$existing = Get-ScheduledTask -TaskPath '\' -TaskName $taskName -ErrorAction SilentlyContinue
if ($pc -eq '000' -or $target -like 'excluded:*') {
  if ($existing -and $existing.Settings.Enabled) {
    Disable-ScheduledTask -InputObject $existing | Out-Null
    if ((Get-ScheduledTask -TaskPath '\' -TaskName $taskName).Settings.Enabled) { throw 'Disable failed' }
  }
  Write-Output "excluded: $taskName"
  exit 0
}

. (Join-Path $PSScriptRoot 'ensure-run-hidden.ps1')
$act = New-HiddenScheduledTaskAction -Execute $node -ChildArgument @($script) -WorkingDirectory $repo
$description = 'REQUESTED-BY: kim 2026-12-22 Telegram窓口 段階1（担当PCで実行）'

function Test-RunnerTask($task) {
  if (-not $task -or $task.Description -ne $description) { return $false }
  if (@($task.Actions).Count -ne 1 -or @($task.Triggers).Count -ne 1) { return $false }
  $action = @($task.Actions)[0]
  $trigger = @($task.Triggers)[0]
  $settings = $task.Settings
  return ($action.Execute -eq $act.Execute -and $action.Arguments -eq $act.Arguments -and
    $action.WorkingDirectory -eq $repo -and $trigger.Enabled -and
    $trigger.CimClass.CimClassName -eq 'MSFT_TaskTimeTrigger' -and
    $trigger.Repetition.Interval -eq 'PT5M' -and -not $trigger.Repetition.Duration -and
    -not $trigger.EndBoundary -and $settings.Enabled -and $settings.StartWhenAvailable -and
    $settings.MultipleInstances -eq 'IgnoreNew' -and $settings.ExecutionTimeLimit -eq 'PT0S' -and
    -not $settings.DisallowStartIfOnBatteries -and -not $settings.StopIfGoingOnBatteries)
}

if ($existing -and (-not $Ensure -or (Test-RunnerTask $existing))) {
  Write-Output "already-registered: $taskName"
  exit 0
}
$trg = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(5) -RepetitionInterval (New-TimeSpan -Minutes 5)
$settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask -TaskPath '\' -TaskName $taskName -Description $description -Action $act -Trigger $trg -Settings $settings -Force | Out-Null
$actual = Get-ScheduledTask -TaskPath '\' -TaskName $taskName
if (-not (Test-RunnerTask $actual)) { throw "Task verification failed: $taskName" }
Write-Output "registered: $taskName"
