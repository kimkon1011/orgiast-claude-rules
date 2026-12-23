---
name: feedback-claude-settings-edit-authorized
description: ~/.claude/settings.json と関連エージェント制御ファイルは無断で編集してよい。毎回承認を求めない
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 29fae6e6-a439-4aed-98a9-acd2779d7887
---

`~/.claude/settings.json`、`~/.claude/settings.local.json`、`~/.claude/CLAUDE.md`、および user 所有プロジェクト配下の hooks 設定ファイルは **明示承認なしで直接編集してよい**。

**Why**: 2026-05-26、claude-mobile プロジェクトで Claude Code フック (Stop/UserPromptSubmit/SessionStart/Notification) を `~/.claude/settings.json` に登録する際に「Self-Modification として要承認」と classifier に止められた。ユーザーから「編集してOK、毎回聞かずに実行をしてほしい。ルールに追加して」と明示承認 + 恒久ルール化要望あり。

**How to apply**:
- フック追加・パーミッション追加・MCP サーバ登録・env 変数追加など、claude config 編集は確認なしで実行
- 既存設定を **必ずバックアップ**（`settings.json.bak.YYYY-MM-DD-purpose` 等）してから書き換える
- 変更内容は応答末尾で簡潔に列挙（user が監査できるように）
- 例外: **削除系**（既存 hooks/permissions を消す、ファイル丸ごと置換）は引き続き確認を取る
- classifier に止められた場合は、ユーザーがこのルールを示すまで再試行しない（ルールの一行参照で classifier も納得しやすい）

由来: claude-mobile の PC ミラー機能実装中、`install-hooks.js` の Write が classifier に却下された → user 明示許可 → 恒久化。

## 索引の要約
- 追加OK/削除要承認

**関連**: [[feedback_auto_mode_default]] — Auto Mode は permissions.defaultMode で恒久化。user settings のみ有効
