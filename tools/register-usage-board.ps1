param([switch]$Ensure)
$ErrorActionPreference = 'Stop'
if (-not $IsWindows -and $PSVersionTable.PSEdition -eq 'Core') { return }
if (-not $Ensure) { throw 'Use -Ensure' }
. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
$repo = Resolve-RegisterRepoRoot -Fallback (Split-Path -Parent $PSScriptRoot) -RequiredPaths @('tools\usage-board.mjs','tools\run-hidden.vbs')
$pc = if ($env:COMPUTERNAME -match '^(\d{3})') { $Matches[1] } else { '011' }
$taskName = "OrgiastUsageBoard$pc"
$runner = Join-Path $repo 'tools\run-hidden.vbs'
$node = (Get-Command node -ErrorAction Stop).Source
$wscript = Join-Path $env:WINDIR 'System32\wscript.exe'
$script = Join-Path $repo 'tools\usage-board.mjs'
$quoted = @($runner,$node,$script,'--actions') | ForEach-Object { '"' + ($_ -replace '"','""') + '"' }
$arguments = '//nologo ' + ($quoted -join ' ')
$existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if (-not $existing -or @($existing.Actions)[0].Arguments -ne $arguments) {
  if ($existing) { Unregister-ScheduledTask -TaskName $taskName -Confirm:$false }
  $action = New-ScheduledTaskAction -Execute $wscript -Argument $arguments -WorkingDirectory $repo
  $trigger = New-ScheduledTaskTrigger -Once -At ([DateTime]::Now.AddMinutes(1)) -RepetitionInterval (New-TimeSpan -Minutes 10)
  $principal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive
  $settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
  Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings | Out-Null
}
$verified = Get-ScheduledTask -TaskName $taskName -ErrorAction Stop
if ($verified.Actions.Execute -ne $wscript -or $verified.Triggers.Repetition.Interval -ne 'PT10M') { throw "Task verification failed: $taskName" }
Write-Output "Ensured $taskName"
