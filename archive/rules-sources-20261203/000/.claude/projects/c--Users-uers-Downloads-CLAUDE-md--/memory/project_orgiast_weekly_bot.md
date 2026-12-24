---
name: project-orgiast-weekly-bot
description: orgiast-weekly-bot の配信先と投稿ガード。週次経営指示=kimのDM / 日次TOP3=Discordに投稿せず秘書PCへPOST
metadata: 
  node_type: memory
  type: project
  originSessionId: a95a044e-38ea-4fae-92a8-d471c878cb49
  modified: 2026-08-30T10:33:34.458Z
---

`kimkon1011/orgiast-weekly-bot`（private）。ローカルは `Downloads/CLAUDE.md配布/orgiast-weekly-bot`。

**配信先（2026-08-28 変更・触る前に読む）**
- **週次経営指示（weekly.yml / 月曜 09:00 JST）= kim の個人DM**。`src/notify.py: post_dm()` が Bot API v10 で `POST /users/@me/channels` → `/channels/<id>/messages`。送信元 bot は既存の **ClaudeInboxBridge**（kim が日次ダイジェストを受けている DM と同じスレッド）。`DISCORD_BOT_TOKEN`(secret) / `KIM_DISCORD_USER_ID`(var) 設定済み。**チャンネル投稿はしない**＝@責任者 の社員には届かない（kim 指示 PR #9）。
- webhook 版 `notify.post()` は**削除せず残置**。チャンネルへ戻す/併送にするのは1行。
- **日次TOP3（daily-top3.yml / 07:00・08:00 JST）は Discord に投稿しない**。`post_to_secretary()` で秘書PCの `TOP3_INGEST_URL`(`/secretary/api/top3/ingest`) へ POST するだけ。DM 化の依頼が来たら別実装が要る。

**投稿ガード（外さない）**
1. `notify.looks_mojibake()` — CJK 0文字かつ U+0080-00FF 多数なら送らず例外。`post()` / `post_dm()` の両方の先頭。
2. `main.py` — 分析結果に `_parse_error` があれば投稿せず `exit 1`（欠けた分析を配らない）。
3. `analyze.py` — `MAX_TOKENS=32000`（`ANTHROPIC_MAX_TOKENS` で可変）、`stop_reason=="max_tokens"` は例外。**大きい max_tokens は `messages.stream()` 必須**（`create()` は SDK が拒否）。実測 `output_tokens` は 6,000〜11,000。

Discord API 呼び出しは **`User-Agent` ヘッダ必須**。`tests/` は 11本、push/PR で CI(`test.yml`)が回る。

**Why:** 2026-08 に配信が3週間停止→復旧させたら文字化け→直したら途中切れ、と3段で壊れた。ガードはその都度の実害から入れたもの。

**How to apply:** 配信を触ったら必ず**届いた実物を読み返す**（[[feedback-delivery-verify-real-render]]）。cron の生存監視は [[project-cron-liveness-monitor]]、403 の真因は [[feedback-gha-token-missing-actions-read]]。
