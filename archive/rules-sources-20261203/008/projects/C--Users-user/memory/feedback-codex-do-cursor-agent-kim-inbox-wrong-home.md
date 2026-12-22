---
name: feedback-codex-do-cursor-agent-kim-inbox-wrong-home
description: codex-do が cursor-agent で動くと kim-inbox --add が別 HOME に入り本来の受信箱に残らない。登録は監督が直接行い --show で読み戻す
metadata:
  node_type: memory
  type: feedback
  originSessionId: f13101fc-4dbf-4886-8855-aaabdd4ec21e
  modified: 2026-11-27T08:20:31.079Z
---

codex-do の executor が cursor-agent（cursor-default）になると、指示した `kim-inbox.mjs --add` は成功の id を返すのに、本来の受信箱（C:\Users\user\.claude\kim-inbox）には入らない。--show では「ID が見つかりません」になる（2026-11-27 実測。ki-20261127081138-caaa が消えた）。

**Why:** cursor-agent は別の HOME やサンドボックスで動くため、~/.claude 配下への書き込みが別の場所に落ちる。

**How to apply:** kim-inbox の登録は Codex に混ぜず、監督が `node C:/Users/user/orgiast-claude-rules/tools/kim-inbox.mjs --add ...` を1回だけ実行し、`--show <id>` で読み戻す。委譲結果の id は読み戻すまで信用しない。あわせて、codex-do の exit 3（app-llm-cost-gate）は既存の CLAUDE.md.template の文言への誤検知で、PR の変更ファイルは gh で確かめる。[[feedback-cheap-first-false-merged-claim]]
