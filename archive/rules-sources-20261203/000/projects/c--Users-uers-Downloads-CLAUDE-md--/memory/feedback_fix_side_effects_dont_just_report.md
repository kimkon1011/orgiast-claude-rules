---
name: feedback-fix-side-effects-dont-just-report
description: 完了報告に「〜なくなる／影響がある／残っている」と副作用を書いて終わるのは禁止。そのターンで直してから結果を書く。影響なしは本番コードの実読根拠付きで
metadata:
  node_type: memory
  type: feedback
  originSessionId: 8e164339-e871-464f-9b02-eb629e071144
  modified: 2026-10-17T02:10:32.087Z
---

副作用・影響・残リスクを見つけたら、報告で終わらせずその場で直す（修正→検証→結果）。「影響なし」「改善になる」と書くなら、本番ブランチ（origin/main）の実コード・実データを読んだ根拠を併記する。user の承認・権限・支払いが要るものだけ理由付きで残す。

**Why:** 2026-10-17 seisaku-team の Gmail フィルタ導入時、「営業アプリは受信箱だけ読むので GitHub 通知は取り込まれなくなる（改善）」とサラッと書いて終えた。kim「どうして解決しないの？問題を放置するクセ」。しかも根拠は古い worktree の grep で、本番 route.ts は受信箱非依存だった（主張自体が誤り）。本当の問題は、テストが本番未使用の古い複製（src/lib/gmail-poll.ts の in:inbox）を見ていたことと、backfill が受信箱依存だったこと。

**How to apply:** 副作用を書きかけたら手を止めて直す。grep で影響を判定するときは `git grep <pat> origin/main` で本番ブランチを読む（worktree が何十個もあり古いコピーが混ざる）。Stop gate `side-effect-left-gate`（orgiast-claude-rules）が機械で差し戻す。関連: [[feedback-handoff-regret-root-cause-every-time]]
