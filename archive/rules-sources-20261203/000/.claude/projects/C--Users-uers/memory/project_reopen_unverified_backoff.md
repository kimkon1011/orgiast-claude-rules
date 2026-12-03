---
name: project_reopen_unverified_backoff
description: 自動再開（reopen-lost-sessions）が 11/21 13:15 以降 verified=0。同じ約30件の失敗セッションを6hごとに再試行し exit1。backoff 修正は未実装で指示書あり
metadata:
  node_type: memory
  type: project
  originSessionId: 40c5bb9d-28e9-4081-8307-d2d32c888e85
  modified: 2026-11-25T07:40:29.022Z
---

11/21 13:15 JST 以降、reopen-lost-sessions の再開成功は0件（11/22 0/102、11/23 0/19）。VS Code の拡張機能ホストが「応答なし」を連発しているのが原因の推定（未確定）。
- ログが残らない問題とロック中の exit 1 は PR #2628（11/23 マージ）で解決済み。タスクの node は Program Files に固定済みで、11/24 0:35 の結果は 0。
- 残り: 再試行の間隔を段階的に延ばす・既知の失敗では exit1 にしない修正。指示書は Downloads/codex-briefs/reopen-unverified-backoff.md（実行コマンドも本体に記載）。11/23 の codex-do はセッション終了で止まり、PR は未作成。
- 11/24 の Codex 実行は WSL /tmp で実装・テスト中に打ち切られ、WSL 再起動で差分ごと消えた（PR なし）。再実行用の指示書は Downloads/codex-briefs/reopen-unverified-backoff-run2.md（作業場所を Windows 側 Downloads/wt-reopen-backoff に固定）。codex の復帰は 11/25 17:02 JST。
- VS Code の再読み込み可否は kim-inbox ask ki-20261122234015-d92c が未回答。

**Why:** 失敗する再試行を続けるとタスク失敗の通知が増え続け、本当に切れたセッションの再開も起きない。
**How to apply:** Codex を実行する前に gh pr list --head fix/reopen-unverified-backoff で既存の PR を確認する。VS Code の再読み込みは kim の OK を受けてから行う（稼働中の約13セッションが切れるため）。
