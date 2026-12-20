---
name: reference-remote-session-archive-api
description: スマホ Claude アプリ「Code」一覧の古い Remote Control セッションは API でアーカイブできる（PC側 purge-sessions とは別物）
metadata:
  node_type: memory
  type: reference
  originSessionId: fee7b330-7119-4c8a-ab71-9374819647d4
  modified: 2026-10-15T11:34:25.388Z
---

スマホ/claude.ai の「Code」一覧はサーバー側のセッション記録。PC 側 JSONL 退避（tools/purge-sessions.mjs）では消えない。

- 一覧: `GET https://api.anthropic.com/v1/code/sessions?limit=100&cursor=<next_cursor>`
- アーカイブ: `POST /v1/code/sessions/{id}/archive`（body `{}`、200 or 409=既にアーカイブ）
- ヘッダ: `Authorization: Bearer <~/.claude/.credentials.json の claudeAiOauth.accessToken>`、`anthropic-version: 2023-06-01`、`anthropic-beta: ccr-byoc-2025-07-29`、`x-organization-uuid: <~/.claude.json の oauthAccount.organizationUuid>`
- 判定: `status`（active/archived）、`connection_status`（connected/disconnected）、`last_event_at`
- 2026-10-15 実績: 未アーカイブ かつ disconnected かつ 最終イベント24h以上 = 93件を一括アーカイブ、失敗0。会話データは消えない（一覧から隠れるだけ）。
- 2026-10-15 自動化済み（PR #804）: `tools/purge-remote-sessions.mjs` を purge-sessions `--hook` が6時間に1回起動。全PC・全アカウントに配布。記録 `~/.claude/archived-remote-sessions.jsonl`、状態 `~/.claude/purge-remote-sessions-state.json`
- エンドポイントは Claude Code 本体バイナリ（~/.local/bin/claude.exe）の文字列から特定。

関連: [[feedback-split-sessions-per-task]]
