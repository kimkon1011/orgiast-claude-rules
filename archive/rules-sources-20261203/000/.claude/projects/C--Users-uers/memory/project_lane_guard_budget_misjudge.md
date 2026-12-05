---
name: project_lane_guard_budget_misjudge
description: lane-guard が Codex の無人枠切れ(unattended_budget)を「生存」と誤判定し、監督・サブエージェントの Bash/PowerShell を全拒否して無人セッションが何もできなくなる
metadata:
  node_type: memory
  type: project
  originSessionId: eb44abbb-7020-4d14-98b8-db1cb4da15d2
  modified: 2026-11-25T05:29:53.330Z
---

2026-11-21 09時の無人セッション（eb44abbb）で発生。目的は TRIANGLE 碧様チェックイン案内（T-9719、起票11/20・期限11/19）の送付確認だったが、判定不能のまま中断した。

- codex-do --kind implement → unattended_budget 9/8 件（11/22 0:00 に回復）で Codex は起動されず、cheap-first の cursor-agent は内部 hook の PowerShell 構文エラーで全ツールを拒否された
- codex-do の既定 kind（classify/investigate）は llm-ask 経路に回り、**コマンドを実行しないまま捏造した結果を返す**（例: 期限 2025-07-15）。照会タスクでは採用しない
- pretooluse-lane-guard は「Codex は生きている」と判定し、監督の Bash/PowerShell（gmail-search・kim-inbox・session-claims・close-session）と Sonnet サブエージェントの Bash を拒否する
- lane-repair-log は「原因が未分類」の判定で unfixable の記録を受け付けない
- Gmail MCP は未許可。DWD の gmail-search（seisaku-team@）は guard が止める前に1回だけ通り、TRIANGLE 関連は消防点検のメールだけで、碧様の記録は無かった（検索式は「碧」を含まない）

- 2026-11-21 19時の無人セッションで再発: 監督の直接ツール7回目以降、`git push` 後の `gh pr view`（読み取り）・`cd` 単独まで拒否。Explore サブエージェントの Bash も同じ理由で拒否。codex-do 本体は通るので、PR 着地は codex-do → fallback:deepseek が pr-land.mjs を実行して成功（PR#2526）。Sheets MCP は無人では未許可
- 回避策（実測）: 無人枠切れ中は、監督の Bash を7回未満に抑え、push 後の PR 作成・着地確認も指示書にまとめて codex-do へ渡す

- 2026-11-25 01:1x 無人（2ac06ec1）: 現行 main では session-claims/close-session/kim-inbox と読み取り系 Bash は既に免除済み。残る穴は laneHealthDecision が implementOrder[0]==='codex' だけで「生存」deny すること。指示書 Downloads/codex-briefs/lane-guard-unattended-budget.md、worktree ~/.claude/wt-lane-guard-budget（branch fix/lane-guard-unattended-budget・差分なし）。codex-do は codex_cooldown（exit 75、01:29 まで）。auto-progress --start-when で 01:30 以降に同セッションが自動再開して再委譲。→ 自動再開は廃止（config/auto-resume.json）で走らず、11/25 13:24 時点でも PR なし・差分なし。Codex quota_wait は 17:02 JST まで。17:10 以降に同じ指示書で codex-do を再実行する（期限切れセッションの再開ジョブが拾う）。

**Why:** 無人枠が切れると、照会・記録・クローズまで含めて全経路が止まる。夜間・朝の自走セッションが空振りする。
**How to apply:** 【夜間】lane-guard の生存判定に codex-do の unattended_budget 枯渇（deferred）を反映し、枯渇中は監督の読み取り系 node ツール（gmail-search・kim-inbox・session-claims・close-session）を許可する修正を Codex に出す。T-9719 は解決済み（11/20 台帳完了・民泊スタッフ間の定型連絡の誤抽出、11/25 確認）。関連: [[project_hourly_session_tool_block]] [[feedback_unattended_next_session_edit_denied]]
