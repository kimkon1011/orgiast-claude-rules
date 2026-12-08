---
name: project_external_waiting_transient_timeout
description: "「社外返信の監視が止まっています」(ex:monitor) の正体は高負荷時の実行時間超過。PR #2853（時間予算14分・partial 保存・区間別所要・lastError）を 11/27 作成、OPEN（autoMergeRequest=null）。マージ承認 ask ki-20261126205225-a6d1"
metadata:
  node_type: memory
  type: project
  originSessionId: 2511c037-c524-45cd-9a75-f51a3da86d80
  modified: 2026-11-30T23:14:04.881Z
---

**12/1 更新**: PR #2853 は 11/28 12:21 JST MERGED。強制終了は止まったが、11/30 の全8回が partial（未処理265〜524件）で、通知条件 `!unprocessedCount` により 11/28 以降の返信待ち通知が0件（notified:null）。修正をブランチ fix/external-waiting-partial-push（worktree ~/.claude/wt-external-waiting-partial-push、指示書 Downloads/codex-briefs/external-waiting-partial-push.md）で Codex 委譲。未計時の約450秒は送信済み照合と下書き format=full 取得。

11/26 に2回発生（夕方の高負荷で所要 1146〜4017 秒、タスク上限20分で強制終了 0x41306）。

11/27 05:xx 無人セッションで恒久修正 PR #2853（ブランチ fix/external-waiting-runtime-budget、worktree ~/.claude/wt-external-waiting-budget）。
- 既定14分（EXTERNAL_WAITING_BUDGET_MS / --budget-ms）超過で partial:true 保存・generatedAt 更新、stats に threadListMs/threadBodyMs/draftMatchMs/llmMs/totalMs、exit1 理由を lastError に。kim-awaiting は partial を停止扱いせず「（途中まで）」
- Windows で external-waiting/kim-awaiting テスト 51 pass。実データ --scan --no-push は 299 秒・両 mailbox ok・67件・partial なし（05:47 JST）。所要の大半はスレッド本文取得（106秒）
- 実装は Codex（cheap-code:deepseek は全滅→Codex 本体）。codex-do をバックグラウンド10分上限で起動したため途中 kill されたが実装は完了していた → 次回は run_in_background の timeout を 1900000 にする

**Why:** 時間予算のない巡回と夕方の高負荷の組み合わせ。状態ファイルは ~/.claude/state/external-waiting.json。
**How to apply:** PR #2853 の MERGED を gh で確認。マージ後の夕方（16〜19時）の巡回で stats.totalMs と partial を見て、partial が毎回なら並列度を上げる。ex:monitor が出たら応急は `node tools/external-waiting.mjs --scan --no-push`。schtasks は Bash で `MSYS_NO_PATHCONV=1 schtasks /query /fo LIST /v /tn <名>`。
