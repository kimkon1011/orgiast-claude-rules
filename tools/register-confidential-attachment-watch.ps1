param(
    [switch]$Unregister,
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$taskName = 'OrgiastConfidentialAttachmentWatch'

. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
$toolsDir = Resolve-RegisterToolsDir -Fallback $PSScriptRoot -RequiredLeaves @('confidential-attachment-watch.mjs','gmail-draft.mjs','is-entry.mjs')
$script = Join-Path $toolsDir 'confidential-attachment-watch.mjs'
$runner = Join-Path $env:USERPROFILE '.claude\tools\run-hidden.vbs'
$node = (Get-Command node -ErrorAction Stop).Source

if (-not (Test-Path -LiteralPath $script -PathType Leaf)) { throw "script not found: $script" }
if (-not (Test-Path -LiteralPath $runner -PathType Leaf)) { throw "run-hidden.vbs not found: $runner" }

function Quote-TaskArgument([string]$Value) {
    return '"' + $Value.Replace('"', '""') + '"'
}

$child = @((Quote-TaskArgument $node), (Quote-TaskArgument $script), '--json')
$actionArgs = '//nologo ' + (Quote-TaskArgument $runner) + ' ' + ($child -join ' ')
$repo = Split-Path -Parent $toolsDir

if ($DryRun) {
    Write-Host "Task: $taskName"
    Write-Host 'Executable: wscript.exe'
    Write-Host "Arguments: $actionArgs"
    Write-Host "Working dir: $repo"
    Write-Host 'Trigger: every 15 minutes, indefinite'
    Write-Host 'Settings: IgnoreNew, max 14 min, battery OK'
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
$nextRun = (Get-Date).AddMinutes(1)
$trigger = New-ScheduledTaskTrigger -Once -At $nextRun -RepetitionInterval (New-TimeSpan -Minutes 15)
$settings = New-ScheduledTaskSettingsSet -Priority 7 -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 14) -MultipleInstances IgnoreNew
$user = "$env:USERDOMAIN\$env:USERNAME"
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description 'Inspect external draft attachments and Drive estimate PDFs every 15 minutes; mark confidential content and report internally' -Force | Out-Null
Write-Host "OK: task $taskName registered for $user (every 15 minutes)"
