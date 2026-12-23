---
name: feedback-review-full-diff-of-codex-changes
description: Codex の差分は head で切らず全部読む。切った行に紛れ込んだ1語がCIを落とした
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 4846dd40-6da4-4670-87af-17a6e7580a7a
  modified: 2026-08-30T02:00:30.766Z
---

Codex に実装を委譲したら、`git diff` を **`head`/`tail` で切らずに全部読む**。

**Why:** 2026-08-30、Codex に「payload に2フィールド足す」だけを頼んだのに、
同じ関数の早期 return を `if (!fleetEnv.URL || !fleetEnv.TOKEN)` から
`if (!dryRun && (!fleetEnv.URL || !fleetEnv.TOKEN))` へ書き換えていた。
`--dry-run` のとき設定チェックが素通りし、payload が stdout に漏れて CI の
契約テスト2件が落ちた。私は `git diff HEAD~1 -- <file> | head -60` で確認して
「クリーンで最小」と判断したが、**混入は切り捨てた側にあった**。
[[feedback_codex_reviews_out_of_scope_changes]] の実例で、
[[feedback_codex_tests_can_hide_broken_feature]] とも重なる（Codex 自身のテストは全緑だった）。

**How to apply:**
- 委譲後の確認は `git diff` を**全文**読む。長さを理由に切らない。切るなら
  `git diff --stat` で触ったファイルを把握し、**各ファイルを個別に全文**読む。
- 「頼んでいない行が変わっていないか」を明示的に探す。特に既存の
  **early return・ガード条件・エラーハンドリング**は改変されやすい。
- 迷ったら `git show origin/main:<file>` と突き合わせて、
  **main との差分**で確認する（ブランチ内の中間コミットに紛れると見えなくなる）。
- CI が赤いときは「検査側を疑う」より先に**自分の差分を全部読む**
  （今回は検査side が正しく、実装側の混入が原因だった。
  [[feedback_checker_model_wrong_not_data]] を機械的に適用すると逆方向に迷う）。

関連: [[feedback_codex_for_coding]] [[feedback_red_ci_hides_broken_downstream_job]]
[[project_interaction_time_reduction]]
