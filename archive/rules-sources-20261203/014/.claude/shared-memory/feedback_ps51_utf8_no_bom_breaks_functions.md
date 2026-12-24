---
name: ps51-utf8-no-bom-breaks-functions
description: タスクスケジューラが powershell.exe(5.1) で走らせる .ps1 に日本語があり UTF-8 BOM が無いと、関数定義ごと誤読され「Write-SyncLog が見つからない (CommandNotFoundException)」等で無音失敗する。~/.claude/tools/sync-orgiast-main.ps1 が 2026-09-10 まで壊れていた
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 35f2b631-ddf4-4f1c-a3ff-036c13acada8
  modified: 2026-09-10T01:18:58.367Z
---

無人タスクの .ps1 は **UTF-8 BOM 付き**で保存する。BOM 無し UTF-8 に日本語コメント/文字列が含まれると、`powershell.exe`（5.1）は Shift-JIS として読み、`function` ブロックの境界が壊れて後続で「用語 'Write-SyncLog' は…認識されません」になる。ログには時刻だけの空行や文字化けが残り、本来の処理（git fetch/reset）は一切走らない。

**Why:** 2026-09-10、毎時の orgiast-main 同期（`~/.claude/tools/sync-orgiast-main.ps1`）がこれで止まっており、main にマージした夜間スクリプトが orgiast-main に届いていなかった。pwsh 7 で手動実行すると通るため気付きにくい。

**How to apply:**
- 新規/編集した .ps1 は `[IO.File]::WriteAllText($p, $text, [Text.UTF8Encoding]::new($true))` で BOM 付きにする。Write ツールで書くと BOM 無しになるので、書いた直後に BOM を付け直すか、点検コマンド `[IO.File]::ReadAllBytes($p)[0..2]` が EF BB BF かを見る。
- 無人タスクの検証は必ず `powershell.exe -NoProfile -File …`（5.1）で行い、pwsh の結果だけで「通った」と言わない。
- 症状の見分け: ログに `CommandNotFoundException` と時刻だけの行、orgiast-main の HEAD が origin/main より古い。
