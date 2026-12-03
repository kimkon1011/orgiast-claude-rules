---
status: PROMOTE
count: 3
name: feedback-gas-html-slash-star-truncates-script
description: "GAS HtmlService は inline script 内の文字列 `image/*` 等の「/*」をコメント開始と誤認し、そこから後ろのスクリプトを捨てる（当日アプリ @75 全停止 2026-10-21）。HTML 配備後は文字列検索でなく、公開ページの userHtml を取り出して構文検査する"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 0e8ee308-8e52-4585-be3b-ed9ddea198e9
  modified: 2026-10-21T00:38:32.506Z
---

2026-10-21、当日チェックアプリに出展者証カードを足した @75 で、テンプレート文字列内の `accept="image/*,application/pdf"` の `/*` を HtmlService がブロックコメント開始と扱い、本体 `<script>` の後半が欠落 → feedback-kit の HTML が script 内に混入して `SyntaxError: Unexpected end of input`、画面全体が動かなくなった。@73 へ戻して復旧し、`*` を `&#42;` にして @78 で修正（booth-production-app PR #63、回帰テストは test/feedbackKitChecklistCompat.test.mjs）。

**Why:** 配備後の確認を「API が ok」「HTML に関数名がある」で済ませ、✅ と報告していた。文字列はあっても script が実行不能という壊れ方はそれでは見えない。
**How to apply:**
- GAS の HTML（src/ui/*.html）の script 内に `/*` を作る文字列（`image/*`、`*/*`、正規表現 `/\*` 等）を書かない。HTML 属性なら `&#42;`、JS なら `"/" + "*"` に分ける。
- HTML を配備したら、公開 URL を取得 → `goog.script.init("…")` の引数を評価 → JSON の userHtml → inline script ごとに `new Function()` で構文検査する（雛形: セッション scratchpad の check-live2.js と同じ手順）。可能なら Playwright で iframe userHtmlFrame を開きコンソールエラー 0 を確認。
- 関連: [[project-checklist-deploy-blocked-feedback-kit]]

## 索引の要約
- image/* で当日アプリ全停止（10/21）。配備後は userHtml を構文検査
