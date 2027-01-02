param(
  [switch]$DryRun,
  [ValidateRange(1, [long]::MaxValue)]
  [long]$RcloneCopyTimeoutMs = 21600000,
  [ValidateRange(0, 1000000)]
  [int]$MinFreeGB = 15
)

# 使用中の transcript を直接圧縮すると一部だけ欠けるため、差分ミラーを静止点として使う。
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}

$startedAt = Get-Date
$claudeDir = Join-Path $env:USERPROFILE '.claude'
$claudeJson = Join-Path $env:USERPROFILE '.claude.json'
$claudeJsonBackup = Join-Path $env:USERPROFILE '.claude.json.backup'
$codexDir = Join-Path $env:USERPROFILE '.codex'
$logDir = Join-Path $claudeDir 'logs'
$logFile = Join-Path $logDir 'backup-to-drive.log'
$stateFile = Join-Path $claudeDir 'backup-to-drive-state.json'
$script:stagingDirRaw = Join-Path $env:LOCALAPPDATA 'claude-backup-staging'
$script:stagingDir = $null  # resolved by Resolve-StagingDir
$stagingClaudeDir = $null
$stagingHomeDir = $null
$stagingCodexDir = $null
$localZip = Join-Path $env:LOCALAPPDATA 'claude-backup-staging.zip'
$restoreSource = Join-Path $PSScriptRoot 'RESTORE-claude-backup.md'
$restoreScriptSource = Join-Path $PSScriptRoot 'restore-claude-from-drive.ps1'
$restoreLauncherSource = Join-Path $PSScriptRoot '復元する.bat'
$repoDir = Join-Path $env:USERPROFILE 'orgiast-claude-rules'
$hostname = [Environment]::MachineName
$script:driveBackup = $null
$script:driveZipWritten = $false
$script:localBackupDrive = $null

function Write-Event([string]$Message) {
  $line = '{0} {1}' -f (Get-Date).ToString('yyyy-MM-ddTHH:mm:ssK'), ($Message -replace "[\r\n]+", ' ')
  Write-Host $line
  if ($DryRun) { return }
  if (-not (Test-Path -LiteralPath $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
  # 肥大したログ自身がバックアップ容量を増やし続けないよう、追記前に1世代だけ退避する。
  if ((Test-Path -LiteralPath $logFile) -and (Get-Item -LiteralPath $logFile).Length -gt 1MB) {
    $rotated = "$logFile.1"
    if (Test-Path -LiteralPath $rotated) { Remove-Item -LiteralPath $rotated -Force }
    Move-Item -LiteralPath $logFile -Destination $rotated -Force
  }
  [IO.File]::AppendAllText($logFile, $line + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))
}

function Test-RobocopyOnlyVanished([int]$ExitCode, [object[]]$Output) {
  $errors = @($Output | ForEach-Object {
      if ([string]$_ -match '^\s*(?:\d{4}/\d{2}/\d{2}\s+\d{2}:\d{2}:\d{2}\s+)?ERROR\s+(\d+)\s+\(0x[0-9A-Fa-f]+\)') {
        [pscustomobject]@{ Code = [int]$Matches[1]; Line = ([string]$_).Trim() }
      }
    })
  # 列挙後に消えた少数の一時項目だけなら、残りのバックアップを継続する。
  $onlyVanished = $ExitCode -ge 8 -and $errors.Count -gt 0 -and $errors.Count -le 50 -and
    @($errors | Where-Object { $_.Code -notin @(2, 3) }).Count -eq 0
  return [pscustomobject]@{
    OnlyVanished = $onlyVanished
    Count = $errors.Count
    First = if ($errors.Count -gt 0) { $errors[0].Line } else { '' }
  }
}

function Test-RobocopyDiskFull([object[]]$Output) {
  return @($Output | Where-Object { [string]$_ -match '(?i)\bERROR\s+112\b' }).Count -gt 0
}

function Get-RobocopyErrors([object[]]$Output) {
  $lines = @($Output | ForEach-Object { [string]$_ })
  $errors = @()
  for ($i = 0; $i -lt $lines.Count -and $errors.Count -lt 5; $i++) {
    if ($lines[$i] -notmatch '(?i)\bERROR\s+(\d+)\s+\(0x[0-9A-F]+\)') { continue }
    $code = $Matches[1]
    $detail = if ($i + 1 -lt $lines.Count) { $lines[$i + 1].Trim() } else { '' }
    $summary = (($lines[$i].Trim(), $detail | Where-Object { $_ }) -join ' / ') -replace '[\r\n]+', ' '
    if ($summary.Length -gt 200) { $summary = $summary.Substring(0, 200) }
    $errors += [pscustomobject]@{ Code = $code; Summary = $summary }
  }
  return $errors
}

function Get-StagingDiskBadBlockCount {
  try {
    if (-not $script:stagingDir) { return $null }
    $driveLetter = [IO.Path]::GetPathRoot($script:stagingDir).TrimEnd('\').TrimEnd(':')
    if (-not $driveLetter) { return $null }
    $partition = Get-Partition -DriveLetter $driveLetter -ErrorAction Stop
    $diskNumber = [int]$partition.DiskNumber
    $since = (Get-Date).AddHours(-24)
    $events = @(Get-WinEvent -FilterHashtable @{ LogName = 'System'; ProviderName = 'disk'; Id = 7; StartTime = $since } -ErrorAction Stop |
      Where-Object { $_.Message -match ('Harddisk{0}\\' -f $diskNumber) })
    return $events.Count
  } catch {
    return $null
  }
}

function Get-LatestBackupZip([string]$LocalBackupDir, [string]$StagingDir, [string]$HostName, [string]$DriveDir) {
  $searchDirs = @()
  if ($LocalBackupDir -and (Test-Path -LiteralPath $LocalBackupDir)) { $searchDirs += $LocalBackupDir }
  $stagingParent = Split-Path -Parent $StagingDir
  if ($stagingParent -and (Test-Path -LiteralPath $stagingParent) -and $stagingParent -notin $searchDirs) { $searchDirs += $stagingParent }
  $local = @($searchDirs | ForEach-Object {
      Get-ChildItem -LiteralPath $_ -Filter ('claude-{0}-*.zip' -f $HostName) -File -ErrorAction SilentlyContinue
    } | Where-Object Length -gt 0 | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1)[0]
  if ($local) { return $local }
  Get-ChildItem -LiteralPath $DriveDir -Filter ('claude-{0}-*.zip' -f $HostName) -File -ErrorAction SilentlyContinue |
    Where-Object Length -gt 0 | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1
}

function Get-SpaceEstimate([long]$ZipBytes, [long]$LastStagingBytes) {
  if ($ZipBytes -le 0) { return $null }
  $staging = [Math]::Max($LastStagingBytes, (2L * $ZipBytes))
  [pscustomobject]@{ StagingBytes=$staging; ZipBytes=$ZipBytes; RequiredBytes=($staging + $ZipBytes + 10GB) }
}

function Test-BackupSpace([long]$FreeBytes, [long]$WriteBytes, [long]$MinFreeBytes) {
  return ($FreeBytes - $WriteBytes) -ge [Math]::Max([long]10GB, $MinFreeBytes)
}

function Assert-WorkingSpace {
  foreach ($drive in $workingDrives) {
    if ($drive.AvailableFreeSpace -lt 5GB) {
      throw ('space-abort drive={0} reason=free-below-5GB' -f $drive.Name)
    }
  }
}

function Invoke-GuardedProcess([Diagnostics.ProcessStartInfo]$StartInfo) {
  Assert-WorkingSpace
  $StartInfo.UseShellExecute = $false
  $StartInfo.CreateNoWindow = $true
  $StartInfo.RedirectStandardOutput = $true
  $StartInfo.RedirectStandardError = $true
  $proc = [Diagnostics.Process]::Start($StartInfo)
  try {
    $stdout = $proc.StandardOutput.ReadToEndAsync()
    $stderr = $proc.StandardError.ReadToEndAsync()
    while (-not $proc.WaitForExit(1000)) { Assert-WorkingSpace }
    Assert-WorkingSpace
    return [pscustomobject]@{ Code=$proc.ExitCode; Lines=(($stdout.Result + [Environment]::NewLine + $stderr.Result) -split '\r?\n') }
  } finally {
    if (-not $proc.HasExited) {
      $proc.Kill()
      $proc.WaitForExit()
    }
    $proc.Dispose()
  }
}

# /XD backups は他の控えに必要。入口の復元原文だけを個別に戻す。
function Copy-EntryBackups([string]$Source, [string]$Destination) {
  $dir = $Source
  foreach ($part in @('rules-ref', 'backups')) {
    $dir = Join-Path $dir $part
    if (-not (Test-Path -LiteralPath $dir -PathType Container)) { return }
    if ((Get-Item -LiteralPath $dir -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'rules-ref backup link' }
  }
  $target = Join-Path $Destination 'rules-ref/backups'
  foreach ($file in Get-ChildItem -LiteralPath $dir -File -Force) {
    if ($file.Name -cnotmatch '^[a-f0-9]{64}\.md$') { continue }
    if ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'rules-ref backup link' }
    New-Item -ItemType Directory -Path $target -Force | Out-Null
    Copy-Item -LiteralPath $file.FullName -Destination $target -Force
  }
}

function Invoke-GuardedMirror([string[]]$Arguments) {
  $info = [Diagnostics.ProcessStartInfo]::new('robocopy.exe')
  $info.Arguments = ($Arguments | ForEach-Object { '"' + ($_ -replace '(\\+)$', '$1$1') + '"' }) -join ' '
  Invoke-GuardedProcess $info
}

function Get-DiscordWebhook {
  $path = Join-Path $claudeDir 'discord-webhooks.json'
  if (-not (Test-Path -LiteralPath $path)) { return $null }
  try { $ledger = Get-Content -LiteralPath $path -Raw -Encoding UTF8 | ConvertFrom-Json } catch { return $null }
  $urlPattern = 'https://discord(?:app)?\.com/api/webhooks/[^\s"'']+'
  foreach ($property in $ledger.PSObject.Properties) {
    # 新旧PCで形式が違っても通知不能にならないよう、単純マップと台帳形式を両方読む。
    if ($property.Value -is [string] -and $property.Value -match $urlPattern) { return $Matches[0] }
    if ($property.Value.url -and ([string]$property.Value.url) -match $urlPattern) { return $Matches[0] }
    foreach ($file in @($property.Value.files)) {
      if ($file -and (Test-Path -LiteralPath $file)) {
        $text = Get-Content -LiteralPath $file -Raw -ErrorAction SilentlyContinue
        if ($text -match $urlPattern) { return $Matches[0] }
      }
    }
  }
  return $null
}

function Send-Discord([string]$Message) {
  $webhook = Get-DiscordWebhook
  if (-not $webhook) { Write-Event 'WARN discord-notification=skipped reason=webhook-not-found'; return $false }
  try {
    $body = @{ content = $Message.Substring(0, [Math]::Min(1900, $Message.Length)) } | ConvertTo-Json -Compress
    Invoke-RestMethod -Uri $webhook -Method Post -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($body)) -TimeoutSec 20 | Out-Null
    Write-Event 'discord-notification=sent'
    return $true
  } catch { Write-Event ('WARN discord-notification=failed reason={0}' -f $_.Exception.Message); return $false }
}

function Read-BackupState {
  if (-not (Test-Path -LiteralPath $stateFile)) { return [ordered]@{} }
  try {
    $savedState = Get-Content -LiteralPath $stateFile -Raw -Encoding UTF8 | ConvertFrom-Json
    $result = [ordered]@{}
    foreach ($property in $savedState.PSObject.Properties) { $result[$property.Name] = $property.Value }
    return $result
  } catch { Write-Event ('WARN state-read-failed reason={0}' -f $_.Exception.Message); return [ordered]@{} }
}

function Write-BackupState([System.Collections.IDictionary]$State) {
  if (-not (Test-Path -LiteralPath $claudeDir)) { New-Item -ItemType Directory -Path $claudeDir -Force | Out-Null }
  $State | ConvertTo-Json | Set-Content -LiteralPath $stateFile -Encoding UTF8
}

function Test-GoogleDriveInstalled {
  foreach ($path in @("$env:ProgramFiles\Google\Drive File Stream\launch.bat", "$env:ProgramFiles\Google\Drive File Stream\GoogleDriveFS.exe", "$env:LOCALAPPDATA\Google\DriveFS\GoogleDriveFS.exe")) {
    if (Test-Path -LiteralPath $path) { return $true }
  }
  foreach ($registryPath in @('HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*')) {
    if (Get-ItemProperty $registryPath -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'Google Drive*' } | Select-Object -First 1) { return $true }
  }
  return $false
}

function Get-IsElevated {
  $principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
  return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Install-GoogleDriveIfMissing {
  if (Test-GoogleDriveInstalled) { return }
  # スケジュールタスク ClaudeDailyDriveBackup（RunLevel Limited）などの無人実行では非昇格で、
  # winget のマシン全体インストールは UAC 昇格プロンプトを出して consent.exe を溜める
  # （2026-11-09〜11 作業用014 実害）。非昇格ならインストーラを絶対に起動しない。
  if (-not (Get-IsElevated)) { Write-Event 'WARN google-drive-install=skipped reason=needs-elevation'; return }
  # 管理者権限でも試行は 7 日に 1 回まで（状態ファイルに記録）。
  $state = Read-BackupState
  $lastAttempt = $null
  if ($state.lastDriveInstallAttemptUtc) {
    try { $lastAttempt = [DateTime]::Parse([string]$state.lastDriveInstallAttemptUtc).ToUniversalTime() } catch {}
  }
  if ($lastAttempt -and ((Get-Date).ToUniversalTime() - $lastAttempt).TotalDays -lt 7) {
    Write-Event 'WARN google-drive-install=skipped reason=throttled-7d'
    return
  }
  $state['lastDriveInstallAttemptUtc'] = (Get-Date).ToUniversalTime().ToString('o')
  Write-BackupState $state
  $winget = Get-Command winget.exe -ErrorAction SilentlyContinue
  if (-not $winget) { $winget = Get-Command winget -ErrorAction SilentlyContinue }
  if (-not $winget) { Write-Event 'WARN google-drive-install=skipped reason=winget-not-found'; return }
  Write-Event 'WARN google-drive-install=attempting package=Google.GoogleDrive timeoutSeconds=300'
  try {
    $installProcess = Start-Process -FilePath $winget.Source -ArgumentList @('install','--id','Google.GoogleDrive','-e','--accept-package-agreements','--accept-source-agreements','--silent') -PassThru -NoNewWindow
    if (-not $installProcess.WaitForExit(300000)) { Stop-ProcessTree $installProcess.Id; Write-Event 'WARN google-drive-install=failed reason=timeout'; return }
    if ($installProcess.ExitCode -ne 0) { Write-Event ('WARN google-drive-install=failed exit={0}' -f $installProcess.ExitCode); return }
    Write-Event 'google-drive-install=complete'
  } catch { Write-Event ('WARN google-drive-install=failed reason={0}' -f $_.Exception.Message) }
}

function Stop-ProcessTree([int]$ProcessId) {
  # タイムアウト時は子プロセスごと確実に終了させる（winget が子へ処理を引き継ぐため Kill だけでは不足）。
  try { & taskkill.exe /PID $ProcessId /T /F 2>$null | Out-Null } catch {}
  try { Stop-Process -Id $ProcessId -Force -ErrorAction SilentlyContinue } catch {}
}

function Get-RcloneExe {
  $candidates = @(Get-Command rclone -CommandType Application -ErrorAction SilentlyContinue | Where-Object { $_.Extension -eq '.exe' })
  if ($candidates.Count -gt 0) { return $candidates[0].Source }
  $candidate = Get-Command rclone -ErrorAction SilentlyContinue
  if ($candidate) { return $candidate.Source }
  return $null
}

function Get-RcloneRemoteName {
  <#
    .SYNOPSIS
      Returns an rclone remote name if available, type=drive, and not readonly.
      Returns $null if not available.
  #>
  $rcloneExe = Get-RcloneExe
  if (-not $rcloneExe) { Write-Event 'WARN rclone-remote=skipped reason=rclone-not-found'; return $null }
  $candidates = if ($env:CLAUDE_BACKUP_RCLONE_REMOTE) { @($env:CLAUDE_BACKUP_RCLONE_REMOTE) } else { @('claude-backup', 'aujust') }
  foreach ($remoteName in $candidates) {
    try {
      $configOutput = & $rcloneExe config show $remoteName 2>$null | Out-String
      if (-not $configOutput -or $configOutput -notmatch 'type\s*=\s*drive') {
        if ($env:CLAUDE_BACKUP_RCLONE_REMOTE) { Write-Event ('WARN rclone-remote=skipped remote={0} reason=not-drive-type' -f $remoteName) }
        continue
      }
      if ($configOutput -match 'scope\s*=\s*drive\.readonly') {
        if ($env:CLAUDE_BACKUP_RCLONE_REMOTE) { Write-Event ('WARN rclone-remote=skipped remote={0} reason=readonly-scope' -f $remoteName) }
        continue
      }
      Write-Event ('rclone-remote=found remote={0}' -f $remoteName); return $remoteName
    } catch {
      if ($env:CLAUDE_BACKUP_RCLONE_REMOTE) { Write-Event ('WARN rclone-remote=skipped remote={0} reason={1}' -f $remoteName, $_.Exception.Message) }
      continue
    }
  }
  if (-not $env:CLAUDE_BACKUP_RCLONE_REMOTE) { Write-Event 'WARN rclone-remote=skipped reason=no-writable-drive-remote' }
  return $null
}

function Send-ToRclone {
  param([string]$ZipPath, [string]$RemoteName, [string]$HostName, [string]$ZipName)
  $destPath = '{0}:Claude-Backups/{1}/' -f $RemoteName, $HostName
  $rcloneExe = Get-RcloneExe
  if (-not $rcloneExe) { return $false }
  $extraArgs = if ($DryRun) { @('--dry-run') } else { @() }
  try {
    # Shared copyto transport; knowledge-upstream uses the same helper for its fallback.
    $copyHelper = Join-Path $PSScriptRoot 'lib\rclone-copy.mjs'
    $nodeExe = (Get-Command node -CommandType Application -ErrorAction Stop | Where-Object Extension -eq '.exe' | Select-Object -First 1).Source
    $result = & $nodeExe $copyHelper --timeout-ms $RcloneCopyTimeoutMs $rcloneExe $ZipPath ('{0}{1}' -f $destPath, $ZipName) @extraArgs 2>&1
    $exitCode = $LASTEXITCODE
    if ($exitCode -ne 0) {
      foreach ($line in $result) { Write-Event ('WARN rclone-output: {0}' -f $line) }
      throw "exit code: $exitCode"
    }
    Write-Event ('rclone-copy=ok remote={0} file={1}' -f $RemoteName, $ZipName)
    return $true
  } catch {
    Write-Event ('WARN rclone-copy=failed remote={0} reason={1}' -f $RemoteName, $_.Exception.Message)
    return $false
  }
}

function Parse-RcloneLine([string]$Line) {
  $trimmed = $Line.Trim()
  if (-not $trimmed) { return $null }
  $parts = $trimmed -split '\s+', 2
  if ($parts.Count -lt 2) { return $null }
  return [ordered]@{ name = $parts[1].Trim(); size = [long]$parts[0] }
}

function Test-RcloneBackup {
  param([string]$RemoteName, [string]$HostName, [string]$ZipName, [long]$ExpectedSize = 0)
  $destPath = '{0}:Claude-Backups/{1}/' -f $RemoteName, $HostName
  $rcloneExe = Get-RcloneExe
  if (-not $rcloneExe) { return $false }
  try {
    $files = & $rcloneExe ls $destPath 2>$null | Out-String
    if (-not $files) {
      Write-Event ('WARN rclone-verify=failed zip={0} not-found' -f $ZipName)
      return $false
    }
    foreach ($line in ($files -split "`n")) {
      $parsed = Parse-RcloneLine($line)
      if (-not $parsed) { continue }
      if ($parsed.name -ne $ZipName) { continue }
      if ($ExpectedSize -gt 0 -and $parsed.size -ne $ExpectedSize) {
        Write-Event ('WARN rclone-verify=failed zip={0} size-mismatch remote={1} local={2}' -f $ZipName, $parsed.size, $ExpectedSize)
        return $false
      }
      if ($ExpectedSize -gt 0) {
        Write-Event ('rclone-verify=ok zip={0} bytes={1}' -f $ZipName, $parsed.size)
      } else {
        Write-Event ('rclone-verify=ok zip={0}' -f $ZipName)
      }
      return $true
    }
    Write-Event ('WARN rclone-verify=failed zip={0} not-found' -f $ZipName)
    return $false
  } catch {
    Write-Event ('WARN rclone-verify=failed reason={0}' -f $_.Exception.Message)
    return $false
  }
}

function Remove-OldRcloneBackups {
  param([string]$RemoteName, [string]$HostName)
  $destPath = '{0}:Claude-Backups/{1}/' -f $RemoteName, $HostName
  $rcloneExe = Get-RcloneExe
  if (-not $rcloneExe) { return }
  $today = (Get-Date).Date
  try {
    $files = & $rcloneExe ls $destPath 2>$null | Out-String
    if (-not $files) { return }
    foreach ($line in ($files -split "`n")) {
      if ($line -match 'claude-.+-(\d{4}-\d{2}-\d{2})\.zip') {
        $backupDate = [DateTime]::MinValue
        if (-not [DateTime]::TryParseExact($Matches[1], 'yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::None, [ref]$backupDate)) { continue }
        $age = ($today - $backupDate.Date).TotalDays
        $delete = ($age -gt 180) -or ($age -gt 14 -and $backupDate.Day -ne 1)
        if ($delete) {
          $fileName = ($line -split '\s+', 2)[-1].Trim()
          & $rcloneExe deletefile ('{0}{1}' -f $destPath, $fileName) 2>$null
          Write-Event ('rclone-retention=deleted file={0}' -f $fileName)
        }
      }
    }
  } catch {
    Write-Event ('WARN rclone-retention=failed reason={0}' -f $_.Exception.Message)
  }
}

function Push-KimInboxInfo([string]$Body) {
  # kim への「Drive 未導入」通知は kim-inbox の info 積みで行う（Discord DM は全社廃止）。
  # 非 kim 席では --add が fleet-mail 経由で kim-PC へ転送する。転送は 60 秒上限・fail-open のため
  # バックアップ本体の成否には影響させない。
  $kimInbox = Join-Path $PSScriptRoot 'kim-inbox.mjs'
  if (-not (Test-Path -LiteralPath $kimInbox)) { Write-Event 'WARN kim-inbox-notice=skipped reason=script-not-found'; return $false }
  $node = Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Where-Object { $_.Extension -eq '.exe' } | Select-Object -First 1
  if (-not $node) { $node = Get-Command node -ErrorAction SilentlyContinue }
  if (-not $node) { Write-Event 'WARN kim-inbox-notice=skipped reason=node-not-found'; return $false }
  $bodyFile = Join-Path $env:TEMP ('drive-missing-notice-{0}.txt' -f $hostname)
  try {
    [IO.File]::WriteAllText($bodyFile, $Body, (New-Object Text.UTF8Encoding($false)))
    # & (call operator) を Start-Process -NoNewWindow の代わりに使う。
    # スケジュールタスクからの実行で Start-Process -NoNewWindow が $p.ExitCode を空にする不具合があるため。
    $processInfo = New-Object System.Diagnostics.ProcessStartInfo
    $processInfo.FileName = $node.Source
    $processInfo.Arguments = "`"$kimInbox`" --add --kind info --body-file `"$bodyFile`" --source backup-claude-to-drive"
    $processInfo.UseShellExecute = $false
    $processInfo.CreateNoWindow = $true
    $processInfo.RedirectStandardOutput = $true
    $processInfo.RedirectStandardError = $true
    $p = [System.Diagnostics.Process]::Start($processInfo)
    # RedirectStandardOutput/Error=true では、出力バッファが詰まると子プロセスがブロックする。
    # WaitForExit より先に非同期読み取りを開始しデッドロックを回避する。
    $stdoutTask = $p.StandardOutput.ReadToEndAsync()
    $stderrTask = $p.StandardError.ReadToEndAsync()
    $exited = $p.WaitForExit(60000)
    if (-not $exited) { $p.Kill(); Write-Event 'WARN kim-inbox-notice=failed reason=timeout'; return $false }
    # WaitForExit 完了後も ExitCode が未設定のケースがあるため、HasExited 確認後に再度待つ。
    if (-not $p.HasExited) { $p.WaitForExit(1000) | Out-Null }
    $exitCode = $p.ExitCode
    if ($exitCode -ne 0) { Write-Event ('WARN kim-inbox-notice=failed exit={0}' -f $exitCode); return $false }
    $p.Close()
    Write-Event 'kim-inbox-notice=stacked'
    return $true
  } catch { Write-Event ('WARN kim-inbox-notice=failed reason={0}' -f $_.Exception.Message); return $false }
  finally { if (Test-Path -LiteralPath $bodyFile) { Remove-Item -LiteralPath $bodyFile -Force -ErrorAction SilentlyContinue } }
}

function Invoke-BackupPrivate([string]$RcloneExe, [string]$Destination) {
  if ($DryRun -or $localFallback) { return }
  $reason = 'mkdir'
  try {
    if ($Destination) {
      & $RcloneExe mkdir $Destination --retries 1 --max-duration 60s 2>$null | Out-Null
      if ($LASTEXITCODE -ne 0) { throw 'mkdir' }
    }
    $reason = 'owner-unavailable'
    $owner = $env:GOOGLE_IMPERSONATE
    if (-not $owner) { $owner = & git -C $PSScriptRoot config user.email 2>$null }
    if ($owner -notmatch '^[^\s@]+@[^\s@]+$') { throw 'owner' }
    $reason = 'check-error'
    $nodeExe = (Get-Command node -CommandType Application -ErrorAction Stop | Where-Object Extension -eq '.exe' | Select-Object -First 1).Source
    $line = & $nodeExe (Join-Path $PSScriptRoot 'backup-private.mjs') --owner $owner 2>$null
    $exitCode = $LASTEXITCODE
    $result = $line | ConvertFrom-Json
    if ($result.reason -match '^(http-[45]\d\d|timeout)$') { $reason = $result.reason }
    elseif ($result.folders -eq 0) { $reason = 'folder-not-found' }
    elseif ($result.remaining -gt 0) { $reason = 'domain-remains' }
    if ($exitCode -ne 0 -or -not $result.ok) { throw 'check' }
    Write-Event ('backup-private folders={0} removed={1} pending={2} descendantDomain={3} anyoneShared={4}' -f $result.folders, $result.removed, $result.pending, $result.descendantDomain, $result.anyoneShared)
    if ($result.pending -gt 0) { $reason = 'pending' }
    elseif ($result.descendantDomain -gt 0) { $reason = 'descendant-domain' }
    elseif ($result.anyoneShared -gt 0) { $reason = 'anyone-shared' }
    else { return }
  } catch {
    Write-Event ('WARN backup-private=failed reason={0}' -f $reason)
  }
  try {
    [void](Push-KimInboxInfo ('【要確認】{0} の Claude-Backups の非公開を確認できません（{1}）。バックアップは続行します。' -f $hostname, $reason))
  } catch { Write-Event 'WARN kim-inbox-notice=failed reason=backup-private' }
}

function Stop-DriveNotAvailable {
  Install-GoogleDriveIfMissing
  $state = Read-BackupState
  $nowUtc = (Get-Date).ToUniversalTime()
  $notifyDue = $true
  if ($state.lastDriveMissingNotifyUtc) {
    try { $notifyDue = (($nowUtc - [DateTime]::Parse([string]$state.lastDriveMissingNotifyUtc).ToUniversalTime()).TotalDays -ge 7) } catch {}
  }
  $notified = $false
  $inboxNotified = $false
  if ($notifyDue) {
    $message = '📦 このPC（{0}）の Claude 環境バックアップは、Google Drive デスクトップが入っていないか、ログインされていないため動いていません。準備は1回だけ: ① https://www.google.com/drive/download/ から「パソコン版ドライブ」を入れる ② 会社の Google アカウントでログインする。翌日から自動でバックアップされます。' -f $hostname
    $notified = [bool](Send-Discord $message)
    $inboxNotified = [bool](Push-KimInboxInfo ('【要対応】{0} の Claude 環境バックアップが止まっています。Google Drive デスクトップが未導入（または未ログイン）のためです。導入はそのPCで https://www.google.com/drive/download/ から「パソコン版ドライブ」を入れ、会社の Google アカウントでログインするだけです（翌日から自動バックアップ再開）。' -f $hostname))
    if ($notified -or $inboxNotified) { $state['lastDriveMissingNotifyUtc'] = $nowUtc.ToString('o'); Write-BackupState $state }
  }
  Write-Event ('WARN drive-not-available notified={0} inbox={1}' -f $notified.ToString().ToLowerInvariant(), $inboxNotified.ToString().ToLowerInvariant())
  exit 1
}

function Find-GoogleDrive {
  $candidates = @(Get-PSDrive -PSProvider FileSystem -ErrorAction SilentlyContinue)
  foreach ($drive in $candidates) {
    $description = [string]$drive.Description
    if ($description -eq 'Google Drive') { return $drive.Root }
  }
  foreach ($drive in $candidates) {
    if ((Test-Path -LiteralPath (Join-Path $drive.Root 'マイドライブ')) -or (Test-Path -LiteralPath (Join-Path $drive.Root 'My Drive'))) { return $drive.Root }
  }
  if (Test-Path -LiteralPath 'H:\') { return 'H:\' }
  return $null
}

function Get-PreviousSuccess {
  $state = Read-BackupState
  if ($state.lastSuccessUtc) { try { return [DateTime]::Parse([string]$state.lastSuccessUtc).ToUniversalTime() } catch {} }
  return $null
}

function Copy-HomeFileWithRetry([string]$Source, [string]$Destination, [int]$MaxRetries = 2, [switch]$WarnOnly) {
  # 前日のコピーを今日取得したものと誤認しないよう、存在確認より先に消す。
  if (Test-Path -LiteralPath $Destination) { Remove-Item -LiteralPath $Destination -Force }
  if (-not (Test-Path -LiteralPath $Source)) {
    Write-Event ('WARN home-file=skipped source={0} reason=not-found' -f $Source)
    return $false
  }

  for ($attempt = 1; $attempt -le ($MaxRetries + 1); $attempt++) {
    Assert-WorkingSpace
    try {
      Copy-Item -LiteralPath $Source -Destination $Destination -Force -ErrorAction Stop
      Write-Event ('home-file-copied source={0} attempt={1}' -f $Source, $attempt)
      return $true
    } catch {
      if ($attempt -le $MaxRetries) {
        Write-Event ('WARN home-file-copy-retry source={0} attempt={1} reason={2}' -f $Source, $attempt, $_.Exception.Message)
        Start-Sleep -Seconds 2
      } elseif ($WarnOnly) {
        Write-Event ('WARN home-file-copy-failed source={0} attempts={1} reason={2}; backup continues, but read-back will fail if this file is required' -f $Source, $attempt, $_.Exception.Message)
        return $false
      } else {
        throw
      }
    }
  }
}

function ConvertTo-ExtendedPath([string]$Path) {
  # GetFullPath は拡張プレフィックスを付ける前の末尾ドットを落とすため、絶対パスはそのまま使う。
  $isFullyQualified = [IO.Path]::IsPathRooted($Path) -and ($Path -match '^(?:[A-Za-z]:\\|\\\\)')
  $absolutePath = if ($isFullyQualified) { $Path } else { [IO.Path]::GetFullPath($Path) }
  if ($absolutePath.StartsWith('\\?\')) { return $absolutePath }
  if ($absolutePath.StartsWith('\\')) { return '\\?\UNC\' + $absolutePath.Substring(2) }
  return '\\?\' + $absolutePath
}

function Test-ExtendedPath([string]$Path) {
  $extendedPath = ConvertTo-ExtendedPath $Path
  return [IO.File]::Exists($extendedPath) -or [IO.Directory]::Exists($extendedPath)
}

function Invoke-OptionalMirror([string]$Source, [string]$Destination, [string[]]$ExtraExcludeDirs = @(), [string[]]$ExtraExcludeFiles = @()) {
  if (-not (Test-Path -LiteralPath $Source)) {
    if (Test-Path -LiteralPath $Destination) { Remove-Item -LiteralPath $Destination -Recurse -Force }
    Write-Event ('WARN home-directory=skipped source={0} reason=not-found' -f $Source)
    return 'skipped'
  }
  New-Item -ItemType Directory -Path $Destination -Force | Out-Null
  $dirs = @('cache', 'shell-snapshots', 'statsig', '__pycache__', 'ide', 'node_modules', '.git') + $ExtraExcludeDirs
  $files = @('*.tmp', '*.lock', '*.tmp[0-9]*', '*.heartbeat') + $ExtraExcludeFiles
  $args = @($Source, $Destination, '/MIR', '/R:2', '/W:2', '/XJ', '/NP', '/NFL', '/NDL', '/NJH', '/NJS', '/XD') + $dirs + @('/XF') + $files
  $code = (Invoke-GuardedMirror $args).Code
  if ($code -ge 8) { Write-Event ('WARN home-directory-copy-failed source={0} exit={1}' -f $Source, $code) }
  return $code
}

function Repair-StagingNames {
  $renamedFile = Join-Path $stagingHomeDir 'renamed-files.txt'
  if (Test-Path -LiteralPath $renamedFile) { Remove-Item -LiteralPath $renamedFile -Force }

  # Windows 予約デバイス名（大文字小文字を問わず、拡張子の有無・末尾ドットも含む）
  $deviceNames = [System.Collections.Generic.HashSet[string]]@(
    'con', 'prn', 'aux', 'nul',
    'com1','com2','com3','com4','com5','com6','com7','com8','com9',
    'lpt1','lpt2','lpt3','lpt4','lpt5','lpt6','lpt7','lpt8','lpt9'
  )
  $devicePattern = '^(?:' + ($deviceNames -join '|') + ')(?:\..*)?$'

  # 子を先に処理すれば、親ディレクトリの改名で未処理の子のパスが変わらない。
  $unsafeItems = @(Get-ChildItem -LiteralPath $stagingDir -Recurse -Force | Where-Object {
    $_.Name -match '[\. \u3000]+$' -or $_.Name -match $devicePattern
  } | Sort-Object { $_.FullName.Length } -Descending)
  $renamed = New-Object System.Collections.Generic.List[string]

  foreach ($item in $unsafeItems) {
    $oldName = $item.Name
    $isDeviceName = $oldName -match $devicePattern
    # 末尾ドット名では FileSystemInfo.Parent 自体が Win32 正規化で null になりうる。
    $parentPath = $item.FullName.Substring(0, $item.FullName.Length - $oldName.Length).TrimEnd('\')
    if ($isDeviceName) {
      $dotIndex = $oldName.IndexOf('.')
      if ($dotIndex -ge 0) {
        $safeName = '_' + $oldName.Substring($dotIndex)
      } else {
        $safeName = '_' + $oldName
      }
    } else {
      $trailingLength = ([regex]::Match($oldName, '[\. \u3000]+$')).Length
      $safeName = $oldName.Substring(0, $oldName.Length - $trailingLength) + ('_' * $trailingLength)
    }
    $destination = Join-Path $parentPath $safeName
    $suffix = 1
    while (Test-ExtendedPath $destination) {
      $destination = Join-Path $parentPath ('{0}-{1}' -f $safeName, $suffix)
      $suffix++
    }

    $sourceExtended = ConvertTo-ExtendedPath $item.FullName
    $destinationExtended = ConvertTo-ExtendedPath $destination
    if ($item.PSIsContainer) {
      [IO.Directory]::Move($sourceExtended, $destinationExtended)
    } else {
      [IO.File]::Move($sourceExtended, $destinationExtended)
    }
    $renamed.Add(('{0} → {1}' -f $oldName, [IO.Path]::GetFileName($destination)))
  }

  if ($renamed.Count -gt 0) {
    [IO.File]::WriteAllLines($renamedFile, $renamed, (New-Object Text.UTF8Encoding($false)))
  }
  Write-Event ('sanitized-names count={0}' -f $renamed.Count)
}

function Resolve-StagingDir {
  <#
    .SYNOPSIS
      Determines the staging directory path. Priority:
        1. env CLAUDE_BACKUP_STAGING
        2. <localBackupDir>\.claude-backup-staging
        3. $env:LOCALAPPDATA\claude-backup-staging (traditional)
  #>
  param([string]$localBackupDir)

  # Priority 1: explicit env override
  if ($env:CLAUDE_BACKUP_STAGING) {
    $dir = $env:CLAUDE_BACKUP_STAGING.Trim()
    Write-Event ('plan staging-drive={0} reason=env-override' -f $dir)
    return $dir
  }

  # Priority 2: same drive as local backup directory.
  # Drive のマウント状況や localFallback 分岐に依存せず、ローカル保存先から直接ドライブを取る
  # （依存すると DryRun で永久にこの分岐が検証できない）。
  if ($localBackupDir) {
    $localBackupRoot = [IO.Path]::GetPathRoot($localBackupDir)
    if ($localBackupRoot -and (Test-Path -LiteralPath $localBackupRoot)) {
      # Keep the working tree under the configured backup directory.  A drive-root
      # sibling (for example C:\claude-backup-staging) can be readable while file
      # creation beside it is denied to a limited scheduled-task principal.
      $candidate = Join-Path $localBackupDir '.claude-backup-staging'
      try {
        if (-not (Test-Path -LiteralPath $candidate)) {
          New-Item -ItemType Directory -Path $candidate -Force -ErrorAction Stop | Out-Null
        }
        Write-Event ('plan staging-drive={0} reason=local-fallback-drive' -f $candidate)
        return $candidate
      } catch {
        Write-Event ('WARN staging-drive-candidate=unavailable path={0} reason=write-test-failed' -f $candidate)
      }
    } else {
      Write-Event ('WARN staging-drive-candidate=skipped root={0} reason=local-backup-drive-not-found' -f $localBackupRoot)
    }
  }

  # Priority 3: fallback to traditional LOCALAPPDATA
  $fallback = $script:stagingDirRaw
  Write-Event ('plan staging-drive={0} reason=localappdata-fallback' -f $fallback)
  return $fallback
}

try {
  Write-Event ('start dryRun={0} source={1}' -f $DryRun.IsPresent, $claudeDir)
  if (-not (Test-Path -LiteralPath $claudeDir)) { throw "バックアップ元がありません: $claudeDir" }
  if (-not (Test-Path -LiteralPath $restoreSource)) { throw "復元手順書がありません: $restoreSource" }

  $driveProcess = Get-Process -Name 'GoogleDriveFS' -ErrorAction SilentlyContinue
  $driveRoot = Find-GoogleDrive
  $rcloneRemote = Get-RcloneRemoteName
  if ($DryRun -and -not $driveRoot) {
    if ($rcloneRemote) { Write-Event ('plan rclone-fallback=available remote={0}' -f $rcloneRemote) }
    $driveRoot = 'H:\'
    Write-Event 'plan drive-root=H:\ reason=no-mounted-drive-dry-run-fallback'
  }
  $useRclone = (-not $driveProcess -or -not $driveRoot) -and $rcloneRemote
  $localFallback = $false
  $localBackupDir = if ($env:CLAUDE_BACKUP_LOCAL_DIR) { $env:CLAUDE_BACKUP_LOCAL_DIR } else { Join-Path $env:USERPROFILE 'claude-backups' }
  if (-not $DryRun -and -not $driveRoot -and -not $useRclone) {
    $localFallback = $true
    $localBackupRoot = [IO.Path]::GetPathRoot($localBackupDir)
    if (-not (Test-Path -LiteralPath $localBackupRoot)) {
      $localFallback = $false
      $script:localBackupDrive = $null
      Write-Event ('WARN local-fallback=unavailable root={0} reason=drive-not-found' -f $localBackupRoot)
      Stop-DriveNotAvailable
    } else {
      $script:localBackupDrive = $localBackupRoot
      Write-Event ('plan local-fallback path={0}' -f $localBackupDir)
    }
  }
  if (-not $driveRoot -and -not $useRclone -and -not $localFallback) { throw 'Google Drive のマウントも rclone リモートも利用できません' }
  if (-not $driveRoot -and ($useRclone -or $localFallback)) { $driveRoot = 'H:\' }

  # Resolve staging directory and set sub-paths
  $script:stagingDir = Resolve-StagingDir -LocalBackupDir ($localBackupDir.Trim())
  $stagingRoot = $script:stagingDir
  $runId = [guid]::NewGuid().ToString('N')
  $script:stagingDir = Join-Path $stagingRoot "run-$runId"
  $stagingClaudeDir = Join-Path $script:stagingDir '.claude'
  $stagingHomeDir = Join-Path $script:stagingDir 'home'
  $stagingCodexDir = Join-Path $stagingHomeDir '.codex'
  # zip はステージングと同じドライブ・ただしステージングの「外」に置く。
  # 中に置くと CreateFromDirectory が作成中の zip 自身を列挙してしまう。
  $localZip = if ($localFallback) {
    # Write the archive once, directly at its final local-fallback path.  The old
    # flow first created a multi-GB sibling of staging and then copied it again,
    # requiring space for two zip files and failing on drive-root ACLs.
    Join-Path $localBackupDir ('claude-{0}-{1}.zip' -f $hostname, (Get-Date).ToString('yyyy-MM-dd'))
  } else {
    # 転送失敗時にも日ごとに巨大な一時 zip を増やさない。
    '{0}.zip' -f $stagingRoot.TrimEnd('\')
  }
  # DryRun / useRclone / localFallback 時は Join-Path が実在ドライブを要求してクラッシュするため
  # プレースホルダパスを直書きで設定する（不存ドライブの H:\ では Join-Path が例外を投げる）。
  if ($useRclone -or $DryRun -or $localFallback) {
    $myDriveName = 'マイドライブ'
    $script:driveBackup = 'H:\マイドライブ\Claude-Backups\{0}' -f $hostname
    $driveZip = '{0}\claude-{1}-{2}.zip' -f $script:driveBackup, $hostname, (Get-Date).ToString('yyyy-MM-dd')
  } else {
    $myDriveName = if (Test-Path -LiteralPath (Join-Path $driveRoot 'マイドライブ')) { 'マイドライブ' } elseif (Test-Path -LiteralPath (Join-Path $driveRoot 'My Drive')) { 'My Drive' } else { 'マイドライブ' }
    $script:driveBackup = Join-Path (Join-Path (Join-Path $driveRoot $myDriveName) 'Claude-Backups') $hostname
    $driveZip = Join-Path $script:driveBackup ('claude-{0}-{1}.zip' -f $hostname, (Get-Date).ToString('yyyy-MM-dd'))
  }
  Write-Event ('plan staging={0} destination={1}' -f $stagingDir, $driveZip)
  Write-Event ('plan structure={0}<=~/.claude; {1}<=home files/directories/tasks/repo/npm/manifest; {2}<=~/.codex' -f $stagingClaudeDir, $stagingHomeDir, $stagingCodexDir)

  if ($DryRun) {
    Write-Event 'plan robocopy=.claude:/MIR .codex:/MIR excludedDirs=cache,shell-snapshots,statsig,__pycache__,ide,node_modules,.git,backups,Network,Sessions,Sessions_Encrypted,GPUPersistentCache,GPUCache,Code Cache,DawnGraphiteCache,DawnWebGPUCache,ShaderCache,GrShaderCache,*.runner-lock,Session Storage,synced codexExtraExcludedDirs=sessions,tmp,logs excludedFiles=*.tmp,*.lock,*.tmp[0-9]*,*.heartbeat,.fleet-mail-poll.json codexExcludedFiles=logs_*.sqlite*'
    Write-Event 'plan home-files=.claude.json(retry=2,warn-only),.claude.json.backup(optional); excludes=.claude.json.tmp.*,.bak*'
    Write-Event 'plan extras=.gitconfig,.clasprc.json,.ssh,.gemini,AppData/gh,orgiast-claude-rules,scheduled-tasks,npm-global-packages.json,backup-manifest.json'
    Write-Event 'plan restore-set=RESTORE-claude-backup.md,restore-claude-from-drive.ps1,復元する.bat'
    $backupMethod = if ($driveProcess) { 'drive' } elseif ($rcloneRemote) { 'rclone' } else { 'none' }
    Write-Event ('plan compress=local-zip copy={0} readBack=min-5000+required-core+home/backup-manifest.json+scheduled-task-if-any retention=14-days+monthly-day-1/180-days' -f $backupMethod)
    Write-Event ('complete dryRun=true elapsedSeconds={0}' -f [Math]::Round(((Get-Date) - $startedAt).TotalSeconds, 1))
    exit 0
  }

  $latestZip = Get-LatestBackupZip -LocalBackupDir $localBackupDir -StagingDir $stagingRoot -HostName $hostname -DriveDir $script:driveBackup
  $state = Read-BackupState
  $estimate = Get-SpaceEstimate $latestZip.Length $state.lastStagingBytes
  if (-not $estimate) {
    Write-Event ('SKIP reason=no-usable-zip local={0} drive={1}' -f $localBackupDir, $script:driveBackup)
    exit 2
  }
  $minFreeBytes = $MinFreeGB * 1GB
  $stagingDrive = [IO.DriveInfo]::new([IO.Path]::GetPathRoot($script:stagingDir))
  $zipDrive = [IO.DriveInfo]::new([IO.Path]::GetPathRoot($localZip))
  # 同じドライブは合算し、別ドライブに退避する場合も C: を監視する。
  $writes = @{ 'C:\' = 0L }
  $writes[$stagingDrive.Name] = $estimate.StagingBytes
  $writes[$zipDrive.Name] += $estimate.ZipBytes
  $workingDrives = @($writes.Keys | ForEach-Object { [IO.DriveInfo]::new($_) })
  Write-Event ('plan space-check required={0:N2}GB basis={1} stagingBytes={2} zipBytes={3} minFreeGB={4}' -f ($estimate.RequiredBytes / 1GB), $latestZip.FullName, $estimate.StagingBytes, $estimate.ZipBytes, $MinFreeGB)
  foreach ($drive in $workingDrives) {
    $free = $drive.AvailableFreeSpace
    $write = $writes[$drive.Name]
    if (-not (Test-BackupSpace $free $write $minFreeBytes)) {
      Write-Event ('SKIP reason=insufficient-space drive={0} freeBytes={1} writeBytes={2} projectedFreeBytes={3}' -f $drive.Name, $free, $write, ($free - $write))
      exit 2
    }
  }

  # 親ディレクトリに残る過去のファイルは削除しない。
  $partialZip = "$localZip.$runId.partial"
  [IO.Directory]::CreateDirectory($stagingRoot) | Out-Null
  $ownedDir = New-Item -ItemType Directory -Path $stagingDir -ErrorAction Stop
  try {
    New-Item -ItemType Directory -Path $stagingClaudeDir -Force | Out-Null
    New-Item -ItemType Directory -Path $stagingHomeDir -Force | Out-Null
    # Chrome 系プロファイルがブラウザ起動中に排他ロックする揮発ディレクトリ。Cookies は復元時に再ログインが必要。
    $excludeDirs = @('cache', 'shell-snapshots', 'statsig', '__pycache__', 'ide', 'node_modules', '.git',
      'backups',
      'Network', 'Sessions', 'Sessions_Encrypted', 'GPUPersistentCache', 'GPUCache', 'Code Cache',
      'DawnGraphiteCache', 'DawnWebGPUCache', 'ShaderCache', 'GrShaderCache',
      # 他ツールの短命ロックディレクトリ。コピー中に消えて robocopy が exit 9 になる。
      '*.runner-lock',
      # browser profile Session Storage dir (locked while Chrome running)
      'Session Storage',
      # plugins/synced と skills/synced は marketplace 自動同期ファイルで260字越えパスが存在し、
      # Windows CreateFromDirectory の MAX_PATH 制限(260字)に抵触する。再起動時に再ダウンロードされるためバックアップ不要。
      'synced')
    # fleet-mail removes its transient request file after each poll; copying it races with that removal.
    $excludeFiles = @('*.tmp', '*.lock', '*.tmp[0-9]*', '*.heartbeat', '.fleet-mail-poll.json',
      'LocalStorage', 'SessionStorage', 'SessionStorage-wal')
    # ~/.claude 直下の git 作業ツリーとその置き場は GitHub から再取得できるので zip に含めない。
    # 2026-11-21 実測: 除外前は staging 199,062 ファイルで zip 作成が 2 時間の上限内に終わらなかった。
    # 未コミットの作業は rescue/auto-session-* ブランチ機構が別途保全する。
    $repoContainerNames = @('tmp-worktrees', 'wt', 'worktrees', 'repo-backups')
    $repoDirsToSkip = @(Get-ChildItem -LiteralPath $claudeDir -Directory -Force -ErrorAction SilentlyContinue |
      Where-Object { (Test-Path -LiteralPath (Join-Path $_.FullName '.git')) -or ($_.Name -in $repoContainerNames) } |
      ForEach-Object { $_.FullName })
    Write-Event ('plan repo-dirs-excluded count={0} names={1}' -f $repoDirsToSkip.Count, (($repoDirsToSkip | Split-Path -Leaf) -join ','))
    $roboArgs = @($claudeDir, $stagingClaudeDir, '/MIR', '/R:2', '/W:2', '/XJ', '/NP', '/NFL', '/NDL', '/NJH', '/NJS', '/XD') + $excludeDirs + $repoDirsToSkip + @('/XF') + $excludeFiles
    $mirror = Invoke-GuardedMirror $roboArgs
    $roboOutput = $mirror.Lines
    $robocopyCode = $mirror.Code
    $robocopyErrors = @(Get-RobocopyErrors -Output $roboOutput)
    foreach ($robocopyError in $robocopyErrors) {
      Write-Event ('robocopy-errors target=~/.claude exit={0} first={1}' -f $robocopyCode, $robocopyError.Summary)
    }
    if (Test-RobocopyDiskFull -Output $roboOutput) {
      $robocopyErrorHint = if ($robocopyErrors.Count -gt 0) { ' / {0}' -f $robocopyErrors[0].Summary } else { '' }
      throw "~/.claude の空き容量不足で robocopy が失敗しました (ERROR 112)$robocopyErrorHint"
    }
    $robocopyResult = Test-RobocopyOnlyVanished -ExitCode $robocopyCode -Output $roboOutput
    if ($robocopyResult.OnlyVanished) {
      Write-Event ('WARN robocopy-vanished target=~/.claude exit={0} count={1} first={2}' -f $robocopyCode, $robocopyResult.Count, $robocopyResult.First)
    } elseif ($robocopyCode -ge 8) {
      $robocopyErrorHint = if ($robocopyErrors.Count -gt 0) { ' / {0}' -f $robocopyErrors[0].Summary } else { '' }
      throw "~/.claude の robocopy が失敗しました (exit=$robocopyCode)$robocopyErrorHint"
    }

    Copy-EntryBackups $claudeDir $stagingClaudeDir

    if (Test-Path -LiteralPath $codexDir) {
      # 実環境を確認し、設定・認証・skills/plugins は残して、再生成可能な実行履歴だけを除外する。
      $codexExcludeDirs = $excludeDirs + @('sessions', 'tmp', 'logs')
      $codexExcludeFiles = $excludeFiles + @('logs_*.sqlite*')
      $codexRoboArgs = @($codexDir, $stagingCodexDir, '/MIR', '/R:2', '/W:2', '/XJ', '/NP', '/NFL', '/NDL', '/NJH', '/NJS', '/XD') + $codexExcludeDirs + @('/XF') + $codexExcludeFiles
      $mirror = Invoke-GuardedMirror $codexRoboArgs
      $codexRoboOutput = $mirror.Lines
      $codexRobocopyCode = $mirror.Code
      $codexRoboErrors = @(Get-RobocopyErrors -Output $codexRoboOutput)
      foreach ($codexRoboError in $codexRoboErrors) {
        Write-Event ('robocopy-errors target=~/.codex exit={0} first={1}' -f $codexRobocopyCode, $codexRoboError.Summary)
      }
      if (Test-RobocopyDiskFull -Output $codexRoboOutput) {
        $codexRoboErrorHint = if ($codexRoboErrors.Count -gt 0) { ' / {0}' -f $codexRoboErrors[0].Summary } else { '' }
        throw "~/.codex の空き容量不足で robocopy が失敗しました (ERROR 112)$codexRoboErrorHint"
      }
      $codexRobocopyResult = Test-RobocopyOnlyVanished -ExitCode $codexRobocopyCode -Output $codexRoboOutput
      if ($codexRobocopyResult.OnlyVanished) {
        Write-Event ('WARN robocopy-vanished target=~/.codex exit={0} count={1} first={2}' -f $codexRobocopyCode, $codexRobocopyResult.Count, $codexRobocopyResult.First)
      } elseif ($codexRobocopyCode -ge 8) {
        $codexRoboErrorHint = if ($codexRoboErrors.Count -gt 0) { ' / {0}' -f $codexRoboErrors[0].Summary } else { '' }
        throw "~/.codex の robocopy が失敗しました (exit=$codexRobocopyCode)$codexRoboErrorHint"
      }
    } else {
      $codexRobocopyCode = 'skipped'
      if (Test-Path -LiteralPath $stagingCodexDir) { Remove-Item -LiteralPath $stagingCodexDir -Recurse -Force }
      Write-Event ('WARN codex-mirror=skipped reason=not-found source={0}' -f $codexDir)
    }

    Copy-HomeFileWithRetry -Source $claudeJson -Destination (Join-Path $stagingHomeDir '.claude.json') -MaxRetries 2 -WarnOnly | Out-Null
    # 復元に必須なのは home/.claude.json のみなので、補助バックアップのロックでは処理を止めない。
    Copy-HomeFileWithRetry -Source $claudeJsonBackup -Destination (Join-Path $stagingHomeDir '.claude.json.backup') -MaxRetries 2 -WarnOnly | Out-Null
    Copy-HomeFileWithRetry -Source (Join-Path $env:USERPROFILE '.gitconfig') -Destination (Join-Path $stagingHomeDir '.gitconfig') -MaxRetries 2 -WarnOnly | Out-Null
    Copy-HomeFileWithRetry -Source (Join-Path $env:USERPROFILE '.clasprc.json') -Destination (Join-Path $stagingHomeDir '.clasprc.json') -MaxRetries 2 -WarnOnly | Out-Null
    Invoke-OptionalMirror (Join-Path $env:USERPROFILE '.ssh') (Join-Path $stagingHomeDir '.ssh') | Out-Null
    Invoke-OptionalMirror (Join-Path $env:USERPROFILE '.gemini') (Join-Path $stagingHomeDir '.gemini') @('tmp', 'history', 'antigravity-cli') @('*.log', '*.bak*', '*.tmp.*') | Out-Null
    $ghSource = if ($env:APPDATA) { Join-Path $env:APPDATA 'gh' } else { $null }
    if ($ghSource) { Invoke-OptionalMirror $ghSource (Join-Path $stagingHomeDir 'AppData\gh') | Out-Null }

    Invoke-OptionalMirror $repoDir (Join-Path $stagingHomeDir 'orgiast-claude-rules') @('.git', 'node_modules') | Out-Null
    $gitInfo = Join-Path $stagingHomeDir 'orgiast-claude-rules.git-info.txt'
    if (Test-Path -LiteralPath $gitInfo) { Remove-Item -LiteralPath $gitInfo -Force }
    if ((Get-Command git -ErrorAction SilentlyContinue) -and (Test-Path -LiteralPath (Join-Path $repoDir '.git'))) {
      @('remote -v:') + @(git -C $repoDir remote -v) + @('branch:', (git -C $repoDir branch --show-current), 'head:', (git -C $repoDir rev-parse HEAD), 'status --short:') + @(git -C $repoDir status --short) | Set-Content -LiteralPath $gitInfo -Encoding UTF8
    } else { Write-Event 'WARN repo-git-info=skipped reason=git-or-repository-not-found' }

    $tasksDir = Join-Path $stagingHomeDir 'scheduled-tasks'
    if (Test-Path -LiteralPath $tasksDir) { Remove-Item -LiteralPath $tasksDir -Recurse -Force }
    New-Item -ItemType Directory -Path $tasksDir -Force | Out-Null
    $taskCount = 0
    try {
      foreach ($task in @(Get-ScheduledTask | Where-Object { $_.TaskName -match '^(Orgiast|Claude)' })) {
        $safeTaskName = $task.TaskName -replace '[\\/:*?"<>|]', '_'
        Export-ScheduledTask -TaskName $task.TaskName -TaskPath $task.TaskPath | Set-Content -LiteralPath (Join-Path $tasksDir ($safeTaskName + '.xml')) -Encoding Unicode
        $taskCount++
      }
    } catch { Write-Event ('WARN tasks-export-failed reason={0}' -f $_.Exception.Message) }
    Write-Event ('tasks-exported count={0}' -f $taskCount)
    if ($taskCount -eq 0) { Write-Event 'WARN tasks-exported count=0' }

    $npmPackages = @{}
    if (Get-Command npm -ErrorAction SilentlyContinue) {
      try {
        $npmResult = (& npm ls -g --depth=0 --json 2>$null | Out-String) | ConvertFrom-Json
        if ($npmResult.dependencies) { foreach ($property in $npmResult.dependencies.PSObject.Properties) { $npmPackages[$property.Name] = [string]$property.Value.version } }
        $npmPackages | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $stagingHomeDir 'npm-global-packages.json') -Encoding UTF8
      } catch { Write-Event ('WARN npm-global-list=skipped reason={0}' -f $_.Exception.Message) }
    } else { Write-Event 'WARN npm-global-list=skipped reason=npm-not-found' }
    $nodeVersion = if (Get-Command node -ErrorAction SilentlyContinue) { [string](& $(if (($orgiastNodeExe = (Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Where-Object Extension -eq '.exe' | Select-Object -First 1).Source)) { $orgiastNodeExe } else { "$env:ProgramFiles\nodejs\node.exe" }) --version 2>$null) } else { $null }
    $claudeVersion = if (Get-Command claude -ErrorAction SilentlyContinue) { try { [string](& claude --version 2>$null) } catch { $null } } else { $null }
    [ordered]@{ hostname=$hostname; userName=$env:USERNAME; userProfile=$env:USERPROFILE; createdAt=(Get-Date).ToString('o'); nodeVersion=$nodeVersion; claudeVersion=$claudeVersion; pwshVersion=$PSVersionTable.PSVersion.ToString(); taskCount=$taskCount; npmGlobalCount=$npmPackages.Count; scriptVersion='2' } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $stagingHomeDir 'backup-manifest.json') -Encoding UTF8
    Assert-WorkingSpace
    $stats = Get-ChildItem -LiteralPath $stagingDir -File -Recurse -Force | Measure-Object -Property Length -Sum
    $state['lastStagingBytes'] = [long]$stats.Sum
    Write-BackupState $state
    Write-Event ('mirror-complete claudeRobocopyExit={0} codexRobocopyExit={1} stagedFiles={2} stagedBytes={3}' -f $robocopyCode, $codexRobocopyCode, $stats.Count, $stats.Sum)
    Assert-WorkingSpace
    Repair-StagingNames
    Assert-WorkingSpace

    if (-not (Test-BackupSpace $zipDrive.AvailableFreeSpace $estimate.ZipBytes $minFreeBytes)) {
      throw 'zip 出力先ドライブの空き容量が不足しています'
    }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    # 同期圧縮中も親が監視できるようにする。パスは子の環境変数で渡す。
    $zipCommand = {
      $ErrorActionPreference = 'Stop'
      Add-Type -AssemblyName System.IO.Compression.FileSystem
      [IO.Compression.ZipFile]::CreateFromDirectory($env:BACKUP_SOURCE, $env:BACKUP_PARTIAL, [IO.Compression.CompressionLevel]::Optimal, $false)
    }
    $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($zipCommand.ToString()))
    $info = [Diagnostics.ProcessStartInfo]::new((Get-Process -Id $PID).Path, "-NoProfile -NonInteractive -EncodedCommand $encoded")
    $info.EnvironmentVariables['BACKUP_SOURCE'] = ConvertTo-ExtendedPath $stagingDir
    $info.EnvironmentVariables['BACKUP_PARTIAL'] = ConvertTo-ExtendedPath $partialZip
    $zipResult = Invoke-GuardedProcess $info
    if ($zipResult.Code -ne 0) { throw ('zip failed: ' + ($zipResult.Lines -join ' ')) }
    Move-Item -LiteralPath $partialZip -Destination $localZip -Force
    $zipSize = (Get-Item -LiteralPath $localZip).Length
    Write-Event ('zip-created bytes={0}' -f $zipSize)
  } finally {
    try {
      if (Test-Path -LiteralPath $partialZip) { Remove-Item -LiteralPath $partialZip -Force }
    } finally {
      Remove-Item -LiteralPath $ownedDir.FullName -Recurse -Force
      Write-Event ('cleared-staging path={0}' -f $ownedDir.FullName)
    }
  }

  if ($localFallback) {
    # Local fallback: Drive/rclone 共に使えないためローカル退避先へ書く
    New-Item -ItemType Directory -Path $localBackupDir -Force | Out-Null
    $backupFileName = 'claude-{0}-{1}.zip' -f $hostname, (Get-Date).ToString('yyyy-MM-dd')
    $localZipDest = Join-Path $localBackupDir $backupFileName
    Copy-Item -LiteralPath $restoreSource -Destination (Join-Path $localBackupDir 'RESTORE-claude-backup.md') -Force
    foreach ($restoreFile in @($restoreScriptSource, $restoreLauncherSource)) {
      if (Test-Path -LiteralPath $restoreFile) { Copy-Item -LiteralPath $restoreFile -Destination (Join-Path $localBackupDir ([IO.Path]::GetFileName($restoreFile))) -Force }
      else { Write-Event ('WARN restore-set-copy=skipped source={0} reason=not-found' -f $restoreFile) }
    }

    $archive = [IO.Compression.ZipFile]::OpenRead($localZipDest)
    try {
      $names = @($archive.Entries | ForEach-Object { $_.FullName.Replace('\', '/') })
      $hasClaude = @($names | Where-Object { $_ -eq '.claude/CLAUDE.md' }).Count -gt 0
      $hasSettings = @($names | Where-Object { $_ -eq '.claude/settings.json' }).Count -gt 0
      $hasProjects = @($names | Where-Object { $_ -like '.claude/projects/*' }).Count -gt 0
      $hasClaudeJson = @($names | Where-Object { $_ -eq 'home/.claude.json' }).Count -gt 0
      $hasManifest = @($names | Where-Object { $_ -eq 'home/backup-manifest.json' }).Count -gt 0
      $hasBackupTask = @($names | Where-Object { $_ -eq 'home/scheduled-tasks/ClaudeDailyDriveBackup.xml' }).Count -gt 0
      $taskRequirementMet = ($taskCount -eq 0) -or $hasBackupTask
      if ($names.Count -lt 5000 -or -not $hasClaude -or -not $hasSettings -or -not $hasProjects -or -not $hasClaudeJson -or -not $hasManifest -or -not $taskRequirementMet) {
        $claudeJsonHint = if (-not $hasClaudeJson) { ' Claude Code が書き込み中で .claude.json を取得できなかった可能性があります。' } else { '' }
        throw ('read-back 不合格 entries={0} .claude/CLAUDE.md={1} .claude/settings.json={2} .claude/projects={3} home/.claude.json={4} manifest={5} backupTask={6}.{7}' -f $names.Count, $hasClaude, $hasSettings, $hasProjects, $hasClaudeJson, $hasManifest, $taskRequirementMet, $claudeJsonHint)
      }
      Write-Event ('verified entries={0} .claude/CLAUDE.md={1} .claude/settings.json={2} .claude/projects={3} home/.claude.json={4} manifest={5} backupTask={6}' -f $names.Count, $hasClaude, $hasSettings, $hasProjects, $hasClaudeJson, $hasManifest, $taskRequirementMet)
    } finally { $archive.Dispose() }
    # ローカル退避ではローテーションは行わない（ファイル削除は人の許可が必要）。
    Write-Event ('local-fallback=ok path={0} reason=drive-not-available' -f $localBackupDir)
  } elseif ($useRclone) {
    # Rclone fallback path: upload zip and restore files to rclone remote
    $rcloneZipName = 'claude-{0}-{1}.zip' -f $hostname, (Get-Date).ToString('yyyy-MM-dd')
    $rcloneDest = '{0}:Claude-Backups/{1}/' -f $rcloneRemote, $hostname
    $rcloneExePath = Get-RcloneExe
    Invoke-BackupPrivate -RcloneExe $rcloneExePath -Destination $rcloneDest

    if ($rcloneExePath -and (Test-Path -LiteralPath $restoreSource)) {
      & $rcloneExePath copy $restoreSource $rcloneDest 2>$null | Out-Null
      Write-Event ('rclone-restore-set-copied url={0}' -f $restoreSource)
    }
    foreach ($restoreFile in @($restoreScriptSource, $restoreLauncherSource)) {
      if ($rcloneExePath -and (Test-Path -LiteralPath $restoreFile)) {
        & $rcloneExePath copy $restoreFile $rcloneDest 2>$null | Out-Null
      } else { Write-Event ('WARN rclone-restore-set-copy=skipped source={0} reason=not-found' -f $restoreFile) }
    }

    if (-not (Send-ToRclone -ZipPath $localZip -RemoteName $rcloneRemote -HostName $hostname -ZipName $rcloneZipName)) {
      throw 'rclone へのバックアップコピーに失敗しました'
    }
    $script:driveZipWritten = $true

    if (-not (Test-RcloneBackup -RemoteName $rcloneRemote -HostName $hostname -ZipName $rcloneZipName -ExpectedSize $zipSize)) {
      throw 'rclone バックアップの読み戻し検証に失敗しました'
    }

    Remove-OldRcloneBackups -RemoteName $rcloneRemote -HostName $hostname

    $names = @()  # for state saving below
  } else {
    # Drive path: copy/verify/retention on Google Drive mount
    New-Item -ItemType Directory -Path $script:driveBackup -Force | Out-Null
    Invoke-BackupPrivate
    Copy-Item -LiteralPath $localZip -Destination $driveZip -Force
    $script:driveZipWritten = $true
    Copy-Item -LiteralPath $restoreSource -Destination (Join-Path $script:driveBackup 'RESTORE-claude-backup.md') -Force
    foreach ($restoreFile in @($restoreScriptSource, $restoreLauncherSource)) {
      if (Test-Path -LiteralPath $restoreFile) { Copy-Item -LiteralPath $restoreFile -Destination (Join-Path $script:driveBackup ([IO.Path]::GetFileName($restoreFile))) -Force }
      else { Write-Event ('WARN restore-set-copy=skipped source={0} reason=not-found' -f $restoreFile) }
    }

    $archive = [IO.Compression.ZipFile]::OpenRead($driveZip)
    try {
      $names = @($archive.Entries | ForEach-Object { $_.FullName.Replace('\', '/') })
      $hasClaude = @($names | Where-Object { $_ -eq '.claude/CLAUDE.md' }).Count -gt 0
      $hasSettings = @($names | Where-Object { $_ -eq '.claude/settings.json' }).Count -gt 0
      $hasProjects = @($names | Where-Object { $_ -like '.claude/projects/*' }).Count -gt 0
      $hasClaudeJson = @($names | Where-Object { $_ -eq 'home/.claude.json' }).Count -gt 0
      $hasManifest = @($names | Where-Object { $_ -eq 'home/backup-manifest.json' }).Count -gt 0
      $hasBackupTask = @($names | Where-Object { $_ -eq 'home/scheduled-tasks/ClaudeDailyDriveBackup.xml' }).Count -gt 0
      $taskRequirementMet = ($taskCount -eq 0) -or $hasBackupTask
      if ($names.Count -lt 5000 -or -not $hasClaude -or -not $hasSettings -or -not $hasProjects -or -not $hasClaudeJson -or -not $hasManifest -or -not $taskRequirementMet) {
        $claudeJsonHint = if (-not $hasClaudeJson) { ' Claude Code が書き込み中で .claude.json を取得できなかった可能性があります。' } else { '' }
        throw ('read-back 不合格 entries={0} .claude/CLAUDE.md={1} .claude/settings.json={2} .claude/projects={3} home/.claude.json={4} manifest={5} backupTask={6}.{7}' -f $names.Count, $hasClaude, $hasSettings, $hasProjects, $hasClaudeJson, $hasManifest, $taskRequirementMet, $claudeJsonHint)
      }
      Write-Event ('verified entries={0} .claude/CLAUDE.md={1} .claude/settings.json={2} .claude/projects={3} home/.claude.json={4} manifest={5} backupTask={6}' -f $names.Count, $hasClaude, $hasSettings, $hasProjects, $hasClaudeJson, $hasManifest, $taskRequirementMet)
    } finally { $archive.Dispose() }

    $today = (Get-Date).Date
    foreach ($file in @(Get-ChildItem -LiteralPath $script:driveBackup -File -Filter ('claude-{0}-*.zip' -f $hostname))) {
      if ($file.Name -notmatch '^claude-.+-(\d{4}-\d{2}-\d{2})\.zip$') { continue }
      $backupDate = [DateTime]::MinValue
      if (-not [DateTime]::TryParseExact($Matches[1], 'yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::None, [ref]$backupDate)) { continue }
      $age = ($today - $backupDate.Date).TotalDays
      $delete = ($age -gt 180) -or ($age -gt 14 -and $backupDate.Day -ne 1)
      if ($delete) { Remove-Item -LiteralPath $file.FullName -Force; Write-Event ('retention-deleted file={0}' -f $file.Name) }
    }
  }

  $previousSuccess = Get-PreviousSuccess
  $nowUtc = (Get-Date).ToUniversalTime()
  $successState = Read-BackupState
  $successState['lastSuccessUtc'] = $nowUtc.ToString('o')
  $successState['lastBackup'] = if ($localFallback) { $localZipDest } else { $driveZip }
  $successState['verifiedEntries'] = $names.Count
  Write-BackupState $successState
  if ($previousSuccess -and (($nowUtc - $previousSuccess).TotalDays -ge 3)) { Send-Discord ('✅ Claude バックアップが復旧しました。PC: {0} / 前回成功: {1}' -f $hostname, $previousSuccess.ToString('yyyy-MM-dd HH:mm UTC')) }
  if (-not $localFallback) { Remove-Item -LiteralPath $localZip -Force }
  Clear-StagingContents -Path $script:stagingDir -Context 'post-run'
  Write-Event ('complete bytes={0} entries={1} elapsedSeconds={2}' -f $zipSize, $names.Count, [Math]::Round(((Get-Date) - $startedAt).TotalSeconds, 1))
  exit 0
} catch {
  $reason = $_.Exception.Message
  $badBlockCount = Get-StagingDiskBadBlockCount
  if ($null -ne $badBlockCount -and $badBlockCount -ge 1) {
    $stagingDriveLetter = [IO.Path]::GetPathRoot($script:stagingDir).TrimEnd('\').TrimEnd(':')
    $reason = 'ステージング先ディスク({0}:)に不良ブロック 24h {1}件・ディスク交換かステージング先の変更（環境変数 CLAUDE_BACKUP_STAGING）が必要 / {2}' -f $stagingDriveLetter, $badBlockCount, $reason
  }
  Write-Event ('ERROR failed reason={0} elapsedSeconds={1}' -f $reason, [Math]::Round(((Get-Date) - $startedAt).TotalSeconds, 1))
  # 検証に落ちた成果物を成功世代として残さない。
  if (-not $DryRun -and $script:driveBackup -and $script:driveZipWritten) {
    $failedZip = Join-Path $script:driveBackup ('claude-{0}-{1}.zip' -f $hostname, (Get-Date).ToString('yyyy-MM-dd'))
    if (Test-Path -LiteralPath $failedZip) { Remove-Item -LiteralPath $failedZip -Force; Write-Event ('invalid-zip-deleted file={0}' -f $failedZip) }
  }
  if (-not $DryRun -and $script:stagingDir) {
    try {
      Clear-StagingContents -Path $script:stagingDir -Context 'post-run-failed'
    } catch {
      Write-Event ('WARN clear-staging-post-run=failed reason={0}' -f $_.Exception.Message)
    }
  }
  if (-not $DryRun) { Send-Discord ('🚨 Claude の Google Drive バックアップに失敗しました。PC: {0} / 理由: {1}' -f $hostname, $reason) }
  exit 1
}
