---
name: sent-pdf-broken-images-check
description: 提案書PDFは送信前に画像埋め込み数を機械確認する。新興機械で「パース入り」PDFが画像空白のまま客先へ送られた（2026-11-09）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 1f988a9e-0543-40d8-abd1-16011f162b1f
  modified: 2026-11-10T02:27:19.652Z
---

2026-11-09 23:16 JST、新興機械（270621SIN）宛「再提案書のご送付（パース入り）」の添付PDF（230KB・7p）は、梅竹松の3ページとも画像が読めず空白（alt文字のみ）だった。HTML の画像を相対パスで参照したまま Chrome で PDF 化したのが原因と推定。送った席はこのPCの記録に無い（別PC）。

**Why:** 件名どおりの中身か確かめずに送ると、客先の信用を落とし、謝罪・再送の往復が増える。

**How to apply:** 提案書PDFは画像を data URI で埋め込んで組む。送信前に `/Subtype /Image` の数が想定どおりか数え、全ページを Read で目視する。ファイルサイズが小さすぎる（パース3枚で数百KB）時は疑う。訂正版の作り方は [[booth-proposal-output-pdf-not-html-artifact]] と同じ headless Chrome。

追記(2026-11-10): 仕上げで金額が変わる提案（LEDUPあり・なし等）は比較の参考ページを最初から入れる。新興機械で v2 確認後に社長から「LEDUPじゃない版も」と追加要望が来て v3 を作り直した。
