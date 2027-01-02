---
name: feedback-installed-copy-lags-merge-by-a-minute
description: マージ直後に ~/.claude/nightly-repo や ~/.claude/tools を grep して「設置版は未反映」と判定しない。反映は非同期で約1分後に起きる。先に git rev-parse HEAD がマージコミットへ到達したかを確認する
metadata:
  node_type: memory
  type: feedback
  originSessionId: 931b8a2e-4127-4af6-9b38-78fde26aa257
  modified: 2026-10-14T18:24:16.230Z
---

# マージ直後の「設置版に未反映」判定は誤診しやすい

2026-10-15 実測（PR #769 / orgiast-claude-rules）。マージ（03:19:59Z）**直後**に
`grep -c appendLogLine ~/.claude/nightly-repo/tools/sync-orgiast-main.mjs` → **0 件**、
`~/.claude/tools/sync-orgiast-main.ps1` も **0 件**。ここで「設置版は未反映だから自分でコピーしよう」
と動くと**不要な手作業**になる。実際は数十秒後に自動で入っていた（ファイル mtime 03:20、
`git -C ~/.claude/nightly-repo rev-parse HEAD` = マージコミット `44de63e`）。

**Why:** `~/.claude/nightly-repo` は **orgiast-claude-rules の git checkout**（remote は
`kimkon1011/orgiast-claude-rules`）で、main が動くと自動で fetch/checkout する。
一方 `~/.claude/tools/*.ps1` は nightly-bootstrap の自己更新で入る。どちらも**非同期**なので、
`gh pr merge` の直後に working tree を読むと**必ず一瞬遅れの状態**を見る。
「未反映」を根拠に手でコピーすると、次の自動同期と競合する/上書きする事故になりうる。

**How to apply:**
- 「設置版に反映されているか」を判定する手順は、**grep より先に同期点を見る**:
  1. `git -C ~/.claude/nightly-repo rev-parse HEAD` がマージコミットに到達しているか
  2. 到達していれば working tree のファイルを**読み直す**（mtime も見る）
  3. 到達していなければ**まだ待つ**。手でコピーしない
- 一時的な「0 件」を根拠に `~/.claude/**` のファイルを手書きコピーしない。恒久化を主張する前に、
  反映を**確認してから**次の判断をする（[[feedback-prove-necessity-before-asking-user]]）。
- 反映可否の最終確認は**実際に consumer を動かす**ほうが速くて確実
  （この件は `Start-ScheduledTask OrgiastSyncMainTree` → `LastTaskResult=0` で確定した）。
  [[feedback-verify-must-measure-the-producers-model]]

関連: [[feedback_booth_drive_cmdqueue_enables_live_verify]] [[feedback-exit-zero-hides-nightly-batch-failure]]
