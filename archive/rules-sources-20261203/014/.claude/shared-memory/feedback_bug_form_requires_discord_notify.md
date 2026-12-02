---
count: 2
name: feedback-bug-form-requires-discord-notify
description: 不具合シート/フォームを組み込む時は必ずDiscord通知(本人DM)を入れ、未対応は毎日プッシュする。トークンはGASへ複製しない
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 6807f36e-40ea-4246-ad73-6102c9d3e15c
  modified: 2026-09-06T03:57:24.932Z
---

# 不具合フォームは「Discord 通知必須 + 未対応の毎日プッシュ」までがセット（全アカウント）

管理者 厳命（2026-09-06）:「不具合シートを組み込む際は全アカウントで汎用ルールとして必ず Discord 通知を入れる。
管理者 のパソコンは 管理者 に DM。溜まっている要望や不具合は返答がない場合は毎日プッシュする。」

**Why**: ブース制作アプリを実測したら `FEEDBACK_RELAY_URL` だけが設定され `DISCORD_FEEDBACK_WEBHOOK` が空で、
**中継が落ちたら通知ゼロ**になる状態だった。記録はシートに残るが誰も見ないので、報告が事実上死ぬ。
実際フォーム経由の投稿は0件のまま、未完了1件が15日放置されていた。

## How to apply

- **通知先ゼロで「完了」と言わない**。多段フォールバックにする:
  ①中継 `FEEDBACK_RELAY_URL` → ②Bot DM → ③`DISCORD_FEEDBACK_WEBHOOK`。先に成功した1つで止め、
  全滅時のみ各段の理由を `error` に残す。
- **DM は webhook では送れない**。Bot API `POST /users/@me/channels`（`{recipient_id}`）→
  `POST /channels/{id}/messages`。両方 200 を実測で確認済み。
- **Bot トークンを GAS の Script Properties に入れない**のを既定にする（認証情報をクラウドへ複製することになる。
  そのために値をツール呼び出しへ通すのも避ける）。トークンは本人PCの
  `~/.claude/orgiast-discord-bot-token.txt` に置いたまま、**ローカル定期実行から DM する**。
  即時通知は中継が担当し、**中継が落ちても翌朝のプッシュがシートを読んで拾う二段構え**にする。
- **「未対応」＝ 状態が `done`/`完了`/`対応済`/`却下` のいずれでもないもの全部**。
  対応メモが入っていても除外しない。各行に `未返答` / `返答済・未完了` を出す。
  （実測: 唯一の未完了1件が「メモ入りだが未完了」。メモ空だけに絞ると取りこぼす）
- 列は**ヘッダー名で引く**（`受付ID` 列が後から増えた実績があり列番号固定は壊れる）。
- **0 件なら送らない**（毎日の無意味通知を作らない）。
- 完了条件は「実際に着信を見たこと」。設定投入だけを完了と呼ばない。

## この環境の実体

- 記録先: master SS `1t6eMvbPIu17m7hbv6foJcvd-fXrJkZqrePb8P6njxGI` の `不具合要望` シート。
  「送信元」列で入口を判別（`<アプリ名> / フォーム` / `ダイアログ(...)` / `パネル`）。
- 読み取り API: `~/.claude/booth-feedback.env` の `BOOTH_FEEDBACK_URL` + `BOOTH_FEEDBACK_TOKEN`、
  `?action=feedback` で `{ok, sheetUrl, counts, items[]}`（`items` は未完了のみ、`sheetUrl` は `/a/orgiast.jp/` 形式）。
- 毎日プッシュ: `orgiast-claude-rules/tools/feedback-nag.mjs` + Windows タスク `OrgiastFeedbackNag`（毎日9時）。
- 管理者 の Discord userID `715210673642012733`（`kimkon.`）。**`kimi_74244` は別人**。
- 配布テンプレ: `orgiast-claude-rules/packages/feedback-gas/`（GAS 版）/ `packages/feedback-widget/`（Next.js 版）。
  テンプレにドメインや個人IDをハードコードしない（`FEEDBACK_WORKSPACE_DOMAIN` / `DISCORD_DM_USER_ID`）。

関連: [[project_booth_print_checklist]] [[feedback_credentials_never_reask_universal]] [[feedback_never_handoff_doable_work]]
