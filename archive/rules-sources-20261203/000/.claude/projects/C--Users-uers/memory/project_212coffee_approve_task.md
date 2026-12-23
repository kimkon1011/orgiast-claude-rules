---
name: project_212coffee_approve_task
description: 212coffee インスタベース予約承認は PC000 のタスク GrokBot-Offload-212coffee（8〜22時2時間おき）に移行済み。メール経路と一覧URL
metadata:
  node_type: memory
  type: project
  originSessionId: 20b55292-c4dc-41dc-8758-aebcb0b60a8a
  modified: 2026-11-25T07:16:58.703Z
---

2026-11-25 に、212coffee の予約リクエスト自動承認をグロボのルーティンから PC000 のタスク GrokBot-Offload-212coffee へ移した（gb-offload/coffee212-approve.mjs・LLMなし）。

- 212.coffee.212@gmail.com 宛のメールは seisaku-team@ に転送されていて、tools/gmail-search.mjs（DWD）で読める
- インスタベースの承認待ち一覧は https://www.instabase.jp/partners/bookings/pendings。0件の時は空表示「現在、未対応の予約リクエストはありません。」が出る
- ダッシュボードの「予約管理」は開閉式のメニューで、押しても一覧には移らない（偽の0件が出た原因）
- 結果は ~/gb-reports/latest-212coffee.md に出る。グロボ側の同じルーティンは 11/25 時点でまだ止めていない

**Why:** 偽の0件を見逃しかけた。DeepSeek（cheap-code）は画像を読めず、スクリーンショットを読もうとして落ちた。
**How to apply:** 承認の作業を直すときは、件数の判定根拠（空表示の文言）が出ているかを見る。ブラウザの作業を委譲するときは、画像を読まずテキストで確かめるよう指示する。
