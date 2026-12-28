param([Parameter(Mandatory = $true)][string]$Pc)
# Drive API sync is the only writer. Do not copy through Drive for Desktop.
$script = Join-Path $env:USERPROFILE '.claude\tools\gbreports-drive-sync.mjs'
if (-not (Test-Path -LiteralPath $script)) {
  Write-Error "gbreports-drive-sync.mjs not found: $script"
  exit 2
}
$nodeExe = (Get-Command node.exe -CommandType Application -ErrorAction Stop).Source
& $nodeExe $script --pc $Pc --once
exit $LASTEXITCODE
