---
name: project-p1-t9324-t9330-done-unrecorded
description: 推奨P1 T-9324/T-9330（11/21福岡早産学会）は実際は対応済み、台帳の完了更新だけ未実施。T-10660は担当チーム対応中で000は着手しない（2026-11-28）
metadata:
  node_type: memory
  type: project
  originSessionId: 2246aeaf-c039-4e93-8a55-6405be041644
  modified: 2026-11-28T03:52:42.794Z
---

2026-11-28 06時台の000無人セッションで Discord 原文を確認。
- T-9324（20日設営スタッフ未定）: 11/19 井上さん投稿でタイミー平川さん・下別府さんに確定済み（msg 1572819999587041451）。
- T-9330（参加人数・事前登録）: 11/18 大平さん指示で「社員3名・参加登録はお客様対応」と運営連絡に記載し送付済み（msg 1572541115343700059）。
- 台帳（Sheet 1WtsSiDlId8EgyzA15pJbeCGfvMHUgBqrUMmucax4A24）の --done 更新は未実施。無人では lane-guard が直接 Bash を拒否、codex-do(WSL) は Sheets 401、Sheets コネクタは権限未付与、next-session.md は編集不可、kim-inbox はロック使用中だった。
- T-10660（12/12-13 東京 前立腺シンポジウム、設営日ブース運営2名・12日通話フォロー未定）は宮地さん・小室さん・乘定さんが対応中（11/26時点で266名打診・返事0）。学会運営は000の担当外。

**解決（2026-11-28 12:49-12:50 JST）:** 000無人セッションが --done T-9324 / T-9330 を実行し、--show で両方「状態: 完了」・実行メモ記載を読み戻し確認。対応不要。

**Why:** 推奨台帳が期限切れ・対応済みP1を毎朝出し続け、無人セッションが同じ確認を繰り返す。
**How to apply:** 対話セッションか Windows 側で `node ~/.claude/nightly-repo/tools/discord-task-exec.mjs --done T-9324 --memo "<上の根拠>"`（T-9330 も同様）を実行し --show で読み戻す。再調査は不要。T-10660 は 12/4頃に充足状況だけ確認。関連: [[feedback_next_actions_p1_staleness]] [[feedback_unattended_next_session_edit_denied]] [[project_lane_guard_budget_misjudge]]
