# Register the OTP relay once per minute through the hidden-task launcher.
param([switch]$WhatIf)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'ensure-run-hidden.ps1')
. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
$repo = Resolve-RegisterRepoRoot -Fallback (Split-Path -Parent $PSScriptRoot) -RequiredPaths @('tools\otp-relay.mjs')
$script = Join-Path $repo 'tools\otp-relay.mjs'
$node = (Get-Command node -CommandType Application -ErrorAction Stop | Where-Object Extension -eq '.exe' | Select-Object -First 1).Source
if (-not $node) { throw 'node.exe not found' }
& $node --check $script
if ($LASTEXITCODE -ne 0) { throw 'node --check failed' }
$name = 'OrgiastOtpRelay'
$action = New-HiddenScheduledTaskAction -Execute $node -ChildArgument @($script, 'tick') -WorkingDirectory $repo
$trigger = New-ScheduledTaskTrigger -Once -At '00:00' -RepetitionInterval (New-TimeSpan -Minutes 1)
$settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Seconds 50)
if ($WhatIf) {
  Write-Host "what-if: $name every PT1M -> node $script tick (hidden)"
  return
}
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Description 'Relay requested OTPs from DWD Gmail to the requesting AI.' -Force | Out-Null
$task = Get-ScheduledTask -TaskName $name -ErrorAction Stop
if (-not $task.Actions.Arguments.Contains($script) -or $task.Triggers[0].Repetition.Interval -ne 'PT1M') { throw 'read-back failed' }
Write-Host "OK: $name state=$($task.State) interval=PT1M"
