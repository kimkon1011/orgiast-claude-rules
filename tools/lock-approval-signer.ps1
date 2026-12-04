# 管理者として1回だけ実行する。承認用の公開鍵ファイルを、通常ユーザー（Claude Codeの実行ユーザー）が書き換えられないようにする。
# 実行後は Administrators だけが変更でき、uers は読み取りのみ。AIは公開鍵を差し替えて自分で承認を作れなくなる。
$f = Join-Path $env:USERPROFILE '.claude\approval-signer\pub.json'
if (-not (Test-Path $f)) { Write-Host '先にスマホで鍵を登録してください（pub.json がありません）'; exit 1 }
takeown /F $f /A | Out-Null
icacls $f /inheritance:r /grant:r 'Administrators:(F)' 'SYSTEM:(F)' "$($env:USERNAME):(R)" | Out-Null
icacls (Split-Path $f) /inheritance:r /grant:r 'Administrators:(F)' 'SYSTEM:(F)' "$($env:USERNAME):(RX)" | Out-Null
icacls $f
