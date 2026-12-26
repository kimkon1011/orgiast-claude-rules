---
name: project_amazon_associates_payout_hold
description: 推奨P1「Amazon支払い失敗」T-11067 の正体はアソシエイト紹介料の受取保留。kim 判断待ちで無人では選ばない
metadata:
  node_type: memory
  type: project
  originSessionId: 4c0c14d5-0774-43f5-b0d0-61cae21dac29
  modified: 2026-11-28T23:27:26.107Z
---

T-11067「Amazon支払い失敗の設定修正」は、こちらが払う側ではなく Amazon アソシエイト（ID orgiastjp-22・kim@ 宛）の紹介料が、支払い方法／口座／税務情報（日本）の未設定で7・8・9月分とも振り込まれていない件（通知 9/28・10/29・11/28、seisaku-team@ の Gmail に転送で入る）。金額はメールに無く管理画面ログインが必要。

**Why:** 2026-11-29 無人セッションで調査。口座・税務入力は本人ログインと会社口座情報が要るため無人で実行不可。
**How to apply:** kim-inbox ask ki-20261128232541-7735 の回答待ち、台帳は「保留」。回答前に無人で再調査しない。「設定する」なら対話セッションでブラウザ代行→保存画面を読み戻す。毎月末に同じ通知が来て digest が再起票しうる→既存 T-11067 に寄せる。関連: [[feedback_next_actions_p1_staleness]]
