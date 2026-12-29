# PowerShell 5.1 and 7. No network or real credentials.
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'RulesRepoFetch.ps1')
function Assert($condition, $message) { if (-not $condition) { throw $message } }
function gh { $global:LASTEXITCODE = 1; 'ignored' }
function Invoke-WebRequest {
    param($Uri, $Headers, $MaximumRedirection, [switch]$UseBasicParsing, $TimeoutSec, $ErrorAction, $OutFile)
    $script:requests += [pscustomobject]@{ url = $Uri; auth = $Headers.Authorization; redirects = $MaximumRedirection }
    if ($script:offline) { throw "offline $($Headers.Authorization)" }
    if ($PSBoundParameters.ContainsKey("OutFile")) { return }
    [pscustomobject]@{ StatusCode = 200; RawContentStream = [IO.MemoryStream]::new([Text.Encoding]::UTF8.GetBytes($script:body)) }
}
$oldGh = $env:GH_TOKEN
$oldGithub = $env:GITHUB_TOKEN
try {
    $env:GH_TOKEN = $env:GITHUB_TOKEN = $null
    $requests = @()
    $body = "{`n  `"id`": 1`n}"
    $result = Get-RulesRepoFile -Path 'a.json' -RemoteOnly
    Assert ($result.ok -and $result.source -eq 'raw' -and !$requests[0].auth) 'logged out gh'
    $result = Get-RulesRepoFile -Path 'docs/a #.json' -RemoteOnly -Token 'fixture'
    Assert ($result.ok -and $result.content -ceq $body) 'JSON preservation'
    Assert ($requests[1].url -ceq 'https://api.github.com/repos/kimkon1011/orgiast-claude-rules/contents/docs/a%20%23.json?ref=main') 'API URL'
    Assert ($requests[1].auth -eq 'Bearer fixture' -and $requests[1].redirects -eq 0) 'API auth'
    $result = Get-RulesRepoFile -Path '../other' -RemoteOnly -Token 'fixture'
    Assert (!$result.ok -and $requests.Count -eq 2) 'path escape'
    $offline = $true
    $result = Get-RulesRepoFile -Path 'a.json' -RemoteOnly -Token 'fixture'
    Assert (!$result.ok -and !(($result | ConvertTo-Json) -match 'fixture') -and !$requests[3].auth) 'failure redaction'
    # The recovery script runs standalone. Exercise both embedded download blocks.
    $offline = $false
    $apiUrl = 'https://api.github.com/repos/kimkon1011/orgiast-claude-rules/zipball/main'
    foreach ($name in 'fleet-fix-now', 'onboarding-sync') {
        $source = Get-Content (Join-Path $PSScriptRoot "../$name.ps1") -Raw -Encoding UTF8
        $start = $source.IndexOf('$zipToken = $env:GH_TOKEN')
        $end = $source.IndexOf('$request = $null }', $start) + '$request = $null }'.Length
        $block = $source.Substring($start, $end - $start).Replace("[Net.WebRequest]::Create('$apiUrl')", '$fakeRequest')
        Assert (!$block.Contains('::Create(')) 'network must be mocked'
        $download = [scriptblock]::Create($block)
        $fakeRequest = [pscustomobject]@{ AllowAutoRedirect = $true; Headers = @{}; Accept = ''; UserAgent = '' }
        $fakeRequest | Add-Member ScriptMethod GetResponse {
            $reply = [pscustomobject]@{ StatusCode = 302; Headers = @{ Location = $script:location } }
            $reply | Add-Member ScriptMethod Dispose {}
            return $reply
        }
        $requests = @()
        $env:GH_TOKEN = $null
        . $download
        Assert ($requests[0].url -eq 'https://github.com/kimkon1011/orgiast-claude-rules/archive/refs/heads/main.zip' -and !$requests[0].auth) 'public archive'
        $env:GH_TOKEN = 'fixture'
        $location = 'https://codeload.github.com/example/archive'
        . $download
        Assert (!$fakeRequest.AllowAutoRedirect -and $fakeRequest.Headers.Authorization -eq 'Bearer fixture' -and $fakeRequest.Accept -eq 'application/vnd.github+json') 'zipball request'
        Assert ($requests[1].url -eq $location -and !$requests[1].auth) 'credential-free redirect'
        $location = 'https://example.org/archive'
        $failed = $false
        try { . $download } catch { $failed = $_.Exception.Message -eq 'Repository ZIP download failed' }
        Assert ($failed -and $requests.Count -eq 2) 'unexpected redirect'
    }
    $offline = $true
    # Exercise the actual queue block with fake command data and no external jobs.
    $source = Get-Content (Join-Path $PSScriptRoot '../fleet-poller.ps1') -Raw -Encoding UTF8
    $start = $source.IndexOf('try {', $source.IndexOf("'power-save'   ="))
    $end = $source.IndexOf('$fleetLogDir =', $start)
    $queue = [scriptblock]::Create($source.Substring($start, $end - $start))
    $rulesFetchLoaded = $true
    $repo = $H = $PSScriptRoot
    $WL = @{ check = { $script:executed++; 'OK' } }
    function Post {}
    function Test-Path { $true }
    function Get-Content { 'old' }
    function Add-Content { param($Path, $Value); $script:recorded += $Value }
    $recorded = @()
    $executed = 0
    $body = '{"runId":"new","task":"check"}'
    . $queue
    Assert ($pollFailed -and !$recorded.Count -and !$executed) 'failed poll'
    $offline = $false
    . $queue
    Assert (!$pollFailed -and $recorded[0] -eq 'new' -and $executed -eq 1) 'recovered poll'
    'RulesRepoFetch tests passed'
} finally {
    $env:GH_TOKEN = $oldGh
    $env:GITHUB_TOKEN = $oldGithub
}
