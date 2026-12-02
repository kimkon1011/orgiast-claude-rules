---
name: project_digest_deadline_format_bypass
description: 推奨に期限切れP1が残る原因＝台帳の期限表記ゆれ（9/8・2026/09/08）で staleOverdue 判定をすり抜け。Codex 指示書あり・未実装
metadata:
  node_type: memory
  type: project
  originSessionId: c3d8aa5a-5e8c-46d2-aadb-08260f0eae70
  modified: 2026-11-25T18:24:33.999Z
---

2026-11-23 06:15 確認: discord-task-digest.mjs:181 の rowToTask が期限列 row[8] を表示形式のまま使い、:64 isStaleOverdue / :71 isExpiredSameDay は `YYYY-MM-DD` だけを判定するため、表記が違う期限切れタスク（T-0135、期限 9/8）が digest の top に残り、next-actions 推奨1位に出た。mail-task-digest.mjs:201 も同じ pickTop を使う（Haiku 調査の「mail側に pickTop が無い」は誤り）。

**Why:** PR#2446/#2519/#2532 の期限系除外がすべてこの正規化抜けで無効化されうる。T-0135 の実際のセル文字列は未確認。
2026-11-24 19:4x 再確認: 11/22〜23 の Codex 委譲は PR 化されず未着地（gh で deadline 系 PR なし・main の isStaleOverdue は YYYY-MM-DD のみ）。handoff-audit:3125a2069589dcf0 の正体。
2026-11-26 03:5x: PR #2773（worktree C:/Users/uers/wt-digest-deadline, commit bc290f25）作成・automerge ラベル付与。normalizeDeadline 追加、deadlineRaw で台帳表記を保持。Windows 47/47 pass。台帳の表記集計は未確認。残り: gh で MERGED 確認 → 11/27 朝 next-actions で期限7日超過P1が出ないこと確認。
**How to apply:** 指示書 C:/Users/uers/Downloads/codex-digest-deadline-normalize.md を codex-do に渡す（11/23 07:19 以降）→ PR → Windows で関連テスト → pr-merge。翌朝 next-actions で効果確認。kim-inbox info ki-20261122222258-5ba7。関連 [[project_digest_born_overdue_same_day]] [[project_pr2526_digest_skip_done]]
