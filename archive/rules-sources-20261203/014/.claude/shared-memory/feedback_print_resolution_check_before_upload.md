---
name: feedback-print-resolution-check-before-upload
description: 印刷入稿の前に、PDF 内の画像の実効解像度（仕上がりサイズで 300dpi、最低 250dpi）と文字がベクターかを必ず確認する。Web/SNS 用の画像（文字焼き込み）をそのまま印刷に使わない
metadata:
  node_type: memory
  type: feedback
  originSessionId: acf493cf-44f8-4fcf-9257-2c5d8787c09d
  modified: 2026-10-28T12:23:52.286Z
---

チラシ・ポスターなど印刷物を入稿する前に、次を必ず確認する。
- PDF に入っている画像の画素数を、仕上がりサイズで割った実効解像度（目標 300dpi、最低 250dpi。A4 幅なら 2480px 以上）
- タイトル・日時などの文字が画像に焼き込まれていず、PDF の文字（ベクター）になっていること（pdftotext で抽出できるか）

**Why:** 2026-10-28、エイト様チラシの表面に Peatix 用の告知画像（890×890px・文字焼き込み）を A4 幅で使い、約107dpi のままアクセアに入稿した（入稿ID 08545576）。kim「画像のまま入稿すると印刷の解像度に対して荒くなる」「PDF や AI データで入稿しないと荒くなる」。チラシの組版を委譲したときに解像度の条件を指示しておらず、入稿前の検証にも入れていなかった。

**How to apply:** 印刷用のデータを Codex に作らせるときは、指示に「画像は仕上がりで 300dpi 以上・文字はベクター」を完了条件として書き、入稿前に実効 dpi を数値で報告させる。足りなければ、文字なしの背景画像を高解像度で作り直し、文字は HTML/SVG で載せる。アクセアの入稿手順は [[reference-accea-web-upload-company-account]]。
