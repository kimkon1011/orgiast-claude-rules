---
name: feedback-drive-doc-strips-html-tags
description: Drive に手順書をアップする時、HTMLタグを含む本文を Google Doc 変換すると <head> 等のタグが黙って除去される。タグを見せる手順は text/plain で
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 328695ca-8ba2-44ba-ab3b-a807db1794a1
---

Google Drive MCP `create_file` で `contentMimeType: text/markdown`（または変換有効）でアップすると Google Doc に変換され、本文中の **リテラルHTMLタグ（`</head>`, `<script>` 等）が黙って除去される**。「`</head>` の直前に貼る」という手順が「　の直前に貼る」と空白化して意味不明になる事故が起きる（2026-07-06 TETSUKO 貼り付け手順で発生、kim から「場所がわからない」と指摘）。

**Why:** Doc 変換は HTML をレンダリング解釈するため、表示されないタグは消える。

**How to apply:**
- タグ・コード・スニペットを「文字として見せる」手順書は必ず `contentMimeType: text/plain` + `disableConversionToGoogleType: true` でアップ（.txt）。php/html/スニペットは既にこの方式で正しく保存できている
- タグを説明に含めたい時の代替アンカー: 消えにくい目印（既存の `<!-- End Google Tag Manager -->` コメント等、あるいは「head終了タグの直前」と日本語で）を併記
- MCP に Drive の update/delete が無いため、変換で壊れた Doc は上書き不可 → タグ安全な text/plain 版を「★これを見る」等の明示名で新規追加して正とする

関連: [[feedback-google-workspace-url-format]] [[feedback-user-handoff-step-detail]]
