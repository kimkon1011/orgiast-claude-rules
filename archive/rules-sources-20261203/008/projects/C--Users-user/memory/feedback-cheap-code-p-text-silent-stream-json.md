---
name: feedback-cheap-code-p-text-silent-stream-json
description: cheap-code の claude -p は終了まで無出力で600秒監視に殺される。stream-json の実フォーマットは assistant.message.content と最上位 result
metadata:
  node_type: memory
  type: feedback
  originSessionId: 7d47d057-9a03-4930-bb3f-6051aa08c91c
  modified: 2026-11-28T11:45:22.254Z
---

cheap-code（`claude -p` text 出力）は最後まで何も出さないため、長い作業は動いていても codex-do の無出力監視で止められる（2026-11-28 実測: 停止時点で worktree 作成済み）。修正ブランチ fix/cheap-code-progress-and-validation（23926cf9）で stream-json 化。詳細・着地状況は C:/Users/user/gb-reports/ss-1128-2010/NEXT-SESSION.md。

**Why:** 委譲先は `assistant_text` などの架空の type 名で実装し、単体テストは通ったのに実機では stdout が空だった。stream-json の実際の行は `{"type":"assistant","message":{"content":[{type:text|tool_use}]}}` と `{"type":"result","result":"..."}`（result は最上位キー）。
**How to apply:** CLI 出力を解析する修正の委譲では、実機1回の確認（生の行を保存して形を確かめる）を完了条件に入れる。cheap-first の「unrecognized_model で失敗」は、成果物の本文中の語に反応する誤判定のことがある。[[feedback-cheap-code-unrecognized-model-warning-harmless]]
