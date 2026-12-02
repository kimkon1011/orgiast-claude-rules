---
name: feedback-fleet-mail-failed-prompt-reply-force
description: 自動回答が failed になった fleet-mail 作業依頼は --ack では閉じず、実施後に --reply --force で結果を返す
metadata:
  node_type: memory
  type: feedback
  originSessionId: 5e9ca484-28f3-494d-8ce1-7b34c2c7c257
  modified: 2026-11-21T18:15:44.829Z
---

fleet-mail の作業依頼（kind=prompt）が自動回答失敗で status=failed になると、`--ack <id>` は「完了=0」で何も変わらない（failed は終端状態として ack 対象外）。手で実施した後は `--reply <id> --force --body-file <f>` で結果を返す。返信で done になることもあれば failed のまま残ることもあるので、`fleet-inbox/<id>.json` の status を読み戻して報告する。--body は無く --body-file 必須。本文ファイルは `~/.claude/fleet-inbox/` 配下だと Write が sensitive で拒否され、Bash heredoc は委譲ゲートで止まるので、`~/gb-offload/` 等に Write で置く。

**Why:** 2026-11-22 無人セッションで同じ依頼2件（OrgiastCursorAgentRunCounts 登録）を ack しようとして空振りした。
**How to apply:** SessionStart に「自動回答できなかった質問」が出たら、実施→reply --force→status 読み戻し。ack は使わない。関連 [[project-fleet-mail-reply-to-expired-mail-use-send-note]]

## 索引の要約
- --ack は空振り（2026-11-22）
