---
name: feedback-paper-deliverable-render-to-pdf
description: 紙で使う成果物（FAX送付状・申込書・持参資料）は Artifact/HTML で止めず、Chrome headless で1ページ検証済みPDFまで作ってデスクトップに置く
metadata: 
  node_type: memory
  type: feedback
  originSessionId: e935bf27-d127-42fe-8d89-7106ee0bed25
  modified: 2026-09-24T09:28:51.665Z
---

**印刷して使う成果物は、HTML/Artifact を最終形にしない。PDF まで作って渡す。**

判定基準: 成果物の使われ方に「印刷」「FAX」「郵送」「持参」「記入」が入るなら、終点は PDF。Artifact の印刷ボタンは終点ではない。

**Why**: 2026-09-19、温根湯物件の FAX 送付状4枚を Artifact 内の HTML として作り、「ボタンで4枚まとめて印刷」の形で kim に渡した。直後に kim から「FAX送付状を一枚ずつPDFにして。印刷してそのまま送りたいので」と言われ、`Chrome --headless=new --print-to-pdf` で即座に生成できた。**最初からできたことを手渡していた**。

原因: 「Artifact を公開した＝成果物が完成した」と judged してしまい、*user が最後に何をするか*を1手ずつ数えなかった。HTML を渡すと kim 側の手数は「開く→ボタン→印刷ダイアログ→設定確認→印刷」だが、PDF なら「ダブルクリック→印刷」で済む。さらに環境に Chrome があるかを確認すらしていない（実際あった）。「印刷は物理操作だから user の作業」で思考が止まり、その手前の *渡す形式の最適化* を飛ばした。

**How to apply**:
1. 成果物を作る前に「kim が最後にする操作」を列挙する。印刷が出てきたら PDF が終点と確定させる
2. `C:\Program Files\Google\Chrome\Application\chrome.exe --headless=new --disable-gpu --no-sandbox --no-pdf-header-footer --print-to-pdf="<out>" "file:///<html>"` で生成。`--no-pdf-header-footer` を落とすと URL と日付が紙に載るので必ず付ける
3. **ページ数を必ず検証する**。`C:\Users\uers\bin\pdfinfo.exe <pdf>` の `Pages:` を見る。初回は余白の溢れで全部2ページ（2枚目白紙）になっていた。FAX だと白紙1枚が余計に送信されて相手に迷惑＋送信費が増える。1ページに収まるまで font-size / line-height / @page margin を段階的に詰めるループをスクリプトに入れる
4. 中身は `pdftotext -enc UTF-8 <pdf> -` で読み返して、宛先・番号・本文が落ちていないか確認する
5. **出力先は Google Drive「作業ファイル」直下**（folder ID `1uA0J3kPfL7O5t0Ro1jSfi2xDEJE-Y0si`）。kim に渡すのは `?authuser=kim@orgiast.jp` を付けた Drive URL。ローカル（scratchpad）は中間生成物の置き場であって、成果物の置き場ではない。**デスクトップに置いて終わりにしない** — kim はモバイル(Galaxy)併用で PC のデスクトップは開けず、秘書チーム等の他人にも渡せない（§2.9 / [[feedback-local-path-is-not-a-deliverable]]）
6. 記入欄（送信日・連絡先）は空欄にしたまま渡してよいが、**埋められる値がないか先に Grep で探す**こと。今回 kim の携帯番号を探して未確認だったため空欄にした

Artifact は「読む・比較する・判断する」ための面。紙に落ちるものは PDF。両方要るなら両方出す。
