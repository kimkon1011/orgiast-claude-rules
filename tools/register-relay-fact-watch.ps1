param(
    [string]$RepoDir = (Split-Path -Parent $PSScriptRoot),
    [string[]]$Reports = @('G:\.shortcut-targets-by-id\1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi\gb-reports'),
    [switch]$Unregister
)

$ErrorActionPreference = 'Stop'
$taskName = 'OrgiastRelayFactWatch'

. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
$toolsDir = Resolve-RegisterToolsDir -Fallback $PSScriptRoot -RequiredLeaves @('relay-fact.mjs','is-entry.mjs')
if ($PSBoundParameters.ContainsKey('RepoDir')) {
    $repo = (Resolve-Path -LiteralPath $RepoDir).Path
    $toolsDir = Join-Path $repo 'tools'
} else {
    $repo = Split-Path -Parent $toolsDir
}

if ($Unregister) {
    if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
        Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    }
    Write-Host "OK: task $taskName unregistered"
    exit 0
}

$script = Join-Path $toolsDir 'relay-fact.mjs'
$runner = Join-Path $env:USERPROFILE '.claude\tools\run-hidden.vbs'
$node = (Get-Command node -ErrorAction Stop).Source
if (-not (Test-Path -LiteralPath $script -PathType Leaf)) { throw "script not found: $script" }
if (-not (Test-Path -LiteralPath $runner -PathType Leaf)) { throw "run-hidden.vbs not found: $runner" }

function Quote-TaskArgument([string]$Value) {
    return '"' + $Value.Replace('"', '""') + '"'
}

$child = @((Quote-TaskArgument $node), (Quote-TaskArgument $script), 'watch')
foreach ($report in $Reports) {
    $child += '--reports'
    $child += (Quote-TaskArgument ([IO.Path]::GetFullPath($report)))
}
$actionArgs = '//nologo ' + (Quote-TaskArgument $runner) + ' ' + ($child -join ' ')
$action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument $actionArgs -WorkingDirectory $repo
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 15)
$settings = New-ScheduledTaskSettingsSet -Priority 7 -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -MultipleInstances IgnoreNew
$user = "$env:USERDOMAIN\$env:USERNAME"
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description 'Lint relay facts against recent reports every 15 minutes' -Force | Out-Null
Write-Host "OK: task $taskName registered for $user (every 15 minutes)"
