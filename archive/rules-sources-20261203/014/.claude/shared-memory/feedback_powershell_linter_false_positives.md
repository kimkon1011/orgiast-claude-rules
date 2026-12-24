---
name: feedback-powershell-linter-false-positives
description: VSCode PowerShell 拡張のリンタは hash literal / try-catch を頻繁に誤認する。実体検証はパーサで
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 29fae6e6-a439-4aed-98a9-acd2779d7887
---

VSCode の PowerShell 拡張 (PSScriptAnalyzer 系) は以下のパターンで **false positive** を量産する:

- `@{ key = $val } | ConvertTo-Json` の直後に `if (...) { ... }` を書くと「Missing '=' operator after key in hash literal」
- `if ($x) { single-line statement }` を書くと「Missing closing '}' in statement block」
- 文字列補間 `"text=$var"` を hash literal と誤認
- 大きめの `try { ... } catch { ... }` を「missing Catch」と誤判定
- 関数で `return $localVar` を「assigned but never used」

これらが赤線で出ても **コードは実際は動く**。判定は VSCode の見た目ではなく PowerShell 本体のパーサで取る:

```bash
pwsh -NoProfile -Command "[System.Management.Automation.Language.Parser]::ParseFile('C:\\path\\to\\file.ps1',[ref]\$null,[ref]\$null) | Out-Null; 'parse OK'"
```

**Why**: 2026-05-26、Claude Mobile の hook 群を書いている最中、`<ide_diagnostics>` で大量に "Missing '=' operator" / "Try statement missing Catch" が出続けたが、`ParseFile` は全て OK を返した。実行も正常。リンタ警告を真に受けて構造を書き換えるとコード品質が下がる。

**How to apply**:
- VSCode の PowerShell linter エラーを見たら、まず `ParseFile` で実体検証する
- 一行 if 文 (`if ($x) { stmt }`) を機械的に複数行に展開しない（パーサが通っているならそのまま）
- 文字列補間で linter が混乱する場合のみ `("text=" + $var)` のように concat に書き換える（最終手段）
- "assigned but never used" 警告は、関数の最後で `return` する変数では正常動作なので無視

由来: hooks/_lib.ps1, post-stop.ps1, post-prompt.ps1 で linter 警告に何度も翻弄されたが、最終的に全て false positive と確定。

関連: [[project-claude-mobile]] / [[feedback-powershell-hook-stdin-utf8]]
