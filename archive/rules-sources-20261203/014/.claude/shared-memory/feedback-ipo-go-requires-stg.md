---
count: 2
name: feedback-ipo-go-requires-stg
description: anniversary-mail の IPO配信 (ENABLE_IPO_CAMPAIGN) は STG様の許諾取得後のみ GO。Claude が勝手に有効化してはならない
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 177e5955-7a36-4d71-b9ae-d8a1088ca497
---

**【解禁済み】2026-07-12 に cr から「IPO GO」を受領し、ENABLE_IPO_CAMPAIGN=true を投入済み。** 以下は経緯の記録。

anniversary-mail の IPO 配信機能（ENABLE_IPO_CAMPAIGN=true 化）は、**STG 様からの許諾が取れるまで絶対に有効化しない**（→ 2026-07-12 解禁）。なお周年メール側の MAIL_SAFE_MODE は**引き続き on（周年GO待ち）**。IPO 送信は allowExternal フラグで周年用セーフモードの対象外（解禁ゲートは ENABLE_IPO_CAMPAIGN 自身）。

**Why:** 2026-07-11 cr 明示指示「IPOはSTG様からの許諾とれてからじゃないとGOにならないから勝手にしないように」。対外的な許諾が前提の営業施策であり、システム側の準備完了と営業上のGOは別物。

**How to apply:** cr が「**IPO GO**」と明示的に送るまで ENABLE_IPO_CAMPAIGN は false を維持（2026-07-11 追記: 事例掲載の許諾待ちが背景。解禁キーワードは「IPO GO」）。それまでは検知・キュー蓄積・ドライランのみ継続し、**承認待ちが溜まっていれば週次（毎週月曜の日次バッチ内）で Discord サマリー通知**する（実装済み）。周年メール側の MAIL_SAFE_MODE 解除（周年GO）とは独立の判断。IPO メールの名乗りは app_settings.ipo_sender_name（初期値「氏家」・上長確認中のため変更可能性あり・空なら送信ブロック）。関連: [[project-anniversary-mail]]

## 索引の要約
- ENABLE_IPO_CAMPAIGN を勝手に有効化しない (cr 絶対指示)