---
status: PROMOTE
count: 3
name: feedback-identify-account-before-handoff
description: 手渡しに「未確認」を残さない。外部SaaSのアカウントは Gmail の業者メールで特定してから渡す
metadata:
  node_type: memory
  type: feedback
  originSessionId: e1df5a6f-6bce-4157-96c5-70ca63081be7
  modified: 2026-10-15T11:11:04.107Z
---

手渡し（user にやってもらう手順）の中に「未確認」「不明」「持ち主」を残して渡さない。外部 SaaS のログインアカウントは、Gmail コネクタで業者名（receipts / notifications / invoice）を検索し、memory の reference_* と照合して特定してから渡す。

**Why:** 2026-10-15、OpenRouter チャージ手順を「管理アカウント（メールは未確認）で開いて」と渡し、管理者 に「そっちで調べて。userの手間が一番高いコスト」と強く叱責された。Gmail 1回検索で seisaku-team@ と判明する情報だった。gate は「未確認」と書けば通る作りで、調べずに書く逃げ道になっていた（external-state-claim-gate の remedy が照会と「未確認」を同列に扱う／手渡し内の未確認語を止める gate が無い／url-account-gate が太字の中身を見ない）。

**How to apply:** gate に「未確認と書け」と言われても、それが手渡しに関わる事実ならまず照会する。「未確認」と書いてよいのは user が行動しない事実だけ。手渡しを書く前に、手順中の名詞（アカウント・URL・値）が全部実値で埋まっているか自己点検する。gate 修正 PR: fix/handoff-unresolved-unknowns。

関連: [[reference-openrouter-account]] [[feedback-handoff-plain-language-no-claude-chores]] [[feedback-finish-self-work-before-handoff]]

## 索引の要約
- 外部SaaSのアカウントは Gmail の業者メールで特定してから渡す・gate の未確認逃げ道
