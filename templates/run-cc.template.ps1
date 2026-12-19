<#
.SYNOPSIS
グロボ用 claude -p ランチャーテンプレート。PowerShell 5.0+ 互換。
既定モデルは opus（fable 可）。-Kind routine（定型・単純な処理）と -Model haiku の明示は haiku を通す。
sonnet は切り出した簡単な作業だけで -ModelReason 10 文字以上必須。
#>
param(
  [string]$Model = 'opus',
  [string]$ModelReason = '',
  [string]$Kind = '',
  [string]$CaseDir = ''
)

$ErrorActionPreference = 'Stop'

# ---- model policy ----
if (-not $PSBoundParameters.ContainsKey('Model') -and $Kind -eq 'routine') {
  $Model = 'haiku'
}
$rejected = $false
if ($Model -eq 'opus' -or $Model -eq 'fable' -or $Model -eq 'haiku') {
  # 許可
} elseif ($Model -eq 'sonnet') {
  if ([string]::IsNullOrEmpty($ModelReason) -or $ModelReason.Length -lt 10) {
    $rejected = $true
  }
} else {
  $rejected = $true
}

if ($rejected) {
  "REJECTED $Model without ModelReason" | Out-File -Encoding utf8 -FilePath 'STATUS-LAUNCH.txt'
  exit 2
}

# ---- usage log ----
$usageFile = [System.Environment]::GetEnvironmentVariable('CC_MODEL_USAGE_FILE')
if ([string]::IsNullOrEmpty($usageFile)) {
  $usageFile = "$env:USERPROFILE\gb-reports\model-usage.jsonl"
}
$dir = Split-Path $usageFile -Parent
if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }

$ts = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
$pc = $env:COMPUTERNAME
$logLine = [ordered]@{
  ts = $ts
  pc = $pc
  model = $Model
  reason = $ModelReason
  case = $CaseDir
} | ConvertTo-Json -Compress -Depth 3
$utf8NoBom = New-Object System.Text.UTF8Encoding $false
[System.IO.File]::AppendAllText($usageFile, $logLine + "`n", $utf8NoBom)

# ---- launch claude ----
$claudeExe = [System.Environment]::GetEnvironmentVariable('CC_CLAUDE_EXE')
if ([string]::IsNullOrEmpty($claudeExe)) {
  # 既定の探索: %LOCALAPPDATA%\claude\claude.exe など
  $candidates = @(
    "$env:LOCALAPPDATA\claude\claude.exe",
    "$env:LOCALAPPDATA\Programs\claude\claude.exe",
    "$env:PROGRAMFILES\claude\claude.exe"
  )
  foreach ($c in $candidates) {
    if (Test-Path $c) { $claudeExe = $c; break }
  }
}

if ([string]::IsNullOrEmpty($claudeExe)) {
  "ERROR: claude executable not found" | Out-File -Encoding utf8 -FilePath 'STATUS-LAUNCH.txt'
  exit 1
}

& $claudeExe -p "--model" $Model
