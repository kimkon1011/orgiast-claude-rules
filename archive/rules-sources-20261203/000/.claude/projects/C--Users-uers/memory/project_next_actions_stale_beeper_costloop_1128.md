---
name: project_next_actions_stale_beeper_costloop_1128
description: 11/28 朝の推奨「OrgiastBeeperGateway警告手動修復」「CostImproveLoop失敗手動対応」は実害なし（監査で resolved・Beeper は稼働中）。再調査不要
metadata:
  node_type: memory
  type: project
  originSessionId: 06d27158-09b9-4014-a963-23d0f4cf8096
  modified: 2026-11-28T20:51:24.400Z
---

2026-11-28 08:1x JST 無人セッションで実測:
- \OrgiastBeeperGateway: schtasks 状態=実行中、前回結果 -2147020576（0x800710E0＝5分トリガーの IgnoreNew 起動見送り。失敗ではない）。unattended-job-audit-state.json でも 11/23 から resolved:true。
- \OrgiastCostImproveLoop: 同 state で 11/24 から resolved:true。最新ログ（11/28 07:30 JST 実行）は「batched auto-codex を一時worktreeで実行」まで出て終了行なし（完走か未確認）。heartbeat timeout・kim-inbox 使用中・stale_report 再送失敗の警告あり。
- 推奨の入力（next-session.md・nightly-batch-2026-11-28.log=不在・task-digest ログ）に両タスク名は無い。openrouter の生成が入力外から作った可能性が高い（入力元は未特定、残る候補は open PR タイトル）。

**Why:** 推奨1位・2位に出るため、毎時無人セッションが同じ調査を繰り返す恐れ。
**How to apply:** 次に同じ推奨が出たら再調査せず、このメモを根拠に飛ばす。恒久策（入力に無い title 語の推奨を除外＋生成入力を ~/.claude/logs/next-actions-last-input.txt に保存）は 11/28 10:10 に指示書 Downloads/codex-briefs/next-actions-input-grounding.md と作業ツリー ~/.claude/wt-next-actions-grounding（ブランチ fix/next-actions-input-grounding）を準備済み。Codex 無人枠 8/8 で未実行→ 11/29 0:00 以降に codex-do（CODEX_DO_SKIP_CURSOR_AGENT=1, --origin unattended）で実行し、Windows で tools/next-actions.test.mjs → PR 着地。11/29 00:1x〜00:33 無人で2回 codex-do → 全レーン失敗・変更0件（codex usage limit 12/2 05:27、cheap-code:deepseek/glm=unrecognized_model、qwen=60秒無出力）。作業ツリーは origin/main へ rebase 済み・無変更、auto-progress チェック（PR MERGED 判定・期限 11/29 15:18 UTC）登録済み。→ 11/29 05:17 無人で再実行: Codex が初版どおり +88 行（未コミット）まで実装したが、既存テスト 11/28 件 fail（スタブ題名が入力に無く全除外・日本語bigram規則が誤除外）。2回目は Codex usage limit・代替全停止。**次は設計修正版 Downloads/codex-briefs/next-actions-input-grounding-v2.md で再委譲**（初版は使わない）。作業ツリーの未コミット変更は残置（v2 が前提にする）。既存ゲート(markUngroundedActions)は title/why 対象不一致とパス実在しか見ないのが穴。関連: [[project_beeper_gateway_start_refused_false_failure]] [[project_digest_born_overdue_same_day]]
