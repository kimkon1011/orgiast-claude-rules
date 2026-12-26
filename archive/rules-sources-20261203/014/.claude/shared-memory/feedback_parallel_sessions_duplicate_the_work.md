---
name: feedback-parallel-sessions-duplicate-the-work
description: 並行セッションは git の衝突だけでなく「同じ課題の実装そのもの」を二重に作る。着手直前に origin/main を fetch して直近マージ済みPRを見てから始める
metadata:
  type: feedback
---

並行セッションの害は [[feedback_concurrent_sessions_share_worktree]] の **git 機構の衝突だけではない**。
**同じ課題を、別セッションが同じ日に、まるごと実装してしまう**。

**実測(2026-08-30・1日で3回)**: 引き継ぎ票の「マキモノの重複出品を仕組みで止める」に着手し、
Codex へ委譲して実装＋テスト＋docs まで仕上げて PR #157 を出した直後、**同じ対策が PR #156 として既にマージ済み**だと判明した。
さらに、重複を避けるために私が落とした「審査待ちコーパスの総当たり回帰テスト」も、別セッションが PR #161 として同日に出していた。
`git clone --depth 1` の**浅いクローンだと `origin/main` が着手時点で固定**され、進行に気付けないのも効いた。

**Why:** 引き継ぎ票（`next-session.md`）は**そのセッションの系列にしか無い**。他のPC・他の系列が同じ残TODOを持っていれば、
それぞれが「未着手の課題」と判断して同時に始める。着手時点のリポの状態を見ないかぎり、**衝突は commit の瞬間まで分からない**。

**How to apply:**
- **着手直前に `git fetch origin main` して直近マージ済みコミット/PRを見る**（`git log --oneline origin/main -10` /
  `gh pr list --state merged --limit 10`）。引き継ぎ票を読んだ時点の情報は既に古い。委譲(Codex)へ投げる前に1回、これだけで数十分の二重実装が消える。
- **浅いクローンで作業を始めたら、PR を出す前にもう一度 `git fetch --deepen` して `origin/main` を進める**。
- 衝突が判明したら**自分の実装を捨てる方を既定にする**（先にマージされた側が正）。奪い返す/上書きするより、
  **相手が埋めていない穴だけを別PRに切り直す**ほうが速い（今回は「`--dry` でガードが効かない」「運用手順が未更新」の2点だけを PR #158 に縮めた）。
- **共有ツリーで `cat` したファイルは origin/main より古いことがある**（2026-09-01 実測: `makimono-publish.mjs` は
  ローカル共有ツリー153行 / origin/main 193行＝別セッションのブランチにいて main より遅れていた）。
  仕様書や Codex への指示は **`git show origin/main:<path>` で読んだ版に対して書く**。ワークツリーの版に対して
  書くと、生成物が古い構造への実装になり**まるごと使えなくなる**（この時 Codex の成果は全部破棄になった）。
- 長い作業に入る前に **PR を先に空で立てる／引き継ぎ票に「着手中」を書く**と、他セッションから見えるようになる。

関連: [[feedback_concurrent_sessions_share_worktree]] [[feedback_split_sessions_per_task]] [[feedback_makimono_dedupe_misses_pending]]
