---
name: feedback-headless-session-kills-background-work
description: claude -p のヘッドレス実行でターンを終えるとプロセスごと終了し、run_in_background で起動した子(Codex等)は kill される。exit 0 / success と記録されるので気付けない
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 78507331-bc33-4344-94d9-db8a1053de48
  modified: 2026-08-31T01:15:50.482Z
---

`claude -p`（1回きりのヘッドレス実行。auto-session の子など、env に `CLAUDE_HEADLESS=1`）では、
**ターンを終えた瞬間にプロセスごと終了し、`run_in_background: true` で起動した子プロセスは kill される**。
`ScheduleWakeup` も配送されない（ウェイクアップを配送するループが存在しない）。

**Why:** 2026-08-31 02:27 の実害。purchasing-management-app#8 を担当した自動セッションが
Codex を `run_in_background` で起動し `ScheduleWakeup`（10分後）で「完了待ち」してターンを終了した。
Codex は起動 **23秒後に `[killed]`**。コード変更ゼロ・PR ゼロ。それでも exitCode は 0（status=success）で
記録され、通知は「1件でPRを作成できませんでした」だけだった。
同型の hang/kill は気付かれずに何日も残りうる（[[feedback_sync_reports_success_while_frozen]] と同じ型）。

**How to apply:**
- ヘッドレスでは `run_in_background` と `ScheduleWakeup` を使わない。
  `~/.claude/hooks/pretooluse-headless-background.mjs` が `CLAUDE_HEADLESS=1` のとき deny する
  （リポ版は orgiast-claude-rules `tools/pretooluse-headless-background.mjs`）。
- 時間のかかる委譲は**前景**で `--timeout <残り時間より短い秒数>` を付けて実行する。
- 待ち切れないなら待たず、そこまでを summary に書いて draft PR か次回引き継ぎで終わる。
- 「バックグラウンドで走らせて完了を待ちます」と書いてターンを終えるのは、
  ヘッドレスでは**何もしていないのと同じ**。exit 0 を成功の証拠にしない。

**関連の落とし穴（同じ事故で同時に露見）:**
- Windows 製の git リンク worktree は `.git` が `gitdir: C:/...` の絶対パスになり、
  **WSL 側の codex / git から解決できない**。`git -C <wt> -c worktree.useRelativePaths=true worktree repair`
  で相対化すると Windows/WSL 両方から解決できる（実測）。
- PR を作れなかった Issue の `in-progress` ラベルを外さないと、`feedbackIssueExclusionReason` に弾かれて
  **以後どの自動セッションからも永久に拾われない**（サイレント放置）。
