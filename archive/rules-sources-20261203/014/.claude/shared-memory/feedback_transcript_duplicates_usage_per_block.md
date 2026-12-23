---
name: feedback_transcript_duplicates_usage_per_block
description: transcript は1レスポンスを content ブロックごとに複数レコードへ分割し usage を複製する。message.id で束ねないと2.27倍に膨らむ
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 903fac2e-454b-49cf-900a-2b3db3fbd96c
  modified: 2026-08-31T03:33:10.065Z
---

Claude Code の transcript(.jsonl) は **1回のAPIレスポンスを content ブロックごとに複数レコード(行)へ分割**して書き、各レコードに **`message.usage` を丸ごと複製**する。集計する時は必ず **`message.id` で束ねて1回だけ数える**こと。

**実測(2026-08-31 / 7日 / opus):** 複数レコードを持つ `message.id` 6,980件のうち **6,906件(99%)で `output_tokens` が全レコード同一**。レコード単純合算 18,543k tok に対し id ごとに1回なら **8,183k tok = 2.27倍の水増し**。`message.id` が別ファイルへ跨る例は0件、行の物理重複(uuid重複)も0件。

**Why:** これを知らずに `for (row of records) total += row.out` と書くと、出力トークン・byModel・キャッシュ統計・ブロック帰属が全部2.27倍になる。実際 `usage-stats.mjs` の `collectClaudeStats` と `collectClaudeCostStats` の**両方**がこれをやっていて、コストダッシュボードが「out 19,770k / 委譲率21.7%」と表示していた。正しくは **8,834k / 35.9%**。委譲率は Claude 側だけが膨らんで Codex 側は膨らまないため、**一方的に低く見える**。「委譲不足」の警告は相当部分が測定バグだった。

**How to apply:**
- transcript を集計する新しいツールを書く時は、最初に `message.id` で dedupe する。`uuid` は行ごとに一意なので**重複除去に使えない**。
- 同一 id 内で値が食い違う場合(実測74件)は**最大値**を採る。
- ブロック帰属は「id 単位で全ブロックを結合してから按分」。レコード単位で按分すると、thinking だけのレコードが `out` を丸ごと thinking に計上し、隣のレコードが同じ `out` を tool_use にも計上する。
- **tool_use の個数もレコード単位で数えてはいけない** — 常に1個に見え、バッチ率が0%と誤判定される（実際にこの誤りを踏んだ）。
- `authoredLines` のように**ブロックから導く値は合算のままでよい**（ブロックは複製ではなく分割されているため）。

修正済み: `tools/usage-stats.mjs` の `collectClaudeStats` / `collectClaudeCostStats`、および `turns` サブコマンド。関連 [[feedback_deleg_ratio_token_based_is_unreachable]] [[feedback_cost_lever_is_response_count_not_effort]]
