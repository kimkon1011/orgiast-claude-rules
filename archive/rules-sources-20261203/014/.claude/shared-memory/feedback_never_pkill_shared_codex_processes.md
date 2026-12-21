---
name: never-pkill-shared-codex-processes
description: Codex/WSL のプロセスを「残留」とみなして pkill しない。同じ PC で他セッションの委譲ジョブが走っている（2026-10-08 に起動37秒の別ジョブを kill した事故）
metadata:
  node_type: memory
  type: feedback
  originSessionId: fbe7ad76-633a-445f-8a96-32079a263577
  modified: 2026-10-08T09:10:18.056Z
---

ランチャーや後始末スクリプトで `pkill -f 'codex exec'` のような**名前一致の一括 kill をしない**。同じ PC・同じ WSL で他の Claude セッションや夜間バッチの Codex ジョブが同時に走っている。

**Why:** 2026-10-08、自分の detached 起動スクリプトに「stale codex を kill」を入れていて、起動 37 秒の別ジョブ（他セッションの委譲）を kill した。相手セッションは原因不明の失敗になる。

**How to apply:**
- 止めてよいのは **自分が起動した PID だけ**（Start-Process の `-PassThru` で得た PID、または codex-do の session id）。
- 「残留プロセス掃除」は既存の process-hygiene タスク（1 時間ごと）に任せ、セッション側で勝手にやらない。
- 起動前の確認は表示のみ（`ps ... | grep '[c]odex exec'`）に留める。

関連: [[feedback_codex_background_bash_10min_kill]] [[concurrent-sessions-share-worktree]]
