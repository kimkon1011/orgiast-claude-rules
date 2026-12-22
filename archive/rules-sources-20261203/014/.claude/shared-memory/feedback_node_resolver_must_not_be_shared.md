---
name: feedback-node-resolver-must-not-be-shared
description: Node の dns Resolver は1インスタンスに resolve4/resolve6 を並行で投げると片方が応答ありでも ETIMEOUT になる。問い合わせごとに作る
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 937c381b-b4f3-4646-9b8b-ef9ddf66295e
  modified: 2026-09-02T07:57:15.770Z
---

# Node の `Resolver` を使い回して並行で引くと、応答があるのに ETIMEOUT になる

2026-09-02、Tailscale Funnel の到達性を測るプローブ（`tools/funnel-probe.mjs`）を作った。
初版は `Resolver` を1つ作って `resolve4` と `resolve6` を `Promise.all` で並行に投げていた。
結果、**DNS は健全なのに毎回 5秒でタイムアウトし `dns-missing` を返す**ようになった。

## 実測

同じホスト・同じ DNS サーバ（8.8.8.8）に対して:

| 実行形 | 結果 |
|---|---|
| **同一 Resolver で並行** | `resolve4` が `ETIMEOUT` / `resolve6` は成功 — **5050ms** |
| 別 Resolver で並行 | 両方成功 — 30ms |
| 同一 Resolver で逐次 | 両方成功 — 22ms |

c-ares のチャネルを共有した状態で2本同時に投げると片方が握られる。
`nslookup` や単発の `resolve4` では 6〜7ms で返るので、**手で叩いた確認では絶対に再現しない**。

## なぜ危ないか

この手のプローブは「常時赤」になっても誰も驚かない。実際そのまま入れていたら
**毎時 `dns-missing` を記録し続ける計測**になり、本物の障害が来た時に区別できず、
「監視を入れたのに何も分からない」という最悪の形で終わっていた。
自分の観測装置が壊れていることは、観測装置自身では気付けない。

## How to apply

- **`Resolver` は問い合わせごとに新しく作る**。使い回して並行に投げない
  （どうしても共有するなら逐次に落とす）。
- 全体タイムアウトを掛けるなら**個別のタイムアウトより必ず長くする**。同値だと
  レースになり、成功した側まで巻き添えで落ちる。
- **新しく作った計測は、まず「正常時に正常と言うか」を実機で確かめる**。異常検知の前に
  偽陽性を潰す。3回連続で `ok` が出るまで信用しない。
- 単発の手叩き（`nslookup` 等）が通ることは、コード内の並行呼び出しが通る根拠にならない。
  疑うときは**コードと同じ形**を再現して測る。

関連: [[feedback-wiring-that-never-fires]] [[project-daily-top3-delivery]]
[[feedback-codex-tests-can-hide-broken-feature]]
