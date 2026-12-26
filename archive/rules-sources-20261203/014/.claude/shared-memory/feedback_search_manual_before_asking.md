---
name: feedback-search-manual-before-asking
description: 足りない情報は user に聞く・空欄で渡す前に Growi 社内マニュアルを検索する。会社情報の正本=「申込書や契約書の記入に必要な会社情報・会社概要」(p1438)
metadata:
  node_type: memory
  type: feedback
  originSessionId: b44e571d-19cf-4376-a6d2-5553868c3bb7
  modified: 2026-10-13T02:22:21.802Z
---

作業に必要な情報（会社情報・連絡先・手順など）が memory・Drive・会話に無いときは、**user に聞く前・空欄で渡す前に必ず Growi 社内マニュアルを検索する**（`/growi-fetch`：`node tools/growi-manual.mjs search <語>` → `get <id>`、本文検索は `--body`）。マニュアルにも無いと確かめてから初めて聞く。

**会社情報の正本** = マニュアル「申込書や契約書の記入に必要な会社情報・会社概要」 https://orgiast-manual.com/626d6c35a6214d036d879585 （索引 id `p1438`）。社名・英語表記・住所（契約用／郵送先）・代表者名の書き分け（契約書は野村功勇、責任者欄は金功勇可）・代表携帯・電話・メール・法人番号／インボイス番号・資本金・設立日・決算月・口座・請求条件・印鑑・ロゴの置き場が載っている。申込書・契約書・メール署名・フォーム入力では最初にここを読む。

**Why:** 2026-10-13、営業メール文面の携帯番号を「記録が無い」として空欄で渡し、kim に手入力を頼んだ。このページに載っており検索1回で取れた。kim「足りない情報はマニュアルを探す、を全体ルールに」。

**How to apply:** 全PC全アカウントに適用済み（ONBOARDING.md §2.7、PR #757）。「記録が見つからない」と書く前に growi-manual search を最低1回打ち、その結果を手渡し判定の試行に含める。[[feedback_prove_necessity_before_asking_user]] [[feedback_never_handoff_doable_work]]
