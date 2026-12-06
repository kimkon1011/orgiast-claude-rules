---
name: feedback_run_changed_cli_after_merge
description: 変更したCLIはマージ後に本番構成で1回実行して終了コードを見る。依存注入の単体テストは実配線(import循環等)を通らない
metadata:
  node_type: memory
  type: feedback
  originSessionId: f70564a8-4a27-410d-af01-e894279d53ee
  modified: 2026-10-13T09:40:01.335Z
---

変更したコマンド（CLI）は、マージ後に本番の構成（nightly-repo 等の clean main）で実際に1回実行し、終了コードと出力を確認してから完了報告する。4500件のテスト全通過は配線の正しさを保証しない。

**Why:** 2026-10-11 PR #726 で fleet-mail.mjs ⇄ fleet-beacon.mjs の動的 import 循環を入れ、全PCの `fleet-mail --send` が exit 13（unsettled top-level await）で黙って停止。単体テストは fetchBeacons を注入していたため循環経路を一度も通らず、マージ後も converge と fleet-status しか実行しなかった。kim が他PCの報告で発見（「これはテストしたの？」）。同型の eval-harness ⇄ model-scout も潜んでいた。

**How to apply:** 機械ゲートは `tools/import-cycle.test.mjs`（PR #735、動的 import を含む循環で CI fail）。それ以外の配線（env・パス・外部API）も同様に、変更した入口を実行して確かめる。関連: [[feedback_fleet_changes_via_converge_only]]
