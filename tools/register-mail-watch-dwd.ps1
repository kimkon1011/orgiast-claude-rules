param(
    [switch]$Unregister,
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$taskName = 'OrgiastMailWatchDwd014'

. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
$toolsDir = Resolve-RegisterToolsDir -Fallback $PSScriptRoot -RequiredLeaves @('mail-watch-dwd.mjs','gmail-search.mjs','is-entry.mjs')

$script = Join-Path $toolsDir 'mail-watch-dwd.mjs'
$runner = Join-Path $env:USERPROFILE '.claude\tools\run-hidden.vbs'
$node = (Get-Command node -ErrorAction Stop).Source

if (-not (Test-Path -LiteralPath $script -PathType Leaf)) { throw "script not found: $script" }
if (-not (Test-Path -LiteralPath $runner -PathType Leaf)) { throw "run-hidden.vbs not found: $runner" }

function Quote-TaskArgument([string]$Value) {
    return '"' + $Value.Replace('"', '""') + '"'
}

$child = @(
    (Quote-TaskArgument $node),
    (Quote-TaskArgument $script),
    'run',
    '--user', (Quote-TaskArgument 'seisaku-team@orgiast.jp')
)
$actionArgs = '//nologo ' + (Quote-TaskArgument $runner) + ' ' + ($child -join ' ')
$repo = Split-Path -Parent $toolsDir

if ($DryRun) {
    Write-Host "Task: $taskName"
    Write-Host "Executable: wscript.exe"
    Write-Host "Arguments: $actionArgs"
    Write-Host "Working dir: $repo"
    Write-Host "Trigger: every hour at 5 minutes past (once, then repeat 1 hour), indefinite"
    Write-Host "Settings: IgnoreNew, max 10 min, battery OK"
    exit 0
}

if ($Unregister) {
    if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
        Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    }
    Write-Host "OK: task $taskName unregistered"
    exit 0
}

$action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument $actionArgs -WorkingDirectory $repo
$now = Get-Date
$nextRun = Get-Date -Year $now.Year -Month $now.Month -Day $now.Day -Hour $now.Hour -Minute 5 -Second 0
if ($nextRun -le $now) { $nextRun = $nextRun.AddHours(1) }
$trigger = New-ScheduledTaskTrigger -Once -At $nextRun -RepetitionInterval (New-TimeSpan -Hours 1)
$settings = New-ScheduledTaskSettingsSet -Priority 7 -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -MultipleInstances IgnoreNew
$user = "$env:USERDOMAIN\$env:USERNAME"
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description 'Watch seisaku-team@ inbox via DWD every hour, write to Drive gb-reports/mail-watch' -Force | Out-Null
Write-Host "OK: task $taskName registered for $user (every hour, at 5 minutes past)"
