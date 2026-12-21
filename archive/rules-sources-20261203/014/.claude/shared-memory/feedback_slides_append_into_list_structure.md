---
name: feedback-slides-append-into-list-structure
description: スライドに「○○の下に追記」と頼まれたら、見出しの下にある箇条書き（番号・入れ子）の子項目として入れる。空行にベタ書きしない。文言も周囲の体言止めに合わせる
metadata:
  node_type: memory
  type: feedback
  originSessionId: 4a3200b4-61a1-4b5b-8115-32d39363045d
  modified: 2026-10-25T08:40:25.193Z
---

スライドで「オプションの下に追記して」と頼まれたら、親項目と同じ箇条書きの**子項目（a. b. …の入れ子）**として入れる。空いている段落にプレーンテキストを差し込むのは誤り。

**Why:** 2026-10-25「カフェ貸切について」2枚目。「2. オプション」の下の空行に insertText したら、番号なしの独立した行になり、WiFi情報の a./b. と揃わなかった。kim が手で「a. 製氷機の氷：300円で利用可能」（入れ子・体言止め）に直し、「これが正解。段落に入れるようにして」と指示した。依頼文の「300円でご利用いただけます」も、周囲の文体（「SSID : …」「パスワード : …」）に合わせて短く直されていた。

**How to apply:**
- 追記前に slidesApi の get で対象 shape の段落構造（bullet の有無・nestingLevel）を確認する。get の戻り値に paragraphMarker.bullet を含めないと判断できないため、必要なら slidesApi の出力に bullet 情報を足す。
- 挿入は親項目の行末（改行の直前）に `"\n" + 本文` を入れ、箇条書きを引き継がせる。そのうえで入れ子にする（Slides API は先頭タブ + createParagraphBullets で nestingLevel が決まる。同じ list に入ったかを get で確認する）。
- 周囲が体言止めや「項目 : 値」形式なら、依頼文の敬語文をそのまま入れずに文体を合わせるか、合わせた案を先に示す。
- 完了報告ではテキストの読み戻しだけで「見た目も OK」としない。箇条書きの記号と階層まで get で確かめる。

関連: [[project-slides-insert-routes-blocked-20261001]]
