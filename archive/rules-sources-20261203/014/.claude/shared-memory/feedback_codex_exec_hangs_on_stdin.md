---
name: feedback-codex-exec-hangs-on-stdin
description: WSL経由の codex exec は stdin を閉じないと「Reading additional input from stdin...」で無限に停止する。背景実行時は < /dev/null か codex-do.mjs --prompt-file --timeout
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 7385f86a-bab7-415a-af65-1669ec46c980
  modified: 2026-08-28T03:02:47.909Z
---

`wsl -d Ubuntu -- bash -lc 'codex exec "…" > log 2>&1'` を**バックグラウンド実行**すると、Codex が `Reading additional input from stdin...` と表示したまま**永久に止まる**（2026-08-27 実測: 1日放置しても出力0バイト・変更0件のまま生存）。ログを見ないと「長考中」と区別がつかない。

**How to apply:**
- 背景で投げるときは **必ず `< /dev/null`** を付ける。または house tool `node tools/codex-do.mjs --prompt-file <指示ファイル> --cwd <path> --timeout 1800`（MEMORY同梱＋タイムアウト付き、PreToolUse hook もこれを推奨する）。
- 生存確認は `wsl -d Ubuntu -- bash -lc "ps -eo pid,etime,stat,args | grep '[c]odex'"`。`etime` が伸びるだけで出力が無ければ stdin 待ちを疑う。**kill は該当 PID だけ**（並行セッションの codex が同時に走っている）。
- `codex-do.mjs --help` は**ヘルプを出さず引数をプロンプトとして実行**する。オプション確認のつもりで叩くとセッションが1本立つ。
- 出力を `| tail` に流すとバッファされて hang と実行中の区別がつかない。ファイルへリダイレクトして後から読む。

**Why:** 委譲が「静かに死ぬ」典型例。監督は投げっぱなしにせず、返ってこない時に**プロセスの生死とログ実体**を見る。[[feedback-delegation-paths-fail-silently]] [[feedback-codex-windows-sandbox-bug-use-wsl]]

## 索引の要約
- 背景実行は `< /dev/null` か codex-do.mjs --prompt-file --timeout
