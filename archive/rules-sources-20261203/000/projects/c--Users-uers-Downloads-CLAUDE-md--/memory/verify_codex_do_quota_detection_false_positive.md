---
name: verify-codex-do-quota-detection-false-positive
description: codex-do の usage limit 検出は生成中のコード文字列に誤反応してCodexを中断しgeminiへ落とす
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 6f0deacb-74d5-49e7-a046-9b264443fe7d
  modified: 2026-09-06T18:51:06.100Z
---

`tools/codex-do.mjs` の `detectQuotaLimit` は stdout/stderr を `/rate limit/i` 等で素朴に grep する。
そのため **Codex が書いているコードの中に "rate limit" という文字列があるだけで**「usage limit を検出」と誤判定し、
正常稼働中の Codex を打ち切って gemini-cli フォールバックへ落とす。2026-09-06 実測
（中継の `return json({ ok:false, error:"rate limit exceeded" }, 429)` に反応）。

**Why:** フォールバック先の gemini はテストを実行しない・リポジトリの規約を外す（実測で
`node --experimental-strip-types` 規約の `.ts` 付き import を勝手に外してテストを全滅させた）ため、
気付かないと「exit 0 で壊れた差分」が残る。

**How to apply:** codex-do の完了報告に `executor=fallback` が出ていたら**必ず自分でテストを流す**。
検出パターンは行頭の Codex 自身のメッセージに限定すべき（本文中の一致で判定しない）。
関連: [[feedback-never-trade-dev-quality-for-cost]]

**再発(2026-09-07)**: PR #303 (`cost-improve-loop.mjs` の `unused_provider` 修正) で、Codex 本体が
テスト・コミット・push・PR作成・squash mergeまで**正常完了した後**の出力末尾で、`node --test` が流した
`detectQuotaLimit: 枠切れメッセージ (You've hit your usage limit) を検出する` というテストの説明文字列に
反応してフォールバック(gemini-cli)が起動した。今回は実害は軽微（フォールバックが同じ修正を共有ツリー
`C:\Users\uers\.claude\auto-session-tree` に重複適用しただけで、内容は既にマージ済みの origin/main と
実質同一だった）が、**Codex 自身が正常終了した後でも誤検出が起きる**＝「実行中に1回でも該当文字列が
ログに出たら打ち切り」ではなく「プロセス終了コードと最終メッセージだけで判定すべき」という設計課題が
まだ直っていないことを示す実例。

**修正(2026-09-09, PR #319)**: detectQuotaLimit を行単位・行頭アンカー（`ERROR: You've hit your usage limit` 等）に変更。
終了コードには依存しない（codex は上限でも exit 0）。指示文エコー／テストランナー出力／コード行は除外。
再発は夜間の `tools/delegation-health-check.mjs` が「codex-limit-history に usage_limit あり × Codex 実測 used_percent < 90」で
検出し、偽 cooldown を即解除して next-session.md に根本修正を起票する。関連 [[project-delegation-health-self-heal-loop]]
