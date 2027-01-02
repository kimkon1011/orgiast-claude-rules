param([string]$RepoDir, [switch]$WhatIf)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'resolve-synced-repo.ps1')
if (-not $RepoDir) { $RepoDir = Resolve-RegisterRepoRoot -Fallback (Split-Path -Parent $PSScriptRoot) -RequiredPaths @('tools\goal-continue-watch.mjs') }
$node = (Get-Command node.exe -ErrorAction Stop).Source
$script = Join-Path $RepoDir 'tools\goal-continue-watch.mjs'
$runner = Join-Path $env:USERPROFILE '.claude\tools\run-hidden.vbs'
if (-not (Test-Path -LiteralPath $script)) { throw "監視スクリプトがありません: $script" }
if (-not (Test-Path -LiteralPath $runner)) { throw "非表示起動スクリプトがありません: $runner" }
$arguments = "//nologo `"$runner`" `"$node`" `"$script`" scan --write --issue"
Write-Output "OrgiastGoalContinueWatch: wscript.exe $arguments / 毎時10分"
if ($WhatIf) { return }
$start = (Get-Date).Date.AddHours((Get-Date).Hour).AddMinutes(10)
if ($start -le (Get-Date)) { $start = $start.AddHours(1) }
$action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument $arguments -WorkingDirectory $RepoDir
$trigger = New-ScheduledTaskTrigger -Once -At $start -RepetitionInterval (New-TimeSpan -Hours 1)
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive
$settings = New-ScheduledTaskSettingsSet -Priority 4 -StartWhenAvailable -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName 'OrgiastGoalContinueWatch' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
