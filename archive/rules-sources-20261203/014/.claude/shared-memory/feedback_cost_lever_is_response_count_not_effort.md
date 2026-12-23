---
name: feedback_cost_lever_is_response_count_not_effort
description: thinking が監督出力の70%。1レスポンス=1思考パスなので、深さ(effort)ではなくレスポンス数を減らすのが品質を落とさない唯一のレバー
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 903fac2e-454b-49cf-900a-2b3db3fbd96c
  modified: 2026-08-31T03:33:30.020Z
---

監督(Opus)のコストを下げる時は、**effort を下げて思考を浅くするのではなく、レスポンス数を減らして思考パスの回数を減らす**。

**実測(2026-08-31 / 7日 / opus / 二重計上修正後):**
- 出力の内訳: **thinking 70%** / tool_use 24% / text 6%（thinking は `out − 可視ブロック推定` の残差。transcript に本文は保存されない）
- APIレスポンス数 **10,646件**。**thinking は1レスポンスにつき1パス課金される**
- 独立したツール呼び出しを**2個以上まとめられているのは 6.1%(661件)** だけ。9,279件が単発
- read-only が2回以上連続する鎖は197本（中央値2・最長33）

**Why:** thinking が7割を占める以上、コストは「1回の思考の深さ × 思考の回数」で決まる。深さを削れば品質が直接落ちる（[[feedback_never_trade_dev_quality_for_cost]] に抵触）。回数を削るのは品質に中立か、むしろ往復が減って文脈が保たれる分だけ有利。バッチ率が6.1%しかないということは、**回数側にはまだ大きな余地がある**。

**How to apply:**
- 依存関係のない調査コマンドは**1レスポンスにまとめて同時に投げる**。「まず A を見て、次に B を見て」と刻まない。
- まとまった探索は `Agent(Explore)` に「結果は200字以内・コード本体は含めない」と指定して委譲し、監督は1レスポンスで受け取る。
- 実装は Codex(定額枠)へ。監督は設計・分解・指示・レビュー・verify のみ（§1.18）。
- **effort は下げない。** これは検討して明示的に却下された選択肢。

**計測と強制:** `node tools/usage-stats.mjs turns --days 7` で `batchRate` / `investigationStreaks` を見る。read-only が4連続すると `tools/pretooluse-serial-investigation.mjs`（PreToolUse、warn専用・deny しない）が助言を出す。関連 [[feedback_transcript_duplicates_usage_per_block]] [[feedback_deleg_ratio_token_based_is_unreachable]]
