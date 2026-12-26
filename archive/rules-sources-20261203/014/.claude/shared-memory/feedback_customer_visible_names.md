---
name: feedback-customer-visible-names
description: 顧客・社外から見える名前（Bot表示名・送信者名・予定名・ファイル名）は相手の受け取り方で決める。内部用語（カンペ・台本・指示）を出さない
metadata:
  node_type: memory
  type: feedback
  originSessionId: 59017f48-c13c-47c7-a08b-ecb9bd3a7a7a
  modified: 2026-11-13T01:28:22.309Z
---

社外の人の画面に出る名前・文言は、社内の呼び名ではなく「相手がどう思うか」で決める。Meet Bot のゲスト名を「オージャスト カンペAI」にして、kim に「相手はどう思うか考えた？名前をせめてオージャストAIとかにして」と叱られた（2026-11-13）。

**Why:** 顧客に「社員が裏で台本をもらっている」と見え、信頼を損なう。社内の機能名がそのまま社外に漏れる型の事故。

**How to apply:** Bot表示名・メール送信者名・カレンダー予定名・共有ファイル名・URL slug など、社外の人の画面に出る文字列を作るときは、出す前に顧客視点で1回読む。内部用語（カンペ・台本・指示・cue・テスト・仮）は使わない。コードには安全弁を入れる（meet-cue の `resolveBotDisplayName` は内部用語を含む名前を「オージャストAI」に戻す。PR #1985）。Bot が会議に入るときは、社員が冒頭で同席を一言伝える形が望ましい（kim に提案中）。関連: [[project-meeting-copilot-jev-idea]]
