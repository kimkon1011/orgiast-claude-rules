---
name: feedback-gakkai-db-false-flag-means-unknown
description: 学会協賛ナビDBの has_luncheon_slot / has_corporate_booth = false は「枠なし」ではなく「未調査」。対外資料で「なし」と断定しない（kim 2026-09-19）
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 6701b712-b0cd-49ca-8f0a-ae2e5e7ba02b
  modified: 2026-09-18T16:10:20.807Z
---

学会協賛ナビ DB（Supabase `conferences`）の `has_luncheon_slot` / `has_corporate_booth` が **false の学会は「枠が無い」のではなく「調べていない」**。kim: 「ランチョン枠を無しにしているけれど、調べていないだけ。実際は無いところはほとんど無い」（2026-09-19、1枚資料 DB 全件版のレビューで指摘）。

**Why:** DB の入力は趣意書が取れた学会だけ true になり、それ以外は既定値 false のまま。対外資料で「本学会は共催セミナー枠の記載なし」と書くと、売れる枠を営業が最初から捨てる。

**How to apply:**
- 対外資料・営業向け一覧では false を「未調査／要確認（趣意書取り寄せ）」と表記し、「なし」「記載なし」と書かない。
- DB を対象にした生成物の母数はフラグで絞らず「今後開催の全件」を既定にする（フラグ絞り込みはオプション）。
- 集計で「協賛枠あり N 件」と言うときは「趣意書で確認済み N 件」と言い換える。関連: [[project-gakkai-mediakit-and-ad-lp]] §15。
