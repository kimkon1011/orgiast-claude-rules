---
name: feedback-slides-via-pptx-drive-convert
description: Google スライドを kim の手作業ゼロで生成する経路＝pptxgenjs で pptx を作り Drive アップロードで変換（Slides API は clasp トークンでは 403）
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 8ad84dfc-7a8b-44d2-8319-e2a5f7d9b122
  modified: 2026-08-04T05:04:55.501Z
---

Google スライドを Claude 側だけで生成したい時は、**pptxgenjs で .pptx を作って Drive API multipart アップロード（`mimeType: application/vnd.google-apps.presentation`）で変換**する。PDF は `files/{id}/export?mimeType=application/pdf` で取得できる。認証は `~/.clasprc.json` の kim トークン（`drive.file` スコープ）をリフレッシュして使う。

**Why:** GAS の SlidesApp 版は `setupOnce()` の ▶ 実行（OAuth 同意）が kim に残る。Slides API を直接叩く回避も試したが、clasp の OAuth クライアント（project `1072944905499`）で Slides API が無効なため **403 SERVICE_DISABLED** で不可（こちらでは有効化できない）。pptx 変換経路だけが手作業ゼロで通る。2026-08-04 学会協賛ナビ媒体資料で実証（15枚・日本語フォント正常）。

**How to apply:** 実装例は `Downloads/CLAUDE.md配布/学会協賛メディア/media-kit-node/`（media-kit.mjs / tok.mjs / update.mjs / verify-pdf.mjs）。再生成は `node media-kit.mjs && node update.mjs`。検証は PDF を `pdf-parse` の `PDFParse` で開き **ページ数＋必須文言**をチェックし、`getScreenshot()` でページ画像化して実描画も目視する（headless Chromium は file:// の PDF をダウンロード扱いにするのでスクショ不可）。

関連: [[feedback-gas-claude-execution]] [[project-gakkai-db]] [[project-orgiast-advisor-context]]

## 索引の要約
- Slides APIは403
