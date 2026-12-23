---
name: feedback-codex-chatgpt-login-not-image-api
description: Codex CLIのChatGPTログインはコード生成専用。実際にChatGPT/OpenAIで画像デザインを作らせるにはOpenAI Platform APIキー(gpt-image-1)が別途必要
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 5dbea493-1278-484c-a7d6-c0c19e7116dd
  modified: 2026-08-05T14:33:47.662Z
---

「ChatGPTでデザインをやり直して」と言われて[[feedback-codex-windows-sandbox-bug-use-wsl]]のCodex CLI（`Logged in using ChatGPT`と出る）でCSSレイアウトを書き直したが、kimに「全然ダメ、ChatGPTで作ってないでしょ」と却下された（2026-08-05、[[project-visionwatch-lp]]）。

**Why**: Codex CLIの「ChatGPTアカウントでログイン」は、ChatGPT Plus/Pro/Team契約の使用量枠でコード生成エージェント(Codex)を動かすための認証であり、**コード(テキスト)しか生成しない**。ChatGPTの目に見える「画像を作る」機能の実体は別のプロダクト面（OpenAI Images API、モデル`gpt-image-1`）で、`platform.openai.com`のAPIキー（ChatGPT契約とは別課金・別ダッシュボード）が必要。この2つを同じ「ChatGPTを動かす」と混同して、コードだけ変えて「ChatGPTでデザインした」と報告したのが却下された原因。

**How to apply**: 「ChatGPTに画像/デザイン素材を作らせて」と言われたら、Codex CLIでは解決しない。`platform.openai.com/settings/organization/api-keys`でAPIキーを新規発行してもらい（真の人間専用ステップ、APIキー発行は許容例外）、`OPENAI_API_KEY`として`.env.local`に保存、`POST https://api.openai.com/v1/images/generations`（`model: "gpt-image-1"`、`b64_json`で返る）を叩いて実際に画像を生成する。既存プロジェクト`EOラーニング企画アプリ`にも同種の画像生成コード実装例がある。生成した画像はNext.jsの`public/`に保存して静的配信し、実行時にAPIキーをVercelに置く必要はない（ビルド前のワンショット生成で十分な用途が多い）。
