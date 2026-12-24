---
name: feedback_discord_phaseb_use_mcp_not_bot_rest
description: Discord のメッセージ読み取りは Bot REST ではなく MCP コネクタを主経路にする（bot は 433ch 中 8ch しか権限が無い）
metadata:
  type: feedback
---

秘書 inbox ジョブ等で Discord のメッセージ履歴を読むときは、`~/.claude/orgiast-discord-bot-token.txt` の Bot REST ではなく **`mcp__claude_ai_Discord__list_messages`（MCP コネクタ）を主経路**にする。

**Why:** ClaudeInboxBridge bot は guild 715211007307284530 の **433ch 中 8ch しか View Channel 権限が無い**。経理・請求書発行・購買部・面談不必要確認・民泊next-forward経理 といった業務チャンネルは全部 `50001 Missing Access` で読めず、Phase B の「kim が返信したか」が **5/7 件で検証不能**になった（2026-09-15 実測）。同じ channel_id を MCP コネクタで叩いたら全部読めた。Bot REST を選ぶと「返信なし」と「権限が無くて確認できていない」が見分けられず、沈黙のギャップになる。

**How to apply:** 「Discord は Bot REST（User-Agent 必須）」という指示書の記述に引きずられない。読み取りは MCP コネクタ、Bot REST は MCP で代替できない操作だけ。MCP が空配列 `[]` を返したら「メッセージ無し（＝返信なし）」、エラーなら「未確認」と書き分ける。bot への権限付与を kim に依頼する必要は無い（MCP で解決済み＝手作業ゼロ）。[[feedback_prove_necessity_before_asking_user]] [[feedback_max_automation_minimum_handoff]]
