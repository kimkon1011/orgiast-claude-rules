---
name: feedback-gmail-search-estimate-is-not-a-count
description: tools/gmail-search.mjs の resultSizeEstimate は常に 201（上限値）で返るため件数に使えない。ヒット判定は返ってきた subject を見る。日本語クエリも動く（argv の日本語も化けない）
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 938a89b2-0943-4323-94cd-94a29397d6b1
  modified: 2026-09-21T16:39:05.196Z
---

`node tools/gmail-search.mjs --query "<式>"` が返す `estimate`（Gmail API の `resultSizeEstimate`）は、
**実測で 0 か 201 のどちらかしか返らなかった**（2026-09-22 / DWD SA で kim@orgiast.jp を検索）。
`zzzqqqxxx` → 0、`from:tp-link.com` → 4 のように**本当に0件のときだけ小さい値**が出るが、
ヒットした場合は 201 に張り付く。**「estimate が大きい＝無関係な結果」ではない。**

**Why:** 2026-09-22 の自動セッションで、`estimate: 201` の結果一覧に無関係な件名が並んだのを見て
「クエリが無視されている＝日本語クエリが git bash の argv で化けている」と誤診した。
実際は `Buffer.from(q,'utf8').toString('hex')` で **argv の日本語もファイル内リテラルも同じ正しい UTF-8** で、
`subject:東邦` は【東邦業務報告】を正しく返した。無関係に見えた件名は**本文にその語を含むメール**だった可能性が高い
（＝検索は効いていた）。誤診のまま「日本語検索は使えない」と結論すると、必要な一次ソースを取り逃す。

**How to apply:**
- ヒットの有無は **返ってきた `subject`/`from` を見て判断**する。`estimate` は判定に使わない。
- 絞り込みを強めたいときは `subject:語` / `from:ドメイン` / `has:attachment` など**フィールド指定**を使う（本文全文より確実に効く）。
- 「ヒット0」を根拠に「存在しない」と書くときは、`zzzqqqxxx` のような**当たり得ない語で 0 が返ることを先に確認**して、
  クエリ経路そのものが生きていることを確かめる（[[feedback_prove_necessity_before_asking_user]] と同じ型）。
- 全文検索は**本文ヒットも拾う**ので、件名だけ見て「無関係」と切り捨てない。本文まで見るなら `--body`。

関連: [[feedback_classifier_coexistence_bash_rules]] [[feedback_japanese_argv_mangled_by_git_bash]]
