param([switch]$ValidateOnly)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'ensure-run-hidden.ps1')
. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
$repo = Resolve-RegisterRepoRoot -Fallback (Split-Path -Parent $PSScriptRoot) -RequiredPaths @('tools\grobo-watch.mjs')
$script = Join-Path $repo 'tools\grobo-watch.mjs'
$node = (Get-Command node -CommandType Application -ErrorAction Stop | Where-Object Extension -eq '.exe' | Select-Object -First 1).Source
if (-not $node) { throw 'node.exe not found' }
if ($ValidateOnly) {
  & $node --check $script
  if ($LASTEXITCODE -ne 0) { throw 'syntax check failed' }
  return
}
$action = New-HiddenScheduledTaskAction -Execute $node -ChildArgument @($script, '--scheduled') -WorkingDirectory $repo
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5)
$settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 4)
Register-ScheduledTask -TaskName 'OrgiastGroboWatch' -Action $action -Trigger $trigger -Settings $settings -Description 'REQUESTED-BY 金功勇 2026-12-23 「グロボが9台で切れている場合もすぐにキャッチして日常的に復旧できるようにして。Claude codeを復旧しようとおもったらグロボが切れていたという事態にならないように。」「これはふわにやらせることができるかな。フワのほうが圧倒的に安く使用量が多いので、ふわにできることはふわにやらせて、グロボにしかできないことをグロボにさせるようにして。」' -Force | Out-Null
$task = Get-ScheduledTask -TaskName 'OrgiastGroboWatch' -ErrorAction Stop
if (!$task.Actions.Arguments.Contains($script) -or $task.Triggers[0].Repetition.Interval -ne 'PT5M' -or $task.Settings.MultipleInstances -ne 'IgnoreNew') { throw 'read-back failed: OrgiastGroboWatch' }
