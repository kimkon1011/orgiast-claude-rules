---
name: feedback-merge-done-means-runtime-updated
description: PRマージの完了定義は「origin/mainに入った」ではなく「実行環境のcheckoutに反映された」まで。auto-merge任せにすると runtime が旧コードのまま計測が無効になる。2026-09-27
metadata:
  node_type: memory
  type: feedback
  originSessionId: 04d916e6-8541-4a00-833a-5e623468f795
  modified: 2026-09-26T18:29:42.578Z
---

# マージ完了の定義は実行環境反映まで（PR #571 実例 2026-09-27）

**事象**: PR #571 は CI グリーン後 auto-merge で origin/main に入ったが、hook 実体の `~/orgiast-main` は detached HEAD の旧コミットのまま。`tools/rate-budget.mjs` が存在せず、翌晩の夜間バッチが**旧コードで走るところだった**（429率の before/after 比較が無効になる）。前セッションの引き継ぎ票には「マージする」までしか書かれておらず、実行環境更新は誰のタスクにも入っていなかった。

**Why:**
- 前セッションがマージを先送りした理由は「CI が IN_PROGRESS + headless の20分制限」。これは正当だったが、完了条件の定義が origin/main で止まっていた。
- auto-merge（enable-auto-merge）は PR を閉じるだけで、**どの checkout も更新しない**。
- orgiast-main は共有ワークツリーが main を掴んでいるため `git switch main` できない（`already used by worktree`）。旧 HEAD が detached だったのはこの制約の副作用。

**How to apply:**
1. PR をマージしたら、**実行パスで参照されている checkout**（hook 設定が指す `~/orgiast-main` 等）をマージコミットへ更新し、新ファイルの存在と `node --test` 1ファイルで良いので pass を実測してから完了報告する。
2. orgiast-main は `git switch --detach <merge-commit>` で更新する（main は共有ワークツリーが使用中）。一時ブランチを切ったら同じターンで削除する。
3. 「マージ待ち」を次セッションへ渡すとき、引き継ぎ票の完了条件に「実行環境反映 + 実測」を明記する。

関連: [[feedback-register-hooks-needs-orgiast-repo]] [[feedback-execute-verify-before-done]] [[feedback-handoff-regret-root-cause-every-time]]
