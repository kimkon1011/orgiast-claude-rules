---
name: feedback-powershell-hook-stdin-utf8
description: PowerShell で Claude Code hook の stdin/stdout は UTF-8 を明示しないと日本語が壊れる（入力も出力も両方）
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 29fae6e6-a439-4aed-98a9-acd2779d7887
---

PowerShell スクリプトを Claude Code hook として使うとき、**入力も出力も**明示 UTF-8 にしないと日本語が壊れる。

## 入力 (stdin)
`[Console]::In.ReadToEnd()` で stdin を読むと **日本語 Windows のデフォルト Shift-JIS で解釈されて UTF-8 JSON が破壊される**。`cwd` に日本語パス（例: `CLAUDE.md配布`）が入っているとクォート区切りまで壊れて ConvertFrom-Json が失敗する。

## 出力 (stdout) ← 2026-05-28 追加
`Write-Output $json`（additionalContext や decision:block の JSON）も **CP932 stdout で出力され、Claude Code が UTF-8 で読んで文字化け**する。スマホ返信が `�X�}�z` のように化けて届く症状。`Write-StdoutUtf8`（生 UTF-8 バイト出力）に置換すること:
```powershell
function Write-StdoutUtf8 {
  param([string]$Text)
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($Text)
  $out = [Console]::OpenStandardOutput()
  $out.Write($bytes, 0, $bytes.Length); $out.Flush()
}
```
claude-mobile では post-stop / get-replies-on-session-start / post-prompt の3 hook を `Write-Output` → `Write-StdoutUtf8` に修正済み。hook は毎回 fresh 実行なので修正は次 fire から即有効（再起動不要）。Web Push 送信側（relay→lib/push.ts→sw.js）は JSON.stringify + web-push で UTF-8 クリーン、化けてたのは過去の手動テスト送信。

**Why**: 2026-05-26、Claude Mobile プロジェクトの post-prompt.ps1 / post-stop.ps1 が `Conversion from JSON failed ... unexpected character 'p' at position 239` で全件失敗していた。原因は `cwd:"c:\\Users\\uers\\Downloads\\CLAUDE.md驟榊ｸ・` のように `配布` が CP932 解釈で化け、終端 `"` まで壊れていた。

**How to apply**:
- すべての Claude Code hook PowerShell スクリプトで以下のヘルパーを使う:
  ```powershell
  function Read-StdinUtf8 {
    $stdin = [Console]::OpenStandardInput()
    $ms = [System.IO.MemoryStream]::new()
    $buf = [byte[]]::new(8192)
    while (($n = $stdin.Read($buf, 0, $buf.Length)) -gt 0) { $ms.Write($buf, 0, $n) }
    return [System.Text.Encoding]::UTF8.GetString($ms.ToArray())
  }
  ```
- `[Console]::In.ReadToEnd()` を直接使わない
- 失敗診断: hook で `$raw | Out-File -Encoding UTF8 dump.txt` してから別環境で確認すると mojibake バイトが目視できる
- `Get-Content -Encoding UTF8` は PowerShell 7+ なら大体 OK（transcript JSONL 読み出し用）

関連: [[project-claude-mobile]] / [[feedback-claude-code-hook-async-caveat]]
