---
name: feedback-makimono-dup-check-misses-pending
description: マキモノの重複チェックは公開済みしか見ないので、審査待ちの同主題を素通りして重複出品する
metadata:
  type: feedback
---

`/session-close` の重複確認 `makimono-search.mjs "<テーマ>"` は **公開済み(published)のみを検索**する。
**審査待ち(pending)は検索対象外**なので、「同義の巻物は無い」と判定して出品した直後に、
`--check --notify` の一覧で**同主題の pending が何件も並んでいるのを初めて知る**ことになる。

**2026-08-30 の実測**: MCP サーバの「接続済みなのに動かない」という同一障害について、
審査待ちに **5件（自分の1件を含む）** が同日中に溜まっていた。タイトルが違うだけで中身は同主題:
「Connected は疎通の証拠にならない」「Windows で接続済みのまま死んでいる」
「上流の無料枠終了で死んだら REST 直叩きへ寄せる」「接続済みなのにツールが動かない時の切り分け」。
**出品後の取り下げコマンドは存在しない**（`makimono-publish.mjs` に withdraw/delete 相当が無い）ので、
審査側の手間として確定してしまう。

**なぜ起きるか**: 並行セッションが同じ障害を同時に扱うため（[[feedback_concurrent_sessions_share_worktree]]）。
各セッションは互いの pending を見られず、それぞれが「新規の知見」と判断する。
1日あたりの出品数が多いほど、公開までのラグの間に重複が積み上がる。

**How to apply:**
- 出品前の重複確認は `makimono-search.mjs` だけで済ませない。**`makimono-publish.mjs --check` の
  pending 一覧も必ず見て、タイトルだけでなく主題で突き合わせる**。
- 主題が既に pending にあるなら**出品しない**。既存の submission に足したい内容があるなら、
  出品ではなく kim に一言伝える（更新経路は人が持っている）。
- 恒久対策としては `makimono-search.mjs` に pending を含める `--include-pending` を足すのが筋。
  無い間は上の2段確認で凌ぐ。

> **正本は [[feedback_makimono_dedupe_misses_pending]]**（同主題の memory が3件ある）。
> 2026-08-30 に `makimono-publish.mjs` へ出品前ゲートが入り、手順としての2段目視は不要になった。
