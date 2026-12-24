---
name: project_fleet_agent_registration_gap
description: fleet status directive 無応答の根本原因（fleet-agent.mjs が既存PCで未登録だった設計漏れ）と修正PR
metadata: 
  node_type: memory
  type: project
  originSessionId: 7b84719b-e2d3-45ba-b2d9-dc0da6f5b3fb
  modified: 2026-09-05T16:11:47.201Z
---

`fleet-directives.json` の kind=status directive にどのPCも応答しない不具合の根本原因は「cron停止」でも「billing」でもなく、応答処理を担う `tools/fleet-agent.mjs` が **既存PCでは一度も `OrgiastFleetAgent` スケジュールタスクとして登録されていなかった**こと。

登録経路は元々2つだけだった: ①新規インストール時の `install-orgiast.ps1`（既存PCは再インストールしない限り通らない） ②中央コマンドキュー経由で `register-fleet-agent` タスクを明示pushした時（`fleet-poller.mjs` 側のみ対応）。一方、実際に毎日 Task Scheduler から自動実行されるのは `.mjs` ではなく `tools/fleet-poller.ps1` で、こちらには `register-fleet-agent`/`fleet-agent.mjs` への参照が一切なかった（grep 0件）。つまり既存PCは fleet-agent が永久に未登録のまま、というプラットフォーム全体のサイレントな設計漏れだった。

**Why:** kind=status のような「中央から各PCへ一括で確認したい」機構を新規追加した際、実際に日次で叩かれるスクリプトと、ドキュメント上/一部コードパス上でしか呼ばれない登録スクリプトが分岐していたため、新機能が「新規インストールしたPCだけ」に閉じてしまい既存フリートに広がらなかった。

**How to apply:** フリート向けの新機能（中央ディレクティブ処理・新しいスケジュールタスクなど）を追加するときは、①新規インストール経路 ②既存PCへの自動展開経路（`fleet-poller.ps1` のような日次自己修復ブロックでの自己登録） の両方を必ず用意する。片方だけだと「新規PCでは動くのに既存フリートには一生広がらない」バグを生む。

修正: PR #273（`tools/fleet-poller.ps1` に自己登録の自己修復を追加、`fleet-poller-specs.test.mjs` に回帰テスト追加）。マージ済み・CI green。他PCへの反映は各PCの次回日次実行(03:15 JST)を待つ必要がある。`status-20260902-133730-8974` 自体は期限超過済みなので、最終確認には kim が新しい status directive を再送する必要がある。

関連: [[project_fleet_liveness_classification]]
