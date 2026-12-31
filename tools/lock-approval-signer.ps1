# Run ONCE as Administrator. Makes the approval public-key file read-only for the normal user so an AI cannot swap its own key.
$f = Join-Path $env:USERPROFILE '.claude\approval-signer\pub.json'
if (-not (Test-Path $f)) { Write-Host 'Register the key from the phone first (pub.json was not found).'; exit 1 }
takeown /F $f /A | Out-Null
icacls $f /inheritance:r /grant:r 'Administrators:(F)' 'SYSTEM:(F)' "$($env:USERNAME):(R)" | Out-Null
icacls (Split-Path $f) /inheritance:r /grant:r 'Administrators:(F)' 'SYSTEM:(F)' "$($env:USERNAME):(RX)" | Out-Null
icacls $f
