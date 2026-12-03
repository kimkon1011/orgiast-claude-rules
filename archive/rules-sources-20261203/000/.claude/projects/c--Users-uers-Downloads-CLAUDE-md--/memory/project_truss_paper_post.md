---
name: project-truss-paper-post
description: トラスに合成紙を平らに貼る木の支柱（28×50×1500）の仕様と図面一式。穴φ9×3・角はL字＋ヒートン・ビス65mm。倉庫依頼書の空欄2つが未決
metadata:
  node_type: memory
  type: project
  originSessionId: 5314663d-83a0-4a69-aebe-dcbf3cf2f63b
  modified: 2026-10-15T13:03:02.063Z
---

指示書 Doc「支柱を作ってほしい」（docs.google.com/a/orgiast.jp/document/d/1ohELJfXUcNLiRsJHbNMXxhVOyEe8XJADybPwNAYCmvc/edit）の支柱を設計した（2026-10-09〜10-15）。

確定した仕様:
- 材料: 針葉樹合板28mm（3×6）を 28×50×1500 にカット。厚みは24mmから28mmに変更した（古川さんの Discord DM で材料が決まった。Doc の目安「出っ張り25＋3＝28mm以上」を満たす）
- 穴: φ9mm を3か所（端から 250/750/1250）。28mmの面の中央から、幅50mm方向へ貫通させる。リピートタイを通し、板の裏でパイプに結束するので、紙を貼る50mmの面には何も出ない
- 支柱はパイプに沿わせて平行に付ける。支柱の間隔は400mm
- 角: 支柱A（角まで伸ばす）の上に支柱Bを突き付け、木工ボンド＋ビス65mm×4本（Bの上から 150/550/950/1350）でL字に一体化する。内側の角から11mmの位置にヒートンを付け、1組6個。75mmのビスはAの紙の面を突き抜けるおそれがあるため不可
- 部材の第一候補: カインズ 緩められる結束バンド 4549509904892（幅7.6・最大結束径約80mm）、カインズ 真鍮ヒートン No.06（内径10・ねじ10mm）

**Why:** 紙を貼る面に凸を出さないことが、この部品の唯一の目的。図の検品はこの目的との照合で行う（[[feedback-check-generated-diagram-against-purpose]]）。

**How to apply:** 図面は Doc と同じフォルダ（親 0AIU7jwDkjHb_Uk9PVA）に置いてある: 支柱_穴あけ加工イメージ.png（1vfzVDCqBynKYnytUi78lwe2gmdnsHuIb）、支柱_小口から見た納まり.png（1nBit10Iy5XG2J2a3RVtm6z5SJga7Cu-B）、支柱_トラスの角の納まり案.png（1baZiipneFTrJqdHI8EfI1_xge7Hfy0LE）、倉庫作業依頼書_トラス用木の支柱 .png（1IwcSX5j6y_LHLsXmdtuZxHWGRnrXEzoc）と .pdf（11KbdhbYVvGVdEMPPztiUIK3LmeyfZipd）。図を生成したスクリプトはセッションの一時フォルダにあり、すでに消えている可能性が高い。差し替えるときは既存の PNG を元に再生成する。未決は依頼書の「角用L字の組数」と「納期」の2つ。
