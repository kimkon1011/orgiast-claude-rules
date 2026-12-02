---
name: project_notify_kim_digest_quoted_failure
description: 定期報告（X AI tips 週次まとめ）の引用本文の「失敗/停止」で notify-kim が修復TODOを誤起票する件の原因と修正の進み具合
metadata:
  node_type: memory
  type: project
  originSessionId: af1b0a94-ee48-4c09-bf1b-b137283e8c5b
  modified: 2026-11-24T09:18:46.614Z
---

2026-11-24 af1b0a94 で原因確定。x-ai-tips-collect.mjs の週次通知（kind:'info'）に引用したX投稿の「失敗ラン」「停止前に」が notify-kim.mjs の FAILURE 正規表現に当たり、next-session に「通知の原因調査・修復」（notify-kim:dc457d364e18ff5d7602）が起票された。STATUS_REPORT にも NO_ACTION_REPORT にも当たらない（NO_ACTION は CURRENT_FAILURE で打ち消される）。

**Why:** 外部本文を引用する定期報告は、すべて同じ誤起票を起こしうる（evening-digest・model-scout・cost-weekly-improve・comms-hub-sync・daily-notices が候補）。
**How to apply:** 修正指示書 Downloads/codex-briefs/notify-kim-digest-quoted-failure.md（呼び出し側が digest:true を渡したら失敗判定をしない。FAILURE 正規表現は緩めない）。11/24 18:15 は codex_cooldown で保留。auto-progress で 20:26 以降に自動再開を登録済み（ブランチ fix/notify-kim-digest-quoted-failure、PR が出ていれば着地済みかを確認）。kim-inbox ki-20261124091732-f99f は判断不要の info なのに ask へ自動で格上げされたので、回収時に --seen で閉じてよい。
