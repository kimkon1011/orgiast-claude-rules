---
name: feedback-discord-app-name-restrictions
description: "Discord Application 名には \"claude/anthropic/chatgpt/openai/gpt\" 等の AI ブランド語と \"discord\" 自体を含められない。Bot 命名時にこれら全てを除外する"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: f067d7fe-76cf-41f7-b695-dfa22d267588
---

Discord Developer Portal で Application を新規作成するとき、名前に以下を含めると即 reject される:

1. **AI ブランド語**: "claude" / "anthropic" / "chatgpt" / "openai" / "gpt" 等 → エラー「アプリケーション名が無効です」
2. **"discord" 自体**: → エラー「申込み名に「discord」を含めることはできません」

**Why:** Discord はサードパーティ Bot による (a) 主要 AI サービスの impersonation と (b) Discord 自身の impersonation を両方防ぐため、これらの語を application 名に禁止している。kim の Developer Portal に残る `ClaudeInboxBridge` は禁止強化前の遺物 (現時点では新規作成不可)。2026-06-03 セッションで `claude-connector` (AI ブランド reject) と `orgiast-discord-bridge` (discord reject) を 2 回連続で踏んだ。

**How to apply:** Discord Bot を新規作成する手順を案内するとき、名前候補から "claude/anthropic/chatgpt/openai/gpt/discord" を完全に除外する。安全な命名パターン:

- **`clawd-...`** — 既存 `clawdbot` と同じ意図的 misspell (kim 命名規則と整合) → `clawd-connector`, `clawd-bridge`, `clawd-mcp`
- **`orgiast-...`** — organization prefix → `orgiast-mcp-bridge`, `orgiast-chat-bot`, `orgiast-bot`
- **`kim-...`** — owner prefix → `kim-mcp-bridge`
- **`<purpose>-bridge` / `<purpose>-connector`** — 中立な機能名 → `chat-bridge`, `mcp-connector`

「**第一候補**」として提案するのは `clawd-connector` または `orgiast-mcp-bridge`。

Vercel project 名 / GitHub repo 名 / README 内の表記には "claude" や "discord" が入っていても問題ない (Discord 側を介さない)。**Discord Application 名のみ** この制約を適用する。
