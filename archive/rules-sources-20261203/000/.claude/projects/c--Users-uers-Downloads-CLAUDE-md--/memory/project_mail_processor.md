---
name: project-mail-processor
description: Gmail + Yahoo!メール の自動分類・配信停止・Discord 双方向ブリッジ。Sonnet 4.6 分類、List-Unsubscribe 自動実行、スパム候補確認、Discord DM での返信
metadata: 
  node_type: memory
  type: project
  originSessionId: d2e6a60d-a14c-4060-9761-669df7932f68
---

# メール処理アプリ

**場所**: `c:\Users\uers\Downloads\CLAUDE.md配布\メール処理アプリ\`

## 構成

- Node.js 22+ + TypeScript、`node:sqlite` 組み込み版を使用 (better-sqlite3 は Node 24 プリビルド無しで詰む)
- 既存 Discord bot `ClaudeInboxBridge` (id 1508433902518141008) を流用、kim への DM 経由で通知
- 2分おきに Gmail API + Yahoo IMAP を polling
- 分類は Sonnet 4.6 同期、prompt cache 有効 (cache_control は @ts-expect-error で SDK 型を回避)
- DB: `./data/mail.db` (SQLite WAL)、テーブル: `mails`, `archive_domains`, `spam_holds`, `poll_state`

## カテゴリ

- `reply_needed`: Discord DM に下書き付き通知 → kim がリプライで返信 or `OK` で下書き送信
- `advertising`: `List-Unsubscribe` 自動実行 → 失敗時は「以後アーカイブ?」ボタン
- `spam_candidate`: 送信元ドメイン vs 名乗り会社の不一致 → Discord 確認 → 24h 無反応で自動迷惑メール
- `spam`: 即迷惑メール
- `other`: 既読化のみ (通知系)

## 認証情報 (.env)

- `GMAIL_CLIENT_ID` / `GMAIL_CLIENT_SECRET`: Google Cloud project `mailcheck-497511` の OAuth デスクトップクライアント、対象は「内部」(orgiast.jp Workspace)
- `GMAIL_REFRESH_TOKEN`: kim@orgiast.jp 同意で取得済み、scope は gmail.modify / send / settings.basic
- `YAHOO_ADDRESS`: kimkon1011@yahoo.co.jp、`YAHOO_APP_PASSWORD` は Yahoo!JAPAN ID パスワード (アプリパスワード別物、不要)
- `DISCORD_BOT_TOKEN`: 既存 ClaudeInboxBridge から流用、Message Content Intent ON 必須
- `ANTHROPIC_API_KEY`: claude-opus-4-7 ではなく claude-sonnet-4-6 を classifier に使用

## 起動

```pwsh
npm run init:new-only  # 既存未読をスキップ、今以降の新着だけ処理する設定 (初回のみ)
npm run dev            # tsx watch 開発モード
npm run build && npm run start  # 本番
```

## OAuth 取得時の罠

- Google OAuth で `urn:ietf:wg:oauth:2.0:oob` は 2022 年廃止、新規クライアントは使えない → `http://127.0.0.1:<random>` ループバックフロー必須
- ローカル受け口サーバーのタイムアウトは長めに (デフォルト無し)。kim が認証クリックする前にサーバーが死ぬとコードを取り逃す
- OAuth code は1回切り。`invalid_grant` が出たらやり直し
- 認証成功後、refresh_token は無期限 (内部対象アプリのため。外部対象は 7日)

## Yahoo!メール の制約

- 「Yahoo!JAPAN公式サービス以外からのアクセス」を有効化必須
- 「海外アクセス制限」無効化必須
- 認証は Yahoo!JAPAN ID パスワードそのまま、メール専用パスワードは「より安全なログイン方法」「2段階認証」を ON にした場合のみ必要
- 設定 URL: https://mail.yahoo.co.jp/?action=options&page=moption-mailer

## 関連

- [[project-claude-watch-inbox]] の Discord bot を流用
- [[project-claude-mobile]] と同じ PC で常駐 (将来 Tailscale Funnel 経由で外部からの管理画面も追加可能)
- [[feedback-google-workspace-url-format]] に従い、Google Cloud Console は org account URL でアクセス

## 索引の要約
- [[project_secretary_app]] [[project_secretary_pc]]
