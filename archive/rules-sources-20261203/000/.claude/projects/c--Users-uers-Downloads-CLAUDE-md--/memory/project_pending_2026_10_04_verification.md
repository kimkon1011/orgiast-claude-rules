---
name: project_pending_2026_10_04_verification
description: 2026-10-04 以降に必ず確認する3件。スイーパー実証・autopilot override 改修(kim 承認済み)・hybrid executor。next-session.md は autopilot に上書きされるのでここが正本
metadata:
  node_type: memory
  type: project
  originSessionId: 068af9b3-8fab-4587-8828-72a42243c984
  modified: 2026-10-03T00:11:07.680Z
---

2026-10-03 のセッション（週リミット50%の原因と対策）で残した、Codex 枠復帰（2026-10-04 03:12）後の作業。`~/.claude/next-session.md` は autopilot の tick が丸ごと上書きするため、そこに書いた TODO は消える（同日に 2 回消えた）。この memory を正本とする。

1. **停滞スイーパーの実証（最優先・検証のみ）**: 10/04 04:10 の `OrgiastStallSweeper` 後に `~/.claude/stall-sweeper-log.jsonl` を見て `成功` か `未完了` が記録されたか確認。`失敗 ENOENT` / `codex_cooldown` のままなら PR #625（受け取り口）/ #624（保留・振り分け・日次割当）が効いていない。成功が出るまで完了と呼ばない（[[feedback_delegation_receipt_and_codex_quota]]）。
2. **autopilot の cost-enforce-override 改修**: kim が 2026-10-03 に「はい」と承認。`autopilot-run.mjs` が tick 実行中だけ `~/.claude/cost-enforce-override` を置き、終了時（異常終了含む finally）に必ず削除し、置いた事実をログに残す。Codex で実装して自動再開。
3. **hybrid executor**: Codex 枠切れ時に、安いモデル（gemini/deepseek）が unified diff を書き、ローカルのスクリプトが適用・テスト実行・エラー返却を N 回回す実行経路。Codex で実装。
4. **破棄候補 19 ブランチ**: `~/.claude/discard-candidates-branches.md` に全件。うち 5 件（pc-hardware-spec 系 3 本、docs/no-fable5-subagent、docs/attempt-before-handoff、monitoring-and-keyserve、feat/executor-failover）は main に同内容が入っているか照合してから削除。残り 14 本は照合不要。kim は「進めてよい」と 2026-10-03 に承認済みだが、照合結果の提示後に削除する。

関連: [[feedback_orgiast_main_tree_is_wiped_hourly]]
