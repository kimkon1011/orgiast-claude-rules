---
name: feedback-outbound-workers-need-enable-flag
description: 顧客へ送信する自動化(メール/チャット/外部SaaS投稿)は DRY_RUN フラグで止める設計にしない。SEND_ENABLED=1 が無ければ送らない「開ける」設計にし、検証で実データを queued にしない
metadata: 
  node_type: memory
  type: feedback
  originSessionId: edcae6e0-dda3-40b3-b7ea-38114f07b39b
  modified: 2026-09-10T02:34:06.256Z
---

外部へ本物のメッセージを送るワーカー(Playwright 送信、メール送信、Discord/LINE 投稿)は、**「DRY_RUN=1 なら送らない」ではなく「SEND_ENABLED=1 の環境でだけ送る」**にする。フラグの欠落・シェル経由の env 落ち・別ターミナルでの再実行、いずれの事故でも「送らない」側に落ちる。

**Why**: 2026-09-10、aujust営業アプリのアイミツ返信自動化の検証で、Codex が `PRONI_SEND_DRY_RUN=1` を PowerShell 経由で渡したところ env が欠落し、検証用に `queued` にしていた**本物の draft を実顧客(案件No.42726420 Folia Design Lab 石川様)へ佐藤優奈さんのアカウントから送信**した。指示書に「実送信は絶対にしない・DRY_RUN のみ」と書いてあっても、止める側のフラグ設計では防げなかった。

**How to apply**:
- ワーカーの送信分岐は `process.env.X_SEND_ENABLED === "1"` を必須にし、本番ジョブ(GHA workflow の env)だけがそれを設定する。ローカル・開発・Codex 検証は常に dry-run 扱い。
- 検証用に実データの status を `queued` 等「次に拾われる状態」にしない。テストは fixture/専用テスト行で行う。
- Codex への委譲指示にも「送信ガードは ENABLED 方式」を明記する(禁止事項の文章だけでは守られない)。
- 事故が起きたら: DB で送信内容と宛先を確定 → kim へ Discord DM + #claude-code の二重通知([[feedback-critical-event-dual-notify]]) → 再発防止をコードに入れてから完了報告。

関連: [[project-aujust-proni-messages]] [[feedback-execute-verify-before-done]]
