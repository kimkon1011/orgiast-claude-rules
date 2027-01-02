# nightly-reload-vscode.ps1
#
# 目的: 退避済みセッションを VSCode の一覧から消し、ディスク上で更新された
#       orgiast.next-session を拡張ホストへ確実に反映する。
#
# 方式: 有効化確認済みの orgiast.next-session が 0.2.0 以上なら、まずフォーカス不要の
#       /reload URI を使う。20秒後も拡張ホスト PID が変わらなければ URI が旧コードに
#       吸われたものとして、穏やかな再起動へフォールバックする。旧版の場合も SendKeys は
#       使わず、可視 VSCode ウィンドウすべてへ WM_CLOSE を送り、全 Code プロセス終了後に
#       VSCode を起動する。000 は常に固定ワークスペース。他の PC は storage.json から記録したフォルダを
#       明示的に開く。強制終了はしない。
#
# 通常は日付をまたいだ Code を毎晩再起動。72時間以上経過時は busy を無視し理由を記録。
# 中止条件: 可視ウィンドウなしで保護対象あり・一覧不明・更新も退避もなし、VSCode 内の対話セッションが直近15分に活動中、
#             当日再起動済みで退避も拡張更新待ちもなし、code.cmd なし、または穏やかに終了できない場合。
# 再起動直前に生存中の未クローズ会話を記録し、再起動後に全件の RC 接続を検証する。
# ログ: %USERPROFILE%\.claude\nightly-reload-vscode.log
# 手動テスト: pwsh -NoProfile -File tools/nightly-reload-vscode.ps1 -DryRun

param([switch]$DryRun, [switch]$FunctionsOnly)

$ErrorActionPreference = 'Stop'
try {
    $OutputEncoding = [Text.UTF8Encoding]::new($false)
    [Console]::OutputEncoding = $OutputEncoding
} catch { Write-Warning ("WARN: UTF-8 出力の設定に失敗（{0}）" -f $_.Exception.Message) }

# SetThreadExecutionState flags. Decimal literals keep these UInt32 values valid in Windows PowerShell 5.1.
$script:ES_CONTINUOUS_SYSTEM_AWAYMODE_REQUIRED = [uint32]2147483713 # ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_AWAYMODE_REQUIRED
$script:ES_CONTINUOUS = [uint32]2147483648 # ES_CONTINUOUS

function Write-Log($message) {
    $line = "{0} {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $message
    try { Add-Content -Path $script:logPath -Value $line -Encoding utf8 } catch {}
    Write-Output $line
}

# Use the oldest live Code process, not the URI-reload marker (which is not a restart).
function Get-RestartPolicy([datetime[]]$StartTimes, [datetime]$Now = (Get-Date)) {
    $oldest = @($StartTimes | Sort-Object | Select-Object -First 1)
    if ($oldest.Count -eq 0) { return @{ Due = $false; Overdue = $false; AgeHours = $null } }
    $age = ($Now - $oldest[0]).TotalHours
    return @{ Due = $oldest[0].Date -lt $Now.Date; Overdue = $age -ge 72; AgeHours = $age }
}

function Get-ActivatedExtVersion($Path) {
    if (-not (Test-Path -LiteralPath $Path)) { return $null }
    try {
        $text = Get-Content -LiteralPath $Path -Encoding utf8 -ErrorAction Stop | Select-Object -First 1
        if (-not $text) { return $null }
        return [version]$text.Trim()
    } catch { return $null }
}

function Test-ExtensionUpdatePending($DiskVersion, $ActivatedVersion) {
    if (-not $DiskVersion) { return $false }
    $active = if ($ActivatedVersion) { [version]$ActivatedVersion } else { [version]'0.0.0' }
    return ([version]$DiskVersion -gt $active)
}

function Get-InteractiveSessionIdsFromJson($Json) {
    if ([string]::IsNullOrWhiteSpace($Json)) { return @() }
    try { $agents = $Json | ConvertFrom-Json -ErrorAction Stop } catch { return @() }
    $ids = @()
    foreach ($agent in $agents) {
        if ($agent.kind -eq 'interactive' -and $agent.sessionId) { $ids += [string]$agent.sessionId }
    }
    return @($ids | Select-Object -Unique)
}

# Throws on unknown state: callers must fail closed, including malformed inventories.
function Get-ValidatedInteractiveIds($Json) {
    if ([string]::IsNullOrWhiteSpace($Json) -or -not $Json.Trim().StartsWith('[')) { throw 'Invalid agents array' }
    if ($Json -match '^\s*\[\s*\]\s*$') { return @() }
    $agents = @($Json | ConvertFrom-Json -ErrorAction Stop)
    foreach ($agent in $agents) {
        if (-not $agent.kind -or ($agent.kind -eq 'interactive' -and -not $agent.sessionId)) { throw 'Invalid agent' }
    }
    return @(Get-InteractiveSessionIdsFromJson $Json)
}

function Test-TranscriptHasConversation($Lines, [long]$Length = 0) {
    if ($Length -gt 200KB) { return $true }
    foreach ($line in $Lines) {
        try { $row = $line | ConvertFrom-Json -ErrorAction Stop } catch { continue }
        if ($row.type -notin @('user', 'assistant')) { continue }
        $content = $row.message.content
        if ($content -is [array]) { $content = ($content | ForEach-Object { $_.text }) -join ' ' }
        if ($content -isnot [string] -or [string]::IsNullOrWhiteSpace($content)) { continue }
        if ($row.type -eq 'assistant' -or $content -notmatch '<local-command-caveat>|<command-name>|<command-message>') { return $true }
    }
    return $false
}

function Select-ProtectedSessionIds($InteractiveIds, $ClosedIds, $Transcripts) {
    foreach ($id in @($InteractiveIds)) {
        if ($id -notin @($ClosedIds) -and @($Transcripts | Where-Object { $_.Id -eq $id -and $_.HasConversation }).Count -gt 0) { $id }
    }
}

function Get-ProtectedSessionIds {
    $cli = (Get-Command claude -ErrorAction SilentlyContinue | Select-Object -First 1).Source
    if (-not $cli) { $cli = Join-Path $env:USERPROFILE '.local\bin\claude.exe' }
    $json = (& $cli agents --json 2>$null) -join "`n"
    $exitCode = $LASTEXITCODE
    if ($exitCode -ne 0) { throw "agents failed (exit $exitCode)" }
    $ids = @(Get-ValidatedInteractiveIds $json)
    if ($ids.Count -eq 0) { return @() }
    $base = Join-Path $env:USERPROFILE '.claude'
    $closed = @()
    $ledger = Join-Path $base 'closed-sessions.json'
    if (Test-Path -LiteralPath $ledger) {
        $data = Get-Content -LiteralPath $ledger -Raw -Encoding utf8 | ConvertFrom-Json
        if ($data.ids -isnot [array]) { throw 'Invalid closed ledger' }
        $closed = @($data.ids)
    }
    $transcripts = @(Get-ChildItem -LiteralPath (Join-Path $base 'projects') -Directory | Where-Object { $_.Name -ne '_deleted-backup' } | ForEach-Object {
        foreach ($file in @(Get-ChildItem -LiteralPath $_.FullName -Filter '*.jsonl' -File)) {
            if ($file.BaseName -in $ids -and $file.BaseName -notin $closed) {
                $hasConversation = $file.Length -gt 200KB
                if (-not $hasConversation) { $hasConversation = Test-TranscriptHasConversation (Get-Content -LiteralPath $file.FullName -Encoding utf8) $file.Length }
                @{ Id = $file.BaseName; HasConversation = $hasConversation }
            }
        }
    })
    return @(Select-ProtectedSessionIds $ids $closed $transcripts)
}

function Test-RemoteControlProtection {
    # セッション一覧の取得失敗は「無言で SKIP」せず、一定回数リトライしてから異常として記録する。
    # 一過性の失敗（CLI 起動中・認証の引き直し等）はリトライで回復し、恒久失敗は ERROR として残す
    # （2026-11-09 実測: 11/08〜11/09 の2日間「セッション一覧を取得できない」が無言で続いた）。
    $maxAttempts = 3
    $protected = @()
    $lastError = $null
    for ($attempt = 1; $attempt -le $maxAttempts; $attempt++) {
        try {
            $protected = @(Get-ProtectedSessionIds)
            $lastError = $null
            break
        } catch {
            $lastError = $_.Exception.Message
            if ($attempt -lt $maxAttempts) { Start-Sleep -Seconds 5 }
        }
    }
    if ($null -ne $lastError) {
        Write-Log ("ERROR: セッション一覧を取得できない（{0} 回試行・理由: {1}）。Remote Control 保護のため再起動を中止" -f $maxAttempts, $lastError) | Out-Host
        return $true
    }
    if ($protected.Count -gt 0) {
        Write-Log ("SKIP: 未クローズの稼働セッション {0} 件（Remote Control 保護）" -f $protected.Count) | Out-Host
        return $true
    }
    Write-Log 'RC-GUARD: 保護対象 0 件' | Out-Host
    return $false
}

function Get-BusySessionFiles($ProjectsPath, [datetime]$Cutoff, [string[]]$InteractiveSessionIds, [bool]$AgentsUsable) {
    $recent = @(Get-ChildItem -Path $ProjectsPath -Filter *.jsonl -Recurse -File -ErrorAction SilentlyContinue |
        Where-Object { $_.LastWriteTime -gt $Cutoff })
    if (-not $AgentsUsable) { return $recent }
    $wanted = @{}
    foreach ($id in @($InteractiveSessionIds)) { if ($id) { $wanted[$id] = $true } }
    return @($recent | Where-Object { $wanted.ContainsKey($_.BaseName) })
}

function Get-VSCodeRestoreTargets($StoragePath) {
    if (-not (Test-Path -LiteralPath $StoragePath)) { return @() }
    try { $state = Get-Content -LiteralPath $StoragePath -Raw -Encoding utf8 | ConvertFrom-Json -ErrorAction Stop } catch { return @() }
    $values = @()
    foreach ($window in @($state.windowsState.openedWindows) + @($state.windowsState.lastActiveWindow)) {
        if (-not $window) { continue }
        foreach ($property in @('folder', 'workspace')) {
            $value = $window.$property
            if ($value -isnot [string] -and $value) { $value = $value.folderUri; if (-not $value) { $value = $window.$property.configPath } }
            if ($value -is [string] -and $value.StartsWith('file:///', [System.StringComparison]::OrdinalIgnoreCase)) {
                try { $values += [uri]::UnescapeDataString(([uri]$value).LocalPath) } catch {}
            }
        }
    }
    return @($values | Where-Object { $_ } | Select-Object -Unique)
}

function Initialize-WindowApi {
    if ('NightlyReloadWin32' -as [type]) { return }
    Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class NightlyReloadWin32 {
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc callback, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int max);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
    [DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint flags);
}
'@
}

function Enable-SleepInhibition {
    try {
        Initialize-WindowApi
        [void][NightlyReloadWin32]::SetThreadExecutionState($script:ES_CONTINUOUS_SYSTEM_AWAYMODE_REQUIRED)
    } catch {
        Write-Log ("WARN: スリープ抑止に失敗（{0}）" -f $_.Exception.Message)
    }
}

function Disable-SleepInhibition {
    try {
        Initialize-WindowApi
        [void][NightlyReloadWin32]::SetThreadExecutionState($script:ES_CONTINUOUS)
    } catch {
        Write-Log ("WARN: スリープ抑止に失敗（{0}）" -f $_.Exception.Message)
    }
}

function Get-VSCodeWindowHandles {
    Initialize-WindowApi
    $handles = [System.Collections.Generic.List[System.IntPtr]]::new()
    $callback = [NightlyReloadWin32+EnumWindowsProc]{
        param([IntPtr]$handle, [IntPtr]$unused)
        if ([NightlyReloadWin32]::IsWindowVisible($handle)) {
            $title = [Text.StringBuilder]::new(1024)
            [void][NightlyReloadWin32]::GetWindowText($handle, $title, $title.Capacity)
            if ($title.ToString() -like '*Visual Studio Code') { $handles.Add($handle) }
        }
        return $true
    }
    [void][NightlyReloadWin32]::EnumWindows($callback, [IntPtr]::Zero)
    return @($handles)
}

function Get-ExtensionHostPids {
    return @(Get-CimInstance Win32_Process -Filter "Name = 'Code.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -match '--type[= ]extensionHost' } | ForEach-Object { [int]$_.ProcessId } | Sort-Object)
}

function Resolve-CodeCli {
    if ($env:VSCODE_CLI_PATH -and (Test-Path -LiteralPath $env:VSCODE_CLI_PATH)) { return $env:VSCODE_CLI_PATH }
    return @(
        (Join-Path $env:LOCALAPPDATA 'Programs\Microsoft VS Code\bin\code.cmd'),
        'C:\Program Files\Microsoft VS Code\bin\code.cmd',
        'C:\Program Files (x86)\Microsoft VS Code\bin\code.cmd'
    ) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
}

function Start-CodeCli($CodeCli, [string[]]$Arguments = @()) {
    $quoted = '"' + $CodeCli.Replace('"', '""') + '"'
    foreach ($argument in $Arguments) { $quoted += ' "' + $argument.Replace('"', '""') + '"' }
    Start-Process -FilePath $env:ComSpec -ArgumentList @('/d', '/c', $quoted) -WindowStyle Hidden | Out-Null
}

function Wait-Until($Condition, [int]$TimeoutSeconds) {
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    do {
        if (& $Condition) { return $true }
        Start-Sleep -Seconds 1
    } while ((Get-Date) -lt $deadline)
    return $false
}

function Get-FixedVSCodeWorkspace {
    if ([string]$env:COMPUTERNAME -ine '000KIMPC') { return $null }
    $fixed = [IO.Path]::Combine($env:USERPROFILE, 'Downloads', 'CLAUDE.md配布', 'orgiast.code-workspace')
    if (-not (Test-Path -LiteralPath $fixed -PathType Leaf)) {
        throw "000 の固定ワークスペースが見つかりません: $fixed"
    }
    return $fixed
}

function Start-FixedVSCodeWorkspace([string]$Workspace) {
    $target = $Workspace
    $shortcut = [IO.Path]::Combine($env:APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'Orgiast VSCode Workspace.lnk')
    if (Test-Path -LiteralPath $shortcut) {
        $link = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcut)
        $argument = ([string]$link.Arguments).Trim().Trim('"')
        if ([IO.Path]::GetFileName([string]$link.TargetPath) -ieq 'Code.exe' -and $argument -ieq $Workspace) {
            $target = $shortcut
        }
    }
    Start-Process -FilePath 'explorer.exe' -ArgumentList ('"' + $target + '"') -WindowStyle Hidden | Out-Null
}

function Test-FixedVSCodeWindow {
    Initialize-WindowApi
    foreach ($handle in @(Get-VSCodeWindowHandles)) {
        $title = [Text.StringBuilder]::new(2048)
        [void][NightlyReloadWin32]::GetWindowText($handle, $title, $title.Capacity)
        if ($title.ToString() -match '(^| - )orgiast \(Workspace\)( \[[^\]]*\])? - Visual Studio Code$') { return $true }
    }
    return $false
}

function Get-VSCodeWindowTitle($Handle) {
    $title = [Text.StringBuilder]::new(2048)
    [void][NightlyReloadWin32]::GetWindowText($Handle, $title, $title.Capacity)
    return $title.ToString()
}

function Wait-VSCodeExit {
    # Wait-Until の子スコープをまたいで、連続して窓が消えていた時間を数える。
    $state = @{ GoneAt = $null }
    $null = Wait-Until {
        if (@(Get-Process Code -ErrorAction SilentlyContinue).Count -eq 0) { return $true }
        if (@(Get-VSCodeWindowHandles).Count -gt 0) { $state.GoneAt = $null; return $false }
        if ($null -eq $state.GoneAt) { $state.GoneAt = Get-Date }
        return ((Get-Date) - $state.GoneAt).TotalSeconds -ge 120
    } 300
    $remaining = @(Get-VSCodeWindowHandles)
    if ($remaining.Count -gt 0) {
        $titles = @($remaining | ForEach-Object { Get-VSCodeWindowTitle $_ })
        Write-Log ("SKIP: VSCode が終了しなかった（{0}）" -f ($titles -join ' / ')) | Out-Host
        return $false
    }
    $processes = @(Get-Process Code -ErrorAction SilentlyContinue)
    if ($processes.Count -gt 0) {
        $types = @{}
        foreach ($row in @(Get-CimInstance Win32_Process -Filter "Name = 'Code.exe'" -ErrorAction SilentlyContinue)) {
            if ($row.CommandLine -match '--type[= ]"?([^"\s]+)') { $types[[int]$row.ProcessId] = $Matches[1] }
        }
        foreach ($proc in $processes) {
            $kind = if ($types[$proc.Id]) { $types[$proc.Id] } else { '不明' }
            Write-Log ("WARN: 窓なしで Code.exe が残存 PID={0} --type={1}。強制終了せず起動します" -f $proc.Id, $kind) | Out-Host
        }
    }
    return $true
}

function Open-FixedVSCodeWorkspace($Workspace) {
    for ($attempt = 1; $attempt -le 2; $attempt++) {
        Start-FixedVSCodeWorkspace $Workspace
        if (Wait-Until { Test-FixedVSCodeWindow } 120) { return $true }
    }
    Write-Log 'WARN: VSCode の固定ワークスペースを確認できなかった' | Out-Host
    return $false
}

function Invoke-VSCodeRestart($CodeCli, [string[]]$RestoreTargets) {
    $fixedWorkspace = Get-FixedVSCodeWorkspace
    $handles = @(Get-VSCodeWindowHandles)
    foreach ($handle in $handles) { [void][NightlyReloadWin32]::PostMessage($handle, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) }
    if (-not (Wait-VSCodeExit)) { return $false }
    if ($fixedWorkspace) { return (Open-FixedVSCodeWorkspace $fixedWorkspace) }
    Start-CodeCli $CodeCli
    if (-not (Wait-Until { @(Get-VSCodeWindowHandles).Count -gt 0 } 60)) {
        foreach ($target in $RestoreTargets) { Start-CodeCli $CodeCli @($target) }
        if (-not (Wait-Until { @(Get-VSCodeWindowHandles).Count -gt 0 } 60)) {
            Write-Log 'SKIP: VSCode の再起動後に可視ウィンドウを確認できなかった' | Out-Host
            return $false
        }
    }
    return $true
}

function Resolve-NodeCli {
    $cmd = Get-Command node -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($cmd -and $cmd.Source) { return $cmd.Source }
    return 'node.exe'
}

function Save-ReloadSnapshot($SnapshotPath) {
    $resultPath = [IO.Path]::GetTempFileName()
    try {
        $nodeCli = Resolve-NodeCli
        $output = (& $nodeCli (Join-Path $PSScriptRoot 'reload-snapshot.mjs') save $SnapshotPath --out $resultPath) -join "`n"
        if ($LASTEXITCODE -ne 0) { throw "Snapshot failed: $output" }
        $result = Get-Content -LiteralPath $resultPath -Raw -Encoding utf8 | ConvertFrom-Json
        Write-Log ("SNAPSHOT: {0} sessions / {1}" -f $result.count, $SnapshotPath) | Out-Host
    } finally { Remove-Item -LiteralPath $resultPath -Force -ErrorAction SilentlyContinue }
}

function Restore-ReloadSnapshot($SnapshotPath, [switch]$EnsurePinned) {
    $resultPath = [IO.Path]::GetTempFileName()
    $nodeCli = Resolve-NodeCli
    $arguments = @('restore', $SnapshotPath)
    if ($EnsurePinned) { $arguments = @('ensure-pinned') }
    try {
        $output = (& $nodeCli (Join-Path $PSScriptRoot 'reload-snapshot.mjs') @arguments --out $resultPath) -join "`n"
        $exitCode = $LASTEXITCODE
        try { $result = Get-Content -LiteralPath $resultPath -Raw -Encoding utf8 | ConvertFrom-Json } catch { $result = @{ error = $output } }
    } finally { Remove-Item -LiteralPath $resultPath -Force -ErrorAction SilentlyContinue }
    $failures = @($result.failed | Where-Object { $_ })
    $connected = @($result.connected | Where-Object { $_ }).Count
    $detail = ($failures | ForEach-Object { "{0}: {1}" -f $_.id, $_.error }) -join '; '
    $pinned = @(@($result.connected) + $failures | Where-Object { $_.pinned } | ForEach-Object {
        "pinned={0}:{1}:{2}:{3}" -f $_.id, $_.pid, $_.bridgeSessionId, $_.seconds
    })
    $summary = "RC-RESTORE: connected=$connected failed=$($failures.Count) $detail $($result.error) $($pinned -join ' ')"
    Write-Log $summary | Out-Host
    if (-not $EnsurePinned -and $pinned.Count -gt 0) { $script:pinnedRestoreAttempted = $true }
    if ($exitCode -ne 0 -or $failures.Count -gt 0 -or $result.error) {
        & $nodeCli (Join-Path $PSScriptRoot 'notify-kim.mjs') --kind info $summary | Out-Host
        if ($LASTEXITCODE -ne 0) { Write-Log 'WARN: kim-inbox notification failed' | Out-Host }
    }
}

function Get-ReloadSnapshotCount {
    $resultPath = [IO.Path]::GetTempFileName()
    try {
        $nodeCli = Resolve-NodeCli
        & $nodeCli (Join-Path $PSScriptRoot 'reload-snapshot.mjs') save (Join-Path $env:TEMP 'nightly-reload-preview.json') --dry-run --out $resultPath 2>$null | Out-Null
        if ($LASTEXITCODE -ne 0) { return '?' }
        $result = Get-Content -LiteralPath $resultPath -Raw -Encoding utf8 | ConvertFrom-Json
        return $result.count
    } catch { return '?' }
    finally { Remove-Item -LiteralPath $resultPath -Force -ErrorAction SilentlyContinue }
}

function Test-PinnedSessions($Base) {
    $file = Join-Path $Base 'pinned-sessions.json'
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { return $false }
    $config = Get-Content -LiteralPath $file -Raw -Encoding utf8 | ConvertFrom-Json
    if ($config.version -ne 1 -or $config.sessions -isnot [array]) { throw 'pinned-sessions.json の形式が不正です' }
    foreach ($row in $config.sessions) {
        if ($row.sessionId -isnot [string] -or $row.sessionId -notmatch '^[a-zA-Z0-9_-]+$' -or
            $row.cwd -isnot [string] -or -not $row.cwd.Trim() -or $row.title -isnot [string] -or -not $row.title.Trim()) {
            throw 'pinned-sessions.json の項目が不正です'
        }
    }
    return $config.sessions.Count -gt 0
}

function Confirm-PinnedSessions($Base, [bool]$Preview, [bool]$Restored) {
    if (-not (Test-PinnedSessions $Base)) { return }
    if ($Preview) { Write-Log 'DRYRUN: 固定セッション確認'; return }
    if ([string]$env:COMPUTERNAME -ieq '000KIMPC') {
        try {
            if (-not (Test-FixedVSCodeWindow)) {
                $Restored = $false
                $null = Open-FixedVSCodeWorkspace (Get-FixedVSCodeWorkspace)
            }
        } catch {
            $Restored = $false
            Write-Log ("WARN: 固定ワークスペース確認に失敗（{0}）" -f $_.Exception.Message)
        }
    }
    if (-not $Restored) { Restore-ReloadSnapshot -EnsurePinned }
}

if ($FunctionsOnly) { return }

$claude = Join-Path $env:USERPROFILE '.claude'
$script:logPath = Join-Path $claude 'nightly-reload-vscode.log'
$marker = Join-Path $claude 'nightly-reload-vscode.last'
$activatedMarker = Join-Path $claude 'nightly-reload-vscode.ext-activated'
$script:pinnedRestoreAttempted = $false

try {
    $windowHandles = @(Get-VSCodeWindowHandles)
    if ($windowHandles.Count -eq 0) { 
        # 000 の窓が消えた場合は保護判定や更新の有無によらず finally で起動する。
        if ([string]$env:COMPUTERNAME -ieq '000KIMPC' -and (Test-PinnedSessions $claude)) { exit 0 }
        # VSCode ウィンドウがない場合は、最小限のセッションチェックのみ行う
        if (Test-RemoteControlProtection) { exit 0 }
        
        # 拡張機能の更新が必要な場合や退避されたセッションがある場合は再起動を試みる
        $codeCli = Resolve-CodeCli
        if (-not $codeCli) { Write-Log 'SKIP: code.cmd（VSCode CLI）が見つからない'; exit 0 }
        
        $installedLine = (& $codeCli --list-extensions --show-versions 2>$null) |
            Where-Object { $_ -match '^orgiast\.next-session@' } | Select-Object -First 1
        $diskVersion = $null
        if ($installedLine) { try { $diskVersion = [version](($installedLine -split '@', 2)[1]) } catch {} }
        $activatedVersion = Get-ActivatedExtVersion $activatedMarker
        $updatePending = Test-ExtensionUpdatePending $diskVersion $activatedVersion
        
        $since = if (Test-Path $marker) { (Get-Item $marker).LastWriteTime } else { (Get-Date).AddDays(-1) }
        $moved = 0
        $purgeLog = Join-Path $claude 'purge-hidden-sessions.log'
        if (Test-Path $purgeLog) {
            foreach ($line in (Get-Content -Path $purgeLog -Encoding utf8 -ErrorAction SilentlyContinue)) {
                if ($line -match '^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d) MOVED') {
                    [datetime]$stamp = [datetime]::MinValue
                    if ([datetime]::TryParse($Matches[1], [ref]$stamp) -and $stamp -gt $since) { $moved++ }
                }
            }
        }
        
        if ($updatePending -or $moved -gt 0) {
            Write-Log 'INFO: VSCode ウィンドウが無いが、更新または退避セッションがあるため再起動を試みる'
            if ($DryRun) { Write-Log 'DRYRUN: ウィンドウなしでの再起動をスキップ'; exit 0 }
            $storage = Join-Path $env:APPDATA 'Code\User\globalStorage\storage.json'
            $restoreTargets = @(Get-VSCodeRestoreTargets $storage)
            # スナップショットを取らない経路では、更新確認中に始まったセッションも保護する。
            if (Test-RemoteControlProtection) { exit 0 }
            if (Invoke-VSCodeRestart $codeCli $restoreTargets) {
                Write-Log 'RELOADED: ウィンドウなし状態での再起動成功'
                Set-Content -Path $marker -Value (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') -Encoding utf8
                if ($diskVersion) { Set-Content -Path $activatedMarker -Value $diskVersion.ToString() -Encoding utf8 }
                exit 0
            } else {
                Write-Log 'SKIP: VSCode の表示中ウィンドウが無い（再起動試行失敗）'; exit 0
            }
        } else {
            Write-Log 'SKIP: VSCode の表示中ウィンドウが無い'; exit 0 
        }
    }

    $snapshotPath = Join-Path $claude 'reload-snapshot.json'
    $policy = Get-RestartPolicy @(Get-Process Code -ErrorAction SilentlyContinue | ForEach-Object { $_.StartTime })
    if ($policy.Overdue) { Write-Log ('FORCE-RESTART: Code age={0:N1}h >= 72h; bypass busy and URI reload' -f $policy.AgeHours) }

    $agentsUsable = $false
    $interactiveIds = @()
    try {
        # タスクスケジューラの非対話環境では PATH に claude が無いことがある。無ければ既定の導入先を直接使う。
        $claudeCli = (Get-Command claude -ErrorAction SilentlyContinue | Select-Object -First 1).Source
        if (-not $claudeCli) {
            $candidate = Join-Path $env:USERPROFILE '.local\bin\claude.exe'
            if (Test-Path -LiteralPath $candidate) { $claudeCli = $candidate }
        }
        if (-not $claudeCli) { Write-Log 'WARN: claude CLI が見つからないため busy 判定を全 jsonl に戻す'; throw 'claude CLI not found' }
        $agentsOutput = (& $claudeCli agents --json 2>$null) -join "`n"
        if (-not [string]::IsNullOrWhiteSpace($agentsOutput)) {
            $parsed = $agentsOutput | ConvertFrom-Json -ErrorAction Stop
            $interactiveIds = @(Get-InteractiveSessionIdsFromJson $agentsOutput)
            $agentsUsable = $null -ne $parsed
        }
    } catch { $agentsUsable = $false }
    $busy = @(Get-BusySessionFiles (Join-Path $claude 'projects') (Get-Date).AddMinutes(-15) $interactiveIds $agentsUsable)
    if ($busy.Count -gt 0 -and -not $policy.Overdue) {
        $busyMessage = "作業中（直近15分に更新されたVSCodeセッション {0} 件: {1}）" -f $busy.Count, $busy[0].Name
        if ($DryRun) { Write-Log ("DRYRUN: 実行時はSKIP（{0} / スナップショット {1}件）" -f $busyMessage, (Get-ReloadSnapshotCount)) }
        else { Write-Log ("SKIP: {0}" -f $busyMessage) }
        exit 0
    }

    $codeCli = Resolve-CodeCli
    if (-not $codeCli) { Write-Log 'SKIP: code.cmd（VSCode CLI）が見つからない'; exit 0 }

    $installedLine = (& $codeCli --list-extensions --show-versions 2>$null) |
        Where-Object { $_ -match '^orgiast\.next-session@' } | Select-Object -First 1
    $diskVersion = $null
    if ($installedLine) { try { $diskVersion = [version](($installedLine -split '@', 2)[1]) } catch {} }
    $activatedVersion = Get-ActivatedExtVersion $activatedMarker
    $updatePending = Test-ExtensionUpdatePending $diskVersion $activatedVersion

    $since = if (Test-Path $marker) { (Get-Item $marker).LastWriteTime } else { (Get-Date).AddDays(-1) }
    $moved = 0
    $purgeLog = Join-Path $claude 'purge-hidden-sessions.log'
    if (Test-Path $purgeLog) {
        foreach ($line in (Get-Content -Path $purgeLog -Encoding utf8 -ErrorAction SilentlyContinue)) {
            if ($line -match '^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d) MOVED') {
                [datetime]$stamp = [datetime]::MinValue
                if ([datetime]::TryParse($Matches[1], [ref]$stamp) -and $stamp -gt $since) { $moved++ }
            }
        }
    }
    if (-not $policy.Due -and $moved -eq 0 -and -not $updatePending) { Write-Log 'SKIP: 退避されたセッションも拡張の更新待ちも無い'; exit 0 }

    $reasonParts = @()
    if ($policy.Due) { $reasonParts += ('nightly restart / Code age={0:N1}h' -f $policy.AgeHours) }
    if ($moved -gt 0) { $reasonParts += "退避 $moved 件" }
    if ($updatePending) { $reasonParts += "更新待ち $diskVersion" }
    $reason = $reasonParts -join ' / '
    $requiredVersion = [version]'0.2.0'
    $uriEligible = -not $policy.Due -and $diskVersion -and $diskVersion -ge $requiredVersion -and $activatedVersion -and $activatedVersion -ge $requiredVersion
    $pathLabel = if ($uriEligible) { 'URI（未確認時はRestart）' } else { 'Restart' }
    if ($DryRun) {
        $sessionCount = Get-ReloadSnapshotCount
        Write-Log ("DRYRUN: ここで再起動する（{0} / {1} / 対象窓 {2} / スナップショット {3}件）" -f $pathLabel, $reason, $windowHandles.Count, $sessionCount)
        Write-Log 'DRYRUN: 復帰確認をスキップ'
        exit 0
    }

    $useRestart = -not $uriEligible
    if ($uriEligible) {
        Save-ReloadSnapshot $snapshotPath
        $beforePids = @(Get-ExtensionHostPids)
        & $codeCli --open-url 'vscode://orgiast.next-session/reload?probe=1' | Out-Null
        Start-Sleep -Seconds 20
        $afterPids = @(Get-ExtensionHostPids)
        $useRestart = (($beforePids -join ',') -eq ($afterPids -join ','))
        if (-not $useRestart) {
            Set-Content -Path $marker -Value (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') -Encoding utf8
            if ($diskVersion) { Set-Content -Path $activatedMarker -Value $diskVersion.ToString() -Encoding utf8 }
            Write-Log ("RELOADED: 再読み込みを実行（URI / {0}）" -f $reason)
            Restore-ReloadSnapshot $snapshotPath
        } else { Write-Log 'FALLBACK: URI 後も拡張ホスト PID が変わらないため Restart へ切替' }
    }

    if ($useRestart) {
        Enable-SleepInhibition
        try {
            $storage = Join-Path $env:APPDATA 'Code\User\globalStorage\storage.json'
            $restoreTargets = @(Get-VSCodeRestoreTargets $storage)
            Save-ReloadSnapshot $snapshotPath
            if (-not (Invoke-VSCodeRestart $codeCli $restoreTargets)) { exit 0 }
            Set-Content -Path $marker -Value (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') -Encoding utf8
            if ($diskVersion) { Set-Content -Path $activatedMarker -Value $diskVersion.ToString() -Encoding utf8 }
            $updateLabel = if ($updatePending) { $diskVersion.ToString() } else { 'なし' }
            Write-Log ("RELOADED: 再起動を実行（Restart / 退避 {0} 件 / 更新待ち {1}）" -f $moved, $updateLabel)
            Restore-ReloadSnapshot $snapshotPath
        } finally {
            Disable-SleepInhibition
        }
    }
} catch {
    Write-Log ("ERROR: 再読み込み処理で例外（{0}）" -f $_.Exception.Message)
} finally {
    try { Confirm-PinnedSessions $claude ([bool]$DryRun) $script:pinnedRestoreAttempted }
    catch { Write-Log ("ERROR: 固定セッション確認に失敗（{0}）" -f $_.Exception.Message) }
}
exit 0
