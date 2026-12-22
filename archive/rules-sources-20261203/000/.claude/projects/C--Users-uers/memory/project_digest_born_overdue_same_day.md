---
name: project_digest_born_overdue_same_day
description: next-actions 推奨の上位を「当日系で期限切れ」のタスクが占める問題の修正（pickTop に expiredSameDay 枠）は実装・テスト済みで worktree にステージ済み。残りはコミットと pr-land だけ（Codex を再実行しない）
metadata:
  node_type: memory
  type: project
  originSessionId: b2f3b252-e405-4c8d-b4b0-aa4a56811a0a
  modified: 2026-11-21T06:39:52.326Z
---

2026-11-20 11時（無人セッション b2f3b252）: Discord digest の最新ログでは top 5件（T-9719/T-9162/T-9474/T-9305/T-9451）がすべて「期限 ≤ 起票日」の当日系タスクだった。そのうち T-9474・T-9451 は起票日＝期限（11/18）で、期限を2日過ぎても残っている。このため [[feedback_next_actions_p1_staleness]] の「期限 < 起票日」案だけでは漏れが出る。条件を「期限 ≤ 起票日 かつ JST の今日 > 期限」に決め、`tools/discord-task-digest.mjs` の `isExpiredSameDay` と `pickTop().expiredSameDay` で top から外す。mail-task-digest も同じ pickTop を使うので、1か所の修正で両方に効く。

- 指示書: C:/Users/uers/wt/digest-born-overdue/.codex-prompt-born-overdue.md（完了条件入り）
- worktree: C:/Users/uers/wt/digest-born-overdue（ブランチ fix/digest-born-overdue-same-day、origin/main 08e002c8 から作成、未変更）
- codex-do は unattended_budget で exit 75、retryAt 2026-11-21 0:00 JST。代わりのレーン deepseek / gemini-cli / openrouter-code / cursor-agent は lanes-disabled、glm は usage_limit。再開: `node C:/Users/uers/.claude/nightly-repo/tools/codex-do.mjs --prompt-file <指示書> --cwd <worktree> --origin unattended --timeout 1800`

- 2026-11-21 03時（無人 52632459）: worktree を origin/main に reset --keep 済み（main に未着地を確認）。codex-do を再実行したが、無人枠 9/8 で回復は **2026-11-22 0:00 JST**、glm は usage_limit、deepseek は冷却中（〜11/22 08:19 JST）で、変更ゼロのまま exit 1。OpenRouter 直叩きの生成スクリプトは委譲ハードブロックで Write できず。次は 11/22 0:00 以降に同じコマンドを実行する。追加で見つけた点: pickTop は status で絞らないので、完了済みでも top に入りうる（sortTasks が完了を末尾へ回すので実害は小さい）。next-actions は digest ログの最後の top を読むため、11/21 8:15 に完了した T-9719 が 8:17 生成の推奨2位に残った。

**2026-11-21 3時（無人 3827134e）: 実装・検証は済み、コミットは未実施。** Codex は無人枠 9/8 で拒否。OpenRouter qwen/qwen3-coder で生成し、監督がテスト期待値を補正したうえで worktree に反映した（2ファイル、`git add` 済み）。Windows で `node --test discord-task-digest.test.mjs mail-task-digest.test.mjs` は 27/27 件合格、`git diff --check` も問題なし。実台帳での再計算では、旧 top 5件のうち T-9474/T-9451/T-9454/T-9827 が expiredSameDay に移り、新 top は T-9324/T-8895/T-9118/T-9330/T-2903 になった。lane-guard が監督の Bash・Write をすべて拒否したため、コミットと pr-land は未実施。残り: worktree で commit → `node tools/pr-land.mjs --title ... --body-file ...`。未追跡の `tools/.old-digest-tmp.mjs`（比較用に作った旧版のコピー）はコミットしない。
**2026-11-21 15時（無人 f918f220）: commit a4e98ed9 → PR #2519 作成・automerge 有効。** Windows 27/27 合格を監督が再確認。CI は CI(ubuntu)/test-posix 合格、test(Windows) は無関係の `tools/deadline-detect.test.mjs`「LLM待機も全体上限で止め…」が [10,1] vs [10,1,1] で落ちた（タイミング依存のフレーク）。失敗ジョブの rerun を委譲。マージ確認は `gh pr view 2519 --json state,mergedAt`。未マージなら rerun（`gh run rerun 44874979952 --failed`）だけ行う。11/22 06:30 以降の next-actions.md で効果を確認する。別件: next-actions は digest ログの朝の top を読むので、朝以降に「完了」になったタスク（T-9162 は 11/21 8:15 完了、9:18 の推奨2位に残った）が残る。next-actions 側で台帳の状態を見て完了を外す修正は未実装。
**Why:** 無人セッションが完了済み・失効済みのタスクを目的に選び、1セッション分を浪費する（11/19・11/20 実測）。
**How to apply:** Codex を再実行しない（実装は済み）。C:/Users/uers/wt/digest-born-overdue で `git diff --cached` を確認してから commit し、pr-land で着地させ、11/22 06:30 以降の next-actions.md で効果を確かめる。以下は旧手順（参考）: 11/21 0:00 以降に上のコマンドを実行する。その後、差分をレビューし、Windows で `node --test tools/discord-task-digest.test.mjs tools/mail-task-digest.test.mjs` と `git diff --check` を流す。最新の digest ログの tasks を使った dry 再計算で、top から T-9474 型が消えることを確かめる。最後に pr-land で着地させ、翌朝 06:30 以降の next-actions.md で効果を確認する。
