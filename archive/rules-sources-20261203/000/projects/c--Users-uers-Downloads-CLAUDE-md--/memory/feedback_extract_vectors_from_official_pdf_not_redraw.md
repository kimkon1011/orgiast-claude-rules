---
name: extract-vectors-from-official-pdf-not-redraw
description: ロゴ流用は手描き再現せず、公式 PDF/AI から PyMuPDF get_svg_image() でベクターを抽出して使う
metadata:
  type: feedback
---

公式ロゴ(シンボル・ロゴタイプ・装飾)を新デザインに流用するとき、Codex/Gemini に「形を言葉で説明して SVG を手描きさせる」と矢印や葉が崩れて品質未達になる(Reブース 廃棄ゼロマーク 2026-09-07 の1回目)。

**Why:** Illustrator の `.ai` は PDF 互換で、Drive にある `.pdf` 版も同じベクター。`pip install pymupdf` → `fitz.open(pdf)[0].get_svg_image(text_as_path=True)` で全 path を fill 色付きで取れる(`get_drawings()` で bbox・色を index 順に一覧でき、どの path が何かを特定できる)。2回目はこれを渡しただけで公式と同一の形になった。

**How to apply:** ロゴ・認証マーク・装飾の再利用依頼が来たら、まず Drive で `.ai/.pdf` を探し、`curl "https://drive.google.com/uc?export=download&id=<ID>"` で落として PyMuPDF で SVG 化し、path の index→部位の対応表を付けて実装者に渡す。文字は `<text>` にせずアウトライン path を使えばフォント依存も消える。関連: [[project-rebooth-site]]
