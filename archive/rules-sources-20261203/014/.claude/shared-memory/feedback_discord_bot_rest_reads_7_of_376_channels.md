---
name: feedback_discord_bot_rest_reads_7_of_376_channels
description: orgiast の Discord Bot トークンは 376ch 中 7ch しか読めず 403/404 を「0件」と誤読していた。Phase B の返信検出は MCP コネクタで取る
metadata:
  type: feedback
---

`~/.claude/orgiast-discord-bot-token.txt` の Bot は guild `orgiast` のテキスト 376ch のうち **7ch しか読めない**（実測: readable 7 / 403 が 369）。秘書 inbox の pending 8件の ch は `?after=` が全て **404**。一方 **Discord MCP コネクタ (`mcp__claude_ai_Discord__list_messages`) は同じ ch を全件読める**（別トークン）。

**Why:** 走査スクリプトが `!res.ok` を早期 return して 0件扱いにしていたため、「読めなかった」が「kim は返信していない」として92回連続で記録され続けていた（2026-09-04 発覚）。exit 0 / 空配列を成功と誤認する典型 — [[feedback_exit0_is_not_success]] と同型。

**How to apply:** Discord の返信検出・履歴読取は MCP コネクタを第一経路にする。`user_mode: true` は `DISCORD_USER_TOKEN not set` で必ず失敗するので付けない。`?after=` の返りは新しい順 limit 件で穴が空くため `before=<最古id>` で2ページ目を必ず打つ。メンション検索は不可（`search_messages` に `<@id>` を投げても total 0）＝全ch横断の新規メンション検出は現権限では不可能。HTTP 403/404 は必ず「未検証」として区別しログに出す。
