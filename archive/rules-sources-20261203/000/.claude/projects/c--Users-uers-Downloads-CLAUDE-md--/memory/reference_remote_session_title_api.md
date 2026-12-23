---
name: reference_remote_session_title_api
description: "スマホ/claude.ai の Remote Control セッション名は内部API PUT /v1/code/sessions/{id} で一括改名できる（公式の一括手段なし）"
metadata:
  node_type: memory
  type: reference
  originSessionId: 6744249b-f04e-4f23-9f6c-f6244b9700ec
  modified: 2026-11-04T10:23:33.242Z
---

Remote Control（bridge）セッションのタイトルは claude.ai サーバ側にあり、ローカル jsonl には無い。公式に一括改名の手段はない（/rename は1セッションずつ）。claude.exe 内の updateSessionTitle と同じ呼び方で一括改名できた（2026-10-22 実測、397件成功・失敗0）。

- 認証: `~/.claude/.credentials.json` の `claudeAiOauth.accessToken` を Bearer に入れる。ヘッダーは `anthropic-version: 2023-06-01`、`Content-Type: application/json`
- 一覧: `GET https://api.anthropic.com/v1/code/sessions?limit=100`。`next_cursor` を `&cursor=` に渡してページ送りする（707件あった）
- 会話: `GET /v1/code/sessions/{id}/events?limit=200&sort_order=asc|desc`。`event_type` が user/assistant のものの `payload.message.content` を読む
- 改名: `PUT /v1/code/sessions/{id}` に body `{"title":"..."}` を送ると 200 が返り、スマホに反映される
- `user_message_count` は文字列で返ることがあり当てにならない。会話の有無は events で判定する
- 命名は gemini（llm-ask --category summarize）で全角25字以内にした。max 200 だと語の途中で切れることがある

- 実行スクリプト: `~/.claude/scripts/retitle-remote-sessions.mjs`（引数なしで改名と検証、`--dry` なら候補表示だけ）
- 落とし穴（2026-11-04）: gemini が空応答の代わりに「(出力なし)」という文字列を返し、それがそのままタイトルになった。失敗扱いにして openrouter → groq の順で作り直す。また「エラー」を含むだけの正当な日本語名を対象にして、3件を誤って変えてしまった（元に戻し済み）。改名の対象は英語名と「(出力なし)」だけに絞る

**How to apply:** 「セッション名を日本語に」「タイトル整理」と言われたら、この API で plan（候補だけ作る）→ apply（反映）→ 一覧を取り直して検証する。自動起動の remote-control-* は毎時増えるので、定期実行が必要になる [[feedback_minimize_user_work_absolute]]
