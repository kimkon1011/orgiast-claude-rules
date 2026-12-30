param([switch]$DryRun, [switch]$Ensure, [switch]$Remove)
$ErrorActionPreference = 'Stop'
$specs = @([pscustomobject]@{ TaskName = 'OrgiastKnowhowDistill'; ScriptName = 'knowhow-distill.mjs'; ScriptArgs = @() })
. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
# Keep the synced repo as the fallback too: never run a development copy.
# The script existence check below fails closed until main has been synced.
$repo = Resolve-RegisterRepoRoot -Fallback (Get-SyncedRepoRoot) -RequiredPaths @('tools\knowhow-distill.mjs')
. (Join-Path $PSScriptRoot 'ensure-run-hidden.ps1')
foreach ($spec in $specs) {
  $current = Get-ScheduledTask -TaskName $spec.TaskName -ErrorAction SilentlyContinue
  if ($Remove) {
    if ($current -and -not $DryRun) { Unregister-ScheduledTask -TaskName $spec.TaskName -Confirm:$false }
    continue
  }
  $scriptPath = Join-Path $repo (Join-Path 'tools' $spec.ScriptName)
  if (-not (Test-Path -LiteralPath $scriptPath -PathType Leaf)) { throw "Merge and sync main first: missing $scriptPath" }
  $node = (Get-Command node -ErrorAction Stop).Source
  $hidden = Join-Path $env:USERPROFILE '.claude\tools\run-hidden.vbs'
  $wscript = Join-Path $env:SystemRoot 'System32\wscript.exe'
  $expectedArgs = '//nologo "{0}" "{1}" "{2}"' -f $hidden, $node, $scriptPath
  $matches = $current -and @($current.Actions).Count -eq 1 -and
    $current.Actions[0].Execute -ieq $wscript -and
    $current.Actions[0].Arguments -eq $expectedArgs -and
    $current.Actions[0].WorkingDirectory -eq $repo -and
    @($current.Triggers).Count -eq 1 -and
    $current.Triggers[0].Repetition.Interval -eq 'PT3H' -and
    ([datetime]$current.Triggers[0].StartBoundary).Minute -eq 15 -and
    $current.Settings.ExecutionTimeLimit -eq 'PT2H' -and
    $current.Settings.Priority -eq 4 -and
    $current.State -ne 'Disabled'
  if ($Ensure -and $matches) { Write-Host 'ok: OrgiastKnowhowDistill already registered'; continue }
  if ($DryRun) { Write-Host "[DRY] $($spec.TaskName): $scriptPath every 3 hours at :15"; continue }
  $action = New-HiddenScheduledTaskAction -Execute $node -ChildArgument (@($scriptPath) + $spec.ScriptArgs) -WorkingDirectory $repo
  $next = (Get-Date).Date.AddHours((Get-Date).Hour).AddMinutes(15)
  if ($next -le (Get-Date)) { $next = $next.AddHours(1) }
  $trigger = New-ScheduledTaskTrigger -Once -At $next -RepetitionInterval (New-TimeSpan -Hours 3)
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 2) -Priority 4
  Register-ScheduledTask -TaskName $spec.TaskName -Action $action -Trigger $trigger -Settings $settings -Description 'Refresh business knowhow every 3 hours at :15' -Force | Out-Null
  $actual = Get-ScheduledTask -TaskName $spec.TaskName -ErrorAction Stop
  if ($actual.Actions[0].Arguments -ne $expectedArgs -or $actual.Triggers[0].Repetition.Interval -ne 'PT3H' -or $actual.Settings.ExecutionTimeLimit -ne 'PT2H' -or $actual.Settings.Priority -ne 4) { throw 'knowhow-distill task read-back failed' }
  Write-Host 'ok: OrgiastKnowhowDistill registered (every 3 hours :15, synced main)'
}
