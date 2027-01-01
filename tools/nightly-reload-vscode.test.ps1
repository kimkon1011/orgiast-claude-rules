$ErrorActionPreference = 'Stop'

. (Join-Path $PSScriptRoot 'nightly-reload-vscode.ps1') -FunctionsOnly

function Assert($Condition, $Message) {
    if (-not $Condition) { throw "FAIL: $Message" }
}

Assert ($script:ES_CONTINUOUS_SYSTEM_AWAYMODE_REQUIRED -is [uint32]) '実行継続・システム・AwayMode の定数は UInt32'
Assert ($script:ES_CONTINUOUS_SYSTEM_AWAYMODE_REQUIRED -eq 2147483713) '実行継続・システム・AwayMode の定数値'
Assert ($script:ES_CONTINUOUS -is [uint32]) '実行継続の定数は UInt32'
Assert ($script:ES_CONTINUOUS -eq 2147483648) '実行継続の定数値'
Write-Output 'PASS: execution state constants are UInt32 (2147483713 / 2147483648)'

$windowsPowerShell = Get-Command powershell.exe -ErrorAction SilentlyContinue | Select-Object -First 1
if ($windowsPowerShell) {
    $scriptPath = Join-Path $PSScriptRoot 'nightly-reload-vscode.ps1'
    $escapedScriptPath = $scriptPath.Replace("'", "''")
    $command = @'
$ErrorActionPreference = 'Stop'
if ($PSVersionTable.PSVersion.Major -ne 5 -or $PSVersionTable.PSVersion.Minor -ne 1) {
    throw 'Expected Windows PowerShell 5.1'
}
. '__SCRIPT_PATH__' -FunctionsOnly
function Write-Log($message) { throw $message }
try { Enable-SleepInhibition } finally { Disable-SleepInhibition }
Write-Output ('PASS: Windows PowerShell {0} sleep inhibition calls completed without warnings' -f $PSVersionTable.PSVersion)
'@
    $command = $command.Replace('__SCRIPT_PATH__', $escapedScriptPath)
    & $windowsPowerShell.Source -NoProfile -Command $command
    Assert ($LASTEXITCODE -eq 0) 'Windows PowerShell 5.1 実プロセスでスリープ抑止関数が例外なく通る'
} else {
    Write-Output 'SKIP: powershell.exe が無いため Windows PowerShell 5.1 実プロセステストを省略'
}

& {
    $warnings = [Collections.Generic.List[string]]::new()
    function Write-Log($message) { $warnings.Add($message) }
    function Initialize-WindowApi { throw 'simulated API failure' }
    Enable-SleepInhibition
    Disable-SleepInhibition
    Assert ($warnings.Count -eq 2) 'スリープ抑止の開始・解除の例外後も処理が継続する'
    foreach ($warning in $warnings) {
        Assert ($warning -eq 'WARN: スリープ抑止に失敗（simulated API failure）') '失敗理由を WARN として記録する'
    }
}
Write-Output 'PASS: sleep inhibition failures warn and continue (enable / disable)'

$ids = @(Get-InteractiveSessionIdsFromJson '[{"kind":"interactive","sessionId":"vscode-1"},{"kind":"background","sessionId":"batch-1"}]')
Assert ($ids.Count -eq 1 -and $ids[0] -eq 'vscode-1') 'interactive の sessionId だけを抽出する'

$root = Join-Path ([IO.Path]::GetTempPath()) ("nightly-reload-test-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $root | Out-Null
try {
    $interactive = New-Item -ItemType File -Path (Join-Path $root 'vscode-1.jsonl')
    $background = New-Item -ItemType File -Path (Join-Path $root 'batch-1.jsonl')
    $interactive.LastWriteTime = Get-Date
    $background.LastWriteTime = Get-Date

    $busy = @(Get-BusySessionFiles $root (Get-Date).AddMinutes(-15) @('vscode-1') $true)
    Assert ($busy.Count -eq 1 -and $busy[0].BaseName -eq 'vscode-1') 'agents 成功時は VSCode 対話セッションだけ busy にする'
    $fallback = @(Get-BusySessionFiles $root (Get-Date).AddMinutes(-15) @() $false)
    Assert ($fallback.Count -eq 2) 'agents 失敗時は全 jsonl にフォールバックする'

    Assert (Test-ExtensionUpdatePending ([version]'0.3.2') ([version]'0.1.1')) 'ディスク版が新しければ更新待ち'
    Assert (-not (Test-ExtensionUpdatePending ([version]'0.3.2') ([version]'0.3.2'))) '同じ版なら更新待ちではない'

    $storage = Join-Path $root 'storage.json'
    @'
{"windowsState":{"openedWindows":[{"folder":"file:///C%3A/Work/One"},{"workspace":"file:///C%3A/Work/Two/test.code-workspace"}],"lastActiveWindow":{"folder":"file:///C%3A/Work/One"}}}
'@ | Set-Content -LiteralPath $storage -Encoding utf8
    $targets = @(Get-VSCodeRestoreTargets $storage)
    Assert ($targets.Count -eq 2) 'storage.json から重複なしで folder/workspace を抽出する'

    Write-Output 'PASS: nightly-reload-vscode tests (5 groups)'
} finally {
    Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
}

$now = [datetime]'2026-11-04T05:00:00'
Assert (-not (Get-RestartPolicy @() $now).Overdue) 'unknown process age does not force restart'
Assert (-not (Get-RestartPolicy @($now.AddHours(-72).AddSeconds(1)) $now).Overdue) 'before 72h respects busy'
Assert ((Get-RestartPolicy @($now.AddHours(-72)) $now).Overdue) '72h boundary bypasses busy'
Assert ((Get-RestartPolicy @($now.AddDays(-11), $now.AddHours(-1)) $now).Overdue) 'old main process survives new child process'
Assert (-not (Get-RestartPolicy @($now.AddMinutes(-20)) $now).Due) 'later nightly trigger does not restart again'
Assert ((Get-RestartPolicy @($now.AddDays(-1)) $now).Due) 'daily restart independent of extension updates'
Write-Output 'PASS: restart age policy (6 cases)'

Assert (@(Get-ValidatedInteractiveIds '[]').Count -eq 0) 'valid empty inventory'
foreach ($invalid in @('', 'oops', '{}', '[{}]', '[{"kind":"interactive"}]')) {
    $threw = $false
    try { Get-ValidatedInteractiveIds $invalid } catch { $threw = $true }
    Assert $threw 'invalid inventory must fail closed'
}
Assert (-not (Test-TranscriptHasConversation @('{"type":"user","message":{"content":"<command-name>/clear</command-name>"}}'))) 'command only is empty'
Assert (Test-TranscriptHasConversation @('{"type":"assistant","message":{"content":[{"text":"reply"}]}}')) 'assistant text counts'
$transcripts = @(@{Id='live';HasConversation=$true}, @{Id='empty';HasConversation=$false})
Assert (@(Select-ProtectedSessionIds @('live','empty','missing') @() $transcripts).Count -eq 1) 'protect idle conversation only'
Assert (@(Select-ProtectedSessionIds @('live','empty') @('live') $transcripts).Count -eq 0) 'closed and empty allow existing flow'
& {
    function Get-ProtectedSessionIds { 'live' }
    Assert (Test-RemoteControlProtection) 'protected => skip'
    Assert ((Get-RestartPolicy @((Get-Date).AddHours(-100))).Overdue) 'overdue fixture'
    Assert (Test-RemoteControlProtection) 'overdue cannot bypass protection'
    function Start-Sleep { param([int]$Seconds) }
    $script:agentAttempts = 0
    function Get-ProtectedSessionIds { $script:agentAttempts++; throw 'agents failed' }
    Assert (Test-RemoteControlProtection) 'unknown => skip'
    Assert ($script:agentAttempts -eq 3) 'unknown retries 3 times before skip'
    function Get-ProtectedSessionIds { @() }
    Assert (-not (Test-RemoteControlProtection)) 'zero => proceed'
}
Write-Output 'PASS: Remote Control protection guards'
& {
    # 一覧取得が一過性で失敗してもリトライで回復し、恒久失敗は ERROR として記録する（無言 SKIP しない）
    $script:rcLog = [Collections.Generic.List[string]]::new()
    function Write-Log($message) { $script:rcLog.Add([string]$message) }
    function Start-Sleep { param([int]$Seconds) }
    $script:rcAttempts = 0
    function Get-ProtectedSessionIds {
        $script:rcAttempts++
        if ($script:rcAttempts -le 2) { throw 'agents failed (exit 1)' }
        @()
    }
    Assert (-not (Test-RemoteControlProtection)) 'retry recovers transient agents failure'
    Assert ($script:rcAttempts -eq 3) 'recovers on the 3rd attempt'
    Assert (@($script:rcLog | Where-Object { $_ -like 'RC-GUARD:*' }).Count -eq 1) 'recovery logs RC-GUARD'

    $script:rcLog = [Collections.Generic.List[string]]::new()
    $script:rcAttempts = 0
    function Get-ProtectedSessionIds { $script:rcAttempts++; throw 'agents failed (exit 1)' }
    Assert (Test-RemoteControlProtection) 'persistent failure still skips'
    Assert ($script:rcAttempts -eq 3) 'persistent failure tries 3 times'
    Assert (@($script:rcLog | Where-Object { $_ -like 'ERROR:*' }).Count -eq 1) 'persistent failure logs ERROR'
    Assert (@($script:rcLog | Where-Object { $_ -like 'SKIP: セッション一覧*' }).Count -eq 0) 'no silent SKIP on failure'
}
Write-Output 'PASS: Remote Control protection retries and records failures'
& {
    # Exercise the real inventory/filesystem integration using an isolated profile.
    $profileBefore = $env:USERPROFILE
    $fixture = Join-Path ([IO.Path]::GetTempPath()) ('rc-guard-' + [guid]::NewGuid())
    New-Item -ItemType Directory -Path (Join-Path $fixture '.claude\projects\proj') -Force | Out-Null
    $env:USERPROFILE = $fixture
    function Get-Command { [pscustomobject]@{ Source = 'Invoke-TestAgents' } }
    function Invoke-TestAgents { $global:LASTEXITCODE = 0; '[{"kind":"interactive","sessionId":"live"}]' }
    try {
        '{"type":"user","message":{"content":"hello"}}' | Set-Content -Encoding utf8 (Join-Path $fixture '.claude\projects\proj\live.jsonl')
        . (Join-Path $PSScriptRoot 'nightly-reload-vscode.ps1') -FunctionsOnly
        Assert (@(Get-ProtectedSessionIds).Count -eq 1) 'actual inventory plus transcript protects conversation'
        '{"ids":["live"]}' | Set-Content -Encoding utf8 (Join-Path $fixture '.claude\closed-sessions.json')
        Assert (@(Get-ProtectedSessionIds).Count -eq 0) 'actual closed ledger excludes session'
        '{"ids":[]}' | Set-Content -Encoding utf8 (Join-Path $fixture '.claude\closed-sessions.json')
        Remove-Item (Join-Path $fixture '.claude\projects\proj\live.jsonl')
        Assert (@(Get-ProtectedSessionIds).Count -eq 0) 'missing transcript excluded'
        function Invoke-TestAgents { $global:LASTEXITCODE = 1; '[]' }
        $failed = $false
        try { Get-ProtectedSessionIds } catch { $failed = $true }
        Assert $failed 'nonzero agents status is unknown even with valid JSON'
    } finally {
        $env:USERPROFILE = $profileBefore
        Remove-Item $fixture -Force -Recurse
    }
}
Write-Output 'PASS: inventory / ledger / transcript integration'

# v2: Save-ReloadSnapshot / Restore-ReloadSnapshot smoke tests
$fixture = Join-Path ([IO.Path]::GetTempPath()) ('snapshot-test-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $fixture -Force | Out-Null
try {
    $snapFile = Join-Path $fixture 'reload-snapshot.json'
    $reloadScript = Join-Path $PSScriptRoot 'reload-snapshot.mjs'
    $savedUserProfile = $env:USERPROFILE
    $env:USERPROFILE = $fixture
    $claudeFixture = Join-Path $fixture '.claude'
    $sessionsFixture = Join-Path $claudeFixture 'sessions'
    $projectsFixture = Join-Path $claudeFixture 'projects\fixture'
    New-Item -ItemType Directory -Path $sessionsFixture, $projectsFixture -Force | Out-Null
    $sessionId = 'cse-japanese-cwd'
    @{ pid = $PID; sessionId = $sessionId; kind = 'interactive'; startedAt = (Get-Date).ToString('o') } |
        ConvertTo-Json | Set-Content -LiteralPath (Join-Path $sessionsFixture "$PID.json") -Encoding utf8
    $japaneseCwd = 'C:\Users\uers\Downloads\CLAUDE.md配布\全角フォルダー'
    @(
        @{ type = 'bridge-session'; bridgeSessionId = 'bridge-japanese' },
        @{ type = 'user'; cwd = $japaneseCwd; message = @{ content = '日本語の会話' } }
    ) | ForEach-Object { $_ | ConvertTo-Json -Compress } |
        Set-Content -LiteralPath (Join-Path $projectsFixture "$sessionId.jsonl") -Encoding utf8

    # Save-ReloadSnapshot: calls node reload-snapshot.mjs save and reads the written file
    & node.exe $reloadScript save $snapFile 2>$null | Out-Null
    Assert ($LASTEXITCODE -eq 0) "Save-ReloadSnapshot exit code 0, got: $LASTEXITCODE"
    $snapshot = Get-Content -LiteralPath $snapFile -Raw -Encoding utf8 | ConvertFrom-Json
    Assert ($snapshot.version -eq 1) "Snapshot version is 1, got: $($snapshot.version)"
    Assert ($null -ne $snapshot.at) 'Snapshot has at timestamp'
    Assert ($snapshot.sessions -is [array]) 'Snapshot sessions is an array'
    Write-Output ("PASS: Save-ReloadSnapshot wrote {0} sessions" -f @($snapshot.sessions).Count)

    # Restore-ReloadSnapshot: create a minimal snapshot with 0 sessions to test validation
    $minSnap = Join-Path $fixture 'min-snapshot.json'
    '{"version":1,"at":"2026-11-09T00:00:00.000Z","sessions":[]}' | Set-Content -LiteralPath $minSnap -Encoding utf8
    $restoreResultFile = Join-Path $fixture 'restore-result.json'
    & node.exe $reloadScript restore $minSnap --out $restoreResultFile 2>$null | Out-Null
    $restoreResult = Get-Content -LiteralPath $restoreResultFile -Raw -Encoding utf8 | ConvertFrom-Json
    Assert ($null -ne $restoreResult) 'Restore-ReloadSnapshot returns valid JSON'
    Assert (@($restoreResult.connected).Count -eq 0) 'Empty snapshot has 0 connected'
    Assert (@($restoreResult.failed).Count -eq 0) 'Empty snapshot has 0 failed'
    Write-Output 'PASS: Restore-ReloadSnapshot with empty snapshot returns valid JSON'

    # Dry-run: reload-snapshot.mjs save with --dry-run outputs count without writing
    $dryResultFile = Join-Path $fixture 'dry-result.json'
    & node.exe $reloadScript save "$fixture\dry.json" --dry-run --out $dryResultFile 2>$null | Out-Null
    Assert ($LASTEXITCODE -eq 0) "Dry-run exit code 0, got: $LASTEXITCODE"
    $dryResult = Get-Content -LiteralPath $dryResultFile -Raw -Encoding utf8 | ConvertFrom-Json
    Assert ($null -ne $dryResult.count) 'Dry-run output has count'
    Assert (@($dryResult.sessions | Where-Object { $_.cwd -eq $japaneseCwd }).Count -eq 1) 'Dry-run result preserves Japanese full-width cwd'
    Assert (-not (Test-Path "$fixture\dry.json")) 'Dry-run does not write file'
    Write-Output 'PASS: reload-snapshot.mjs save --dry-run correctly outputs count without writing'

    # Invalid snapshot: missing version field
    $badSnap = Join-Path $fixture 'bad.json'
    '{"sessions":[]}' | Set-Content -LiteralPath $badSnap -Encoding utf8
    $savedPref = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    $badExit = 0
    try { & node.exe $reloadScript restore $badSnap 2>$null; $badExit = $LASTEXITCODE } catch { $badExit = 1 }
    $ErrorActionPreference = $savedPref
    Assert ($badExit -ne 0) 'Invalid snapshot must fail'
    Write-Output 'PASS: Invalid snapshot correctly rejected'

    $pinnedFile = Join-Path $claudeFixture 'pinned-sessions.json'
    '{"version":1,"sessions":[{"sessionId":"pin","cwd":"work","title":"日本語の固定"}]}' |
        Set-Content -LiteralPath $pinnedFile -Encoding utf8
    & node.exe $reloadScript ensure-pinned --dry-run --out $dryResultFile | Out-Null
    $dryResult = Get-Content -LiteralPath $dryResultFile -Raw -Encoding utf8 | ConvertFrom-Json
    Assert ($LASTEXITCODE -eq 0 -and $dryResult.planned[0] -eq 'pin') 'ensure-pinned の DryRun は固定だけを列挙'
    & node.exe $reloadScript ensure-pinned --out $restoreResultFile | Out-Null
    $pinnedResult = Get-Content -LiteralPath $restoreResultFile -Raw -Encoding utf8 | ConvertFrom-Json
    Assert ($LASTEXITCODE -eq 2 -and $pinnedResult.failed[0].stage -eq '記録なし') '固定記録が無い場合は起動せず失敗を出力'
    Assert ($pinnedResult.failed[0].title -eq '日本語の固定') '固定タイトルの日本語を読み戻す'
    Write-Output 'PASS: ensure-pinned CLI の DryRun・失敗・日本語'
} finally {
    $env:USERPROFILE = $savedUserProfile
    Remove-Item -LiteralPath $fixture -Recurse -Force -ErrorAction SilentlyContinue
}
Write-Output 'PASS: v2 snapshot/restore smoke tests (5 groups)'

Assert ($OutputEncoding.CodePage -eq 65001 -and [Console]::OutputEncoding.CodePage -eq 65001) 'UTF-8 で日本語の標準出力を受け取る'
& {
    $clock = @{ Seconds = 0; VisibleUntil = 80; ExitAt = 95 }
    $messages = [Collections.Generic.List[string]]::new()
    function Write-Log($message) { $messages.Add($message) }
    function Get-Date { return ([datetime]'2027-01-01').AddSeconds($clock.Seconds) }
    function Start-Sleep([int]$Seconds) { $clock.Seconds += $Seconds }
    function Get-Process { if ($clock.Seconds -lt $clock.ExitAt) { [pscustomobject]@{ Id = 234 } } }
    function Get-CimInstance { [pscustomobject]@{ ProcessId = 234; CommandLine = 'Code.exe --type=renderer' } }
    function Get-VSCodeWindowHandles { if ($clock.Seconds -lt $clock.VisibleUntil) { 12 } }
    function Get-VSCodeWindowTitle($Handle) { '作業中の窓' }
    Assert (Wait-VSCodeExit) '60秒後も残る窓が正常終了すれば起動へ進む'
    Assert ($clock.Seconds -eq 95) '全プロセス終了時点で待機を終える'
    $clock.Seconds = 0
    $clock.ExitAt = 999
    Assert (Wait-VSCodeExit) '窓が消えて120秒経過したら起動へ進む'
    Assert ($clock.Seconds -eq 200 -and $messages[0] -match 'PID=234 --type=renderer') '残留 PID と type を記録'
    $clock.Seconds = 0
    $clock.VisibleUntil = 500
    Assert (-not (Wait-VSCodeExit)) '窓が消えなければ終了を強制しない'
    Assert ($clock.Seconds -eq 300 -and $messages[1] -match 'SKIP:.*作業中の窓') '300秒で窓のタイトルを記録'
    $clock.Seconds = 0
    function Start-FixedVSCodeWorkspace($Workspace) { $messages.Add($Workspace) }
    function Test-FixedVSCodeWindow { return $clock.Seconds -ge 230 }
    Assert (Open-FixedVSCodeWorkspace '固定') '固定窓は各120秒まで2回待つ'
    Assert ($clock.Seconds -eq 230 -and $messages.Count -eq 4) '2回目の表示で復帰'
}
Write-Output 'PASS: VSCode 終了待ちと残留プロセスの判定'

& {
    $base = Join-Path ([IO.Path]::GetTempPath()) ('pinned-test-' + [guid]::NewGuid())
    $original = $env:COMPUTERNAME
    $events = [Collections.Generic.List[string]]::new()
    function Write-Log($message) { $events.Add($message) }
    function Get-FixedVSCodeWorkspace { '固定窓' }
    function Open-FixedVSCodeWorkspace($Workspace) { $events.Add($Workspace); return $true }
    function Test-FixedVSCodeWindow { return $visible }
    function Restore-ReloadSnapshot($SnapshotPath, [switch]$EnsurePinned) {
        Assert $EnsurePinned '固定だけを確認する'
        $events.Add('ensure')
    }
    try {
        $env:COMPUTERNAME = '000KIMPC'
        $visible = $false
        New-Item -ItemType Directory -Path $base | Out-Null
        Confirm-PinnedSessions $base $false $false
        Assert ($events.Count -eq 0) '未設定時は起動しない'
        '{"version":1,"sessions":[{"sessionId":"one","cwd":"work","title":"固定"}]}' |
            Set-Content -LiteralPath (Join-Path $base 'pinned-sessions.json') -Encoding utf8
        Confirm-PinnedSessions $base $true $false
        Assert (($events -join ',') -eq 'DRYRUN: 固定セッション確認') 'DryRun は起動しない'
        $events.Clear()
        Confirm-PinnedSessions $base $false $false
        Assert (($events -join ',') -eq '固定窓,ensure') '窓なしは固定窓を先に起動して確認'
        $visible = $true
        $events.Clear()
        Confirm-PinnedSessions $base $false $false
        Confirm-PinnedSessions $base $false $true
        Assert (($events -join ',') -eq 'ensure') '窓ありは確認し、通常復元済みなら重複させない'
        $visible = $false
        $events.Clear()
        Confirm-PinnedSessions $base $false $true
        Assert (($events -join ',') -eq '固定窓,ensure') '復元後に消えた窓も起動する'
    } finally {
        $env:COMPUTERNAME = $original
        Remove-Item -LiteralPath $base -Recurse -Force
    }
}
Write-Output 'PASS: 固定窓なし・あり・DryRun・復元直後の確認'

& {
    $messages = [Collections.Generic.List[string]]::new()
    function Write-Log($message) { $messages.Add($message) }
    function Resolve-NodeCli { 'Invoke-MockNode' }
    function Invoke-MockNode {
        Assert ($args[1] -eq 'ensure-pinned' -and $args[2] -eq '--out') 'ensure-pinned に出力ファイルを渡す'
        '{"connected":[{"id":"one","pid":55,"bridgeSessionId":"bridge","seconds":240,"pinned":true}],"failed":[]}' |
            Set-Content -LiteralPath $args[3] -Encoding utf8
        $global:LASTEXITCODE = 0
    }
    Restore-ReloadSnapshot -EnsurePinned
    Assert ($messages[0] -match 'RC-RESTORE: connected=1 failed=0 .*pinned=one:55:bridge:240') '接続した固定セッションの情報を記録'
}
Write-Output 'PASS: 固定セッションの RC-RESTORE ログ'
