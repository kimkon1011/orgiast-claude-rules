---
name: reference-discord-dm-body-unreadable-without-token
description: Discord DM本文は MCP では読めないが、UIA 経路 tools/discord-read-window.ps1 -Switch '@名前' で kim 操作ゼロで全件読める（2026-10-22 実測）。スクショを頼む前に必ずこれを実行
metadata:
  type: reference
---

2026-10-21〜22 実測（川本優美さん レシート仕訳の件）:
- 読めない経路: `mcp__claude_ai_Discord(_2)__list_dms` / `read_dm`（`DISCORD_USER_TOKEN not set`）、`search_messages`（DM本文は対象外）、`~/.claude/discord-dm-drafts.jsonl`（質問の冒頭のみ）。
- **読める経路**: `pwsh -NoProfile -ExecutionPolicy Bypass -File C:\Users\uers\.claude\nightly-repo\tools\discord-read-window.ps1 -Chat '<名前>' -Switch '@<名前>' -Out <file.md> -StableRounds 12 -MaxRounds 60` → 川本優美 DM 234件（9月〜当日）を取得できた。
- `DISCORD_USER_TOKEN` は**設定しない**（セルフボット＝Discord 規約違反で kim のアカウント停止リスク）。

**Why:** 10/21 に MCP 失敗だけを見て「スクショを貼って」と kim に手渡したが、既存の UIA 経路で自分で読めた（手渡し後悔パターン）。
**How to apply:** DM の本文が要る依頼では、MCP が失敗したら即この UIA スクリプトを実行する。kim にスクショを頼まない。関連: [[discord-group-dm-read-via-uia]] [[feedback_handoff_regret_root_cause_every_time]]
