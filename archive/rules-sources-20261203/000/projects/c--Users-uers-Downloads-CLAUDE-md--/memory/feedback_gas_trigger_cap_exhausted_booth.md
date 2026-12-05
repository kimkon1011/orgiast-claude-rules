---
name: feedback-gas-trigger-cap-exhausted-booth
description: ブース制作アプリのGASはCLOCKトリガーが20個=上限で満杯。新機能がnewTriggerするとAdmin_installTriggersが例外を投げ、それ以降の全トリガー登録が無言でスキップされる
metadata:
  node_type: memory
  type: feedback
  originSessionId: 869de642-7c08-43b5-afd1-f4179b553d91
  modified: 2026-10-15T00:35:45.469Z
---

ブース制作アプリ（GAS scriptId `1aYHQBPv…QunTLDdAUqq-pB`）は **CLOCK トリガーが 20 個**あり、
Google の「1スクリプト1ユーザーあたり 20 トリガー」の**上限に到達している**（2026-10-15 実測、
`_debug_listTriggers` で total 21 = CLOCK 20 + ON_EDIT 1）。

**Why:** 新機能が `ScriptApp.newTrigger(...).create()` を呼ぶと
`Exception: このスクリプトに含まれているトリガーの数が多すぎます` を投げる。
`Admin_installTriggers()` は複数のトリガーを順に作る関数なので、**例外が起きた行より下の登録が全部実行されない**。
見た目は「新機能が動かない」だけだが、実際は**他の機能のトリガー再登録も止まる退行**になる。
PR レビューでは気づけない（ユニットテストは ScriptApp をスタブするので上限を再現しない）。
2026-10-15、PR #22（撤収アナウンス）が本番反映後にまさにこれを起こし、実機検証で初めて判明した。

**How to apply:**
- 本番反映後の検証で **必ず `Admin_installTriggers` を1回実行**して `ok:true` を確認する。
  例外が出たら、その行以降のトリガーが入っていない前提で `_debug_listTriggers` と突き合わせる。
- 新しい定期処理を足すときは**専用トリガーを増やさない**。既存の 1 分トリガー
  `processCommandQueue` に相乗りし、`Script Properties` に最終実行時刻を書いて
  必要な間隔（例: 4.5分）に間引く。`processCommandQueue` の末尾は
  `JobQueue_refreshWaitingLabels` / `_AutoProcess_pendingCases` と同じ「try/catch で包んだ
  best-effort 呼び出し」の並びになっており、そこに足すのが既定の型。
- 将来トリガー枠を空けたい場合の候補は同間隔の 10 分トリガー4本
  （EstimateIntake_pollPending / EventShipping_relayWarehouseNotice / TaskLedger_pollChecked / PrintChecklist_tick）。
  ただし他機能の挙動を変えるので、単独の PR として分ける。
- `_admin_dedupeTriggers` は**同名ハンドラの重複**しか消せない。2026-10-15 時点で 21 本すべて
  ハンドラが異なり、死んだトリガーも無い（全ハンドラ関数がソースに存在）ので、dedupe では枠は空かない。

関連: [[feedback_booth_drive_cmdqueue_enables_live_verify]] [[feedback_green_tests_are_not_real_data_verification]]
[[feedback_booth_clasp_push_shared_worktree_hazard]] [[project_booth_production_app]]
