---
name: feedback-office-formats-need-pdf-conversion
description: pptx/docx/xlsx をそのまま読めるLLM APIは存在しない。Claude も Gemini も PDF/画像に変換してから渡す
metadata:
  type: feedback
---

**Office 形式(pptx/docx/xlsx)を直接受け付ける LLM API は無い。** Claude API は document=PDF のみ、
Gemini API も公式に「document vision only meaningfully understands PDFs」。Gemini アプリや Drive の
プレビューで PPT が読めるのは Google 側が裏で変換しているから。「Gemini なら PPT を読める」は誤解。

**Why**: 「PPTは○○なら読める？」と経路を探しても解決しない。ボトルネックはモデルではなく**入力形式**。
変換工程を必ず設計に入れる。逆に、変換さえ挟めばどのモデルでも読める。

**How to apply**:
- Google Drive 上の pptx → Drive REST v3 `files/{id}/copy` に `mimeType: application/vnd.google-apps.presentation`
  を指定して Slides へ変換 → `getAs('application/pdf')`。`supportsAllDrives=true` を忘れない。無料・数秒。
  実測: 9.4MB pptx → 4.2MB PDF ([[project-booth-case-materials-intake]])
- native Google Slides/Docs は `DriveApp.getFileById(id).getBlob()` が**既に PDF を返す**(変換コード不要)
- xlsx/Sheets は PDF 化しても表が壊れやすい。値をテキストとして読んで渡す方が確実
- 変換物は元フォルダに置かない(再スキャンで自分の生成物を拾う)。専用キャッシュフォルダへ
  `<元fileId>_<元lastUpdated>` 名で置いて再利用する
- モデル側の対応形式は**必ず公式ドキュメントで確認**する ([[feedback-verify-model-facts-against-official]])

## 索引の要約
- Claude/GeminiはPDFのみ。Drive RESTでSlides→PDF変換、変換物は元フォルダに置かない
