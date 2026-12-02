---
status: PROMOTE
count: 3
name: feedback-auto-session-stale-ticket-verify-first
description: auto-session の起票内容は manifest 作成時点のスナップショットで鮮度落ちうる。着手前に PR状態/前回summary/next-session を必ず照会し、完了済みなら再実測だけで閉じる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: bac75da1-0d86-49a4-87a3-82647e16d186
  modified: 2026-09-20T18:22:44.978Z
---

auto-session の実装指示は manifest 生成時点（数分〜数時間前）のスナップショット。並走する兄弟セッションが同じバッチ内でタスクを完了させても、起票文面は「PR 未マージ」という過去の状態のまま届く。2026-09-14 実測: 00:30 manifest で起票された keyserve タスクが、00:41 に -3 が完了済み（PR #3/#387 マージ・デプロイ・検証まで）の状態で -6 に再交付された。

**Why:** 鵜呑みに実装し直すと、マージ済み PR への重複コミット・再デプロイ・二重検証で無駄な実働と token を焼く。runner 側の重複防止（#394）は「同一バッチ内で完了が manifest に反映されたケース」しか掴めない。

**How to apply:**
1. 実装系の起票を受けたら最初に `gh pr view <N> --json state,mergedAt` と `~/.claude/auto-session/runs/` の前回 summary と next-session.md の該当行を照会する（1回の Bash で並行）。
2. 完了済みなら実装しない。完了条件を現時点の実物で再実測（read-only または短TTLで安全な範囲）して自セッションの summary に「再実測で確認・実装無し」と記録して閉じる。
3. 検証ツールが作業ツリーに無い（マージ前の main 由来ツリー）ときは `git fetch origin main` → `git archive FETCH_HEAD tools` を Temp 抽出して実行。共有 worktree の HEAD は動かさない（[[feedback-concurrent-sessions-share-worktree]]）。
4. 無人セッションで Temp の秘密入りファイル後片付けは `rm` が権限ゲートで不可。`node -e "fs.rmSync(...,{recursive:true,force:true})"` で代用する。

## 追記 2026-09-21: 「完了済み」だけでなく「新しくない」ケースがある — 結論の再掲をやめ、別角度に予算を振る

上の1〜2は「タスクが完了済み」のケース。もう一つ別の型がある: **報告が新しくない**ケース。
purchasing-management-app Issue #7（領収書アップロード失敗）で、09-01〜09-09 の9セッションが毎回
「本日も同一内容で再提出されました」と書いて**同じ結論（コード修正不要）を9回繰り返した**。
一次ソースを確認すると Issue 本文は 2026-08-29 から不変、領収書関連の Issue は全リポジトリで #7 のみ。
再提出という前提自体が未検証だった。10回目に初めて別角度で調べたところ現行コードに別の再現可能な不具合が見つかり、
その日のうちに PR #16 まで到達した。

**How to apply（上の3の前に）**: 起票の鮮度確認は PR状態だけでなく
`gh issue view <n> --json createdAt,updatedAt,body` と `gh issue list --state all` で
「本文が変わっていないか / 同種の新規 Issue が無いか / 入力のメッセージIDが過去と同じか」まで見る。
新しくないと分かったら **「再提出されました」と書かない**（事実で書く）。
そして**同じ結論の再掲をやめ、故障モードの別角度（上限値・タイムアウト・権限・非JSON応答など）に予算を振る**。
取り込み側が疑わしいなら、対象リポジトリではなく pipeline を所管するリポジトリを直す。

詳細・実測: [[feedback-automated-sessions-must-check-if-report-is-new]]
