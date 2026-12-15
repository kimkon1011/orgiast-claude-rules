---
name: feedback-curama-urls-not-clickable
description: くらしのマーケットのメッセージではURLがリンクにならず、ただの文字で表示される。資料は画像・PDFの添付を主にする
metadata:
  node_type: memory
  type: feedback
  originSessionId: d94684b8-e3c3-434f-9797-fbc38e9dc938
  modified: 2026-11-21T14:57:24.630Z
---

くらしのマーケット（curama.jp）のメッセージに書いたURLは、リンクにならずただの文字で表示され、「-」で途中改行される（2026-11-19 SER875198541 の送信画面で確認）。共有設定とPDF形式が正しくても、相手には「開けない」と言われた（GB-71 大庭様）。

**Why:** スマホではURLを押せず、手で写すしかないため。
**How to apply:** curama で資料を渡すときは、写真やPDFのページを画像にしてメッセージに添付するのを主にし、URLは補助にする（長押しでコピーする方法を一言添える）。住所が写った画像（Googleマップのスクショなど）は、予約前の保証の対象外になるため添付しない。URLを送る前には share-before-send-gate の `--external-body-file` で3点（形式・公開範囲・ログインなしで開けるか）を確認する（PR #2531）。
