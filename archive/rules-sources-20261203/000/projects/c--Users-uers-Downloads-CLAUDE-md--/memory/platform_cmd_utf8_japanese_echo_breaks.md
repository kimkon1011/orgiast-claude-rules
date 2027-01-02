---
name: platform-cmd-utf8-japanese-echo-breaks
description: デスクトップ手渡し用 .cmd に日本語を直接書くと cmd.exe の UTF-8 パースで行が壊れる。ASCII の .cmd から BOM付きUTF-8 の .ps1 を呼ぶ2層にする
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 3b0d73a4-dc0d-4c31-a10c-9cdf418243fe
  modified: 2026-09-17T17:07:45.470Z
---

**事象（2026-09-18 実測）**: `chcp 65001` を先頭に置いた .cmd に日本語の `echo` 行を書いたら、**行の途中でコマンドが分割されて壊れた**。
`echo 2. Grok Bot を開きます（すでに起動中ならその画面が出ます）` → `'出ます）' is not recognized as an internal or external command`。
全角括弧の有無にかかわらず発生（`echo 3. 手順カードをメモ帳で開きます` も `'モ帳で開きます'` で壊れた）。`chcp 65001` を付けても直らない。

**How to apply:**
- 手渡し用 .cmd は **ASCII だけ**にする。日本語の表示・文字列は .ps1 側に全部置く。

      @echo off
      chcp 65001 >nul
      title <ascii only>
      powershell -NoProfile -ExecutionPolicy Bypass -File "C:\...\handoff.ps1"
      echo.
      pause

- **.ps1 は UTF-8 BOM 付き + CRLF で保存する。** Windows PowerShell 5.1 は BOM 無し UTF-8 を ANSI(Shift-JIS) と解釈して日本語が化ける。`pwsh`(7) なら BOM 無しでも読めるが、5.1 でも動く形にしておくのが安全。
- .ps1 の先頭に `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8` を入れる。入れないと**リダイレクト時に出力が ANSI になり、受け側（Bash ツールのログ等）で文字化けして「壊れた」と誤診する**（実測: 入れる前は化け、入れた後は正しく表示された）。
- 生成は Write ツール → Node で BOM/CRLF に正規化、が確実。

**検証手順（GUI を開かずに済ませる）**: `Start-Process` 行だけ `Write-Host "[DRY] ..."` に置換した複製を作って実走する。日本語表示・パス存在・クリップボード往復（`Set-Clipboard` → `Get-Clipboard` を `-eq` で比較）まで確認できる。GUI 起動行だけは未検証として正直に報告する。

**Why:** 手渡し .cmd は「1クリックで動く」ことが唯一の価値なので、開いてみたら文字化け／エラーでは user の手間が逆に増える。**ドライランで実走しないとこの壊れ方は見つからない**（目視レビューでは気づけない）。[[feedback_handoff_must_be_one_click]] [[platform_grokbot_stall_and_gui_relaunch]]
