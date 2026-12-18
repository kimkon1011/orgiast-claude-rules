# install-usage-board-task.ps1 — OrgiastUsageBoard000 を30分おきに登録
param(
  [switch]$DryRun,
  [switch]$Remove
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false

. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
$repo = Resolve-RegisterRepoRoot -Fallback (Split-Path -Parent $PSScriptRoot) -RequiredPaths @('tools\usage-board.mjs')
$script = Join-Path $repo 'tools\usage-board.mjs'
$node = (Get-Command node -CommandType Application -ErrorAction Stop | Where-Object Extension -eq '.exe' | Select-Object -First 1).Source
if (-not $node) { throw 'node.exe not found' }
& $node --check $script
if ($LASTEXITCODE -ne 0) { throw 'node --check failed' }

$taskName = 'OrgiastUsageBoard000'

if ($Remove) {
  $existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  if ($existing) {
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    Write-Host "OK: $taskName unregistered"
  } else {
    Write-Host "OK: $taskName was not registered"
  }
  exit 0
}

# run-hidden.vbs による隠し起動（wscript 経由）
$runHidden = Join-Path ([Environment]::GetFolderPath('UserProfile')) '.claude\tools\run-hidden.vbs'
$wscript = Join-Path $env:WINDIR 'System32\wscript.exe'
$arguments = @('//nologo', "`"$runHidden`"", "`"$node`"", "`"$script`"") -join ' '

$action = New-ScheduledTaskAction -Execute $wscript -Argument $arguments -WorkingDirectory $repo
# 30分おき（初回実行は登録直後を避けて xx:05 から）
$trigger = New-ScheduledTaskTrigger -Daily -At '00:05'
$repetition = (New-ScheduledTaskTrigger -Once -At '00:05' -RepetitionInterval (New-TimeSpan -Minutes 30) -RepetitionDuration ([TimeSpan]::MaxValue)).Repetition
$trigger.Repetition = $repetition
$settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 5)

if ($DryRun) {
  Write-Host "what-if: $taskName every PT30M -> node $script"
  return
}

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Description '全PCの使用率収集 (usage-board.mjs) を30分おきに実行' -Force | Out-Null

$task = Get-ScheduledTask -TaskName $taskName -ErrorAction Stop
if (-not $task.Actions.Arguments.Contains($script)) { throw 'read-back failed: script path mismatch' }
if ($task.Triggers[0].Repetition.Interval -ne 'PT30M') { throw 'read-back failed: interval mismatch' }
Write-Host "OK: $taskName state=$($task.State) interval=PT30M"