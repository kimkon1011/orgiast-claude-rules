---
name: feedback-estimate-plan-must-register-case-master
description: 見積書・実施計画書を作ったら必ず「案件一覧マスター」に行を追加する（kim 2026-11-16 TAO で指摘）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 63ea8a59-c7bf-4dee-bf73-397c91ac933c
  modified: 2026-11-16T02:11:53.335Z
---

見積書と実施計画書を作成したら、必ず案件一覧マスター（14RC6og1ma_I3LGHwCVwswKArgHwCOPxWlPB3g8adaYY の「案件一覧」タブ）に載せる。制作アプリの案件一覧（1mEa2mLE…）とは別物で、kim の言う「案件一覧」はマスターの方。

**Why:** コネクタ（copy_file＋update_values）で見積を作ると、GAS ボタン「実施計画書と提出フォーマット作成＆予算管理に追加」を押さないため、マスターに載らない。TAO 261209TAO で漏れ、kim に指摘された。

**How to apply:**
1. 見積書の「管理画面（正式）※シート名変更禁止」A2 にコード（例 261209TAO）、L2 に営業（弊社担当）を入れる。GAS が入れる値で、コネクタ作成では空のまま。
2. マスター「案件一覧」の2行目に行を挿入し、A〜H を前例と同じ形で書く。A=期（例 第22期1Q）、B=アプローチリスト、C=顧客名、D=実施計画URL、E=見積書URL、F=`管理画面（正式）※シート名変更禁止!A2:AE2`、G=`=vlookup(E2, '請求コードチェック'!A:P, 16, false)`、H=`=countif(E:E, E2)`。
3. I 列の `=importrange(...)` は、ブラウザで「アクセスを許可」を押すまで #REF! になる。API（addimportrangepermissions）は SA トークンだと 400 で通らない。そのため I〜AM には見積書の管理画面 A2:AE2 の値を書く（Cocolive 261117COC 行と同じ値の形）。
4. 書き込みは drive-auth の kim@ DWD トークンで行う（seisaku-team@ はマスターを編集できない）。読み戻して確認してから報告する。
関連: [[feedback-case-master-edit-ai-account]] [[feedback-estimate-plan-follow-growi-manual]]

## 索引の要約
- コネクタ作成は GAS 未実行で漏れる。管理画面A2/L2→マスター2行目挿入（kim 2026-11-16 TAO）
