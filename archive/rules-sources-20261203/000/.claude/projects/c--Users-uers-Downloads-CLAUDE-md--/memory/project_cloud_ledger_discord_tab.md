---
name: project_cloud_ledger_discord_tab
description: クラウド台帳の Discordチャンネル タブと【手入力】列の仕組み（2026-08-31 構築・430件投入済み）
metadata: 
  node_type: memory
  type: project
  originSessionId: b24fd901-3c41-4844-bf93-0725ccd74f39
  modified: 2026-08-31T02:39:17.631Z
---

クラウド台帳 [オージャスト クラウド契約・プロジェクト台帳](https://docs.google.com/a/orgiast.jp/spreadsheets/d/1soai_gMbH0C-67J8680Y26Y7KJWkV87sFZxCgDQ2BbI/edit) に 2026-08-31 追加:

- **Discordチャンネル タブ**（orgiast guild 430件）: `カテゴリ|チャンネル名|チャンネルID|種別|親カテゴリID|チャンネルURL|用途・何のチャンネルか【手入力】|担当【手入力】|備考【手入力】|状態|最終確認日(JST)`。突合キーは**チャンネルID**。消えたチャンネルは行を消さず `状態=削除/非表示`。
- **全タブに `担当【手入力】` `備考【手入力】`**（`ensureManualColumns`。右端に追加・冪等）。機械側は許可リスト方式で、**【手入力】列に書く経路が存在しない**。
- `PCログイン` / `拡張機能監査` は毎晩「自PC行を削除→再追加」する作りなので、キー突合で手入力値を引き継ぐ（引き継げなかった値は `droppedManual` で返す）。

書き込みは GAS Web App（`~/.claude/fleet-sheet.env` の `FLEET_SHEET_URL`、kind: `discord-channels` / `discord-lookup` / `discord-describe` / `manual-columns` / `ledger-unify`）。コードは `orgiast-claude-rules` の `gas/fleet-status-sheet/` と `tools/discord-channel-ledger.mjs`（PR #178）。

**Why:** チャンネル名だけでは何のチャンネルか分からず、ID を人が調べるコストが毎回発生していた（[[feedback_discord_channel_id_never_ask_user]]）。

**How to apply:** 台帳の Discord 情報を更新するときは `node tools/discord-channel-ledger.mjs`（kim 機の夜間バッチが自動実行）。日付列は Sheets が Date に変換して毎回差分になるためテキスト形式固定・表示値比較にしてある（外すと430行を毎晩書き直す）。
