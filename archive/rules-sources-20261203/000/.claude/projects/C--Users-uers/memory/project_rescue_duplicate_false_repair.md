---
name: project_rescue_duplicate_false_repair
description: "「rescue 修復: orgiast-main for-each-ref ETIMEDOUT」TODO は誤報。重複退避でも起票する rescue-policy の不具合、修正指示書あり"
metadata:
  node_type: memory
  type: project
  originSessionId: 99961bec-b890-4220-9148-fe2b8ce9b96d
  modified: 2026-11-25T16:25:33.402Z
---

2026-11-26 01:16 JST、sync-orgiast-main の重複チェック（rescuedTrees の for-each-ref、rescue 参照1,127本）が夜間高負荷で120秒超過→catch の再試行は既存退避 e745b9a6 と重複なのに、next-session.md へ「rescue 修復」起票＋通知していた。平常時は2.6秒、変更の損失なし。

**Why:** 同じ ETIMEDOUT は 10/20〜11/18 に146回。起票のたびに無人セッションが調査に1枠使う。
**How to apply:** 同じ TODO が出たら sync-orgiast-main.log 末尾で RESCUE_DUPLICATE→RESCUE_LOCAL_OK private index の並びなら誤報。修正は指示書 Downloads/codex-briefs/rescue-duplicate-false-repair-todo.md を Codex 回復後に実行（未着手）。報告は kim-inbox ki-20261125162524-dfad。根本は rescue 参照の肥大 [[project_nightly_branch_cleanup]]。
