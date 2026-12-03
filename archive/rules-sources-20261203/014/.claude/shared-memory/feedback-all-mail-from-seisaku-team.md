---
count: 2
name: feedback-all-mail-from-seisaku-team
description: 社外宛メールは送信も含めすべて seisaku-team@orgiast.jp 名義。個人アカウント(nishi@等)の作成リンクを渡さない（nishi 2026-10-28）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 53c77790-f175-4906-889c-67b32fe964ff
  modified: 2026-10-28T09:14:44.909Z
---

メールの送信・下書きは、すべて seisaku-team@orgiast.jp から行う。Claude が作るメールも、人が送るメールも同じ。GAS やアプリの自動送信メールを新しく作るときも、送信元は seisaku-team@ にする。共通ルール ONBOARDING の見出しを広げる PR #1224 を出した（automerge ラベル付き）。

**Why:** 2026-10-28、INVERSE HD 宛の返信で経路が詰まり、nishi@ の Gmail 作成リンクを渡してしまった。nishi は「メールの送信はすべて seisaku-team@ で汎用ルールに統一して」と指示した。

**How to apply:** nishi-PC には SA 鍵が無く gmail-draft.mjs が使えない。代わりに `open-url-as.ps1 -Account seisaku-team@orgiast.jp` で Chrome の Default プロファイル（seisaku-team@）に作成画面（mail.google.com/mail/?authuser=seisaku-team%40orgiast.jp&view=cm&fs=1&to=…&su=…&body=…）を開く。個人アカウントで送る案は出さない。関連: [[project-makimono-tv-inverse-hd]] [[project-browser-profile-url-opening]]
