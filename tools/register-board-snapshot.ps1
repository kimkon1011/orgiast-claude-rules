param([switch]$Ensure, [switch]$Run)
$ErrorActionPreference = 'Stop'
if (-not $IsWindows -and $PSVersionTable.PSEdition -eq 'Core') { return }
$node = (Get-Command node -ErrorAction Stop).Source
if ($Run) {
  & $node (Join-Path $PSScriptRoot 'board-cache.mjs') refresh --force
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  & $node (Join-Path $PSScriptRoot 'board-snapshot.mjs') publish
  exit $LASTEXITCODE
}
if (-not $Ensure) { throw 'Use -Ensure' }
. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
$required = @('tools\board-cache.mjs','tools\board-snapshot.mjs','tools\register-board-snapshot.ps1','tools\run-hidden.vbs')
$repo = Resolve-RegisterRepoRoot -Fallback (Split-Path -Parent $PSScriptRoot) -RequiredPaths $required
$taskName = 'OrgiastBoardSnapshot'
$runner = Join-Path $repo 'tools\run-hidden.vbs'
$wscript = Join-Path $env:WINDIR 'System32\wscript.exe'
$ps = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
$script = Join-Path $repo 'tools\register-board-snapshot.ps1'
$quoted = @($runner,$ps,'-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',$script,'-Run') |
  ForEach-Object { '"' + ($_ -replace '"','""') + '"' }
$arguments = '//nologo ' + ($quoted -join ' ')
$action = New-ScheduledTaskAction -Execute $wscript -Argument $arguments -WorkingDirectory $repo
$trigger = New-ScheduledTaskTrigger -Daily -At '06:40'
$principal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive
$settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
$verified = Get-ScheduledTask -TaskName $taskName -ErrorAction Stop
if ($verified.Actions.Execute -ne $wscript -or $verified.Actions.Arguments -ne $arguments -or
    $verified.Triggers.DaysInterval -ne 1 -or $verified.Triggers.StartBoundary -notmatch 'T06:40:00') {
  throw "Task verification failed: $taskName"
}
Write-Output "Ensured $taskName"
