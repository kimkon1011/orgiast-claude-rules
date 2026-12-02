---
name: feedback-codex-do-investigate-cannot-read-files
description: codex-do で手元ファイルを読む Web 調査は --kind implement で出す。自動判定 investigate は llm-ask に回りファイルを読めず空振り
metadata:
  node_type: memory
  type: feedback
  originSessionId: 2250cab0-aa5b-424a-b10c-731136de3e48
  modified: 2026-11-13T12:17:24.697Z
  count: 2
---

codex-do.mjs は指示文から kind を推定し、investigate と判定すると Codex ではなく llm-ask（gemini→deepseek）へ回す。llm-ask はファイルもブラウザも使えないため「result2.tsv を読んで」系の調査は「内容を貼ってください」と返して何も作らない（2026-11-13 C0039 指定品調査の3回目で実害、Gemini は 402 残高切れでも落ちた）。

**Why:** 1回目・2回目は executor=codex で動いたのに、3回目だけ判定が変わり 20 分空振りした。
**How to apply:** 手元ファイルを読み書きする調査・商品URL確認は `--kind implement` と「## 完了条件」節（出力ファイル名）を必ず付ける。ログ末尾の `[codex-do] executor=` が codex であることを読み戻して確認する。中古サイト（メルカリ・ヤフオク）の個別出品は Codex でもほぼ取得できないので、購買部の「購入(安値調査込)」運用＋上限額指定に任せる。[[feedback-codex-do-cheap-first-unreliable-for-design]]

## 索引の要約
- investigate 判定は llm-ask に回りファイルを読めず空振り（2026-11-13 C0039）
