---
name: feedback_gh_run_list_mixes_branches
description: "gh run list --workflow=X はブランチを跨いで返す。branch 由来の失敗を main の失敗として記録すると真因を誤る（PR #506 が実際にやった）"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 9dfc5228-a3e0-46bc-90be-e5e7d502881f
  modified: 2026-09-21T18:47:28.925Z
---

`gh run list -R <repo> --workflow="<file>.yml"` は **リポジトリ全体の run を返す**。
同じ workflow ファイルでも **branch の push 実行と main の schedule 実行が混ざる**。
`--json headBranch,event` を付けて分けないと、**作業ブランチの失敗を本番(main)の失敗として記録してしまう**。

**実害 2026-09-22**（aujust-sales-automation / `proni-messages.yml`）:
前セッションの記録 `docs/proni-sync-troubleshoot-route.md`（PR #506）は
「実測でも proni-messages.yml は 2026-09-20 に **8/8 失敗**」と書き、これを「migration 未適用の帰結」の根拠にしていた。
実際に branch 込みで取ると、**09-20 の 8 件は全部 `fix/proni-ci-diagnostics` の push 実行（duration 0s = CI 設定不備）**で、
main の実行は 09-18T23:46Z の schedule **success** が最後だった。→ **#114 マージ後の main の挙動は本番では未観測**であり、
「8/8 失敗」は #114 後の失敗根拠として使えない。**誤った根拠の上に「残存真因」の結論が積まれていた。**

**How to apply:**
- run を数えるときは必ず `--json headBranch,event,conclusion,createdAt,databaseId` を取り、
  **`headBranch=="main"` で絞ってから**集計する。`--jq '.[] | "\(.createdAt) \(.headBranch) \(.event) \(.conclusion)"'` を1行ずつ眺めるのが最も速い。
- `schedule` の欠落を語る前に **cron を JST に直して曜日を確認する**。
  例: `cron: "0 22 * * 0-5"` = **22:00 UTC 日〜金 = 07:00 JST 月〜土**。土曜 22:00Z は対象外なので「発火していない」は誤り。
- `duration 0s` の失敗は**アプリではなくワークフロー定義の失敗**。本番挙動の証拠に使わない。
- 失敗ログが `log not found` で取れない run は**「未確認」と書く**（確率表現の否定もしない）。
- 同じ repo で「migration 未適用」を主張するときは、**run の緑赤ではなくスキーマ実物**（PostgREST probe 等）で裏を取る。

関連: [[feedback_red_ci_is_not_detection]] [[feedback_ci_only_failure_suspect_bot_protection]]
[[feedback_handoff_regret_root_cause_every_time]] [[feedback_prove_necessity_before_asking_user]]
