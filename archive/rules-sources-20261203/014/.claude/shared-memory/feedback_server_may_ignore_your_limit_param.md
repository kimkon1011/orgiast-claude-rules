---
name: feedback-server-may-ignore-your-limit-param
description: ページング API は limit を無視することがある。offset は「要求した limit」ではなく「実際に返ってきた件数」だけ進める。モックが limit を尊重すると欠落が検出できない
metadata:
  node_type: memory
  type: feedback
---

**ページングでは `offset += 実際の返却件数`。`offset += 要求した limit` は書かない。**

**Why（2026-09-06 実害・Growi 全ページ列挙）:**
`/_api/v3/pages/recent` は **`limit` を完全に無視して常に 20 件**しか返さない（実測: limit=100 でも 500 でも 20 件）。
にもかかわらず実装は `for (offset = 0; offset < totalCount; offset += limit /*=500*/)` と進めていたため、
**1回につき 480 ページを読み飛ばし、6,902 ページ中 280 ページしか取れていなかった**（6902/500 ≒ 14 反復 × 20 件 = 280、実測と一致）。

**テストは緑だった。** モック HTTP が「要求された limit の件数を返す」お行儀のよい実装だったため、
**本番の意地悪な挙動を再現できていなかった**。[[feedback-codex-tests-can-hide-broken-feature]] の典型。

**How to apply:**
- ページングは必ず `offset += batch.length`。返却件数が 0 で終了。
  さらに**進捗が止まったら中断**するガードを入れる（同じ 20 件を返し続けるサーバで無限ループになる）
- 取得済み ID の集合で**重複排除**する（同時編集で並び順が動く）
- **モックは本番の意地悪さを再現する**。「limit を無視して常に N 件返す」モックを1本用意し、
  収集件数 = totalCount / 重複0 / 欠落0 を検証する。**修正前の実装でそのテストが落ちること**まで確認する
- 総数が分かる API なら、**取得後に必ず totalCount と突き合わせる**。
  「取れたページ数が想定と合っているか」を最後に必ず数える（今回はこれで気づけた）

関連: [[feedback-codex-tests-can-hide-broken-feature]] [[feedback-test-the-distributed-layout]]
[[feedback-growi-api-token-is-unusable]] [[project-growi-manual-cli]]
