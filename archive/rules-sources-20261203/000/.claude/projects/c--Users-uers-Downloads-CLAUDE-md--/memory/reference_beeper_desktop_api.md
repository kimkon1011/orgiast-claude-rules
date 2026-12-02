---
name: reference_beeper_desktop_api
description: Beeper Desktop の内蔵 MCP/API で LINE・Messenger・Instagram 等の DM を Claude が読める。用途の向き不向きと規約上の注意
metadata:
  node_type: memory
  type: reference
  originSessionId: d47d3b0b-5348-4cd0-a437-7f1cf6a5eed3
  modified: 2026-11-08T04:24:49.020Z
---

Beeper Desktop（v4.1.169以降）は 設定→Developers→「Beeper Desktop API」ON で localhost:23373 に REST API と内蔵 MCP サーバーを立てる（OAuth または Bearer トークン）。
- できる: 全チャット横断検索・取得・送信（POST /v1/chats/{id}/messages）・既読
- 対応: LINE / Messenger / Instagram / WhatsApp / Slack / Discord / Telegram / Signal 等
- 制約: Desktop 本体の起動が必須、ヘッドレス記載なし、リモート公開は非推奨。1台・1人分のアカウントにひもづく
- 規約: 個人利用推奨。大量送信はネットワーク側でアカウント停止の恐れ → 送信は1通ずつ kim 承認（組織指示11）
- 向く用途: reply-check の集め先（LINE/Meta 個人は公式APIが無いため最大の効果）、案件経緯の横断検索
- 向かない用途: 他PC/他アカウントの Claude Code 間連絡（fleet-mail / Discord Bot を使う）、共有アカウントの SNS 集約
- 導入: `winget install --id Beeper.Beeper -e --silent` で無人インストール可（実体 %LOCALAPPDATA%\Programs\BeeperTexts\Beeper.exe）。MCP 登録は `claude mcp add beeper http://localhost:23373/v0/mcp -t http -s user`。人にしか出来ないのはログイン（本人確認・各サービスのQR）と Settings→Developers の API ON のみ
- API 起動判定: node ~/.claude/checks/beeper-api-up.mjs（応答で exit 0）
- **認証は人の許可クリック不要**: `%APPDATA%\BeeperTexts\account.db` の account.access_token がそのまま Bearer で通る（2026-11-08 実測 /v1/accounts 200・8件）。OAuth(authorization_code) はアプリ内ダイアログ待ちで、押されないと約2.5分で "token verification request has timed out" → callback に server_error（2回実測）。OAuth ルートは使わない
- MCP は headersHelper 方式で登録済み: `claude mcp add-json beeper '{"type":"http","url":"http://localhost:23373/v0/mcp","headersHelper":"node C:/Users/uers/.claude/scripts/beeper-mcp-headers.mjs"}' -s user` → `claude mcp get beeper` で ✔ Connected。トークンを設定ファイルに平文で書かない
- MCP ツール: focus_app, search, get_accounts, get_chat, archive_chat, search_chats, set_chat_reminder, clear_chat_reminder, list_messages, search_messages, send_message, search_docs
- 既存利用: comms-hub-sync.mjs の line-chat ソースが Beeper 経由で LINE 本文を取得（auto-session-executor/docs/comms-hub.md）
- ログ: %APPDATA%\BeeperTexts\logs\desktop-api\desktop-api-0.log（認可失敗・API エラーの一次証拠）
- 2026-11-08 kim PC(DESKTOP-2D0R4LI) に 4.3.284 稼働中。API 有効化・ログイン完了、全 MCP ツール使用可能。8アカウント接続（LINE・Discord・Facebook・WhatsApp・Google Messages・ChatGPT Dots・Grok Bot・Beeper Matrix）。reply-waiting.json ですでに Beeper(LINE) 経由で返信検出実績あり。
- 2026-11-08 PR #1720 で reply-check に組み込み済み: 収集 `node tools/beeper-unreplied.mjs --since 7d --out <json>`（既定 line,messenger,whatsapp,sms・既読付けない）→ `reply-queue.mjs enqueue`。送信 `tools/beeper-send.mjs`（receipt 必須・直前新着で exit4・読み戻せず exit3・同一相手3通/時・全体20通/時）。本番経路 nightly-repo で実測 26件（LINE25・SMS1）
- 出典: https://developers.beeper.com/desktop-api/index.md , https://developers.beeper.com/desktop-api/mcp/index.md

関連: [[feedback_minimize_user_work_absolute]]
