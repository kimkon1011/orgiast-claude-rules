---
name: feedback_sonnet_1h_cache_can_cost_more_than_opus
description: 上限超過分の従量課金では Sonnet が Opus の3倍かかっていた。原因は1時間キャッシュの書き込み量。安いモデルに逃がしても総額が下がらない場合がある
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 053c3f6e-9632-458c-8eb0-ad311ba59669
  modified: 2026-09-03T08:48:37.827Z
---

**「安いモデルへ逃がす」だけではコストが下がらないことがある。支配要因は単価ではなくキャッシュ書き込み量。**

2026-09-03、支出レポート（claude.ai/analytics → Export spend report、2026-09-01..09-02）の実測:

| モデル | リクエスト | 出力 tok | 1h キャッシュ書き込み tok | 実課金 |
|---|---|---|---|---|
| claude-sonnet-5 | 4,302 | 1,589,327 | **10,205,837** | **$8.64** |
| claude-opus-5 | 3,263 | 2,744,158 | 307,694 | $2.77 |

**Sonnet が Opus の3倍かかっていた**。出力トークンは Opus のほうが多いのに逆転している。
差は `total_cache_write_1h_tokens` で、Sonnet が Opus の33倍書いていた。
1時間キャッシュの書き込みは通常入力の 2倍単価（Sonnet で $2/MTok → 書き込み $2.5/MTok 相当）で、
**5分キャッシュより高い**。短命なセッションを大量に立てると、読み出しで元が取れる前に
書き込み料だけを払う形になる。

**Why:** 「量産・分類は Sonnet/Haiku へ」（§2.8）は単価表だけを見た規律で、
キャッシュ書き込みの回収を考えていなかった。委譲先を増やすほどセッション数が増え、
1件あたりのキャッシュ書き込みが積み上がる。

## How to apply

- コスト判断は**単価ではなく支出レポートの実額**で見る。`total_cache_write_1h_tokens` の列を必ず読む
- 委譲は**1セッションで複数件をまとめて処理**させる。1件ずつ新セッションを立てると
  同じ前提を毎回キャッシュに書き直す
- 短命・単発の呼び出しでは 1h キャッシュを狙わない（`ttl: "1h"` を指定しない）。
  1時間以内に同じ前提を再利用する見込みがあるときだけ 1h にする
- 「Sonnet へ落として安全」という品質ゲートの結論（`~/.claude/eval-results.jsonl`）は
  **品質の話**で、コストの結論ではない。総額は別に測る

関連: [[feedback-cost-effectiveness-first]] / [[feedback-api-cost-optimization]]
/ [[feedback-no-fable5-subagent]] / [[feedback-token-efficiency]]

## 索引の要約
- 実測: Sonnet $8.64 > Opus $2.77。差は1hキャッシュ書き込み33倍。単価でなく実額で判断する
