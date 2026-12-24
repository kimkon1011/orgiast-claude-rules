---
name: project_pr2526_digest_skip_done
description: "推奨に完了済みタスクが出る不具合を PR#2526 で修正済み（11/21 19:57 JST マージ・配布リポ反映確認）。残りは 11/22 朝の効果確認と残TODO17の消込だけ"
metadata:
  node_type: memory
  type: project
  originSessionId: 4add3325-a9c9-4e70-80d4-a3b0a0716ce0
  modified: 2026-11-21T11:14:20.740Z
---

2026-11-21 19時の無人セッションで next-session.md 残TODO 17（next-actions.mjs が台帳で状態=完了の T-9162 を推奨に出す）を修正。

- 原因: `tools/discord-task-digest.mjs` の `pickTop()` が status を見ずに top へ入れていた。mail-task-digest も同じ関数を使う
- 修正: `ACTIVE_STATES`（未着手/進行中/保留）以外を除外＋テスト1件
- 2026-11-21 20:10 JST（セッション 20922ef2）確認: PR#2526 は state=MERGED・mergedAt 2026-11-21T10:57:45Z、CI 5件 SUCCESS。~/.claude/nightly-repo の origin/main にも同コミットあり
- 作業ツリー C:/Users/uers/Downloads/wt-digest-done-20261121 は残置（削除は許可制）
- next-session.md の編集は無人では権限拒否のため、残TODO 17 はまだ書き換えられていない

**Why:** 推奨台帳が全セッションの目的選びの起点なので、完了済みが出ると空振りの着手が起きる。
**How to apply:** マージ確認は不要。対話セッションで next-session.md の残TODO 17 を消し、11/22 朝の next-actions.md に T-9162 が出ないことだけ見る。関連: [[project_digest_born_overdue_same_day]] [[project_lane_guard_budget_misjudge]]
