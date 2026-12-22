---
name: project_aujust_feedback_intake
description: aujust営業アプリのアプリ内「不具合・要望」提出窓口。app_feedbackテーブル→開発側がキュー対応
metadata: 
  node_type: memory
  type: project
  originSessionId: 040d887b-fc36-43a7-961f-8cd8218258d9
  modified: 2026-08-09T04:09:22.605Z
---

aujust-sales-automation に「不具合・要望」提出窓口を実装(2026-08-05 kim依頼、staff→kim→Claudeの手動橋渡しを廃止するため)。本番稼働中。

## 仕組み
- 全ダッシュボード画面 右下の浮遊ボタン「🐛 不具合・要望」(FeedbackWidget)から、種別(bug/request)・タイトル・本文＋現在画面パス自動付与で提出。
- 蓄積先 = `app_feedback` テーブル(migration 0056)。status: new/triaged/in_progress/done/rejected、priority、admin_note、resolved_ref。
- 管理画面 [/feedback](https://aujust-sales-automation.vercel.app/feedback)。一覧＋status/priority/admin_note更新。ナビに new 件数バッジ(quote_requestsと同パターン)。
- Discord通知: 提出時に社員ch `1382597595070726205`(=「オージャスト社員」ch、activity-digest/daily-sales-reportが使用)へbest-effort通知。コード側フォールバック `process.env.DISCORD_FEEDBACK_CHANNEL_ID || "1382597595070726205"`(env非依存で確実に飛ぶ。Vercelの暗号化envはpullで空表示になり検証不能なのでコード定数化した)。
- スクショ添付(migration 0057): FeedbackWidgetでファイル選択+クリップボード貼り付け→private bucket `feedback-screenshots`(0039 template-attachmentsと同方式)→`app_feedback.screenshot_path`。/feedbackはサムネ(1h署名URL)、Discordは7日署名URL添付。
- 提出導線(視認性): 右下amber大型ボタン+中央モーダル(FeedbackWidget、CustomEvent `open-feedback`で発火)。サイドバー上部+モバイルヘッダーに🐛トリガー(FeedbackTriggerButton)。

## 開発側(Claude)の対応フロー
- 未対応キュー取得: `npx tsx scripts/list-feedback.ts`(status in new/triaged/in_progress を JSON出力、service role)。
- 各件を実装(WSL版Codex [[feedback_codex_windows_sandbox_bug_use_wsl]])→デプロイ→app_feedback の status を done + admin_note/resolved_ref に対応内容を記録。
- **無人自動実装+deployはしない方針**(任意staffの自由記述が本番コードを直接駆動するのは品質/安全リスク)。kimトリガ or レビューゲート付きで処理する。scheduled routine 化は未実施(要判断)。

関連: [[project_aujust_sales_automation]]。prod=cost-opt-haiku CLIデプロイ、mainはPR(migration記録)。この機能はPR#61でmain記録済。

**横展開(2026-08-09)**: 同じ不具合・要望フォームを anniversary-mail(周年営業メール配信システム, anniversary-mail.vercel.app, 別PC管理・kimkonのVercel/GitHubには無い)にも移植完了(別PCのClaude Codeが移植指示書=Drive 1M2c3gHotVWFpiod6vyx88APf8VQ9TtwW を実行、migration 0010・2系統Discord通知・Layer1/2検証済)。移植指示書はaujustの feedback.ts/FeedbackWidget/FeedbackTriggerButton/feedback page/list-feedback.ts/migration 0056+0057 を参照実装として自己完結spec化したもの。**周年メールの送信元(from)=seisaku-team@orgiast.jp に設定変更済**→aujustが seisaku-team@ 受信を取込むため周年メールへの返信はaujustで自動回収される(追加対応不要)。※GMAIL_POLL_USERS/CRON_SECRETはVercelでマスクされ値のバイト確認は不可、設計(CLAUDE.md 4.3)と実取込実績で成立確認。

## 索引の要約
- [[project_aujust_product_categories_master]] [[project_aujust_ankenlist_deletion_sync]] [[project_aujust_yomi_forecast]] [[project_aujust_segment_targeted_mail]]
