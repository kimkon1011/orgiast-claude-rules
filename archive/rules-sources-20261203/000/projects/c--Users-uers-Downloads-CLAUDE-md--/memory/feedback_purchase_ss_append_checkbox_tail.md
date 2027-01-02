---
name: feedback-purchase-ss-append-checkbox-tail
description: 購買依頼SSへ API/appendRow で追記すると V〜Z 列のチェックボックスFALSEのせいで最下行(5561行)に落ちる。実データ最終行+1へ書くこと
metadata:
  node_type: memory
  type: feedback
  originSessionId: b4277e17-468f-48af-858c-24c977b5ca58
  modified: 2026-10-18T15:39:52.694Z
---

購買依頼SS `1Uu0bdtI9AnHVJ9325SsbGIEWxl1uk3z8e9jzp0aF2RU`「購買依頼フォーム」は V〜Z 列に未チェックのチェックボックス(FALSE)が最下行まで入っている。
`values.append` / GAS `appendRow` / `getLastRow()` はそこを末尾とみなし、実データ(2026-10-19 時点 2597行)の数千行下に書く。

**Why:** 2026-10-04 に Claude 経由で追記した救急セット依頼が 5542→5561 行目に落ち、購買部(茂木さん)がフォームのシートで見つけられず報酬集計から漏れかけた。2026-10-19 に行を 2598 へ移動、購買部アプリ PR #40(appendVerifiedRow を C/D/G 実データ最終行+1 への values.update に)とブース制作アプリ GAS(_Procure_purchaseLastDataRow + setValues、commit 5c9ab1f、clasp 本番反映済み)で修正。

**How to apply:** このSSに単発スクリプトで行を足すときも append は使わず、C/D/G 列の最終データ行+1 に update で書き、read-back する。他の「チェックボックス列付きフォーム連携シート」にも同じ罠がある。[[project_kobaibu_app]]
