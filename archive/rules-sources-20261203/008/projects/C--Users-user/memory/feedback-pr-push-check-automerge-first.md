---
name: feedback-pr-push-check-automerge-first
description: 既存PRのブランチへ push する前に autoMergeRequest を確認する（有効なら CI 緑で即 main 着地＝本番反映になる）
metadata:
  node_type: memory
  type: feedback
  originSessionId: a045f5d7-52bc-4edf-aaed-abfe1218ae51
  modified: 2026-11-29T12:29:14.207Z
---

既存PRのブランチへ修正を push する前に `gh pr view <N> --json autoMergeRequest` を確認する。2026-11-29 PR#2993 は 11/28 に別席（cr568）が auto-merge を有効化済みで、テスト修正を push → CI 緑の時点で無承認のまま main に着地した。今回はテストだけの修正で問題はなかったが、無人セッションでは「main 取込＝本番反映は kim-inbox 承認待ち」が守れなくなる。

**Why:** auto-merge が付いた PR への push は、実質的に main へのマージ操作になる。
**How to apply:** 無人で本体コードを直す場合、auto-merge が有効なら push 前に kim-inbox で承認を取るか、別ブランチの Draft PR にする。テストのみ・CI 修正だけの場合は push してよいが、着地したことを報告する。あわせて codex-do の判定行「変更ファイル 0 件」は worktree でコミット済みでも出るので、git log で読み戻す（[[feedback-cheap-first-false-merged-claim]]）。
