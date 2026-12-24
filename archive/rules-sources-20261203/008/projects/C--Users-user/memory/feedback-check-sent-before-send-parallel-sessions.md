---
name: feedback-check-sent-before-send-parallel-sessions
description: 承認済み下書きを送る直前に、宛先の送信済み(SENT)を読み戻して別セッションの送信済みを確認する
metadata:
  node_type: memory
  type: feedback
  originSessionId: 8c0b9b3c-c095-4f14-a47d-9c7d5b89e6eb
  modified: 2026-11-16T08:08:34.273Z
---

承認済みの下書きでも、送る直前に `gmail-search --query "in:anywhere to:<宛先> newer_than:3d"` で SENT ラベルを確認する。2026-11-15 尼崎中止連絡で、同PCの別セッション(3b5872c1)が6社へ別文面を先に送っており、こちらの6通を送れば二重送信だった。send-context-check は「重複」と判定しないことがある（ノルチェは NG、他は ok:true のまま）。

**Why:** 同じ社外送信を2セッションが持つと、承認・照合を通っても二重送信になる。kim「既にやり取りしている内容との整合性がつくようにね」。
**How to apply:** 送信前に SENT/DRAFT の一覧（日時・ラベル・宛先）を作って照合し、送信済みなら自分の下書きは送らず削除許可を取る。関連: [[feedback-read-thread-before-send]] [[project-cheap-code-worker-ran-bulk-send]]

## 索引の要約
- 11/15 尼崎で別セッションが6社へ先に送信済み・二重送信寸前
