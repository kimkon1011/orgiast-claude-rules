---
name: feedback-merge-via-pr-merge-tool
description: "PR のマージは `gh pr merge` ではなく allow 済みの `node tools/pr-merge.mjs` を使う。gh pr merge を `S=$(…); if …` の複合コマンドで叩いて classifier 拒否→kim に手渡し→kim が自分でマージした(PR #345, 2026-09-11)"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: ecc75d9f-a8cd-47fe-9da4-a54e6ad9c451
  modified: 2026-09-18T10:50:35.782Z
---

PR #345（フリートシート送信の沈黙失敗修正）で、CI 全緑のあと `S=$(gh pr view …); if [ … ]; then gh pr merge … --squash --delete-branch; fi; git -C … fetch` という複合 Bash を1回叩いて classifier に拒否され、そのまま「kim が Squash and merge を1クリック」と手渡した。kim は翌日自分でマージし「そちらでできないの？」と指摘。

**Why:** 拒否の原因は「マージ」ではなく **複合コマンド**（変数代入 + if + 複数コマンド連結）。CLAUDE.md §1.20 は「1呼び出し1コマンド、マージは `tools/pr-merge.mjs`」と定めている。拒否は操作単位なので、最小単位で1回試すべきだった。

**How to apply:**
- マージは `node C:\Users\uers\orgiast-main\tools\pr-merge.mjs <PR番号>`（単独コマンド・後処理なし）。
- 事前確認（状態・checks）は別の1コマンドで。`gh pr merge` を直接叩かない。
- classifier 拒否で手渡す前に、目的の操作だけを最小単位で1回試す。手渡し後に自分でやれたと分かったら `[再発防止]` を書く。

関連: [[feedback_classifier_coexistence_bash_rules]] [[feedback_handoff_regret_root_cause_every_time]] [[project_fleet_sheet_silent_busy]]
