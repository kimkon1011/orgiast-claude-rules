---
name: project_feedback_intake_relay_loop
description: アプリ内フォームの報告を kim の個別DMへ中継し、Issue化→夜間に修正PR→kimがMergeで本番反映、まで繋いだ全社共通ループ
metadata: 
  node_type: memory
  type: project
  originSessionId: 9f2af44b-4174-4ed7-ab64-9a71b8218f32
  modified: 2026-09-25T18:30:46.942Z
---

社内アプリの「不具合・要望フォーム」の報告を、**kim の個別 DM** に届け、そこから**修正 PR まで無人で**進める仕組み（2026-08-28 kim 依頼で構築）。以前は社員全員が見るチャンネルに流れるだけで、そこから先は kim が Claude に口頭で伝える手動の橋渡しだった。

## 経路（全部本番稼働・実データで確認済み）

1. アプリのフォーム → `POST /api/feedback`（各アプリ）
2. → 中継 `POST https://discord-mcp-connector.vercel.app/api/feedback-intake` → **kim の DM**（DM channel `1525295493364846692`、Bot = clawd-connector `1511684767546871818`）
3. 夜間バッチ `tools/feedback-to-issues.mjs` が中継の `GET ?pending=1` を読み、`gh` で **GitHub Issue**（label `feedback`）を作り、成功したものだけ `POST /api/feedback-intake/ack`
4. 夜間 `tools/auto-session.mjs` が `feedback` ラベルの open Issue を拾い、子セッションで修正 → **PR まで**（マージ・デプロイ・main 直 push は禁止）
5. `POST /api/notify` で kim に「PR できた」DM → **kim が GitHub で Merge を1タップ** → Vercel の GitHub 連携で本番反映

kim の決定: **フォーム報告由来は PR で止める**（社員の自由記述が人の目を通らず本番に出ないため）。`next-session.md` 由来の既存 TODO は従来通りマージ・デプロイまで自律。**2系統を混ぜない**。

## 設計上の要点（作り直す前にここを読む）

- **Discord と話すのは中継1箇所だけ**。通知 Bot(clawd-connector) の token は中継の Vercel env にしか無く、各アプリ・各PCへ配らない（Administrator 権限なので拡散させない）。ローカルの他 Bot token では**他人の DM チャンネルを読めず 403**（実測）。だから中継が「キュー取得」「既読化」「通知送信」も提供する。
- 各アプリに渡すのは `FEEDBACK_RELAY_URL` と `FEEDBACK_RELAY_SECRET` の2つだけ。ローカルは `~/.claude/feedback-relay.env`。
- **処理済みマーカーは Discord の ✅ リアクション**（中継が管理）。状態ファイルを持たないのでPCが変わっても二重起票しない。Issue 作成に失敗したら ack しない＝次回再試行される。
- **通知の先頭絵文字が種別を決める**: フォーム報告 `🐛`/`💡`、こちらからの連絡 `🔧`。キューは 🐛/💡 だけを拾う。**🔧 にしないと自分の通知から Issue を作る無限ループになる**（`lib/feedback-message.ts` の `isFeedbackNotification` でテスト済み）。
- 解析できない報告・リポジトリ未マッピングは **Issue を作らず ack もしない**（推測で起票しない・黙って消さない）。`--limit` 超過分は残件数を明示。
- アプリ名→リポジトリのマッピングは `feedback-to-issues.mjs` の定数＋`FEEDBACK_REPO_MAP`。auto-session はそれを import して共有する（二重定義しない）。現在は `購買部管理アプリ` → `kimkon1011/purchasing-management-app` の1件。
- **ローカルの作業ツリーは git の remote URL を突き合わせて探す**。リポジトリ名からパスを組み立てると `CLAUDE.md配布/購買部管理アプリ` のような日本語フォルダ名を見つけられず、`.env.local` も node_modules も無い新規クローンでテストを回そうとして失敗する。

## 実装場所

- 中継: `CLAUDE.md配布/discord-mcp-connector` の `app/api/feedback-intake/route.ts`（POST=DM送信 / GET=未処理キュー）、`app/api/feedback-intake/ack/route.ts`、`app/api/notify/route.ts`、`lib/feedback-message.ts`。env は `FEEDBACK_RELAY_SECRET` / `FEEDBACK_DM_USER_ID`。**MCP コネクタ本体（[transport] / mcp-orgiast / oauth）と同居しているので触らない**。
- 配布パッケージ: `orgiast-claude-rules/packages/feedback-widget`（既定の通知経路が中継。優先順位 中継→Bot→webhook）
- 夜間: `orgiast-claude-rules/tools/feedback-to-issues.mjs`（PR #100）、`tools/auto-session.mjs`（PR #101）、`tools/nightly-batch.ps1` に登録済み

関連: [[project_feedback_widget_standard_package]] [[project_kobaibu_app]] [[project_auto_session_runner]] [[project_discord_mcp_connector]]

## 索引の要約
- Discordと話すのは中継1箇所。🔧/🐛で無限ループ回避。PRで止めてkimがMerge

**2026-09-26**: 疎通テスト由来の Issue（購買部 #4、本文末尾「対応不要です。」）が open のまま残っており、
自動セッションが毎回拾って調査コストが再発する状態だったため、**判定根拠をコメントしてクローズ**した（PR なし）。
**ルール: 修正対象が存在しない報告（疎通テスト・テスト投稿）は、PR を作らず「判定コメント＋クローズ」で終わらせる。**
open のまま残すと `tools/auto-session.mjs` が feedback ラベルで拾い続ける。#4 は 2026-08-30 の
「対応不要」フィルタ（下記 PR #154）**導入前**に起票された残骸で、同種の残骸はこれで全部クローズ済み。

**2026-08-30**: `app_name` が文字化けした1件がキューに詰まり毎晩リトライされていた問題を PR #154 で解決。
アプリ名で解決できないときだけ `source_url` のホスト名で repo を解決するフォールバックを追加（許可リスト方式）。
滞留していた1件は疎通テスト（本文末尾 `対応不要。`）と判明したため Issue 化せず ack で対象外にした。
詳細と再発防止: [[feedback_unmappable_queue_item_retries_forever]]
