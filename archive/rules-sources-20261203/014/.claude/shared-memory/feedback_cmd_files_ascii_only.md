---
name: feedback-cmd-files-ascii-only
description: .cmd/.bat は英数字だけ・CRLF。日本語は .ps1/.mjs 側。デスクトップ起動ファイルは手書きせず make-desktop-launcher を使う（cmd-ascii-guard が止める）
metadata:
  node_type: memory
  type: feedback
  originSessionId: fc1b2031-b2c3-477d-8d96-7a6b2f0a04df
  modified: 2026-11-04T12:49:27.237Z
---

.cmd / .bat に日本語（非ASCII）を書かない。`chcp 65001` を先頭に書いても cmd.exe はバッチを CP932＋バイトオフセットで読むので、日本語行とその後の行が壊れ「内部コマンドまたは外部コマンド…として認識されていません」になり、本処理まで実行されない。

**Why:** 2026-11-04 kim-PC で、1Password 初期設定のデスクトップ .cmd を Write ツールで手書き（UTF-8・LF・日本語 echo）→全行が文字化けで失敗し、kim に2回ダブルクリックさせた。既存の `tools/make-desktop-launcher.mjs` を使わなかったのが直接原因。kim「全プロジェクト・全PC・全アカウントで二度と起こさないように」。[[feedback_handoff_must_be_one_click]]

**How to apply:** デスクトップの起動ファイルは `node tools/make-desktop-launcher.mjs --name <名前> --ps-file <ASCIIパスの.ps1>` で作る。どうしても .cmd を書くなら英数字のみ・CRLF にし、日本語の案内は呼び出す node/PowerShell 側で出す（Node は WriteConsoleW で文字化けしない）。PreToolUse フック cmd-ascii-guard（ブランチ fix/cmd-ascii-guard）が Write/Edit 時に非ASCIIの .cmd/.bat を deny する。
