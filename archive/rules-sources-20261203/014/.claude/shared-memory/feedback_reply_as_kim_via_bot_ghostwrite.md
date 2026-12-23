---
name: feedback_reply_as_kim_via_bot_ghostwrite
description: kim の代わりに社員へ Discord で送るときは Bot 代筆。本文に毎回「返答は Bot ではなく金に直接」と入れる（kim 2026-10-30 厳命・全アカウント共通）
metadata:
  node_type: memory
  type: feedback
  originSessionId: bffff539-fb7f-47a7-8cb8-6776767f01aa
  modified: 2026-11-08T13:25:24.358Z
---

**【2026-11-06 23:3x kim 変更】Discord に限り kim の承認なしで送ってよい**（原文「discord内に限り送信はkimの許可なしに進めて良い。訂正があれば後で伝える。ただし、kimのClaudeによる代理回答とつけて回答すること」）。冒頭の見出しは **「【kimのClaudeによる代理回答】」** に変更（旧「金です（Claude が代筆しています）。」は使わない）。kim の判断が要る内容（金額・契約・支払い・人事・社外への約束・根拠不明）は推測で答えず「金に確認して回答します」と返して kim-inbox の ask へ回す。送ったら kim-inbox に info で全文を積む。メール・LINE・Messenger は従来どおり承認後のみ。
**【2026-11-08 kim 追加】何を送信したかはセッションで必ず報告する**（原文「ただし何を送信したかはセッションで必ず報告して」）。送信のたびに kim-inbox の info に全文（日時・相手・場所・元メッセージ・送った全文・リンク）を積み、セッションの【最終まとめ】で報告してから --seen にする。一覧は `node tools/discord-autoreply.mjs sent --since 24h`（実装指示書 ~/.claude/night-briefs/discord-autoreply-header-report-20261108.md）。

kim 宛ての質問に Claude が kim の代わりに Discord で答えるときは、**Bot から相手へ代筆 DM** で送る。本文には毎回次の2つを入れる。
- 冒頭: 「【kimのClaudeによる代理回答】」と、何への返答か分かるように元メッセージの日時と先頭行の引用
- 末尾: 「**このメッセージへの返答は、Bot ではなく金に直接お願いします。**」（kim 2026-10-30「返答はキムにと毎回入れるルールにして」）

送る経路は `node C:\Users\uers\orgiast-main\tools\discord-dm.mjs <名前> --body-file <file>`（ClaudeInboxBridge、kim に写しが自動で届く）。claude.ai Discord コネクタの send_dm は別の Bot で返信を読めないので使わない（[[feedback-discord-dm-send-via-local-bot]]）。送った全文はチャットに表示する。

**Why:** 2026-10-30、百瀬さんが kim 個人 DM に送った請求書の質問へ返答するとき、kim が「kim として DM に書く手段」を求めた。ユーザートークン方式は Discord 規約違反（セルフボット）でアカウント停止の危険があると説明したうえで、kim は Bot 代筆を選んだ。Bot 宛てに返信されると kim の目に入らず会話が切れるため、返答先を kim に指定する。

**How to apply:** 社員・外注への Discord 代筆はすべてこの形にする。ユーザートークン方式は、kim が改めて明示しない限り提案しない。関連: [[feedback_secretary_dispatch_via_individual_dm]]
