---
name: gmail-deep-link-format
description: "Gmail のスレッド deep-link は /a/orgiast.jp/#all/{THREAD_ID} を使う。/mail/u/N/ は Chrome ログイン状況依存、/mail/u/{email}/ は 404、#inbox/ は inbox 外の thread で失敗"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: f2c5599f-869c-4124-9d2a-eee5bb34ef7e
  modified: 2026-08-20T06:37:15.466Z
---

# Gmail deep-link URL 書式

Google Workspace (orgiast.jp) の Gmail スレッドへの deep-link は **`https://mail.google.com/a/orgiast.jp/#all/{THREAD_ID}`** が正解。

## なぜこれか

- **`/a/orgiast.jp/`**: Workspace ドメインルーティング。Chrome のデフォルトログインアカウントが個人 Gmail でも、orgiast アカウントに切り替わる。他の Workspace URL ルール ([[feedback_google_workspace_url_format]]) と統一。
- **`#all/`** (not `#inbox/`): `#inbox/{ID}` は inbox 外 (アーカイブ済み・ラベル移動済み) の thread で「Temporary Error (404)」と inbox にフォールバック。`#all/` は全メール検索対象で確実に開く。
- **`{THREAD_ID}`**: Gmail MCP (`mcp__claude_ai_Gmail__*`) が返す `thread.id` (16文字 hex `18xxx...`) をそのまま。message id ではない。

## 使うな

- ~~`https://mail.google.com/mail/u/0/#inbox/{ID}`~~: Chrome の /u/0/ が個人 Gmail に解決すると 404 → inbox
- ~~`https://mail.google.com/mail/u/kim@orgiast.jp/#all/{ID}`~~: Gmail は `/u/N/` の N を数値 index (0/1/2..) しか受けない、email 指定は 404
- ~~`?authuser=kim@orgiast.jp`~~: 他人と share する URL では禁止 ([[feedback_google_workspace_url_format]])

**Why:** 2026-07-07 秘書アプリ Gmail item リンクをタップすると inbox にリダイレクトする問題を追跡。`/a/domain/` パスが唯一 Chrome ログイン状態に依存せず動く。

**How to apply:** Gmail への任意 deep-link (通知、スクリプト、UI) は上記書式で生成。既存の別書式 URL は retrofit 対象。

関連: [[feedback_google_workspace_url_format]] [[project_executive_inbox]] [[project_secretary_pc]]

## 索引の要約
- /mail/u/N/はChromeログイン必須で404、#all/は外部でも可
