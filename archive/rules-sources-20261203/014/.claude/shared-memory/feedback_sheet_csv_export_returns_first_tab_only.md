---
name: feedback-sheet-csv-export-returns-first-tab-only
description: スプレッドシートの1タブだけ安く確認したい時は download_file_content の text/csv を使う。全文 read_file_content は他タブごと丸ごと返してコンテキストを食う
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 276a6a6b-1d38-4ff1-b663-5c547bbcf22c
  modified: 2026-08-30T10:41:14.665Z
---

Google スプレッドシートを Drive MCP の `read_file_content` で読むと**全タブが返る**。
巨大なタブ（拡張機能監査のような数百行）が同居していると、確認したいのは先頭の小さな表1枚なのに
数万トークンを払うことになる。

`download_file_content` に `exportMimeType: "text/csv"` を渡すと、Google の CSV エクスポート仕様どおり
**先頭タブだけ**が base64 で返る。目次・サマリタブを先頭に置いておけば、検証コストがほぼゼロになる。

**Why**: 「配信は実物を見るまで完了と言わない」を守りつつ、確認のたびに機密列や巨大タブを
コンテキストへ引き込まないため（[[feedback_delivery_verify_real_render]] / [[feedback_cost_is_input_context_not_output]]）。

**How to apply**: 人が最初に見る表は**先頭タブ**に置く。その1枚の検証は `text/csv` エクスポート。
2枚目以降を機械で確認したいときは、必要な列だけ返す `describe*` コマンドを GAS 側に足す
（[[feedback_never_emit_credentials_from_memory]]）。全文読みは最後の手段。
