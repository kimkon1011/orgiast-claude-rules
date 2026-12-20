---
name: reference-growi-server-ownership
description: Growi 社内マニュアル(orgiast-manual.com = 133.125.47.168 さくらVPS)の運用業者 坂野さんとは連絡が取れない。サーバ側の変更を頼む先が無い
metadata:
  node_type: memory
  type: reference
---

社内マニュアル Growi の実体は **さくらVPS `133.125.47.168`**（`orgiast-manual.com` が解決する先）。
2021年の移行時から **坂野さん**が Growi サーバを運用していたが、
**2026-09-01 kim 確認: 坂野さんとはもう連絡が取れない。**

**意味すること:**
- **サーバ側に手を入れてもらう選択肢は無い。** cron の修正・ログ確認・設定変更を頼む先が存在しない
- Growi サーバは実質的に**外部の無保守状態**。止まっても復旧を頼めない
- したがって Growi に依存する仕組みは、**当社側で完結する経路に移すか、当社側にコピーを持つ**設計にする

**関連する既知の事実:**
- Drive の `社内マニュアル_NotebookLM連携` フォルダ（14 Parts）を更新していたのは
  **このサーバ上の夜間 cron**（02:27 JST に14ファイルを連続 POST）。
  **2026-08-26 を最後に停止**し、当社側からは原因調査も再起動もできない
- 受信側 GAS（Script ID `1BVhALp3knyh4PaXGIre3v_ut6sOfWDMlAr_5S4yQM7-NGUzW-I5iLhIW`）は
  `doPost` のみでトリガー無し。Web アプリの access が **`ANYONE_ANONYMOUS`**
  （＝ Google 認証を持てない外部サーバから叩く前提の設計）。
  **URL を知っていれば誰でもマニュアル14ファイルを丸ごと上書きできる**状態
- Growi は Google SSO ではなく **Growi 独自ログイン**。WebFetch では本文を取れない

関連: [[project-growi-manual-cli]] [[feedback-growi-export-rule]]
