---
name: project_fleet_mail_send_hubcheck
description: fleet-mail 送信前 not-hub 判定（残TODO 32a）は PR#2592 で 2026-11-23 01:04 JST マージ済み・対応完了
metadata:
  node_type: memory
  type: project
  originSessionId: aa23f2ce-d8f7-45c2-8c0d-a992ab0d7af8
  modified: 2026-11-22T16:19:22.157Z
---

完了。非ハブ席から `--send --exec claude` を送る前に isHubSender で止める（exit 7、FLEET_HUB 未設定は fail-open、--force で通す、--dry-run でも判定）。PR#2592（head d4cd7428）が 2026-11-22T16:04:24Z にマージ、nightly-repo にも反映済み。Windows で fleet-mail-v2 / fleet-task-runner 187 pass。kim-PC から dry-run で from=000KimPC が誤拒否されず exit 0（FLEET_HUB の値は権限で読めず未確認）。

- codex-do は成功時にコミット・push・PR作成・マージまで自動で行うことがある。監督は「未コミット」に見えても先に `gh pr list --head <branch> --state all` で確認する（今回、手動 push/pr-land は不要だった）
- Downloads 配下の worktree を cwd にすると STALE-WORKTREE hook が git push / pr-land を止める。cwd を nightly-repo にしてから実行する [[feedback_pr_merge_cwd_nightly_repo]]
- 残: worktree C:/Users/uers/Downloads/wt-fleet-send-hubcheck は削除許可制のため残置

**Why:** 旧 PR#2489 は送信側で完全一致比較して kim-PC(000KimPC) を誤拒否し close された。isHubSender で回避した。
**How to apply:** fleet-mail の not-hub 関連で再着手しない。worktree 削除は kim 許可後。
