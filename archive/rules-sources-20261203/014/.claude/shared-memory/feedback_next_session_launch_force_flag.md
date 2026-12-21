---
name: next-session-launch-force-flag
description: next-session-launch.mjs の強制起動は --force。案内文の --force-launch は無視される
metadata:
  type: feedback
---

next-session-launch.mjs が「120秒以内に起動済み」「新しく開き直すには --force-launch」と出しても、引数解析が受けるのは `--force` だけ（2026-11-04 実測: --force-launch はスキップのまま、--force でタブが開いた）。

**Why:** close-session 後に新タブが開かず、kim に手動起動を頼みかけた。
**How to apply:** スキップが出たら user に頼まず `node ~/orgiast-claude-rules/tools/next-session-launch.mjs --force` を1回実行する。案内文の修正は別PRで。
