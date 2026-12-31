# RulesRepoFetch.ps1 — このリポジトリ（kimkon1011/orgiast-claude-rules）の
# ファイルを、認証あり／なしの複数経路で取得する PowerShell 関数。
#
# 使い方:
#   . (Join-Path $PSScriptRoot 'RulesRepoFetch.ps1')
#   $result = Get-RulesRepoFile -Path 'fleet-command.json' -Ref 'main'
#   if ($result.ok) { $result.content } else { $result.reason }
#
# 経路（順に試行）:
#   (a) ローカルの作業ツリー（既定 $HOME\.claude\nightly-repo）から
#       `git show <ref>:<path>` で読む。
#   (b) 認証付き GitHub Contents API（トークンは GH_TOKEN / GITHUB_TOKEN 環境変数、
#       無ければ `gh auth token` の出力）。
#   (c) 従来の raw.githubusercontent.com（公開中のみ成功）。
#
# 戻り値: [PSCustomObject]@{ ok = $true/false; content = $null/string; reason = $null/string }

function Get-RulesRepoFile {
    param(
        [Parameter(Mandatory = $true)]
        [string]$Path,
        [string]$Ref = 'main',
        [string]$RepoPath = '',
        [string]$Token = '',
        [switch]$RemoteOnly
    )
    $ErrorActionPreference = 'Stop'
    $failure = [PSCustomObject]@{ ok = $false; content = $null; reason = 'Rules file unavailable'; source = $null }
    foreach ($item in @($Path, $Ref)) {
        if ($item -match '\\|(^|/)(\.{0,2})(/|$)' -or $item.Contains([char]0)) { return $failure }
    }
    if ($Ref.StartsWith('-')) { return $failure }
    $OWNER = 'kimkon1011'
    $REPO_NAME = 'orgiast-claude-rules'
    $RAW_BASE = "https://raw.githubusercontent.com/${OWNER}/${REPO_NAME}"
    $API_BASE = "https://api.github.com/repos/${OWNER}/${REPO_NAME}"

    # 経路(a): ローカル作業ツリー
    $repoCandidates = @()
    if ($RemoteOnly) { $repoCandidates = @() } elseif ($RepoPath) {
        $repoCandidates = @($RepoPath)
    } else {
        $homeDir = if ($env:ORGIAST_HOME) { $env:ORGIAST_HOME } else { $HOME }
        $repoCandidates = @(
            $env:ORGIAST_REPO,
            (Join-Path $homeDir '.claude\nightly-repo'),
            (Join-Path $homeDir 'orgiast-claude-rules'),
            (Join-Path $homeDir 'Downloads\orgiast-claude-rules')
        ) | Where-Object { $_ } | Select-Object -Unique
    }
    foreach ($rp in $repoCandidates) {
        if (-not $rp) { continue }
        if (-not (Test-Path -LiteralPath (Join-Path $rp '.git'))) { continue }
        try {
            $content = & git -C $rp show "${Ref}:${Path}" 2>$null
            if ($LASTEXITCODE -eq 0 -and $content -ne $null) {
                return [PSCustomObject]@{ ok = $true; content = ($content -join "`n"); reason = $null; source = "worktree:$rp" }
            }
        } catch { continue }
    }

    # 経路(b): 認証付き GitHub Contents API
    $resolvedToken = ''
    if ($Token) {
        $resolvedToken = $Token
    } elseif ($env:GH_TOKEN) {
        $resolvedToken = $env:GH_TOKEN
    } elseif ($env:GITHUB_TOKEN) {
        $resolvedToken = $env:GITHUB_TOKEN
    } else {
        try {
            $ghOut = & gh auth token --hostname github.com 2>$null
            if ($LASTEXITCODE -eq 0 -and $ghOut) { $resolvedToken = $ghOut.Trim() }
        } catch {}
    }
    $name = (($Path -split '/') | ForEach-Object { [uri]::EscapeDataString($_) }) -join '/'
    $branch = (($Ref -split '/') | ForEach-Object { [uri]::EscapeDataString($_) }) -join '/'
    $sources = @()
    if ($resolvedToken) { $sources += 'api' }
    $sources += 'raw'
    foreach ($source in $sources) {
        $url = "$RAW_BASE/$branch/$name"
        $headers = @{}
        if ($source -eq 'api') {
            $url = "$API_BASE/contents/${name}?ref=$([uri]::EscapeDataString($Ref))"
            $headers = @{ Accept = 'application/vnd.github.raw'; Authorization = "Bearer $resolvedToken" }
        }
        try {
            # Read bytes so JSON and multiline UTF-8 text are preserved on PS 5.1 and 7.
            $response = Invoke-WebRequest -Uri $url -Headers $headers -MaximumRedirection 0 -UseBasicParsing -TimeoutSec 15 -ErrorAction Stop
            if ($response.StatusCode -ne 200) { continue }
            $text = [Text.Encoding]::UTF8.GetString($response.RawContentStream.ToArray())
            if ($text -and (-not $resolvedToken -or -not $text.Contains($resolvedToken))) {
                return [PSCustomObject]@{ ok = $true; content = $text; reason = $null; source = $source }
            }
        } catch {}
    }
    return $failure
}
