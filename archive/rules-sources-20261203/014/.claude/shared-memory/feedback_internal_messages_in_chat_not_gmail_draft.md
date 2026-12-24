---
name: feedback-internal-messages-in-chat-not-gmail-draft
description: 社内・グループ会社・スタッフ宛（genbateam.toho 等）のメッセージは Gmail 下書きにせず、チャット本文にそのまま表示する。kim はリモートデスクトップ/LINE/Discord で渡すので Gmail を見に行くのが手間。Gmail 下書きは顧客・外部の人宛だけ有効。2026-09-11 kim 厳命
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 4ef624d7-ef62-40b2-ab72-faab073aab0b
  modified: 2026-09-10T23:23:49.890Z
---

# 内部宛メッセージはチャットに表示、Gmail 下書きは外部宛だけ（絶対ルール / 2026-09-11 kim 厳命）

**事例**: TETSUKO 担当 genbateam.toho@gmail.com への回答を Gmail MCP で下書き作成し「送信ボタンを押して」と渡した。kim「gmail の下書きは禁止。genba にはリモートデスクトップでいつもアクセスして渡している。そうでない場合は LINE や Discord なので、いちいち Gmail に見に行くのが面倒。チャットで表示するように徹底した汎用ルールにして。お客様や外部の人に送るときだけ Gmail 下書きは有効」。

**Why:**
- kim の内部連絡の実経路は ①リモートデスクトップで相手 PC に入って直接渡す ②LINE ③Discord。Gmail は経路に無いので、下書きは「Gmail を開く」という余計な1操作を増やすだけ（[[feedback-minimize-user-work-absolute]]）。
- チャット本文に完成文があれば、kim はそのままコピーして今使っている経路に貼れる。

**How to apply:**
1. **宛先の判定**: 内部 = orgiast.jp / toho-kogyo.com ドメイン、グループ会社（東邦鋼業・Reブース・NEXTForward）、スタッフの個人 Gmail（genbateam.toho@gmail.com、keiri.orgiast@gmail.com、atsuoast3@gmail.com、kimkongyong@gmail.com 等 [[reference-chrome-profiles-and-link-routing]] の一覧）。外部 = 顧客・取引先・学会事務局・行政など。
2. **内部宛**: Gmail の下書き・送信を作らない。チャットに「宛先／用件／本文」をコピペできる完成形で表示する。Discord MCP が使えて相手のチャンネルが分かるなら Discord 送信でもよい（外部送信ではないので許容）。
3. **外部宛**: Gmail 下書きは有効。ただしチャットにも本文を表示し、下書きの件名を1行で示す。
4. **手渡し判定に書く内容**: 内部宛なのに Gmail 下書きを作ったら違反。監査エージェント／台帳（automation-routes.json）に「internal-recipient → chat-display」経路として登録済み。PreToolUse hook `internal-recipient-gmail-guard` が Gmail create_draft / send_message の宛先を内部リストと照合して block。

関連: [[feedback-minimize-user-work-absolute]] [[feedback-handoff-must-be-one-click]] [[feedback-nontechnical-full-procedure]]
