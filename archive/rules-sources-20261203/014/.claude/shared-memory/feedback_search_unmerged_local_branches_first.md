---
name: feedback_search_unmerged_local_branches_first
description: 着手前に見るのは open PR と main だけでは足りない。古いローカルブランチの未マージコミットに完成品が埋まっている
metadata: 
  node_type: memory
  type: feedback
  originSessionId: a998bbe5-2349-4406-8a0f-93511778a352
  modified: 2026-08-31T11:39:36.897Z
---

2026-08-31、記憶索引の夜間配線を Codex に実装させ始めた直後、**同じ仕事が未マージの
commit `befcc71` に完成済み**だと分かって委譲を停止した。しかもそちらは A/B 実測
（実セッション24本・想起成功率 9/12 同率）まで付いた上位互換で、こちらの実装は捨てになるところだった。

`befcc71` は `origin/main` より100コミット遅れた古いローカルブランチ `feat/pc-hardware-spec` の上に
乗っていて、**open PR にも main にも出ていなかった**。この共有ツリーは複数セッションの置き場になっており、
PR を出さずに commit だけして放置された成果がここに沈む。

**Why:** [[feedback_claim_the_objective_before_working]] は「open PR と直近 main を見ろ」と書いているが、
**PR にすらなっていない未マージコミット**という第3の在り処を見ていなかった。並行セッションは
自分の worktree で作業して PR を出すので、共有ツリーのブランチは「PR に出す前に力尽きた成果」の墓場になる。

**How to apply:**
- 着手前に `gh pr list --state all` と `git log origin/main -5` に加えて、
  **`git cherry -v origin/main <各ローカルブランチ>`** で「main に無いコミット」を列挙する。
  `git branch -a --sort=-committerdate | head -20` で最近動いたブランチだけ見れば足りる。
- 題名を grep する（今回は `git log --all --oneline --grep=memory-index` で即座に出た）。
- 見つけた未マージ成果は**奪い返さず正本として使う**。自分の実装を捨てる判断を早くする方が安い。
- 拾ったら「なぜ PR になっていないのか」を確認する。今回は「そのブランチが main より100コミット遅れていて
  push すると main を巻き戻す」構造的な理由だった → 該当部分だけ main へ移植する
  （[[feedback_concurrent_sessions_share_worktree]]）。
