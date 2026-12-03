---
count: 2
name: feedback-auto-mode-default
description: Claude Code Auto Mode は permissions.defaultMode で恒久化、user settings のみ有効
metadata:
  type: feedback
---

Claude Code の Auto Mode（多択質問を最小化するモード）を毎セッション自動有効化する設定:

```json
{
  "permissions": {
    "defaultMode": "auto"
  }
}
```

**置き場所は `~/.claude/settings.json` のみ。** project 直下の `.claude/settings.json` や `.claude/settings.local.json` に書いても無視される（リポジトリ側から自動付与できないよう Anthropic が制限）。

前提: Claude Code v2.1.83+ / Opus 4.6+ または Sonnet 4.6+。CLI なら `claude --permission-mode auto` でも同等、1 セッション限定なら `/auto-mode`。

**Why:** Auto Mode 未設定だと受信側 Claude が多択質問を連発し、本ルール 1.1 (徹底自動化) / 1.2 (推測で頼まず根本診断) と矛盾する。2026-06-06、管理者 環境で `~/.claude/settings.json` に追加済み（バックアップ: `settings.json.bak.2026-06-06-add-defaultmode-auto`）。ONBOARDING.md §1.14 に反映済み（commit on main、raw URL 配信中）。

**How to apply:** 新規メンバーには ONBOARDING.md 自動取り込みプロンプトを再実行してもらえば §1.14 が CLAUDE.md に追記される。settings.json への反映は手動（user settings は CLAUDE.md の対象外）。関連: [[feedback-automate-everything-possible]] / [[feedback-verify-before-manual-request]] / [[feedback-claude-settings-edit-authorized]]
