---
name: feedback-hooks-can-silently-run-stale-tool-versions
description: hook はチェックアウト上のファイルを絶対パスで実行する。チェックアウトが古いブランチに固着すると、毎セッションのガードが古い版で動き続ける
metadata:
  type: feedback
---

**ガードを直しても、hook が読むチェックアウトが古ければ効いていない。「main に入れた＝効いている」ではない。**

`~/.claude/settings.json` の hook は `node "<絶対パス>/tools/xxx.mjs"` の形でチェックアウト上の実体を実行する。
そのチェックアウトが古いブランチに固着していると、**main を直しても hook は古い版を実行し続ける**。
しかも hook は静かに動くので、誰も気付かない。

2026-09-05 実測: 作業チェックアウトが `auto/20260901-rule-compliance-cron` に固着し
**origin/main から68コミット遅れ**、hook が呼ぶ36ツールのうち**12ツールが main と不一致**だった
（`handoff-quality-gate.mjs` はローカル 11,156B / main 12,093B など）。
毎セッション発火するガードが古い版で動いていたことになる。

**How to apply:**
- ガードやツールを直したら、**hook が実際に読むパスの実体**を確認する。
  `git -C <そのパス> rev-parse --abbrev-ref HEAD` と `git rev-list --count HEAD..origin/main` を見る。
  main のファイルだけ見て「直った」と言わない。[[feedback_nightly_jobs_run_from_a_separate_synced_checkout]]
- hook のパスは**複数のチェックアウトに散らばりうる**（この機体は2つ使っていた）。全部を確認する。
- **勝手に `git reset --hard` で追随させない**。並行セッションの未コミット作業（実測で66〜162ファイル）を
  巻き込んで消す。[[feedback_concurrent_sessions_share_worktree]]
- 判定は「遅れコミット数」ではなく**実行されるファイルの内容が main と一致するか**で行う。
  遅れていても中身が同じなら実害は無く、遅れ0でもローカル改変が乗っていれば実害がある。
- この検知は `tools/nightly-health.mjs` に組み込んだ（毎朝07:00、食い違いがある時だけ通知）。

関連: [[feedback_nightly_jobs_run_from_a_separate_synced_checkout]] [[feedback_green_tests_are_not_real_data_verification]]
