---
name: booth-proposal-output-pdf-not-html-artifact
description: 提案書はPDF（またはGoogleスライド）で納品。HTMLアートifactで止めない。design-deckのPDF化(html-to-pdf.mjs)未配布の席ではheadless ChromeでPDF化する
metadata:
  node_type: memory
  type: feedback
  originSessionId: c8d99e2b-e350-43c3-926b-952b7b543f36
  modified: 2026-11-15T08:48:16.077Z
---

展示会ブースの提案書・企画書・営業資料は **PDF（または Google スライド）** で納品する。HTML アートifact のまま渡して終わりにしない。

**Why:** 2026-11-05 三共精機 Reブース提案で、提案書を claude.ai の HTML アートifactで出し、kim に「提案書はPDFかGoogleスライドで作るルール」を何度も指摘させた（負担）。design-deck SKILL.md §7・`build.mjs:75` は外部 `html-to-pdf.mjs` を `spawnSync` して PDF 化 →Drive案件フォルダへ保存、が正式な作り方（手本は cr@ 作成「サポリス様_Reブースご提案書_20261027.pdf」）。だが **作業用014（DELL）等の配布席には `html-to-pdf.mjs` と `gen-image.mjs` が未配布**（MISSING）で PDF 化ステップが動かず、HTML で止まっていた＝「作り方が席に引き継がれていない」。

**How to apply:**
1. 提案書は PDF で納品し、Drive案件フォルダ（例 C0056）に置く。
2. `html-to-pdf.mjs` 未配布の席では headless ブラウザで代替: `"C:\Program Files\Google\Chrome\Application\chrome.exe" --headless --disable-gpu --no-pdf-header-footer --print-to-pdf="<out.pdf>" "file:///<html>"`。印刷CSSは `@page{size:A4 landscape;margin:9mm}` と `*{print-color-adjust:exact}`（背景色を出す）、`section{break-inside:avoid}`。
3. パース画像は **JPEG圧縮**して埋め込む（1.4MB PNG→約150KB）。でないと `drive-upload.mjs` が gws プロキシ **413** で落ちる（PDF <~5MB に）。
4. Drive アップロードは `node tools/drive-upload.mjs --file <pdf> --folder <id> --as seisaku-team@orgiast.jp --authuser seisaku-team@orgiast.jp`。**鍵経路は seisaku-team@ 固定**（`--as kim@` は不可）。kim 所有フォルダは **403** になり得るので seisaku-team@ が書けるフォルダへ（C0056 は 1Hf997shnb698gzFLthjIku3BCHOl9mls が seisaku-team@ 書込可、1NtjZG9… は kim 所有で403）。
5. 恒久対策（型で直す）: design-deck pipeline に headless Chrome の PDF step を内蔵し外部 `html-to-pdf.mjs` 依存をやめて全席へ配布する。[[booth-proposal-must-use-knowledge-equipment-height]] と同じく、配布の穴は converge で塞ぐ。
6. **改ページの型（2026-11-15 三共精機で「区切りがおかしい」を3回指摘された）**: 印刷用CSSは次の3点を必ず入れる。(a) 見出しブロックを割らない: `.sec-head{break-inside:avoid;break-after:avoid}` と `.sec-head + *{break-before:avoid}`（入れ忘れると見出しだけ前ページ下に残り、説明文と表が次ページへ送られて下が空く）。(b) 多段グリッドは印刷で1列に崩れるので `grid-template-columns:repeat(N,1fr) !important` を印刷側で固定（松竹梅パースが1枚ずつ1ページになり20ページに膨らんだ）。(c) カード・表・行は `break-inside:avoid`。全セクション強制改ページ（`section{break-before:page}`）は空白が増えるので使わない。
7. **送る前の検証は「全ページを画像にして1枚ずつ目視」だけが検証**（2026-11-15 訂正）: 以前ここに「pdftotext でページ単位に数える（画像化ツールが無い席の代替）」と書いたが誤り。それで『区切りは直った』と報告して、kim に取り残し見出し・半分空白のページ・お客様向けPDFに残った社内用付録を発見させた。正しい手順: ①`~/.claude/pdf-render` に `mupdf`（npm）が入っている（無ければ `npm install mupdf` を自分で実行）②`node tools/pdf-page-check.mjs --pdf <pdf>` で全ページをPNG化し描画記録を残す（2026-11-15 PR #2091 で全席に配布済み。`--install` で mupdf 導入）。**ゲート `pdf-deliverable-visual-gate` が見るのはこのツールが出した画像（`~/.claude/pdf-render/out/<sha12>/page-NN.png`）を Read した記録**で、自作のレンダリングの画像を見ても通らない。③出た全ページを Read で1枚ずつ見る④見る項目: 見出し取り残し／ページ半分以上の空白／社内向け記載（付録・ドラフト帯・ブリーフ・取得元）／事実の一致（生成元・寸法・金額の表記）／語の途中の改行・1文字行／画像欠け⑤1か所直すたびに全ページをやり直す。件数・サイズ・テキスト抽出は補助でしかない。画像化の手段が無いことは「目視しない」理由にならない（先に入れる）。
