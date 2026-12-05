---
name: feedback-ps1-japanese-needs-bom
description: 日本語を含む .ps1 は UTF-8 BOM 付きで保存しないと Windows PowerShell 5.1 で構文エラーになる
metadata:
  node_type: memory
  type: feedback
  originSessionId: a863089c-aa2a-44b1-b805-31d968e2cafc
  modified: 2026-11-05T11:15:53.255Z
---

日本語の文字列を含む .ps1（make-desktop-launcher で包むものを含む）は、UTF-8 **BOM 付き**で保存する。BOM なしだと Windows PowerShell 5.1 が CP932 として読み、文字化けして `Missing closing ')'` などの構文エラーになる。pwsh 7 では BOM なしでも動くため、pwsh だけで試すと見逃す。

**Why:** 2026-10-29 enroll-from-clipboard.ps1 で実測。ランチャーは pwsh を優先し、無い PC では powershell.exe に落ちるので、PC によって壊れる。
[REDACTED]

## 索引の要約
- BOM なしは PS 5.1 で文字化け→構文エラー。pwsh だけの試験では見逃す
