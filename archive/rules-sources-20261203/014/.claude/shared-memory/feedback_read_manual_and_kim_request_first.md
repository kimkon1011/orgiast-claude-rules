---
name: feedback-read-manual-and-kim-request-first
description: オージャストの業務は、着手前に毎回「金功勇の依頼文を要素分解」＋「社内マニュアル（growi-manual）検索」をしてから進める。すれ違いを防ぐための kim の提案（2026-11-04）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 37b767df-0da1-4649-923e-1373275d8083
  modified: 2026-11-04T00:05:58.728Z
---

業務（営業・案件・打合せ準備・見積など）に着手する前に、毎回次の2つを行う。

1. **金功勇（kim）の依頼文を要素に分けてチェックリストにする。** 例:「準備」「見積」「実施計画書」「カレンダーに貼る」。完了報告は、この全要素を表にして出す。
2. **社内マニュアルを検索する**: `node tools/growi-manual.mjs search <語>` → `get <id>`。オージャストの行動は、だいたいマニュアルに書いてある。

**Why:** 2026-11-04 のファブリカHD様の初回打合せ準備で、次の3つが立て続けに抜け、kim から指摘を受けた。
- 見積書・実施計画書（依頼文に明記されていた）
- 会社概要・実績の URL（マニュアル p1138 に正本がある）
- 問い合わせ本文（memory に所在が書いてあった）

kim の言葉:「オージャストの行動は大体マニュアルを参照するとわかるから、毎回金功勇のコメントとマニュアルを参照して進めるとすれ違いが防げる」。

**How to apply:** 手順の全体は `playbooks/新規問い合わせ案件化.md` にある。マニュアルと依頼文を照らし合わせたうえで、抜けている要素を Claude 側で埋めてから報告する。関連:
- [[feedback-explicit-deliverables-never-deferred]]
- [[feedback-search-memory-before-external-lookup]]
