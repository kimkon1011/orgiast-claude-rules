---
name: feedback-makimono-draft-must-survive-session
description: マキモノ出品の原稿はセッション一時領域に置かず ~/.claude/makimono-drafts/ に残す（消えて書き直しになった実害あり）
metadata:
  node_type: memory
  type: feedback
  originSessionId: caf271cd-ed2b-4167-8ccc-df9221a2ad85
  modified: 2026-10-02T06:37:28.178Z
---

マキモノへ出品する原稿の Markdown は、必ず `~/.claude/makimono-drafts/<日付>-<slug>-<submissionId>.md` に残す。セッションの scratchpad（`AppData/Local/Temp/claude/<session>/scratchpad`）やリポジトリ直下の `tmp-*.md` に置いたままにしない。

**Why:** 2026-10-02、出品 `sub_b242e70f`（同期が「更新しました」と嘘をつく）が書き込み途中の未完成版で確定し却下になった。出し直そうとしたところ、**156行の投稿版も完成版も、どこにも残っていなかった**。repo / rules-wt-* 4件 / Temp\claude 全体 / .claude を内容検索して全てヒット0件。マキモノ側にも取得経路がない（`/api/v1/listings` は POST 専用で、却下済み出品は取り出せない）。結果、Codex に全文を書き直させることになった（`sub_4e31ffba` として再出品）。原稿が前セッションの文脈内にだけ存在したことが原因。

**How to apply:** `makimono-publish.mjs --submit` を実行したら、同じターンで原稿を `~/.claude/makimono-drafts/` へ退避し、ファイル名に submissionId を入れて出品と対応づける。却下・再出品のときは、まずこのディレクトリを見る。また、出品前に「ファイル書き込みが完了しているか」（期待行数・末尾の章が存在するか）を読み戻しで確認してから `--submit` する。[[feedback-makimono-rejection-needs-dev-account]]
