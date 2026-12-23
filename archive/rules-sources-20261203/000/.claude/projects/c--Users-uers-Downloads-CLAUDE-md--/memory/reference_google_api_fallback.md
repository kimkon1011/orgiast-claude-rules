---
name: google-api-fallback
description: Gmail/Drive MCP がセッションに無い時の実績ある代替経路（drive-auth.mjs・子 claude -p で Gmail・Discord は admin token）
metadata: 
  node_type: memory
  type: reference
  originSessionId: 3269da1f-70aa-48f8-9bd8-1849754e0f0a
  modified: 2026-09-10T20:53:07.808Z
---

この PC で `mcp__claude_ai_Gmail__*` / `mcp__claude_ai_Google_Drive__*` がセッションに現れない場合の代替（2026-09-11 秘書ランで全経路実証・exit0）:

- **Drive**: `import { getDriveToken, driveApi } from 'file:///C:/Users/uers/orgiast-claude-rules/tools/lib/drive-auth.mjs'` → Drive v3 REST（files.list・comments 含む）。トークン管理は lib 内で完結。
- **Gmail**: 子プロセス `claude -p`（ANTHROPIC_AUTH_TOKEN / ANTHROPIC_BASE_URL を外した状態の claude.ai ログインで Gmail コネクタが有効になる）で search/get_thread が動く。実装例: `secretary-state/_phaseAB_gmail_0911.mjs`。
- **Discord 全チャンネル掃除**: `~/.claude/discord-admin.env` の `DISCORD_ADMIN_BOT_TOKEN` を使う（guild 内ほぼ全チャンネル閲覧可）。`orgiast-discord-bot-token.txt`（ClaudeInboxBridge bot）は 376ch 中 8ch しか見えず、#振込報告・#面談設定・#コーポレートサイト管理 等は 403 Missing Access。
- **biz-reader サブエージェントに Drive ツールは付かない**（エージェント定義の記述にかかわらず実インスタンスは Read/Glob/Grep のみ）→ Drive/Gmail は REST 代替か親側で処理する。
- 秘書の過去実行ツール一式は `C:\Users\uers\.claude\secretary-state\`（scan-*.mjs・replycheck.mjs・`_dropped-*.json` からの復帰運用あり）。

関連: [[feedback_never_emit_credentials_from_memory]]
