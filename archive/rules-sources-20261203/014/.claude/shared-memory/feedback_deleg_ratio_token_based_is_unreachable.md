---
name: feedback_deleg_ratio_token_based_is_unreachable
description: 委譲の強制判定は行ベース(linesRatio)で行う。トークン比は監督のthinkingが70%を占めるため50%到達不能
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 903fac2e-454b-49cf-900a-2b3db3fbd96c
  modified: 2026-08-31T03:32:50.057Z
---

委譲の強制判定(`~/.claude/cost-enforce.json`)は **行ベース委譲率 `linesRatio`** で行う。トークン比(`delegRatio`)は**レポートに併記するだけで判定に使わない**（2026-08-31 kim 判断）。

**Why:** 監督(Opus)の出力の **70% が extended thinking**（transcript に本文が保存されないため、`out − 可視ブロック推定` の残差で算出）。可視の成果物は tool_use 24% / text 6% しかない。実測（7日・二重計上修正後）: 監督 8,343k tok / 委譲済み 4,668k tok = **35.9%**。Write/Edit を100% Codex に出しても上限は **約40%** で、50%には届かない。つまりトークン比50%という目標は「thinking を削れ」と同値で、上位ルール [[feedback_never_trade_dev_quality_for_cost]] に反する。一方 `linesRatio` は **64.2%** で、「実装を手打ちしたか」を正しく測れている。

**How to apply:** 「委譲率が低い」と言われたら**どちらの指標か**を必ず確認する。トークン比が低いだけなら異常ではない（監督が考えている分）。行ベースが50%未満の時だけが本物の「実装を抱え込んでいる」信号。ブロックが `warn` に降格しても Write/Edit の**警告は出続ける**（規律は維持、ハードブロックだけ外れる）。

**ハードブロックは壊れていなかった:** 7日で deny 182回/62セッション、warn 440回、Write/Edit の 42%(1286/3081件)がゲートに到達していた。「ブロックしても委譲率が上がらない」のは回避されていたからではなく**分母が下がらないから**。ブロックの効き目を疑う前に分母の内訳を見ること。

実装: `tools/cost-work-loop.mjs` の `decideEnforcement`（`linesRatio` があればそれで判定、無ければトークン比へフォールバック / 戻り値に `decidedBy`）。関連 [[feedback_transcript_duplicates_usage_per_block]] [[feedback_cost_lever_is_response_count_not_effort]]
