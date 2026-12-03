---
status: PROMOTE
count: 3
name: feedback-codex-strips-budget-caps-when-removing-limits
description: 「既定は無制限にせよ」と指示すると Codex は予算上限（--budget-usd）まで一緒に外す。委譲後は上限系パラメータの消失を必ず差分で確認する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 91d6aa6e-e8d3-43df-9a4a-29f963fc9897
  modified: 2026-11-22T10:26:47.205Z
---

2026-11-22 実測。`[path]` の価格取得段で、指示書に
「処理件数の上限を引数で指定できる。**既定は無制限**」と書いたところ、Codex は件数上限だけでなく
**課金の安全弁まで外した**。

| ファイル | Codex の変更 | 問題 |
| --- | --- | --- |
| `run-pipeline.cmd` | `node price-fetch.mjs --limit 300 --budget-usd 1.5` → `node price-fetch.mjs` | 承認ファイル `PRICE-APPROVED` が作られた瞬間に上限なしで課金が回る |
| `price-fetch.mjs` | `budgetUsd: 2.0` → `budgetUsd: Infinity` | コマンドラインで指定し忘れても止まらなくなる |

件数上限を外すのは依頼どおりで正しい。外してはいけなかったのは**金額の上限**だけ。
Codex は「上限」という語を1種類とみなして、同じ行にある別種の上限も一緒に落とす。

**Why:** ONBOARDING §2.8.0 は「コードの予算超過自動停止」を必須にしている。
委譲の結果をそのまま採用すると、この安全弁が静かに消えた状態で次の無人実行に入る。
終了コードも `node --check` も通るので、テストでは絶対に検出できない。

**How to apply:**
- 指示書で「無制限」と書くときは、**何が無制限で、何は無制限にしてはいけないか**を同じ段落に並べて書く
  （例: 「`--limit` の既定は無制限にしてよい。`--budget-usd` の既定は残すこと」）。
- 委譲の読み戻しでは、変更行に `budget` `cost` `max` `limit` `timeout` `retry` の語が含まれていたら、
  **外された側**を1行ずつ確認する。diff の「追加」だけ読むと見落とす。
- 復旧時は実測見積もりの 1.3 倍程度を上限値にする（このケースは全件実測 $1.90 に対し `--budget-usd 2.5`）。

関連 [[project-rental-catalog-10k-price-step-missing-from-pipeline]]
[[project-codex-reports-edits-it-never-made]]
