---
name: feedback-per-item-404-must-not-kill-the-batch
description: 一覧取得→個別取得のループは、個別1件の404で全体をthrowさせない。稼働中のデータソースでは消滅は正常に起きる
metadata:
  type: feedback
---

**「一覧で id を取る → 1件ずつ詳細を取る」ループで、個別取得の 404/410 は必ずスキップして続行する。**

2026-09-05 実害: `tools/gmail-search.mjs` の `searchGmail()` が個別 `messages.get` の 404 を
そのまま throw していたため、朝 06:30 の `mail-task-digest` が
`Gmail API 404: Requested entity was not found.` で落ち、**取得できていた約60通ごと全部捨てられた**。
その日のメール由来タスク抽出は 0 件になった。一覧を取った後に個別取得するまでの間に
メールが削除・アーカイブ・移動されるのは、稼働中のメールボックスでは**正常に起きること**。

**Why:** 「1件の消滅」は想定内の事象なのに、それをバッチ全体の致命エラーとして扱っていた。
しかも失敗はログ1行だけで、翌日まで誰も気付かなかった（無人ジョブなので誰も画面を見ていない）。

**How to apply:**
- 個別取得ループは `404` / `410` だけ `continue`。**それ以外（401/403/429/5xx）は今まで通り throw する**——
  一部だけ取れて成功扱いになると本当の障害を見逃す。握りつぶす範囲は最小に。
- スキップ件数を戻り値に含め（例: `skipped`）、1件以上なら stderr に1行警告。
  stdout の JSON は汚さない。[[feedback_silent_failure_needs_observable_trace]]
- 同じ形（Drive のファイル一覧→個別取得、Discord のチャンネル一覧→メッセージ取得、
  Sheets の行一覧→個別参照）は全部同じ穴を持つ。新規に書く時は最初からスキップを入れる。
- 夜間ジョブが1本落ちたら「たまたま」で流さず、**全滅したのか1件落ちただけなのか**を必ず切り分ける。

関連: [[feedback_test_upgrade_path_not_just_fresh_install]] [[feedback_nightly_job_failure_needs_notification]]
