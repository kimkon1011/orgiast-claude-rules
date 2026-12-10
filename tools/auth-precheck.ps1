<#
auth-precheck.ps1
各PCで Claude を使わずにログイン状態を事前点検し、切れていれば自動再ログインする。
結果は %USERPROFILE%\gb-reports\auth-status-<PC>.md と Drive の gb-reports へ書く。
パスワード・トークン・認可コード・state の値は一切書かない。
#>
param(
  [switch]$CheckOnly,
  [string]$ChromeProfile = '',
  [int]$ReloginTimeoutSec = 180
)
$ErrorActionPreference = 'Continue'
$Utf8 = New-Object System.Text.UTF8Encoding $false
function Write-Utf8([string]$Path, [string]$Text) {
  $dir = Split-Path -Parent $Path
  if ($dir -and -not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  [System.IO.File]::WriteAllText($Path, $Text, $Utf8)
}
function Get-PcId {
  $n = [string]$env:COMPUTERNAME
  if ($n -match '(000|004|008|011|014|015|018|019|999)') { return $Matches[1] }
  $u = $n.ToUpper()
  if ($u -match 'KIMPC') { return '000' }
  if ($u -match 'MINPAKU') { return '004' }
  if ($u -match 'XPS') { return '008' }
  if ($u -match 'NEXT') { return '011' }
  if ($u -match 'DELL') { return '014' }
  if ($u -match 'CAFE') { return '015' }
  return $n
}
function Find-Exe([string[]]$Names) {
  foreach ($name in $Names) {
    foreach ($p in @(
      (Join-Path $env:USERPROFILE (".local\bin\$name")),
      (Join-Path $env:USERPROFILE ("bin\$name")),
      (Join-Path ${env:ProgramFiles} ("GitHub CLI\$name")),
      (Join-Path ${env:ProgramFiles} ("Git\cmd\$name"))
    )) { if ($p -and (Test-Path -LiteralPath $p)) { return $p } }
  }
  foreach ($name in $Names) {
    $cmd = Get-Command $name -ErrorAction SilentlyContinue
    if ($cmd -and $cmd.Source -and (Test-Path -LiteralPath $cmd.Source) -and -not (Test-Path -LiteralPath $cmd.Source -PathType Container)) {
      return $cmd.Source
    }
  }
  # winget package location (claude.exe), shallow
  $wingetRoot = Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages'
  if (Test-Path -LiteralPath $wingetRoot) {
    $hit = Get-ChildItem -LiteralPath $wingetRoot -Filter 'claude.exe' -Recurse -ErrorAction SilentlyContinue -Depth 3 | Select-Object -First 1
    if ($hit) { return $hit.FullName }
  }
  return $null
}
function Redact([string]$Text) {
  if ([string]::IsNullOrEmpty($Text)) { return '' }
  $s = $Text
  $s = [regex]::Replace($s, '(?i)(token|refresh_token|access_token|api[_-]?key|authorization|bearer|password|secret|client_secret)\s*[:=]\s*\S+', '$1=<redacted>')
  $s = [regex]::Replace($s, '[A-Za-z0-9_\-]{32,}', '<redacted>')
  return $s
}
function Get-ClaudeStatus {
  $exe = Find-Exe @('claude.exe','claude.cmd')
  $result = [ordered]@{ ok = $false; loggedIn = $false; authMethod = ''; email = ''; expiresAt = ''; rawSafe = ''; path = $exe; error = '' }
  if (-not $exe) { $result.error = 'claude_not_found'; return $result }
  try {
    $out = & $exe auth status 2>&1 | Out-String
    $result.rawSafe = ((Redact $out) -replace '[\r\n]+',' | ').Trim()
    $json = $null
    try { $json = $out | ConvertFrom-Json -ErrorAction Stop } catch {}
    if ($json) {
      $result.loggedIn = [bool]($json.loggedIn)
      $result.authMethod = [string]$json.authMethod
      $result.email = [string]$json.email
      $result.expiresAt = [string]$json.loginExpiresAt
      if ($result.loggedIn -and ($result.authMethod -eq 'claude.ai' -or [string]::IsNullOrEmpty($result.authMethod))) {
        $result.ok = $true
      } else {
        $result.ok = $false
      }
    } else {
      if ($out -match '"loggedIn"\s*:\s*true' -or $out -match 'Logged in') { $result.loggedIn = $true; $result.ok = $true }
    }
  } catch {
    $result.error = 'claude_status_failed'
  }
  return $result
}
function Get-GhStatus {
  $exe = Find-Exe @('gh.exe')
  $result = [ordered]@{ present = $false; loggedIn = $false; path = $exe; rawSafe = ''; error = '' }
  if (-not $exe) { $result.error = 'gh_not_found'; return $result }
  $result.present = $true
  try {
    $out = & $exe auth status 2>&1 | Out-String
    $result.rawSafe = ((Redact $out) -replace '[\r\n]+',' | ').Trim()
    if ($out -match 'Logged in to') { $result.loggedIn = $true }
  } catch { $result.error = 'gh_status_failed' }
  return $result
}
function Get-BeeperStatus {
  $result = [ordered]@{ installed = $false; running = $false }
  $dirs = @(
    (Join-Path $env:APPDATA 'BeeperTexts'),
    (Join-Path $env:APPDATA 'Beeper'),
    (Join-Path $env:LOCALAPPDATA 'Beeper')
  )
  foreach ($d in $dirs) { if (Test-Path -LiteralPath $d) { $result.installed = $true } }
  $proc = Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^(Beeper|BeeperTexts)$' }
  if ($proc) { $result.running = $true; $result.installed = $true }
  return $result
}
function Resolve-ChromeProfile([string]$Email, [string]$Override) {
  if ($Override) { return $Override }
  $cfg = Join-Path $env:USERPROFILE 'gb-tools\auth-precheck.json'
  if (Test-Path -LiteralPath $cfg) {
    try {
      $j = Get-Content -LiteralPath $cfg -Raw -Encoding UTF8 | ConvertFrom-Json
      if ($j.ChromeProfile) { return [string]$j.ChromeProfile }
    } catch {}
  }
  if ([string]::IsNullOrEmpty($Email)) { return 'Default' }
  $ls = Join-Path $env:LOCALAPPDATA 'Google\Chrome\User Data\Local State'
  if (-not (Test-Path -LiteralPath $ls)) { return 'Default' }
  try {
    $j = Get-Content -LiteralPath $ls -Raw -Encoding UTF8 | ConvertFrom-Json
    $cache = $j.profile.info_cache
    if ($cache) {
      foreach ($p in $cache.PSObject.Properties) {
        $info = $p.Value
        $userName = [string]$info.user_name
        if ($userName -and ($userName -eq $Email)) { return [string]$p.Name }
      }
    }
  } catch {}
  if (Test-Path -LiteralPath (Join-Path $env:LOCALAPPDATA 'Google\Chrome\User Data\Default')) { return 'Default' }
  return 'Default'
}
function Find-ReloginScript {
  $cands = @(
    (Join-Path $env:USERPROFILE 'gb-tools\relogin-claude.ps1'),
    (Join-Path $PSScriptRoot 'relogin-claude.ps1'),
    (Join-Path $env:USERPROFILE 'orgiast-claude-rules\tools\relogin-claude.ps1')
  )
  foreach ($c in $cands) { if ($c -and (Test-Path -LiteralPath $c)) { return $c } }
  return $null
}
function Find-GbReportsDriveDir {
  $id = '1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi'
  $cands = New-Object System.Collections.Generic.List[string]
  $cands.Add("G:\.shortcut-targets-by-id\$id\gb-reports") | Out-Null
  Get-PSDrive -PSProvider FileSystem -ErrorAction SilentlyContinue | ForEach-Object {
    $root = $_.Root
    if ($root) { $cands.Add((Join-Path $root ".shortcut-targets-by-id\$id\gb-reports")) | Out-Null }
  }
  foreach ($c in $cands) { if ($c -and (Test-Path -LiteralPath $c)) { return $c } }
  return $null
}
function Publish-Report([string]$LocalPath, [string]$Name) {
  $destDir = Find-GbReportsDriveDir
  $published = $false
  $dest = ''
  if ($destDir) {
    try {
      $dest = Join-Path $destDir $Name
      Copy-Item -LiteralPath $LocalPath -Destination $dest -Force
      $published = $true
    } catch { $published = $false }
  }
  return @{ published = $published; dest = $dest; destDir = $destDir }
}
function Remove-AlertIfAny([string]$PcId, [string]$LocalDir) {
  $name = "auth-alert-$PcId.md"
  $local = Join-Path $LocalDir $name
  if (Test-Path -LiteralPath $local) { Remove-Item -LiteralPath $local -Force -ErrorAction SilentlyContinue }
  $destDir = Find-GbReportsDriveDir
  if ($destDir) {
    $d = Join-Path $destDir $name
    if (Test-Path -LiteralPath $d) { Remove-Item -LiteralPath $d -Force -ErrorAction SilentlyContinue }
  }
}

function Test-AccessTokenPresent {
  $credPath = Join-Path $env:USERPROFILE '.claude\.credentials.json'
  if (-not (Test-Path -LiteralPath $credPath)) { return $false }
  try {
    $obj = Get-Content -LiteralPath $credPath -Raw -ErrorAction Stop | ConvertFrom-Json
    $present = -not [string]::IsNullOrWhiteSpace([string]$obj.claudeAiOauth.accessToken)
    return [bool]$present
  } catch {
    return $false
  }
}
$pc = Get-PcId
$now = Get-Date
$nowText = $now.ToString('yyyy-MM-dd HH:mm:ss')
$localDir = Join-Path $env:USERPROFILE 'gb-reports'
if (-not (Test-Path -LiteralPath $localDir)) { New-Item -ItemType Directory -Path $localDir -Force | Out-Null }

$claude = Get-ClaudeStatus
$gh = Get-GhStatus
$beeper = Get-BeeperStatus
$tokenPresent = Test-AccessTokenPresent
if ($claude.ok -and -not $tokenPresent) {
  $claude.ok = $false
  if (-not $claude.error) { $claude.error = 'accessToken_missing' }
}

$reloginRan = $false
$reloginExit = $null
$reloginResult = 'なし'
$windowTitle = ''
$reloginScript = Find-ReloginScript

if ((-not $claude.ok) -and (-not $CheckOnly)) {
  if (-not $reloginScript) {
    $reloginResult = '失敗（relogin-claude.ps1 がこのPCに無い）'
  } else {
    $profile = Resolve-ChromeProfile -Email ([string]$claude.email) -Override $ChromeProfile
    $reloginRan = $true
    $argList = @('-NoProfile','-ExecutionPolicy','Bypass','-File', $reloginScript, '-TimeoutSec', [string]$ReloginTimeoutSec)
    if ($profile) { $argList += @('-ChromeProfile', $profile) }
    if ($claude.email) { $argList += @('-Email', [string]$claude.email) }
    $logFile = Join-Path $env:TEMP ('auth-precheck-relogin-' + $pc + '.log')
    $p = Start-Process -FilePath 'powershell.exe' -ArgumentList $argList -Wait -PassThru -WindowStyle Hidden -RedirectStandardOutput $logFile -RedirectStandardError ($logFile + '.err')
    $reloginExit = $p.ExitCode
    $logSafe = ''
    try { $logSafe = Redact ((Get-Content -LiteralPath $logFile -Raw -ErrorAction SilentlyContinue)) } catch {}
    if ($logSafe -match 'PASSWORD_REQUIRED window=\[([^\]]+)\]') { $windowTitle = $Matches[1] }
    if ($reloginExit -eq 0) {
      $reloginResult = '成功'
    } elseif ($reloginExit -eq 2) {
      $reloginResult = 'パスワード要'
    } else {
      $reloginResult = '失敗'
    }
    $claude = Get-ClaudeStatus
    if ($claude.ok) { $reloginResult = '成功' }
  }
}

$claudeLabel = if ($claude.ok) { 'ログイン済み' } elseif ($reloginResult -eq '成功') { 'ログイン済み（再ログイン成功）' } elseif ($reloginResult -eq 'パスワード要') { '切れ（パスワード入力が必要）' } elseif ($claude.loggedIn) { '要確認（auth status は loggedIn だが ok ではない）' } else { '切れ' }
$ghLabel = if (-not $gh.present) { '未導入' } elseif ($gh.loggedIn) { 'ログイン済み' } else { '未ログイン' }
$beeperLabel = if ($beeper.running) { '起動中' } elseif ($beeper.installed) { '導入済み・未起動' } else { '未導入' }

$overall = '成功'
if (-not $claude.ok) {
  if ($reloginResult -eq 'パスワード要') { $overall = 'パスワードが要る' } else { $overall = '失敗' }
}

$md = @"
# auth-status-$pc

- 確認時刻: $nowText（Asia/Tokyo）
- PC: $pc（$($env:COMPUTERNAME)）
- 総合: $overall
- Claude Code: $claudeLabel
- 使用量トークン: $(if ($tokenPresent) { 'あり' } else { 'なし' })
- Claude アカウント: $(if ($claude.email) { $claude.email } else { '（表示なし）' })
- gh: $ghLabel
- Beeper: $beeperLabel
- 再ログイン実施: $reloginResult$(if ($windowTitle) { "（ウィンドウ見出し: $windowTitle）" } else { '' })
- 備考: パスワード・トークン・認可コードは書いていない。Claude は使っていない。グロボの使用量は使っていない。既存の OrgiastLoginHealth とは別に、切れを見つけたら自動再ログインまで行う。
"@

$statusName = "auth-status-$pc.md"
$localPath = Join-Path $localDir $statusName
Write-Utf8 $localPath $md
$pub = Publish-Report -LocalPath $localPath -Name $statusName

$jsonObj = [ordered]@{
  ts = $now.ToString('yyyy-MM-ddTHH:mm:ss+09:00')
  pc = $pc
  computerName = $env:COMPUTERNAME
  overall = $overall
  claude = @{ ok = [bool]$claude.ok; loggedIn = [bool]$claude.loggedIn; authMethod = [string]$claude.authMethod; email = [string]$claude.email }
  gh = @{ present = [bool]$gh.present; loggedIn = [bool]$gh.loggedIn }
  beeper = @{ installed = [bool]$beeper.installed; running = [bool]$beeper.running }
  relogin = @{ ran = [bool]$reloginRan; result = $reloginResult; exitCode = $reloginExit; windowTitle = $windowTitle }
  drivePublished = [bool]$pub.published
}
$jsonName = "auth-status-$pc.json"
$jsonPath = Join-Path $localDir $jsonName
Write-Utf8 $jsonPath ($jsonObj | ConvertTo-Json -Depth 6)
Publish-Report -LocalPath $jsonPath -Name $jsonName | Out-Null

if ($overall -eq '成功') {
  Remove-AlertIfAny -PcId $pc -LocalDir $localDir
} else {
  $alert = @"
# auth-alert-$pc

ふわへ: ${pc} のログイン事前点検の結果は「$overall」です。グロボの使用量は使わず、このPCで正規の再ログインを起こしてください。

- 確認時刻: $nowText（Asia/Tokyo）
- Claude Code: $claudeLabel
- 使用量トークン: $(if ($tokenPresent) { 'あり' } else { 'なし' })
- 再ログイン: $reloginResult$(if ($windowTitle) { "（ウィンドウ見出し: $windowTitle）" } else { '' })
- gh: $ghLabel
- Beeper: $beeperLabel

パスワード・トークン・認可コードは書かないでください。グロボのブラウザで代行しないでください。
"@
  $alertName = "auth-alert-$pc.md"
  $alertPath = Join-Path $localDir $alertName
  Write-Utf8 $alertPath $alert
  Publish-Report -LocalPath $alertPath -Name $alertName | Out-Null
}

Write-Output ("PC=" + $pc)
Write-Output ("OVERALL=" + $overall)
Write-Output ("CLAUDE=" + $claudeLabel)
Write-Output ("GH=" + $ghLabel)
Write-Output ("BEEPER=" + $beeperLabel)
Write-Output ("RELOGIN=" + $reloginResult)
Write-Output ("DRIVE_PUBLISHED=" + $pub.published)
Write-Output ("LOCAL=" + $localPath)
Write-Output 'AUTH_PRECHECK_DONE'
if ($overall -eq '成功') { exit 0 } elseif ($overall -eq 'パスワードが要る') { exit 2 } else { exit 3 }

