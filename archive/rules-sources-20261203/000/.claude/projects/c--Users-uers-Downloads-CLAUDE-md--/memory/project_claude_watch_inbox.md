---
name: project-claude-watch-inbox
description: Claude Code ↔ Bip 6 双方向ブリッジ。Discord channel 経由で Claude 返答を watch に push、watch tap 返信を Claude に注入
metadata: 
  node_type: memory
  type: project
  originSessionId: 853094d4-3ffc-4a66-b1f2-90bb9c1f190f
---

# Claude Watch Inbox（Plan X / Discord 経路）

PC 上の Claude Code 応答を Bip 6 で受信、watch から quick reply で返信、次セッションで Claude に注入する仕組み。

**Why:** kim が PC から離れててもクラウドエージェント的に Claude の状況・質問を watch で把握、1タップで返信できるようにしたい。watch アプリ直接インストールに失敗（Zepp QR scanner 見つからず + zpkd1:// scheme handler 不在）し、Plan X (Discord) に pivot した。

**How to apply:** Claude Code 起動時に毎セッション自動稼働。手動操作不要。

## 構成

- **Discord guild**: orgiast (id 715211007307284530)
- **Channel**: `#claude-code` (id 1508437329247862794, private)
- **Bot**: ClaudeInboxBridge (id 1508433902518141008)
- **kim Discord user id**: 715210673642012733
- **資格情報の保存場所**:
  - `~/.claude/orgiast-discord-bot-token.txt` (bot token)
  - `~/.claude/orgiast-discord-channel-id.txt`
  - `~/.claude/orgiast-discord-user-id.txt`
  - `~/.claude/orgiast-discord-last-seen.txt` (SessionStart hook の重複防止 state)

## Hooks (~/.claude/settings.json に登録済み)

- **Stop hook**: `c:\Users\uers\Downloads\CLAUDE.md配布\claude-watch-inbox\hooks\post-stop-to-inbox.ps1`
  - アシスタント末尾を Discord に @mention 付き POST
  - silent failure 設計 (Claude セッションは絶対ブロックしない)
- **SessionStart hook**: `c:\Users\uers\Downloads\CLAUDE.md配布\claude-watch-inbox\hooks\get-reply-on-session-start.ps1`
  - Discord channel から kim 投稿のみ抽出
  - last-seen ID で重複排除
  - additionalContext として注入

## 重要な罠（過去にハマって解決済）

1. **Discord API は User-Agent 必須**: `DiscordBot (project, version)` フォーマット。これ無いと 403 + code 40333 "internal network error" になる
2. **プライベート channel は bot を個別権限追加必要**: 「サーバー追加」だけでは不十分。channel 編集 → 権限 → ClaudeInboxBridge ロールに View/Send/Read を明示的に許可
3. **@everyone メンションは classifier ブロック**: kim 個人 `<@USER_ID>` で代用
4. **PowerShell の `$UID` は readonly**: bash で Discord user id 変数に `$UID` 使うと Linux UID が入る、`$DUID` 等別名にする
5. **bash の `/tmp` パスは PowerShell から見えない**: Claude hook では Windows パス必須

## 関連プロジェクト

- 元々試みた[[project-orgiast-watch]] の Bip 6 ネイティブアプリ路線は zpkd1:// インストール経路が機能せず断念。app は dist/.zab に残るが運用は Discord 経由に統一
- [[feedback-zepp-basepage-simulator]] の知見も watch 直接実装に関する負債だが今は不使用

## 完成日

2026-05-25 19:50 JST、SessionStart hook が「OKです！」を picking up することを確認。
