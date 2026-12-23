---
name: project_model_scout_exclude_anthropic
description: "model-scout の Claude 除外は PR#2568 で 11/22 マージ済み。無人で cwd を作業ツリーへ cd するとゲートで全ツールが止まる"
metadata:
  node_type: memory
  type: project
  originSessionId: 6d06c587-0544-4825-a404-817236c521fe
  modified: 2026-11-22T02:20:29.697Z
---

2026-11-22 無人セッション 6d06c587: tools/model-scout.mjs に isAppForbiddenModel を追加し、フロンティア・安価候補・提案作成の3か所で anthropic/ を除外。PR #2568 が 11:17 JST にマージされた（f9e392eb）。§2.8.0 違反の提案4件（Claude Haiku 5.5）は却下済み。next-session.md の残TODO 1「model-scout が Claude 系…」は完了扱い（無人では next-session.md を編集できず未消込）。作業ツリー C:/Users/uers/Downloads/wt-model-scout-anthropic と同フォルダの prbody/prtask の .md は削除の許可待ち。

**Why:** セッションの cwd を作業ツリーへ `cd` すると、STALE-WORKTREE ゲートが全ツールを拒否した。lane-guard の直接回数上限で `cd` で戻ることも拒否され、Agent も拒否された。次のターンでは回数がリセットされて復旧した。
**How to apply:** pr-land.mjs は process.cwd() を使うので、無人では cd せず `git -C <wt> push` → `gh pr create -R … --head <branch>` → `gh pr merge --auto --squash` で出す。codex-do は外部送信を含む指示を unattended_budget で翌0時まで保留する（exit 75）。提案キューの却下は先頭からしか通らない（completeProposal が pending[0] を要求）。[[project_lane_guard_budget_misjudge]]
