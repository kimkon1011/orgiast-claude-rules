---
name: reference-app-dev-pc-map
description: 社内アプリ×開発PCの対応表（当日チェック=作業用011、倉庫アプリ=作業用018 など）と、他PCへ指示を出して回収する経路。2026-11-06 実測
metadata:
  node_type: memory
  type: reference
  originSessionId: 16eb75b1-a46c-4ae0-9505-b7e33f4cb4cf
  modified: 2026-11-06T00:24:30.688Z
---

**どのアプリをどのPCで開発しているか（2026-11-06 実測・証拠つき）**

| アプリ | 本体 | 開発PC（fleet 宛先） | 証拠 |
|---|---|---|---|
| ブース制作アプリ（実行パネル・**当日チェックアプリ** `?app=checklist`） | GAS scriptId 1aYHQBPv…qq-pB／GitHub kimkon1011/booth-production-app **master** | **作業用011**（ラベル cr-PC、cr@orgiast.jp、gh cr568） | origin/master の #74〜#86 は全て cr568。10/27 cr-PC が本番を overlay push |
| **倉庫アプリ** warehouse-app（備品管理表連動、tinyurl.com/orgiast-bihin） | GAS scriptId 1x0W9YfbSu…CJzSQL（所有 seisaku-team@）／`D:\repos\warehouse-app` | **作業用018**（ラベル w018-PC、hostname DESKTOP-N429M3V、cr@） | w018-PC の 10/15 ops-watch 依頼メールで実行先パスを申告 |
| barcode-app / aujust-gakkai-automation / assign-app / anniversary-mail / rebooth-lp / kaden-call-app / cafe-checklist-app | GitHub cr568/* | 作業用018（w018-PC） | w018-PC 10/24 棚卸し回答 |
| 購買部管理アプリ | Vercel＋Neon | kim-PC（nishi へ移管中） | [[project_kobaibu_handover_to_nishi]] |

**指示の出し方と回収**
- 送る: `node tools/fleet-mail.mjs --send --to 作業用011|w018-PC --kind prompt --why "[作業依頼] …" --body-file <file>`。w018-PC は `--exec codex --exec-cwd D:\repos\warehouse-app` も可（承諾済み）。
- 回収: fleet-chase が未完了債務として毎セッション表示し、未配達は ClaudeInboxBridge が Discord に出す。返信は `--sent-status <id>`（hub が遅いとタイムアウトする。受信一覧 `--inbox` は取れる）。
- ブース制作アプリは cr-PC が master→本番を日々反映している。kim-PC から本番へ出すときは **本番 clasp pull を土台に差分だけ当てる**＋**同じ変更を master へ PR**。全ファイル push は cr-PC の機能を消す（2026-10-27 RentalItems.js 消失の実害）。

**Why:** kim が「当日チェックは011、倉庫アプリは018でおそらく作っている。全体を把握して最適なPCに指示を出し、回収する仕組みを」と指示（2026-10-27）。
**How to apply:** 他PCへ依頼する前にこの表で宛先を決める。表に無いアプリは fleet-inbox の棚卸し回答と origin のコミット作者で確かめてから追記する。[[reference_warehouse_work_request_sheet]] [[project_checklist_case_context]]
