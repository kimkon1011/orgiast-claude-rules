---
name: sheet-link-needs-row-anchor
description: "Sheets へのリンクは #gid だけだと前回の表示位置に着地する。必ず &range=A<行> まで付ける"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 9f99facd-a755-4db5-9429-d54f0f5a67eb
  modified: 2026-09-05T12:55:28.001Z
---

スプレッドシートの特定の行へ人を案内するリンクは、**`#gid=<gid>` だけでは不十分**。Google Sheets は行指定の無い URL で開くと**そのシートを前回見ていた位置を復元する**ため、目的の行ではなく無関係な場所（空行など）に着地する。

```
NG: https://docs.google.com/spreadsheets/d/<ID>/edit#gid=420598377
OK: https://docs.google.com/spreadsheets/d/<ID>/edit#gid=420598377&range=A317
```

**Why**: 2026-09-03、ブース制作アプリの実行パネルで kim から「リンクの『開く』をクリックすると空っぽ」と報告された。リンク自体は正しいシートを開いていたが、行を指していないため Sheets が前回位置（データの無い領域）を復元していた。「リンクが壊れている」ではなく「着地点が悪い」という、ログにも例外にも出ない種類の不具合。

**How to apply**: 行が特定できる案内リンクには必ず `&range=A<行>` を足す（`#` が既にあれば `&`、無ければ `#` で連結）。**行番号を変える操作（行削除・詰め直し・並べ替え）をしたら、そのリンクを作り直すこと** — アンカーは古い行番号を指したまま残る。詰め直し系の関数は最後にリンク再生成を呼ぶところまでを1つの処理にする。

検証はリンクの見た目ではなく**リッチテキストの実 URL を読み戻して**行う（セルの表示文字列からは URL が見えない）。[[verify-readback-after-write]] [[feedback_file_reference_always_link]]
