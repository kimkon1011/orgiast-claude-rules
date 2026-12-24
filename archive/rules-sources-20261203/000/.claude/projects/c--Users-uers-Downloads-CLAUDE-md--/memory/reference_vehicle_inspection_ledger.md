---
name: reference-vehicle-inspection-ledger
description: 社用車の車検満了日の正本は Google スプレッドシート「社用車 車検台帳」。車検・社用車・車両の質問はまずここを読む。毎朝の監視ジョブが通知と更新の追いかけをする
metadata:
  node_type: memory
  type: reference
  originSessionId: f04d6d57-dd0a-4113-8e47-870ec5381a95
  modified: 2026-11-03T11:20:00.000Z
---

社用車（オージャスト・東邦鋼業・ラハイナ）の車検満了日・状態・依頼先の正本は、[社用車 車検台帳](https://docs.google.com/a/orgiast.jp/spreadsheets/d/1mo8-hSCA-qDgblGBND-mjPEAF5fZ73etoz_mPeMZMLA/edit)（kim@orgiast.jp 所有。seisaku-team@・cr@ に編集権限あり）。

- ファイル ID `1mo8-hSCA-qDgblGBND-mjPEAF5fZ73etoz_mPeMZMLA`。タブ「車検台帳」が1車1行で、タブ「使い方」に運用ルールがある。
- 見出し: 車両ID / 車名 / 登録番号 / 会社 / 管理担当 / 保管場所 / 車検満了日 / 車検証 / 状態 / 依頼先 / 入庫予定日 / 次回満了日 / 最終通知日 / 通知回数 / 備考 / 残日数
- 状態の値: 未手配 / 見積依頼中 / 予約済 / 入庫中 / 完了 / 売却済。車検が終わったら「完了」にして、次回満了日を入れる。翌朝の監視ジョブが繰り上げる。
- 監視ジョブ: `tools/vehicle-inspection-watch.mjs`（Windows タスク `OrgiastVehicleInspectionWatch`、毎朝 9:07、kim-PC）。設定は `~/.claude/vehicle-inspection/config.json`。満了の 90〜0 日前の各段階と、超過後は毎日 kim-inbox に ask を出す。
- 「車検いつまで？」と聞かれたら、Drive の車検証を探す前にこの台帳を読む。台帳に無い車が見つかったら、その場で行を足す。
- V01（V220d）の見積依頼は 2026-11-03 に11社へ送信済み（メール5社・フォーム6社、返信先は seisaku-team@orgiast.jp、依頼先は台帳の「依頼先」列）。返信の確認は `tools/gmail-search.mjs --user seisaku-team@orgiast.jp --query "subject:車検お見積りのお願い"` または `in:anywhere newer_than:1d (車検 OR V220d)`。2026-11-03 20:15 時点の実返信はアプリル（info@tcs-april.com）の「リフト不可で入庫不可」1件のみ、フォーム6社は自動返信のみ、メール4社は未返信。見積回答が出たら金額・引き取り方法・最短入庫日の比較表を作る（返信検知の自動化は未実装）。

**Why:** 2026-11-03、V220d（なにわ330な7783）の車検が 2026-10-27 に切れていたのに誰も気づかなかった。満了日を持つ台帳も、通知もなかった。
関連 [[feedback-stop-rewrite-must-not-reask-answered]]
