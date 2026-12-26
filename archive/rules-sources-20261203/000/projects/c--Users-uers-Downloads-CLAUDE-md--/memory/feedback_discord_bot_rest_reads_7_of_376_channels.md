---
name: feedback_discord_bot_rest_reads_7_of_376_channels
description: orgiast の Discord Bot トークンは 376ch 中 7ch しか読めず 403/404 を「0件」と誤読していた。Phase B の返信検出は MCP コネクタで取る
metadata:
  type: feedback
---

[REDACTED]

**Why:** 走査スクリプトが `!res.ok` を早期 return して 0件扱いにしていたため、「読めなかった」が「kim は返信していない」として92回連続で記録され続けていた（2026-09-04 発覚）。exit 0 / 空配列を成功と誤認する典型 — [[feedback_exit0_is_not_success]] と同型。

[REDACTED]
