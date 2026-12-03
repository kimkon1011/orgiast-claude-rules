---
name: platform-node-homedir-ignores-powershell-home
description: E2E で偽 HOME を作るとき PowerShell の $HOME だけ差し替えても効かない。Node の os.homedir() は USERPROFILE を見るので $env:USERPROFILE も差し替える。差し替え漏れで本番の heartbeat/task-sheet に書き込んだ実例あり
metadata:
  node_type: memory
  type: reference
  originSessionId: 5c4ec5f8-ac03-4295-bd41-1401d97d0a62
  modified: 2026-10-13T16:04:54.678Z
---

# PowerShell の `$HOME` と Node の `os.homedir()` は別物（Windows）

Windows で「偽 HOME を作って E2E する」ときは **両方** 差し替える必要がある（2026-10-14 実測）。

- PowerShell の `$HOME` は `Set-Variable -Name HOME ... -Force` で差し替わる。
- Node の `os.homedir()` は **`USERPROFILE`**（無ければ HOMEDRIVE+HOMEPATH）を読む。`$HOME` は見ない。

`tools/nightly-bootstrap.ps1` の E2E で `$HOME` だけ差し替えたところ、
`tools/lib/heartbeat.mjs` は本物の `C:\Users\uers\.claude\heartbeat\` に書き、
`task-sheet.env` も本物を読んで **本番の task-sheet にハートビートを送ってしまった**（実害は次の実走で上書きされて無し）。

**How to apply:** 偽 HOME の起動スクリプトには必ず両方書く。

```powershell
Set-Variable -Name HOME -Value $fakeHome -Force
$env:USERPROFILE = $fakeHome      # ← これが無いと Node 側が本物を見る
$env:ORGIAST_NIGHTLY_REPO = $fakeRepo
```

検証は「偽 HOME の下に期待ファイルができたか」で判定する。本物の `~/.claude/heartbeat/<job>.json` を見て
「できた」と判定すると、差し替え漏れを見逃したまま本番を汚す。

関連: [[platform-meishi-order-needs-playwright-tree]]
