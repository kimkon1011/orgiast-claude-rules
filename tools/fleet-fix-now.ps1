# fleet-fix-now: そのPCで1回貼るだけで fleet-mail の受信・承諾・配布を一気に直して kim-PC へ結果を返す。
# Windows PowerShell 5.1 向け UTF-8 BOM。このスクリプトを貼った人＝そのPCの担当者の承諾（prompt）として扱う。
# 使い方（PowerShell で1行）:
#   [Net.ServicePointManager]::SecurityProtocol='Tls12'; iwr -UseBasicParsing https://raw.githubusercontent.com/kimkon1011/orgiast-claude-rules/main/tools/fleet-fix-now.ps1 -OutFile $env:TEMP\fleet-fix-now.ps1; powershell -NoProfile -ExecutionPolicy Bypass -File $env:TEMP\fleet-fix-now.ps1
param([string]$ReportTo = 'kim-PC', [switch]$NoOptin, [string]$Label = '', [string]$Enroll = '', [switch]$NoLogin)
$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$report = New-Object System.Collections.Generic.List[string]
function Say([string]$s) { Write-Host $s; $script:report.Add($s) | Out-Null }
function Tail([string]$text, [int]$n = 12) { $lines = @(($text -split "`r?`n") | Where-Object { $_ -ne '' }); if ($lines.Count -gt $n) { $lines = $lines[($lines.Count - $n)..($lines.Count - 1)] }; return ($lines -join "`n") }

$userHome = $env:USERPROFILE
$claudeDir = Join-Path $userHome '.claude'
$repo = Join-Path $claudeDir 'nightly-repo'
$repoUrl = 'https://github.com/kimkon1011/orgiast-claude-rules.git'
New-Item -ItemType Directory -Force -Path $claudeDir | Out-Null

Say ("[fleet-fix-now] version=" + $(try { (git -C (Join-Path $env:USERPROFILE '.claude\nightly-repo') log -1 --format=%h 2>$null) } catch { '?' }) + " ")
Say ("[fleet-fix-now] " + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + " hostname=" + $env:COMPUTERNAME + " user=" + $env:USERNAME + " home=" + $userHome)
$curLabel = ''
$fleetEnv = Join-Path $claudeDir 'fleet-sheet.env'
$envFile = Join-Path $claudeDir 'cost-reporter.env'
if (Test-Path $envFile) { $m0 = Select-String -Path $envFile -Pattern '^REPORTER_LABEL=(.*)$' | Select-Object -First 1; if ($m0) { $curLabel = $m0.Matches[0].Groups[1].Value.Trim() } }
Say ("label(REPORTER_LABEL)=" + $(if ($curLabel) { $curLabel } else { '(未設定 → hostname で受信)' }))
Say ("fleet-sheet.env=" + $(if (Test-Path $fleetEnv) { 'あり' } else { '無し' }))
$envFile = Join-Path $claudeDir 'cost-reporter.env'
if (Test-Path $envFile) { $m = Select-String -Path $envFile -Pattern '^REPORTER_LABEL=(.*)$' | Select-Object -First 1; if ($m) { $curLabel = $m.Matches[0].Groups[1].Value.Trim() } }
# 注意: PowerShell の変数名は大小を区別しないので、現在値は $curLabel、引数は $Label と別名にする
# 1. nightly-repo を origin/main 最新にする（PR #698 / #700 を取り込む）
$git = Get-Command git -ErrorAction SilentlyContinue
if (-not $git) {
  # cr-PC(作業用011) 2026-10-10 実測: git 無しで止まった。winget で入れて同じセッションの PATH に足す。
  Say 'git が無いので winget でインストールします（1〜3分）'
  $winget = Get-Command winget -ErrorAction SilentlyContinue
  if ($winget) { & winget install --id Git.Git -e --silent --accept-package-agreements --accept-source-agreements 2>&1 | Out-Null }
  foreach ($p in @('C:\Program Files\Git\cmd', (Join-Path $env:LOCALAPPDATA 'Programs\Git\cmd'))) { if (Test-Path $p) { $env:PATH = "$p;$env:PATH" } }
  $git = Get-Command git -ErrorAction SilentlyContinue
  Say ("git: " + $(if ($git) { 'インストール OK ' + $git.Source } else { 'インストール失敗（winget ' + $(if ($winget) { 'あり' } else { '無し' }) + '）→ zip 取得に切替' }))
}
if (-not $git) {
  # git が無くても動けるように zip で main を展開する（.git 無し＝日次 self-sync は動かないが tools は動く）
  $zip = Join-Path $env:TEMP 'orgiast-claude-rules-main.zip'
  $tmpDir = Join-Path $env:TEMP 'orgiast-claude-rules-zip'
  try {
    Invoke-WebRequest -UseBasicParsing 'https://github.com/kimkon1011/orgiast-claude-rules/archive/refs/heads/main.zip' -OutFile $zip
    if (Test-Path $tmpDir) { Remove-Item -Recurse -Force $tmpDir }
    Expand-Archive -Path $zip -DestinationPath $tmpDir -Force
    $src = Get-ChildItem $tmpDir | Select-Object -First 1
    if (Test-Path $repo) { Remove-Item -Recurse -Force $repo }
    Move-Item -Path $src.FullName -Destination $repo
    Say 'repo: zip 展開 OK（git 無し）'
  } catch { Say ('NG: zip 取得に失敗: ' + $_.Exception.Message) }
} else {
  if (-not (Test-Path (Join-Path $repo '.git'))) {
    git clone --quiet $repoUrl $repo 2>&1 | Out-Null
    Say ("repo: clone " + $(if (Test-Path (Join-Path $repo '.git')) { 'OK' } else { 'NG' }))
  } else {
    $dirty = git -C $repo status --porcelain --untracked-files=no 2>$null
    git -C $repo fetch --quiet origin main 2>&1 | Out-Null
    if ($dirty) {
        $timestamp = Get-Date -Format 'yyyy-MM-ddTHH:mm:ssZ'
        $hostname = $env:COMPUTERNAME
        git -C $repo stash push -q -m "fleet-fix-now $timestamp $hostname" 2>&1 | Out-Null
        $dirtyCount = ($dirty -split "`n" | Where-Object { $_ -ne '' } | Measure-Object).Count
        Say "repo: $dirtyCount 件の追跡ファイルを stash に退避（git -C $repo stash list で確認し git -C $repo stash pop で戻せます）"
    } else {
        $untrackedOnly = git -C $repo status --porcelain 2>$null
        if ($untrackedOnly) {
            Say 'repo: 未追跡ファイルのみのため退避不要（reset --hard では消えません）'
        }
    }
    git -C $repo checkout -q main 2>&1 | Out-Null
    git -C $repo reset -q --hard origin/main 2>&1 | Out-Null
  }
  Say ("repo: " + (git -C $repo log --oneline -1 2>$null))
}
# ラベル自動判定: fleet-pc-map.json でこの hostname に対応するラベルがあればそれを使う（2026-10-10 作業用018 の複製対策）
if (-not $Label) {
  $mapFile = Join-Path $repo 'fleet-pc-map.json'
  if (Test-Path $mapFile) {
    try {
      $map0 = Get-Content $mapFile -Raw -Encoding UTF8 | ConvertFrom-Json
      $cur0 = if ($curLabel) { $map0.PSObject.Properties | Where-Object { $_.Name -eq $curLabel } | Select-Object -First 1 } else { $null }
      if ($cur0 -and $cur0.Value.hostname -and $cur0.Value.hostname -ne $env:COMPUTERNAME) { $Label = $env:COMPUTERNAME }
    } catch { Say ('fleet-pc-map 読み込み失敗: ' + $_.Exception.Message) }
  }
}
if ($Label -and $Label -ne $curLabel) {
  $lines = @(); if (Test-Path $envFile) { $lines = @(Get-Content $envFile | Where-Object { $_ -notmatch '^REPORTER_LABEL=' }) }
  $lines += "REPORTER_LABEL=$Label"
  [IO.File]::WriteAllText($envFile, (($lines -join "`r`n") + "`r`n"), (New-Object Text.UTF8Encoding($false)))
  Say ("label: " + $(if ($curLabel) { $curLabel } else { '(未設定)' }) + " → " + $Label + " に変更")
  $curLabel = $Label
}
$fleetMail = Join-Path $repo 'tools\fleet-mail.mjs'
if (-not (Test-Path $fleetMail)) { Say "NG: $fleetMail が無いので中断"; $report -join "`n" | Out-Host; exit 1 }

# 2. 承諾ファイル（貼った本人の承諾）
$optin = Join-Path $claudeDir 'fleet-agent-optin.json'
if (-not $NoOptin) {
  node -e "const f=require('fs'),o=require('os'),p=require('path').join(o.homedir(),'.claude','fleet-agent-optin.json');let a=[];try{a=JSON.parse(f.readFileSync(p,'utf8')).accept||[]}catch{};f.writeFileSync(p,JSON.stringify({accept:[...new Set([...a,'prompt'])],acceptedAt:new Date().toISOString(),acceptedBy:o.userInfo().username+' (fleet-fix-now)'},null,2))"
}
Say ("optin(" + $optin + ")=" + $(if (Test-Path $optin) { (Get-Content $optin -Raw) -replace '\s+', ' ' } else { '無し' }))

# 3. hook・タスクの収束と受信タスクの再登録（現在のユーザーで -Force）
$setupOut = (& $(if (($orgiastNodeExe = (Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Where-Object Extension -eq '.exe' | Select-Object -First 1).Source)) { $orgiastNodeExe } else { "$env:ProgramFiles\nodejs\node.exe" }) (Join-Path $repo 'tools\setup.mjs') --converge 2>&1 | Out-String)
Say ("setup --converge: exit=" + $LASTEXITCODE + "`n" + $setupOut.TrimEnd())
$regOut = (& powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File (Join-Path $repo 'tools\register-fleet-mail.ps1') 2>&1 | Out-String)
Say ("register-fleet-mail: exit=" + $LASTEXITCODE + " " + (Tail $regOut 3))

# 4. 受信タスクの状態
$t = Get-ScheduledTask -TaskName 'OrgiastFleetMail' -ErrorAction SilentlyContinue
if ($t) {
  $i = Get-ScheduledTaskInfo -TaskName 'OrgiastFleetMail' -ErrorAction SilentlyContinue
  Say ("task OrgiastFleetMail: state=" + $t.State + " user=" + $t.Principal.UserId + " lastRun=" + $i.LastRunTime + " lastResult=" + $i.LastTaskResult + " nextRun=" + $i.NextRunTime)
} else { Say 'task OrgiastFleetMail: 未登録（register が失敗）' }

# 5. claude CLI の解決（PR #700 と同じ関数）
$exeJson = (& $(if (($orgiastNodeExe = (Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Where-Object Extension -eq '.exe' | Select-Object -First 1).Source)) { $orgiastNodeExe } else { "$env:ProgramFiles\nodejs\node.exe" }) --input-type=module -e "import('file:///' + process.argv[1].replace(/\\/g,'/')).then(m=>m.resolveClaudeExecutableFromDisk()).then(r=>console.log(JSON.stringify(r))).catch(e=>console.log('ERR '+e.message))" (Join-Path $repo 'tools\claude-exe.mjs') 2>&1 | Out-String)
Say ("claude exe: " + $exeJson.Trim())

# 5b. 熱監視タスクが無ければ登録
if (-not (Get-ScheduledTask -TaskName 'OrgiastThermalGuard' -ErrorAction SilentlyContinue)) {
  $tg = Join-Path $repo 'tools\thermal-guard.ps1'
  if (Test-Path $tg) { & powershell -NoProfile -ExecutionPolicy Bypass -File $tg -Install 2>&1 | Out-Null }
  Say ('thermal-guard: ' + $(if (Get-ScheduledTask -TaskName 'OrgiastThermalGuard' -ErrorAction SilentlyContinue) { '登録 OK' } else { '登録失敗' }))
}

# Codex は使わない（kim 2026-12-05）。ログイン補助・担当照合は廃止。

# 5d. 自己テスト: 受信タスクと同じ claude で短い応答が返るか
if ($claudeExe -and (Test-Path $claudeExe)) {
  $t = (& $claudeExe -p 'OK とだけ返してください' --model haiku --no-session-persistence 2>&1 | Out-String)
  Say ('self-test(claude -p): ' + $(if ($t -match 'OK') { 'OK' } else { 'NG ' + (Tail $t 2) }))
}

# 6. 受信を1回実行（溜まっている note/prompt を取り込み、prompt は実行して返信）
$pollOut = (& $(if (($orgiastNodeExe = (Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Where-Object Extension -eq '.exe' | Select-Object -First 1).Source)) { $orgiastNodeExe } else { "$env:ProgramFiles\nodejs\node.exe" }) $fleetMail --poll 2>&1 | Out-String)
Say ("poll: exit=" + $LASTEXITCODE + " " + (Tail $pollOut 4))
Start-ScheduledTask -TaskName 'OrgiastFleetMail' -ErrorAction SilentlyContinue

# 7. 結果を kim-PC へ送る
$reportFile = Join-Path $env:TEMP 'fleet-fix-now-report.txt'
[IO.File]::WriteAllText($reportFile, ($report -join "`n"), (New-Object Text.UTF8Encoding($false)))
$sendOut = ''
if (Test-Path $fleetEnv) {
  $prevEap = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  $sendOut = (& $(if (($orgiastNodeExe = (Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Where-Object Extension -eq '.exe' | Select-Object -First 1).Source)) { $orgiastNodeExe } else { "$env:ProgramFiles\nodejs\node.exe" }) $fleetMail --send --to $ReportTo --kind note --body-file $reportFile --why 'fleet-fix-now の実行結果' 2>&1 | ForEach-Object { "$_" } | Out-String)
  $ErrorActionPreference = $prevEap
  Write-Host ("report -> " + $ReportTo + ": " + $sendOut.Trim())
} else { Write-Host 'report: fleet-sheet.env が無いので送信できません。上の出力を kim に見せてください' }
Write-Host ''
if ($sendOut -match '送信済み') { Write-Host '=== fleet-fix-now 完了。上の内容は kim-PC にも送信済み（2分以内に届く） ===' }
else { Write-Host '=== fleet-fix-now 完了。kim-PC への送信はできていません。この画面を kim に見せてください ===' -ForegroundColor Yellow }
