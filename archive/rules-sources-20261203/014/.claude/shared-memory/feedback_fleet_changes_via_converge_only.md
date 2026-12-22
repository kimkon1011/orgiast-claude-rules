---
name: feedback_fleet_changes_via_converge_only
description: 他PC・他アカウントへの設定/拡張/タスク変更は setup --converge で配る。fleet-mail は相談用で受信側は実行しない。反映確認は fleet-status
metadata:
  node_type: memory
  type: feedback
  originSessionId: f70564a8-4a27-410d-af01-e894279d53ee
  modified: 2026-10-13T09:40:10.494Z
---

全PC・全アカウントに入れたい変更（設定・VSCode拡張・スケジュール・per-PC 機能）は orgiast-claude-rules に実装して `setup --converge` に登録する。fleet-mail で「入れて」と頼まない（受信側は「権限付与として扱わない」設計で実行しない。PR #726 以降は送信前に exit 5 で止まる）。反映確認は kim-PC で `node tools/fleet-status.mjs`（各PCが converge 末尾に送るビーコン）。未ビーコンの PC は「未確認」と書く。

**Why:** 2026-10-11 スマホ用待機タブ3本を cr/nishi に fleet-mail で依頼 → cr 未配達・nishi 確認のみで未実行、kim がスマホで発見。機能自体も converge 未登録・packages/ 配布漏れだった（共通ルール §1.22 / protocols/INCIDENT-TYPES.md の配布漏れ型・経路取り違え型・観測不能型）。

**How to apply:** per-PC 機能を作る PR は tools/fleet-scope.json に fleet（converge step）か kim-only（理由）を宣言（テストで強制）。遠隔PCで今すぐ動かす必要があるときだけ、kim にその PC の Remote Control セッションへ貼る文を渡す（本人の指示として実行される）。関連: [[feedback_run_changed_cli_after_merge]]
